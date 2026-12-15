"""Local, reversible per-activity purpose and read-only planned block comparisons."""
from datetime import date, timedelta
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from threading import Lock
from typing import Literal

from fastapi import Header, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .run_structure import INTENTS, enrich

_LOCK = Lock()
_PRIVATE = {'Cache-Control': 'private, no-store'}
_ID = r'^[1-9][0-9]{0,19}$'


class PurposeChange(BaseModel):
    model_config = ConfigDict(extra='forbid')
    activityId: str = Field(pattern=_ID)
    day: date
    intent: Literal['easy','long','tempo','intervals','recovery'] | None
    previous: Literal['easy','long','tempo','intervals','recovery'] | None


def _path(db):
    value = db.execute('PRAGMA database_list').fetchone()[2]
    return Path(value+'-run-purpose.json') if value else None


def _read(path):
    if path is None:
        return {}
    if path.is_symlink():
        raise ValueError('settings')
    try:
        data = json.loads(path.read_bytes())
    except FileNotFoundError:
        return {}
    if (not isinstance(data, dict) or type(data.get('version')) is not int or data.get('version') != 1
            or not isinstance(data.get('choices'), dict)):
        raise ValueError('settings')
    for key, value in data['choices'].items():
        if not re.fullmatch(r'\d{4}-\d\d-\d\d/[1-9][0-9]{0,19}', key) or value not in INTENTS:
            raise ValueError('settings')
        date.fromisoformat(key[:10])
    return data['choices']


def choices(db):
    try:
        return _read(_path(db)), False
    except (OSError, ValueError):
        return {}, True


def _save(path, data):
    temporary = None
    try:
        with NamedTemporaryFile(dir=path.parent, prefix=path.name+'-', delete=False) as out:
            temporary = Path(out.name)
            out.write(json.dumps({'version':1, 'choices':data}, sort_keys=True).encode())
            out.flush()
            os.fsync(out.fileno())
        os.replace(temporary, path)
    except OSError:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
        raise


class PurposeBackup(BaseModel):
    model_config = ConfigDict(extra='forbid')
    choices: dict[str,Literal['easy','long','tempo','intervals','recovery']] = Field(max_length=10000)


def register_purpose(router, core, sections):
    @router.get('/run-purpose-backup')
    def export_choices(response: Response):
        response.headers.update(_PRIVATE)
        with core.archive_connection() as db:
            data,failed=choices(db)
        if failed:
            raise HTTPException(503,'Namjene nije moguće učitati.')
        return dict(ok=True,choices=data)

    @router.post('/run-purpose-backup')
    def merge_choices(body: PurposeBackup, request: Request, response: Response):
        from .training import read_activities
        response.headers.update(_PRIVATE)
        if request.headers.get('sec-fetch-site','same-origin')!='same-origin':
            raise HTTPException(403,'Obnovi iz ove aplikacije.')
        if request.headers.get('content-type','').partition(';')[0].strip().lower()!='application/json':
            raise HTTPException(415,'Zahtjev zahtijeva JSON.')
        try:
            days=[]
            for key in body.choices:
                if not re.fullmatch(r'\d{4}-\d\d-\d\d/[1-9][0-9]{0,19}',key):
                    raise ValueError()
                days.append(date.fromisoformat(key[:10]))
            if not days or min(days).year<2 or max(days)>core.iso_today():
                raise ValueError()
        except ValueError:
            raise HTTPException(422,'Neispravni datumi ili oznake trčanja.') from None
        with core.archive_connection() as db:
            path=_path(db)
            allowed={str(r['date'])+'/'+str(r['id']) for r in read_activities(db,min(days),max(days))
                     if r['isRun'] and not r['isSauna']}
        if not path or any(path.resolve().is_relative_to((Path(core.ROOT)/d).resolve()) for d in ('dist','public')):
            raise HTTPException(503,'Spremanje namjene nije dostupno.')
        with _LOCK:
            try:
                current=_read(path)
                new={k:v for k,v in body.choices.items() if k in allowed and k not in current}
                if new:
                    _save(path,{**current,**new})
            except (OSError,ValueError):
                raise HTTPException(503,'Nije moguće obnoviti namjene.') from None
        return dict(ok=True,added=len(new),skipped=len(body.choices)-len(new))


    @router.put('/run-purpose')
    def set_purpose(body: PurposeChange, request: Request, response: Response):
        response.headers.update(_PRIVATE)
        if request.headers.get('sec-fetch-site','same-origin') != 'same-origin':
            raise HTTPException(403, 'Postavku promijeni iz ove aplikacije.')
        if request.headers.get('content-type','').partition(';')[0].strip().lower() != 'application/json':
            raise HTTPException(415, 'Zahtjev zahtijeva JSON.')
        if body.day > core.iso_today() or body.day.year < 2:
            raise HTTPException(422,'Odaberi datum obavljenog trčanja.')
        from .training import read_activities
        with core.archive_connection() as db:
            if not any(str(r['id']) == body.activityId and r['isRun'] and not r['isSauna']
                       for r in read_activities(db,body.day,body.day)):
                raise HTTPException(404,'Trčanje nije pronađeno za odabrani datum.')
            path = _path(db)
        if path is None or any(path.resolve().is_relative_to((Path(core.ROOT)/d).resolve())
                               for d in ('dist','public')):
            raise HTTPException(503,'Spremanje namjene nije dostupno.')
        key = str(body.day)+'/'+body.activityId
        with _LOCK:
            try:
                saved = _read(path)
                current = saved.get(key)
                if current != body.intent:
                    if current != body.previous:
                        raise HTTPException(409,'Namjena je u međuvremenu izmijenjena. Osvježi prikaz.')
                    if body.intent is None:
                        saved.pop(key,None)
                    else:
                        saved[key] = body.intent
                    _save(path,saved)
            except (OSError,ValueError):
                raise HTTPException(503,'Namjenu nije moguće spremiti. Provjeri lokalne postavke.') from None
        return dict(ok=True, activityId=body.activityId, day=str(body.day), intent=body.intent)

    def verify(day):
        if day > core.iso_today() or day.year < 2:
            raise HTTPException(422, 'Odaberi datum obavljenog trčanja.')
        if sections is None:
            raise HTTPException(503, 'Izvor dionica nije dostupan.')

    @router.get('/run-purpose')
    def history(response: Response, day: date):
        from .training import read_activities
        from .training_nutrition import annotate_runs
        verify(day)
        first,last=day-timedelta(days=90),day-timedelta(days=1)
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            runs=[r for r in read_activities(db,first,last) if r['isRun'] and not r['isSauna']]
            annotate_runs(db,runs,first,last)
        response.headers.update(_PRIVATE)
        return dict(ok=True,day=str(day),runs=[dict(id=str(r['id']),day=r['date'],name=r.get('name'),
                    distance=r.get('distanceMeters'),intent=r['plan']['intent'],manual=r['plan']['manual'],
                    title=r['plan'].get('title'),status=r['plan']['status'],suggestion=r['plan'].get('suggestion'),
                    evidence=r['plan'].get('evidence'),unavailable=r['plan'].get('settingsUnavailable',False))
                    for r in sorted(runs,key=lambda r:r['date'],reverse=True)])

    @router.get('/run-review')
    def review_selected(response: Response, day: date, activity_id: str = Query(alias='activityId',pattern=_ID),
                        history: int | None = Query(None,ge=0,le=100), retry: bool=False, baseline: str | None=Query(None,pattern=_ID),
                        work_number: int | None=Query(None,alias='workNumber',ge=1,le=150),
                        source: Literal['plan','pulse','terrain'] | None=None,
                        previous: str | None=Header(None,alias='X-Prior-Snapshot',pattern=r'^[a-f0-9]{32}$'),
                        snapshot: str | None=Header(None,alias='X-Run-Snapshot',pattern=r'^[a-f0-9]{32}$')):
        from .run_evidence import run_evidence
        from .run_review import review
        from .run_section_sources import OUTDOOR
        verify(day)
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            report=run_evidence(db,day,activity_id,90,core.iso_today())
        if not report or report['anchor']['type'] not in OUTDOOR:
            raise HTTPException(404,'Trčanje na otvorenom nije pronađeno.')
        response.headers.update(_PRIVATE)
        if work_number is not None:
            from .run_repeats import cached_series
            from .run_insights import peer_report
            if (not snapshot or previous or source or retry or baseline or history is None
                    or report['anchor']['intent']!='intervals'):
                raise HTTPException(422,'Odaberi potvrđenu seriju i ponavljanje.')
            current=cached_series(sections,report['anchor'],snapshot)
            if current is None:
                raise HTTPException(409,'Usporedba je istekla. Ponovno otvori trening.',headers=_PRIVATE)
            return dict(ok=True,activityId=activity_id,day=day,
                        peers=peer_report(core,sections,report,current,work_number,history))
        if previous:
            from .run_repeats import cached_series
            from .run_review import prior_source
            if not snapshot or not baseline or retry or history is not None or source not in ('plan','pulse'):
                raise HTTPException(422,'Odaberi raniji trening i jedan izvor.')
            current=cached_series(sections,report['anchor'],snapshot)
            result=prior_source(sections,report,current,baseline,previous,source) if current else None
            if not result:
                raise HTTPException(409,'Usporedba je istekla. Ponovno otvori trening.',headers=_PRIVATE)
            return dict(ok=True,activityId=activity_id,day=day,baseline=baseline,source=source,**result)
        if snapshot and history is not None and not source:
            from .run_repeats import cached_series
            from .run_review import past
            current = cached_series(sections,report['anchor'],snapshot)
            if current is None:
                raise HTTPException(409,'Prikaz je istekao. Ponovno otvori trening.',headers=_PRIVATE)
            rows = past(core,sections,report,current,history,baseline,retry)
            return dict(ok=True,activityId=activity_id,day=day,series=dict(protocol=current['protocol']),history=rows)
        if source is not None or snapshot is not None:
            from .run_repeats import repeat_source
            if not snapshot or not source or history is not None or retry or baseline:
                raise HTTPException(422,'Odaberi jedan izvor za trenutačni prikaz.')
            part = repeat_source(sections,report['anchor'],snapshot,source)
            if part is None:
                raise HTTPException(409,'Prikaz je istekao. Ponovno otvori trening.',headers=_PRIVATE)
            if getattr(sections,'local',None):
                sections.local.review(report['anchor'],part)
            return dict(ok=True,activityId=activity_id,day=day,source=source,previous=snapshot,**part)
        result = review(core,sections,report,history=history,retry=retry,baseline=baseline)
        if history is None and getattr(sections,'local',None):
            sections.local.review(report['anchor'],result)
            if hasattr(sections.local,'read'):
                result['metricsUpdated']=sections.local.read(report['anchor']).get('updated')
        return result

    @router.get('/run-structure')
    def structure(response: Response, day: date, activity_id: str = Query(alias='activityId',pattern=_ID)):
        from .training import read_activities
        from .training_nutrition import annotate_runs

        verify(day)
        response.headers.update(_PRIVATE)
        with core.archive_connection() as db:
            runs = [r for r in read_activities(db,day,day) if r['isRun'] and not r['isSauna']]
            annotate_runs(db,runs,day,day)
            row = next((r for r in runs if str(r['id'])==activity_id),None)
        if not row:
            raise HTTPException(404,'Trčanje nije pronađeno za odabrani datum.')
        run = enrich(dict(row,blocks=row['plan']['blocks']),sections)
        return dict(ok=True,day=str(day),activityId=activity_id,
                    source='runna' if row['plan']['blocks'] else run.get('blockSource'),
                    blocks=run.get('blocks',[]), reason=run.get('blockReason'))

    @router.get('/run-progression')
    def compare(response: Response, day: date, activity_id: str = Query(alias='activityId',pattern=_ID),
                days: int = 90, step: Literal['1000','2000','5000','plan']='5000',
                batch: int = Query(0,ge=0,le=100), unknown: bool=False, wind: bool=False,
                same_route: bool=Query(False,alias='sameRoute'), profile: bool=False,
                match_roles: bool=Query(True,alias='matchRoles'), preview: bool=False, quick: bool=False):
        from .run_evidence import run_evidence
        from .run_progression import progression
        verify(day)
        if days not in (28,90):
            raise HTTPException(422,'Odaberi 28 ili 90 dana.')
        response.headers.update(_PRIVATE)
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            report = run_evidence(db,day,activity_id,days,core.iso_today())
        if not report:
            raise HTTPException(404,'Trčanje nije pronađeno za odabrani datum.')
        try:
            return progression(sections,report,step=step if step=='plan' else int(step),batch=batch,
                               unknown=unknown,wind=wind,same_route=same_route,profile=profile,match_roles=match_roles,preview=preview,quick=quick)
        except ValueError as exc:
            raise HTTPException(422, 'Provjeri odabrane dionice i dostupnost plana.') from exc
