"""Up to five opt-in questions per archive. No network access or changes to historical reports."""
import json
from datetime import date, datetime, timezone
from threading import Lock
from typing import Literal

from fastapi import HTTPException, Request, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from .run_comparison import quality
from .run_diagnostics import report
from .run_duel import sensor
from .run_evidence import _diaries
from .run_purpose import _ID
from .run_questions import DAY, _question, prepare, extra_factors
from .run_tracking import _PRIVATE, _save, _settings_path
from .training import daily_loads


class Watch(BaseModel):
    model_config = ConfigDict(extra='forbid')
    day: date
    activityId: str = Field(pattern=_ID)
    key: Literal['carbs','earlier','rest','load','sleep','temp','head','long','deficit']
    days: Literal[90,180,365]


class Change(BaseModel):
    action: Literal['legacy','add','remove','refresh'] = 'legacy'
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


class Legacy(Change):
    initial: int | None
    result: Result | None


def evaluate(core, outdoor, snapshot, watch, all_runs=None):
    return evaluate_many(core,outdoor,snapshot,[watch],all_runs)[0]


def evaluate_many(core, outdoor, snapshot, watches, all_runs=None):
    watch = watches[0]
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
        runs = outdoor(db,start-5*DAY,today)
        candidates = [r for r in runs if r['date']!=anchor['date'] and r['date']>=str(start)]
        flagged = {str(r['id']) for r in candidates if r['type']==anchor['type']
                   and r['plan']['intent']==anchor['plan']['intent']
                   and sensor(r,snapshot.read(r))['status']=='check'}
        inputs = (_diaries(db,start-3*DAY,today),daily_loads(db,start-DAY,today-DAY))
        history,_ = report(db,anchor,candidates,snapshot,inputs=inputs,history_days=watch.days,
                           observations_only=True,flagged_ids=flagged,monitor_through=today)
        if any(w.key in ('long','deficit') for w in watches):
            extra_factors(db,history,all_runs(db,start-5*DAY,today) if all_runs and any(w.key=='long' for w in watches) else runs,inputs[0],start,today)
    rows,_,_ = prepare(anchor,history,*inputs,watch.days,through=today)
    return [_result(w,rows,history,candidates,flagged,anchor,today) for w in watches]


def _result(watch, rows, history, candidates, flagged, anchor, today):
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


class Entry(BaseModel):
    watch: Watch
    initial: int | None
    result: Result
    previous: Result | None = None
    stale: bool = False


class State(BaseModel):
    model_config = ConfigDict(extra='forbid')
    revision: int = Field(ge=0, strict=True)
    items: list[Entry] = Field(max_length=5)


def _load(core):
    try:
        raw = json.loads(_settings_path(core,'monitor').read_bytes())
        if isinstance(raw,dict) and 'items' not in raw:
            legacy = Legacy.model_validate(raw)
            entries = [Entry(watch=legacy.watch,initial=legacy.initial,result=legacy.result)] if legacy.watch else []
            return State(revision=legacy.revision,items=entries)
        return State.model_validate(raw)
    except FileNotFoundError:
        return State(revision=0,items=[])
    except (OSError,ValueError,TypeError):
        raise HTTPException(503,'Automatska provjera nije dostupna.',headers=_PRIVATE) from None


def active_watches(core):
    if not getattr(core,'ROOT',None) or not getattr(core,'ARCHIVE_PATH',None):
        return []
    try:
        return [e.watch for e in _load(core).items]
    except HTTPException:
        return []


def register_monitor(router, core, calculate, batch=None):
    lock = Lock()
    stale = False

    def public(state):
        now = datetime.now(timezone.utc)
        items = []
        for e in state.items:
            age = (now-e.result.checked).total_seconds()
            items.append(dict(e.model_dump(),stale=stale or e.stale or not 0<=age<=1800))
        first = items[0] if items else dict(watch=None,result=None,initial=None,stale=False)
        return dict(ok=True,revision=state.revision,items=items,**first)

    @router.get('/run-monitor')
    def get_monitor(response:Response):
        response.headers.update(_PRIVATE)
        with lock:
            return public(_load(core))

    def update(change):
        nonlocal stale
        with lock:
            before = _load(core)
            if change and change.revision!=before.revision:
                raise HTTPException(409,'Postavka je promijenjena. Ponovno učitaj provjeru.',headers=_PRIVATE)
            if not change and not before.items:
                return
        items = before.items.copy()
        watch = change.watch if change else None
        action = change.action if change else 'refresh'
        existing = next((e for e in items if e.watch==watch),None)
        if action=='legacy':
            if len(items)>1:
                raise HTTPException(409,'Osvježi prikaz praćenja.',headers=_PRIVATE)
            items = [existing] if existing else []
        if action=='remove':
            if not existing:
                raise HTTPException(409,'Pitanje se više ne prati.',headers=_PRIVATE)
            items.remove(existing)
        if action=='add' and (not watch or existing or len(items)>=5):
            raise HTTPException(422,'Možeš pratiti do pet različitih pitanja.',headers=_PRIVATE)
        if action=='refresh' and watch and not existing:
            raise HTTPException(409,'Pitanje se više ne prati.',headers=_PRIVATE)
        todo = ([watch] if watch else [e.watch for e in items]) if action!='remove' else []
        # Never hold the settings lock during matching. Isolate failures by reference run.
        grouped = {}
        for w in todo:
            grouped.setdefault((w.day,w.activityId,w.days,None if batch else w.key),[]).append(w)
        for group in grouped.values():
            try:
                results = batch(group) if batch and len(group)>1 else [calculate(w) for w in group]
            except Exception:
                if change and watch and not existing:
                    raise HTTPException(422,'Provjeri vrstu trčanja i dostupnost lokalnih podataka.',headers=_PRIVATE) from None
                if len(items)==1 and not change:
                    with lock:
                        if _load(core)==before:
                            stale = True
                            failed = items[0].model_copy(update=dict(stale=True))
                            _save(_settings_path(core,'monitor'),State(revision=before.revision,items=[failed]))
                    raise
                items = [e.model_copy(update=dict(stale=True)) if e.watch in group else e for e in items]
                continue
            for w,result in zip(group,results,strict=True):
                prior = next((e for e in items if e.watch==w),None)
                if prior:
                    old = prior.result
                    different = (old.count,old.level,old.delta,old.recent)!=(result.count,result.level,result.delta,result.recent)
                    items[items.index(prior)] = Entry(watch=w,initial=prior.initial,result=result,
                                                      previous=old if different else prior.previous)
                else:
                    items.append(Entry(watch=w,initial=result.count,result=result))
        with lock:
            current = _load(core)
            if current!=before:
                if not change:
                    return
                if action=='remove' and current.revision==before.revision:
                    items = [e for e in current.items if e.watch!=watch]
                else:
                    raise HTTPException(409,'Ponovno učitaj provjeru.',headers=_PRIVATE)
            state = State(revision=before.revision+int(bool(change)),items=items)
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
