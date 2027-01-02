"""On-demand explanation and the last confirmed result for a single night."""
from datetime import date, datetime, timezone
from hashlib import sha256
from http.client import HTTPException as HTTPFailure
import json
from threading import Lock
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import daily_source_archive, mcp_rich_passive, period_archive_retention as retention, sleep_detail as sleep

_HEADERS = {'Cache-Control': 'private, no-store'}
_busy = Lock()
_SUMMARY = ('totalSeconds', 'score', 'sleepTargetMinutes', 'deepSeconds', 'lightSeconds',
            'remSeconds', 'awakeSeconds', 'napSeconds', 'averageHeartRate',
            'averageRespiration', 'averageSpO2')
_INSTRUCTIONS = """Na hrvatskom se obrati trkaču s 'ti'. Protumači samo priložena Garminova mjerenja jedne noći.
overview: kratka glavna poruka uz dvije relevantne zabilježene vrijednosti. Navedi koliko sna u odnosu na cilj za tu noć, ako ga ima.
phases: objasni što se vidi u rasporedu faza, buđenjima i povezanim mjerenjima. Za usporedbe koristi samo postojeće Garminove ocjene.
nextStep: jedan izvediv savjet za iduću večer u skladu sa Sleep Coachom, ako postoji. Razlikuj cilj za ocijenjenu noć od preporuke za iduću.
limits: kratko izdvoji što je neizvjesno baš u ovom zapisu. Sat procjenjuje faze sna. Ne dodaj vrijednosti, dijagnoze, uzroke, terapiju,
savjete o lijekovima, odluke o sigurnosti ili intenzitetu treninga, niti izmišljene osobne trendove. Praznine su nepoznate.
Sažetak je mjerodavan za trajanja faza ako vremenska crta odstupa. Koristi sate i minute te uobičajene jedinice.
Po polju najviše dvije kratke rečenice, običan tekst bez naslova, poveznica i Markdowna."""


class Interpretation(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    overview: str = Field(min_length=1, max_length=600)
    phases: str = Field(min_length=1, max_length=600)
    nextStep: str = Field(min_length=1, max_length=500)
    limits: str = Field(min_length=1, max_length=400)


class SavedNight(BaseModel):
    # This file never contains the prompt, approval, original samples or notes.
    model_config = ConfigDict(extra='forbid', strict=True)
    date: date
    owner: str = Field(pattern=r'^[a-f0-9]{64}$')
    fingerprint: str = Field(pattern=r'^[a-f0-9]{64}$')
    savedAt: datetime
    model: str = Field(min_length=1, max_length=128)
    fields: list[str] = Field(max_length=16)
    analysis: Interpretation

    def display(self, changed):
        return dict(self.model_dump(mode='json', exclude={'owner', 'fingerprint'}), changed=changed)


def _fail(status, message):
    return HTTPException(status, message, headers=_HEADERS)


def _fields(section, numbers=(), codes=()):
    # Explicit selection excludes notes, history, account IDs and any future metadata.
    return {k: v for k, v in section.items()
            if (k in numbers and type(v) in (float, int)) or (k in codes and sleep._code(v))}


def night_data(report, zone):
    summary, details = report['summary'], report['details']
    if not (summary.get('totalSeconds') or summary.get('score') is not None
            or summary.get('interval') or details.get('timeline')):
        raise _fail(422, 'Nema dovoljno podataka o odabranoj noći.')

    def clock(stamp):
        return datetime.fromtimestamp(stamp/1000, tz=zone).strftime('%H:%M')

    data = {'summary': _fields(summary, _SUMMARY)}
    if window := summary.get('interval'):
        data['summary'].update(bedtime=clock(window['startAt']), wakeTime=clock(window['endAt']))
    for key, name in (('need', 'coachForThisNight'), ('nextNeed', 'coachForNextNight')):
        if need := details.get(key):
            data[name] = _fields(need, sleep._NEED, sleep._FEEDBACK)
    if details.get('naps'):
        data['naps'] = [dict(seconds=n['seconds'], **({'start': clock(n['startAt'])}
                        if n.get('startAt') is not None else {})) for n in details['naps']]
    if report.get('windowConflict'):
        data['windowConflict'] = True
    else:
        data['factors'] = _fields(details.get('factors', {}), codes=sleep._QUALITY)
        data['metrics'] = _fields(details.get('metrics', {}), sleep._METRICS, sleep._CODES)
        data['alignment'] = _fields(details.get('alignment', {}), sleep._ALIGNMENT, ('status',))
        if line := details.get('timeline'):
            # Relative seconds preserve the order of samples through a clock change,
            # without sending epoch timestamps or a calendar date.
            series = {}
            for key in sleep._SIGNALS:
                if rows := line.get(key):
                    series[key] = [[*((t-line['startAt'])/1000 for t in row[:-1]), row[-1]] for row in rows]
            if series:
                data['timelineSeconds'] = series
                data['timelineKey'] = ('Sekunde od početka noći, zatim vrijednost. Za levels i breathing '
                                       'početak, kraj i vrijednost. Faze 0 duboki, 1 lagani, 2 REM, 3 budnost.')
    return {key: value for key, value in data.items() if value}


class _DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _ask(core, content):
    body = {'model': core.OPENAI_LAB_MODEL, 'store': False, 'max_output_tokens': 2300,
            'instructions': _INSTRUCTIONS, 'input': content,
            'text': {'format': {'type': 'json_schema', 'name': 'sleep_explanation',
                                'strict': True, 'schema': Interpretation.model_json_schema()}}}
    request = Request('https://api.openai.com/v1/responses', method='POST',
                      headers={'Authorization': 'Bearer '+core.OPENAI_API_KEY, 'Content-Type': 'application/json'},
                      data=json.dumps(body, ensure_ascii=False).encode())
    try:
        with build_opener(_DirectOnly).open(request, timeout=60) as response:
            payload = json.loads(response.read(256_000))
        if payload.get('status') != 'completed':
            raise ValueError()
        chunks = [c for m in payload['output'] if m.get('type') == 'message'
                  for c in m['content']]
        if len(chunks) != 1 or chunks[0].get('type') != 'output_text':
            raise ValueError()
        return Interpretation.model_validate_json(chunks[0]['text']).model_dump()
    except HTTPError as exc:
        exc.close()
        if exc.code in (401, 403):
            raise _fail(503, 'Provjeri pristup OpenAI računu i odabranom modelu.') from None
        if exc.code == 429:
            raise _fail(429, 'Dosegnuto je ograničenje OpenAI računa. Provjeri kvotu ili pokušaj poslije.') from None
        raise _fail(502, 'OpenAI nije prihvatio zahtjev. Pokušaj poslije.') from None
    except (OSError, HTTPFailure):
        raise _fail(504, 'Odgovor nije stigao na vrijeme. Zahtjev se neće ponoviti automatski.') from None
    except (AttributeError, KeyError, TypeError, ValueError):
        raise _fail(502, 'Tumačenje nije potpuno. Pokušaj ponovno ako želiš novu analizu.') from None


def _encode(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


def _owner(scope):
    return sha256(_encode(['sleep-interpretation-v1', *scope]).encode()).hexdigest()


def _location(scope, day):
    # Only the verified archive+account and server-validated calendar date select the file.
    filename = date.fromisoformat(day).isoformat()+'.json'
    return retention._plain(retention.root() / 'sleep-interpretations-v1' / _owner(scope) / filename)


def attach_saved(core, scope, report):
    try:
        raw = retention._get(_location(scope, report['date']), 32_768)
        saved = SavedNight.model_validate_json(raw)
        if saved.owner != _owner(scope) or saved.date.isoformat() != report['date'] or saved.savedAt.tzinfo is None:
            raise ValueError()
        try:
            content = _encode(night_data(report, core.LOCAL_TZ))
            changed = saved.fingerprint != sha256(content.encode()).hexdigest()
        except HTTPException:
            changed = True  # A previously interpreted night no longer has comparable samples.
        report['savedInterpretation'] = saved.display(changed)
    except FileNotFoundError:
        pass
    except (OSError, ValueError, TypeError, KeyError, OverflowError):
        report['interpretationUnavailable'] = True


def _check_profile(core, scope):
    if mcp_rich_passive.verified_scope(core, core.garmin_mcp_source.client) != scope:
        raise _fail(409, 'Profil se promijenio. Ponovno otvori odabranu noć.')


def interpret(core, report, approval, *, scope):
    if not core.OPENAI_API_KEY:
        raise _fail(503, 'Za AI tumačenje potrebno je postaviti OpenAI ključ na poslužitelju.')
    data = night_data(report, core.LOCAL_TZ)
    content = _encode(data)
    model = core.OPENAI_LAB_MODEL
    revision = sha256(_encode([scope, report['date'], model, content]).encode()).hexdigest()
    result = dict(ok=True, date=report['date'], model=model)
    if approval is None:
        return dict(result, approval=revision, content=content)
    if approval != revision:
        raise _fail(409, 'Podaci su se promijenili. Pregledaj novi izvještaj pa ponovno potvrdi slanje.')
    if not _busy.acquire(blocking=False):
        raise _fail(409, 'Tumačenje sna je već u tijeku. Pričekaj završetak.')
    try:
        _check_profile(core, scope)
        answer = _ask(core, content)
        _check_profile(core, scope)
        try:
            saved = SavedNight(date=date.fromisoformat(report['date']), owner=_owner(scope),
                               fingerprint=sha256(content.encode()).hexdigest(), savedAt=datetime.now(timezone.utc),
                               model=model, fields=list(data), analysis=answer)
            destination = _location(scope, report['date'])
            destination.parent.mkdir(parents=True, exist_ok=True)
            daily_source_archive._replace(destination, saved.model_dump_json().encode())
        except (ValueError, TypeError, OSError):
            return dict(result, analysis=answer, saved=False)
        return dict(result, saved=True, **saved.display(False))
    finally:
        _busy.release()
