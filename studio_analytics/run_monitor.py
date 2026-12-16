"""One opt-in question per archive. No network access or changes to historical reports."""
from datetime import date, datetime, timezone
from threading import Lock
from typing import Literal

from fastapi import HTTPException, Request, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError

from .run_comparison import quality
from .run_diagnostics import report
from .run_duel import sensor
from .run_evidence import _diaries
from .run_purpose import _ID
from .run_questions import DAY, _question, prepare
from .run_tracking import _PRIVATE, _save, _settings_path
from .training import daily_loads


class Watch(BaseModel):
    model_config = ConfigDict(extra='forbid')
    day: date
    activityId: str = Field(pattern=_ID)
    key: Literal['carbs','earlier','rest','load','sleep','temp','head']
    days: Literal[90,180,365]


class Change(BaseModel):
    model_config = ConfigDict(extra='forbid')
    revision: int = Field(ge=0, strict=True)
    watch: Watch | None


class Result(BaseModel):
    through: date
    checked: AwareDatetime
    count: int | None
    level: Literal['insufficient','mixed','possible','stable','limited']
    delta: float | None
    recent: list[tuple[date, str, date | None]]


class State(Change):
    initial: int | None
    result: Result | None


def evaluate(core, outdoor, snapshot, watch):
    today = core.iso_today()
    if watch.day.year < 4 or watch.day > today:
        raise HTTPException(422,'Odaberi prošli datum ili danas.',headers=_PRIVATE)
    start = today-(watch.days-1)*DAY
    with core.archive_connection() as db:
        if not db.in_transaction:
            db.execute('BEGIN')
        anchor = next((r for r in outdoor(db,watch.day-180*DAY,watch.day)
                       if r['date']==str(watch.day) and str(r['id'])==watch.activityId),None)
        if not anchor or anchor['plan']['intent']=='undecided':
            raise HTTPException(422,'Odaberi trčanje s poznatom vrstom treninga.',headers=_PRIVATE)
        candidates = [r for r in outdoor(db,start,today) if r['date']!=anchor['date']]
        flagged = {str(r['id']) for r in candidates if r['type']==anchor['type']
                   and r['plan']['intent']==anchor['plan']['intent']
                   and sensor(r,snapshot.read(r))['status']=='check'}
        inputs = (_diaries(db,start-3*DAY,today),daily_loads(db,start-DAY,today-DAY))
        history,_ = report(db,anchor,candidates,snapshot,inputs=inputs,history_days=watch.days,
                           observations_only=True,flagged_ids=flagged,monitor_through=today)
    rows,_,_ = prepare(anchor,history,*inputs,watch.days,through=today)
    answer = _question(watch.key,rows)
    matched = {}
    for pair in answer['pairs']:
        a,b = pair['low']['day'],pair['high']['day']
        matched[a],matched[b] = b,a
    by_date = {r['day']:r for r in rows}
    incomplete = {r['day'] for r in history if quality(r)!='ok'}
    recent = []
    for day in sorted({r['date'] for r in candidates if r['date']>anchor['date']},reverse=True)[:7]:
        row = by_date.get(day)
        if day in matched:
            reason = 'paired'
        elif row is None:
            checked = any(str(r['id']) in flagged for r in candidates if r['date']==day)
            reason = 'missing' if day in incomplete else 'sensor' if checked else 'task'
        elif row[watch.key] is None:
            reason = 'factor'
        elif watch.key not in ('rest','load') and row['load'] is None:
            reason = 'load'
        else:
            reason = 'limited' if answer['limited'] else 'unpaired'
        recent.append((day,reason,matched.get(day)))
    return Result(through=today,checked=datetime.now(timezone.utc),count=None if answer['limited'] else len(answer['pairs']),
                  level='limited' if answer['limited'] else answer['level'],
                  delta=None if answer['limited'] else answer['delta'],recent=recent)


def register_monitor(router, core, calculate):
    lock = Lock()
    stale = False

    def load():
        try:
            return State.model_validate_json(_settings_path(core,'monitor').read_bytes())
        except FileNotFoundError:
            return State(revision=0,watch=None,initial=None,result=None)
        except (OSError,ValidationError):
            raise HTTPException(503,'Automatska provjera nije dostupna.',headers=_PRIVATE) from None

    def public(state):
        old = state.result and (datetime.now(timezone.utc)-state.result.checked).total_seconds()>1800
        return dict(ok=True,stale=bool(state.watch and (stale or old)),**state.model_dump())

    @router.get('/run-monitor')
    def get_monitor(response:Response):
        response.headers.update(_PRIVATE)
        with lock:
            return public(load())

    def update(change):
        nonlocal stale
        with lock:
            before = load()
            if change and change.revision!=before.revision:
                raise HTTPException(409,'Postavka je promijenjena. Ponovno učitaj provjeru.',headers=_PRIVATE)
            if not change and not before.watch:
                return
        watch = change.watch if change else before.watch
        # Release the lock while matching runs. A stop or replacement must always win.
        try:
            result = calculate(watch) if watch else None
        except Exception:
            with lock:
                if watch==before.watch and load()==before:
                    stale = True
            if not change:
                raise
            raise HTTPException(422,'Provjeri vrstu trčanja i dostupnost lokalnih podataka.',headers=_PRIVATE) from None
        with lock:
            if load()!=before:
                if not change:
                    return
                raise HTTPException(409,'Ponovno učitaj provjeru.',headers=_PRIVATE)
            initial = before.initial if before.watch==watch else result.count if result else None
            state = State(revision=before.revision+int(bool(change)),watch=watch,initial=initial,result=result)
            _save(_settings_path(core,'monitor'),state)
            stale = False
            return public(state)

    @router.put('/run-monitor')
    def put_monitor(body:Change,request:Request,response:Response):
        response.headers.update(_PRIVATE)
        if (request.headers.get('sec-fetch-site','same-origin')!='same-origin' or
                request.headers.get('content-type','').partition(';')[0].strip().lower()!='application/json'):
            raise HTTPException(403,'Otvori iz ove aplikacije.',headers=_PRIVATE)
        return update(body)

    return lambda: update(None)
