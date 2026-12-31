"""Longitudinal, date-balanced comparisons using local summaries only."""
from collections import defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
import json
from statistics import median
from typing import Literal

from fastapi import HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .health import finite
from .run_archive import LocalRuns
from . import run_patterns as patterns
from .run_evidence import _diaries
from .run_insights import scan
from .run_purpose import _ID, _PRIVATE
from .run_section_sources import OUTDOOR
from .run_structure import _intent, distance_hint, description_blocks
from .training import daily_loads, read_activities
from .training_nutrition import annotate_runs, preceding_load

DAY = timedelta(days=1)
LIMITS = dict(cadence=3, strideLength=.04, power=10, groundContactTime=8, head=3, ascent=3)
STEADY = ('easy','long','tempo','recovery')


def typical(values):
    samples = [v for v in values if v is not None]
    return median(samples) if samples else None


def fatigue(run, data, *, profile=False):
    """Match the live drift detector. Do not bridge a missing km or a change of task."""
    blocks = run['plan'].get('blocks') or data.get('blocks',[])
    rows = {r['km']:r for r in data.get('km',[])}
    if run['plan']['intent'] not in STEADY or not rows:
        return None
    track = []
    for km in range(2, min(100,int(run['distanceMeters']//1000))+1):
        block = next((b for b in blocks if b['startMeters']<=(km-1)*1000+5 and b['endMeters']>=km*1000-5),None)
        r = rows.get(km)
        if (blocks and (not block or block['kind'] in ('warmup','recovery','cooldown','progression'))
                or not r or any(r.get(k) is None for k in ('pace','moving','pulse','ascent'))
                or (r.get('stopped') or 0)>5):
            track.append(None)
            continue
        track.append(dict(r,block=block['startMeters'] if block else 0))
    result = scan(track)
    event = result['event']
    result.update(structured=bool(blocks),changes=[],finish=None)
    # A finish is comparable only if the final complete km belongs to the same uninterrupted task.
    group = []
    for r in track:
        if not r or group and group[-1]['block']!=r['block']:
            group = []
        if r:
            group.append(r)
    if len(group)>=4:
        result['finish'] = {k:median(r[k] for r in group[-2:])-median(r[k] for r in group[:2])
                            for k in ('pace','pulse','ascent')}
    if event and not profile:
        base=event['base']
        group=[r for r in track if r and base<=r['km']<=event['end']]
    if len(group)<4:
        return result
    result.update(base=group[0]['km'],end=group[-1]['km'])
    for k,threshold in {**LIMITS,'pace':10,'pulse':5}.items():
        values = [r.get(k) for r in group]
        if None in values:
            continue
        start = median(values[:2])
        first = None
        for i in range(2,len(values)-1):
            if None in values[i:i+2]:
                continue
            a,b = values[i]-start,values[i+1]-start
            if (a*b>0 and min(abs(a),abs(b))>=threshold
                    and (k not in ('pace','pulse') or a>0)):
                first = group[i]['km']
                break
        result['changes'].append(dict(key=k,first=first,threshold=threshold,
                                      delta=round(median(values[-2:])-start,3)))
    return result


class _RunSnapshot:
    """One local request reads each activity once. No cached data crosses requests."""
    def __init__(self, store):
        self.store = store
        self.records = {}

    def read(self, run, kind='metrics'):
        key = (run['date'], str(run['id']), kind)
        if key not in self.records:
            self.records[key] = self.store.read(run, kind)
        return self.records[key]


def detail(run, store):
    data = store.read(run)
    try:
        log = store.read(run,'fuel')
    except ValueError:
        log = None
    if (f:=fatigue(run,data)):
        f['changes']=[c for c in f['changes'] if c['key'] in LIMITS]
    return dict(ok=True,activityId=run['id'],day=run['date'],km=data.get('km',[]),
                temperature=data.get('temperature'),humidity=data.get('humidity'),
                duration=data.get('elapsed') or run['durationSeconds'],updated=data.get('updated'),
                work=data.get('work',[]),easy=data.get('easy',[]),fatigue=f,
                revision=log.get('revision',0) if log is not None else None,
                events=log.get('events',[]) if log else [])


def stats(records, metric):
    by_date = defaultdict(list)
    for r in records:
        v = metric(r)
        if v is not None:
            by_date[r['date']].append(v)
    return dict(value=typical(median(v) for v in by_date.values()),n=len(by_date))


def comparisons(now, before, periods=()):
    rows = []
    def add(key, metric, anchor=None):
        a,b = stats(now,metric),stats(before,metric)
        delta=a['value']-b['value'] if min(a['n'],b['n'])>=3 else None
        trend=[dict(first=day,**stats(group,metric)) for day,group in periods]
        rows.append(dict(key=key,anchor=anchor,now=a,before=b,delta=delta,trend=trend))
    for bpm in (120,130,140,150):
        add('pace', lambda r:r['pace'] if r['steady'] and abs(r['pulse']-bpm)<=3 else None,bpm)
    for pace in (270,300,315,330,360):
        add('pulse', lambda r:r['pulse'] if r['steady'] and abs(r['pace']-pace)<=6 else None,pace)
    add('efficiency',lambda r:60000/(r['pace']*r['pulse']) if r['steady'] else None)
    add('finish',lambda r:r['finish']['pulse'] if r['finish'] and abs(r['finish']['pace'])<=8
        and abs(r['finish']['ascent'])<=3 else None)
    add('onset',lambda r:r['start'] if r['intent']=='long' else None)
    # Different interval targets or rest lengths are not interchangeable.
    protocols = {r['protocol'] for r in now if r['protocol']}
    for key in ('active','rest'):
        if protocols:
            protocol=max(sorted(protocols),key=lambda p:sum(
                r['protocol']==p and r[key] is not None for r in now))
            add(key,lambda r:r[key] if r['protocol']==protocol else None)
        else:
            add(key,lambda r:None)
    return rows


def backtest(rows, first):
    """Rolling forecasts at fixed pulse and at fixed pace, using earlier dates only."""
    errors={'pace':[], 'pulse':[]}
    history=defaultdict(list)
    for r in rows:
        if not r['steady']:
            continue
        prior=history[r['intent']]
        if r['date']>=first:
            dates=[p for p in prior if p['date']<r['date'] and .8<=p['km']/r['km']<=1.2
                   and p['climb'] is not None and r['climb'] is not None and abs(p['climb']-r['climb'])<=3]
            for key,match,tol in [('pace','pulse',3),('pulse','pace',6)]:
                ref=stats(dates,lambda p:p[key] if abs(p[match]-r[match])<=tol else None)
                if ref['n']>=3:
                    errors[key].append(dict(date=r['date'],error=abs(ref['value']-r[key])))
        prior.append(r)
    return {k:stats(v,lambda r:r['error']) for k,v in errors.items()}


def summarize(run, data):
    intent=run['plan']['intent']
    pace=finite(run['paceSecondsPerKm'])
    pulse=finite(run['avgHeartRate'])
    km=(run['distanceMeters'] or 0)/1000
    f=fatigue(run,data,profile=True) or {}
    work=data.get('work',[]) if intent=='intervals' else []
    easy=data.get('easy',[])
    from .run_duel import sensor
    suspect=sensor(run,data)['status']=='check'
    steady=bool(not suspect and intent in ('easy','recovery') and run['type']=='running' and km>=2
                and pace and 120<=pace<=720 and pulse and 40<=pulse<=240)
    return dict(date=run['date'],id=str(run['id']),name=run['name'],type=run['type'],intent=intent,km=km,
                pace=pace,pulse=pulse,steady=steady,sensorCheck=suspect,stored=len(data.get('km',[])),
                duration=run.get('durationSeconds'),head=patterns.headwind(data,km,absolute=True),
                changes=patterns.interval_shifts(data) if work else f.get('changes',[]),
                climb=run['elevationGain']/km if km and run['elevationGain'] is not None else None,
                finish=f.get('finish') if intent=='long' else None,start=(f.get('event') or {}).get('start'),
                protocol=data.get('protocol') if work else None,repeats=len(work),
                active=typical(w['startHR']-w['endHR'] for w in work if w['number'] in easy
                               and None not in (w['startHR'],w['endHR'])),
                rest=typical(w['drop'] for w in work))

def preparation(db,day,runs,future=False,store=None):
    """Use only the current Runna revision. Omit unconfirmed history from the reference."""
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='overview_plan_history'").fetchone():
        return None
    plans=db.execute("""SELECT payload,revision FROM overview_plan_history p
        WHERE current=1 AND removed=0 AND day BETWEEN ? AND ? AND NOT EXISTS
        (SELECT 1 FROM overview_link_history l WHERE l.revision=p.revision AND l.current=1 AND l.action='confirm')
        ORDER BY day,json_extract(payload,'$.start'),plan_id""",(str(day+DAY if future else day),str(day+14*DAY)))
    for row in plans:
        plan=json.loads(row[0])
        intent=_intent(plan['title'])
        if intent=='undecided' or plan['date']==str(day) and any(r['date']==str(day) for r in runs):
            continue
        break
    else:
        return None
    when=date.fromisoformat(plan['date'])
    km=distance_hint(plan['title'],plan.get('distanceKm'))[0]
    blocks=description_blocks(plan.get('description'),km)
    faster=patterns.fast
    def similar(r):
        if r['plan'].get('status')=='inferred':
            return False
        if store:
            from .run_duel import sensor
            if sensor(r,store.read(r))['status']=='check':
                return False
        if intent not in ('long','tempo'):
            return True
        old=patterns.structure(r,store.read(r) if store else None)
        return faster(blocks)==faster(old)
    eligible=[r for r in runs if r['date']<str(when)
           and r['plan']['intent']==intent and km and r['distanceMeters']
           and .8<=r['distanceMeters']/(1000*km)<=1.2 and similar(r)]
    prior={date.fromisoformat(r['date']) for r in eligible}
    food=_diaries(db,min(prior,default=day),day+DAY)
    def intake(d):
        item=food.get(str(d),{})
        return dict(date=str(d),complete=bool(item.get('complete') and item.get('entries')),
                    estimated=item.get('estimated',False),carbs=item.get('carbs'),kcal=item.get('kcal'))
    def confirmed(d):
        v=intake(d)
        return v['complete'] and not v['estimated'] and None not in (v['carbs'],v['kcal'])
    def compare(days):
        # A diary can contribute to one independent window only.
        used={when-i*DAY for i in range(1,days+1)}
        dates=[]
        for d in sorted(prior,reverse=True):
            window={d-i*DAY for i in range(1,days+1)}
            if not used.intersection(window) and all(confirmed(t) for t in window):
                dates.append(d)
                used.update(window)
        result=dict(n=len(dates))
        for key in ('carbs','kcal'):
            result[key]=typical(sum(intake(d-i*DAY)[key] for i in range(1,days+1))
                                for d in dates) if len(dates)>=3 else None
        return result
    daily=daily_loads(db,when-3*DAY,min(when-DAY,day))
    loads=[]
    for i in range(1,4):
        values=[daily.get(str(when-j*DAY),{}).get('load') for j in range(1,i+1)]
        loads.append(dict(days=i,known=sum(v is not None for v in values),
                          load=sum(values) if None not in values else None))
    # Rolling windows end at the selected day's last known sync, never at a future start.
    history=read_activities(db,day-4*DAY,day)
    coverage=daily_loads(db,day-4*DAY,day,items=history)
    stamp=coverage[str(day)]['fetchedAt']
    try:
        local=ZoneInfo('Europe/Zagreb')
        synced=datetime.fromisoformat(stamp)
        at=min(synced.astimezone(local),datetime.combine(day,datetime.max.time(),local)) if synced.tzinfo else None
    except (ValueError,TypeError):
        at=None
    rolling=preceding_load(dict(id='cutoff',date=str(day),startedAt=at.isoformat()),history,
        {k:v['activityCoverage'] for k,v in coverage.items()}) if at and at.date()==day else []
    return dict(revision=patterns.revision_id(row[1]),sources=[str(r.get('id')) for r in eligible],fast=faster(blocks),asOf=at.strftime('%H:%M') if rolling else None,rolling=rolling,day=str(when),title=plan['title'],intent=intent,km=km,
                duration=plan.get('durationRangeSeconds'),loads=loads,similar=len(prior),
                food=[intake(when-DAY),intake(when-2*DAY)],reference=[compare(1),compare(2)])


class Event(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True,allow_inf_nan=False)
    minute:int=Field(ge=0,le=1440)
    kind:Literal['gel','drink','water','food']
    carbs:float=Field(ge=0,le=500)
    ml:int=Field(ge=0,le=5000)


class Selection(BaseModel):
    model_config=ConfigDict(extra='forbid')
    activityId:str=Field(pattern=_ID)
    day:date


class SegmentPair(Selection):
    otherId:str=Field(pattern=_ID)
    otherDay:date
    treadmill:bool=Field(default=False,strict=True)


class Fuel(Selection):
    revision:int=Field(ge=0,strict=True)
    events:list[Event]=Field(max_length=100)


class ForecastRequest(BaseModel):
    model_config=ConfigDict(extra='forbid')
    revision:str=Field(pattern='^[0-9a-f]{64}$')


def register_performance(router,core,sections):
    store=LocalRuns(getattr(core,'ARCHIVE_PATH',None))
    if sections:
        sections.local=store

    def check(response,day,request=None):
        response.headers.update(_PRIVATE)
        if day.year<4 or day>core.iso_today():
            raise HTTPException(422,'Odaberi protekli datum ili danas.')
        if request and (request.headers.get('sec-fetch-site','same-origin')!='same-origin'
                        or request.headers.get('content-type','').partition(';')[0].strip().lower()!='application/json'):
            raise HTTPException(403,'Otvori iz ove aplikacije.')

    def all_runs(db,start,day):
        rows=[r for r in read_activities(db,start,day) if r['isRun'] and not r['isSauna']]
        annotate_runs(db,rows,start,day)
        return rows

    def outdoor(db,start,day):
        return [r for r in all_runs(db,start,day) if r['type'] in OUTDOOR]

    def selected(response,day,key,request=None,explain=False):
        check(response,day,request)
        with core.archive_connection() as db:
            context=all_runs(db,day-180*DAY,day)
            rows=[r for r in context if r['type'] in OUTDOOR]
            run=next((r for r in rows if r['date']==str(day) and str(r['id'])==key),None)
            if explain and run and db is not None:
                from .run_diagnostics import report
                from .run_evidence import _diaries
                from .training import daily_loads
                inputs = (_diaries(db,day-181*DAY,day), daily_loads(db,day-181*DAY,day-DAY))
                snapshot = _RunSnapshot(store)
                from .run_context_window import evidence, screen
                trusted, skipped = screen(run, rows, snapshot)
                run['diagnostics']=report(db,run,trusted,snapshot,inputs=inputs)
                run['diagnostics']['excluded'].extend(skipped)
                facts=evidence(db,run,context,snapshot,run['diagnostics'],inputs[0])
                # This descriptive match must never train the baseline, diary pairs or yesterday's comparison.
                if facts['sensor']['status']!='check':
                    from .run_similarity import similar_session
                    peer=similar_session(run,trusted,snapshot,report=run['diagnostics'],core=core)
                    if peer:
                        run['diagnostics']['similarSession']=peer
                readiness={}
                run['explanation']=(None if facts['sensor']['status']=='check' else
                                    patterns.insight(db,run,trusted,snapshot,inputs=inputs,readiness=readiness))
                run['localDetail']=dict(detail(run,snapshot),readiness=readiness,facts=facts)
        if not run:
            raise HTTPException(404,'Trčanje nije pronađeno.')
        return run

    @router.get('/run-performance')
    def performance(response:Response,day:date,days:int=28,picker:bool=False):
        check(response,day)
        if days not in (28,56,90,180,365):
            raise HTTPException(422,'Nepoznato razdoblje.')
        first=day-(days-1)*DAY
        start=first-days*DAY
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            if picker:
                # The comparison picker needs no predictions, fuel calculations or raw track reads.
                choices=outdoor(db,first-180*DAY,day)
                return dict(ok=True,day=day,days=days,runs=[
                    dict(id=str(r['id']),date=r['date'],name=r.get('name'),intent=r['plan']['intent'],
                         km=(r.get('distanceMeters') or 0)/1000)
                    for r in reversed(choices) if r['date']>=str(first)])
            runs=outdoor(db,first-365*DAY,day)
            snapshot=_RunSnapshot(store)
            plan=preparation(db,day,[r for r in runs if r['date']>=str(day-364*DAY)],store=snapshot)
            diaries=_diaries(db,start,day)
            saved=patterns.evaluations(db,store.folder,day,plan,snapshot)
        ids=set(plan.pop('sources')) if plan else set()
        # A flagged recording remains available in the picker but never trains a trend.
        all_rows=[summarize(r,snapshot.read(r)) for r in runs]
        trusted=[r for r,s in zip(runs,all_rows) if not s['sensorCheck']]
        rows=[r for r in all_rows if not r['sensorCheck'] and (r['date']>=str(start) or r['id'] in ids)]
        if plan:
            eligible=[r for r in rows if r['id'] in ids]
            plan['expected']=patterns.expectation(eligible,{r['date'] for r in eligible},plan['day'])
            plan['current']=day==core.iso_today()
            plan['canSave']=day==core.iso_today() and saved is not None and plan['day']>str(day)
        rows=[r for r in rows if r['date']>=str(start)]
        now=[r for r in rows if r['date']>=str(first)]
        before=[r for r in rows if r['date']<str(first)]
        edges=[str(first+(days*i//4)*DAY) for i in range(5)]
        periods=[(a,[r for r in now if a<=r['date']<b]) for a,b in zip(edges,edges[1:])]
        return dict(ok=True,day=day,first=first,start=start,days=days,plan=plan,
                    validation=patterns.validation(trusted,str(first),snapshot),current=day==core.iso_today(),today=core.iso_today(),
                    comparisons=comparisons(now,before,periods),error=backtest(rows,str(first)),
                    samples=[{k:r[k] for k in ('date','km','duration','head','climb','pulse','pace','intent')}
                             for r in rows if r['steady']],
                    profiles=patterns.profiles(rows,snapshot,trusted,diaries),saved=saved,
                    runs=[{k:v for k,v in r.items() if k not in ('protocol','changes')} for r in reversed(all_rows) if r['date']>=str(first)])

    @router.post('/run-expectation')
    def freeze(body:ForecastRequest,response:Response,request:Request):
        today=core.iso_today()
        check(response,today,request)
        plan=performance(response,today,28)['plan']
        if not plan or body.revision!=plan['revision']:
            raise HTTPException(409,'Plan se promijenio. Osvježi prikaz.')
        try:
            patterns.save_prediction(store.folder,plan,today)
        except (OSError,ValueError,TypeError,AttributeError):
            raise HTTPException(422,'Nema dovoljno usporedivih datuma ili lokalni zapis nije dostupan.') from None
        return dict(ok=True)

    @router.get('/run-local')
    def local(response:Response,day:date,activityId:str=Query(pattern=_ID)):
        run=selected(response,day,activityId,explain=True)
        return dict(run.get('localDetail') or detail(run,store),explanation=run.get('explanation'),diagnostics=run.get('diagnostics'))

    @router.get('/run-outlook')
    def retrospective(response:Response,day:date,activityId:str=Query(pattern=_ID)):
        from .run_context_window import screen
        from .run_diagnostics import report
        from .run_week import week, weather_profile
        from .run_lag import lag
        from .run_expected import expected
        from .run_patterns import measure_work
        check(response,day)
        start=day-180*DAY
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            all_current=all_runs(db,start,day)
            runs=[r for r in all_current if r['type'] in OUTDOOR]
            target=next((r for r in runs if r['date']==str(day) and str(r['id'])==activityId),None)
            if not target:
                raise HTTPException(404,'Trčanje nije pronađeno.')
            store_now=_RunSnapshot(store)
            trusted,_=screen(target,runs,store_now)
            food=_diaries(db,start-5*DAY,day)
            loads=daily_loads(db,start-7*DAY,day-DAY)
            rows,_=report(db,target,trusted,store_now,inputs=(food,loads),observations_only=True)
            coverage=dict(db.execute("""SELECT activity_date,complete FROM analytics_activity_coverage
                WHERE activity_date BETWEEN ? AND ?""",(str(start-32*DAY),str(day))))
            activities=read_activities(db,start-32*DAY,day)
            context=all_runs(db,start-7*DAY,start-DAY)+all_current
            timeline=week(db,day,food,loads,all_current)
        anchor=dict(target,previousLoad=loads.get(str(day-DAY),{}).get('load'))
        if anchor['plan']['intent']=='intervals':
            anchor['workPace']=measure_work(store_now.read(target))[0]
        return dict(ok=True,day=str(day),activityId=activityId,
                    week=timeline,weatherProfile=weather_profile(rows),
                    lag=lag(anchor,rows,food,loads,context,coverage,activities=activities),
                    expected=expected(anchor,rows,runs,store_now,validation_loads=loads))

    @router.get('/run-questions')
    def questions_view(response:Response,day:date,activityId:str=Query(pattern=_ID),days:int=180):
        from .run_diagnostics import report
        from .run_context_window import screen
        from .run_questions import questions, extra_factors
        check(response,day)
        if days not in (90,180,365):
            raise HTTPException(422,'Odaberi 90, 180 ili 365 dana.')
        start=day-days*DAY
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            # Keep the purpose of the selected run aligned with run-local.
            rows=outdoor(db,day-180*DAY,day)
            anchor=next((r for r in rows if r['date']==str(day) and str(r['id'])==activityId),None)
            if not anchor:
                raise HTTPException(404,'Trčanje nije pronađeno.')
            if days>180:
                rows.extend(outdoor(db,start,day-181*DAY))
            rows=[r for r in rows if r['date']>=str(start)]
            snapshot=_RunSnapshot(store)
            trusted,_=screen(anchor,rows,snapshot)
            flagged={str(r['id']) for r in rows}-{str(r['id']) for r in trusted}
            inputs=(_diaries(db,start-3*DAY,day-DAY),daily_loads(db,start-DAY,day-DAY))
            observations,excluded=report(db,anchor,rows,snapshot,inputs=inputs,history_days=days,
                                         observations_only=True,flagged_ids=flagged)
            extra_factors(db,observations,all_runs(db,start-5*DAY,day),inputs[0],start,day)
        return questions(anchor,observations,*inputs,days,sensor_excluded=excluded)

    def comparison_runs(response, day, otherDay, activityId, otherId):
        check(response,day)
        check(response,otherDay)
        if activityId==otherId:
            raise HTTPException(422,'Odaberi dva različita treninga.')
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            def find(when,key):
                match=next((r for r in outdoor(db,when-180*DAY,when)
                            if r['date']==str(when) and str(r['id'])==key),None)
                if match is None:
                    raise HTTPException(404,'Trčanje nije pronađeno za odabrani datum.')
                return match
            return find(day,activityId),find(otherDay,otherId)

    @router.get('/run-duel')
    def compare(response:Response,day:date,otherDay:date,activityId:str=Query(pattern=_ID),otherId:str=Query(pattern=_ID)):
        from .run_duel import duel
        pair=comparison_runs(response,day,otherDay,activityId,otherId)
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            from .run_context_window import since_long
            snapshot=_RunSnapshot(store)
            from .mcp_rich_passive import verified_scope
            source = getattr(getattr(core, 'garmin_mcp_source', None), 'client', None)
            scope = verified_scope(core, source) if source is not None else None
            result = duel(db,*pair,snapshot,mcp_scope=scope)
            if scope is not None and verified_scope(core, source) != scope:
                # The supplemental raw-lap projection is only valid for the
                # same verified owner on both sides of the passive read.
                result = duel(db,*pair,snapshot)
            for side,run in zip(('first','second'),pair):
                end=date.fromisoformat(run['date'])
                start=end-5*DAY
                covered=dict(db.execute("""SELECT activity_date,complete FROM analytics_activity_coverage
                    WHERE activity_date BETWEEN ? AND ?""",(str(start),str(end))))
                long_run=since_long(run,all_runs(db,start,end),covered)
                yesterday=end-DAY
                load=daily_loads(db,yesterday,yesterday).get(str(yesterday),{}).get('load')
                result[side].update(temperature=finite(snapshot.read(run).get('temperature')),
                                    longHours=(long_run or {}).get('hours'),
                                    longAbsent=bool(long_run and long_run.get('bucket')==0),
                                    previousLoad=load if covered.get(str(yesterday)) else None)
            return result

    @router.get('/run-halves')
    def half_compare(response:Response,request:Request,day:date,otherDay:date,activityId:str=Query(pattern=_ID),
                     otherId:str=Query(pattern=_ID)):
        from .run_duel import half_splits
        if request.headers.get('sec-fetch-site','same-origin')!='same-origin':
            raise HTTPException(403,'Otvori usporedbu iz aplikacije.')
        pair=comparison_runs(response,day,otherDay,activityId,otherId)
        return dict(ok=True,day=str(day),otherDay=str(otherDay),activityId=activityId,otherId=otherId,
                    **half_splits(pair,sections,store))

    @router.get('/run-route-match')
    def route_match(response:Response,request:Request,day:date,otherDay:date,activityId:str=Query(pattern=_ID),
                    otherId:str=Query(pattern=_ID),wind:bool=True,retry:bool=False):
        from .run_route_match import match_route, supported
        from .run_progression import _projected_wind
        if request.headers.get('sec-fetch-site','same-origin')!='same-origin':
            raise HTTPException(403,'Otvori usporedbu iz aplikacije.')
        pair=comparison_runs(response,day,otherDay,activityId,otherId)
        result=dict(ok=True,day=str(day),otherDay=str(otherDay),activityId=activityId,otherId=otherId)
        # Only an explicit comparison reads the two traces. No database lock during I/O.
        if sections is not None and all(supported(run) for run in pair):
            for run in pair:
                run['id']=str(run['id'])
                source=sections.load(run)
                if source.get('limited'):
                    return dict(result,status='limited',segments=[],warnings=['Garmin trenutačno ograničava dohvat.'])
                if wind and source.get('legs'):
                    current=source.get('_progressionWind') or ()
                    if not current or None in current:
                        values=_projected_wind(source,retry=retry)
                        if values:
                            if len(current)==len(values):
                                values=tuple(x if x is not None else y for x,y in zip(values,current))
                            source['_progressionWind']=values
        return dict(result,**match_route(*pair,sections,_RunSnapshot(store)))

    @router.post('/run-archive/segments')
    def verify_segments(response:Response,request:Request,body:SegmentPair):
        # Only an explicit check may read the two watch records. Never download the history.
        from .run_review import watch
        from .run_similarity import similar_session
        from .run_duel import sensor
        check(response,body.day,request)
        span=84 if body.treadmill else 180
        if not body.day-span*DAY <= body.otherDay < body.day:
            raise HTTPException(422,'Odaberi ranije trčanje iz usporedbe.')
        with core.archive_connection() as db:
            rows=all_runs(db,body.otherDay,body.day)
        pair=[]
        for key,day in ((body.activityId,body.day),(body.otherId,body.otherDay)):
            row=next((r for r in rows if str(r['id'])==key and r['date']==str(day)),None)
            if not row or (row['type']!='treadmill_running' if body.treadmill else row['type'] not in OUTDOOR):
                raise HTTPException(404,'Trčanje nije pronađeno.')
            pair.append(row)
        first,second=pair
        peer = similar_session(first,[second],store)
        if (any(sensor(row,store.read(row))['status']=='check' for row in pair)
                or not peer or peer.get('differentStructure')):
            raise HTTPException(409,'Usporedba se promijenila. Osvježi analizu.')
        measured=[]
        for row in pair:
            if store.read(row).get('actualBlocks'):
                continue
            laps,status=watch(core,row,[])
            if status=='limited':
                raise HTTPException(429,'Garmin privremeno ograničava dohvat. Pokušaj kasnije.')
            if status!='ready':
                return dict(ok=True,status='missing' if status in ('none','missing') else 'unavailable')
            measured.append((row,laps))
        for row,laps in measured:
            # Save only measured boundaries and elapsed times, never raw samples or plan data.
            try:
                store.update(row,actualBlocks=store.measured(laps))
            except (ValueError,OSError):
                raise HTTPException(503,'Dionice nije moguće spremiti lokalno.') from None
        peer=similar_session(first,[second],store)
        return dict(ok=True,status='different' if not peer or peer.get('differentStructure')
                    else 'verified' if peer['basis']=='blocks' else 'missing')

    @router.post('/run-archive')
    def archive(response:Response,request:Request,body:Selection):
        run=selected(response,body.day,body.activityId,request)
        download(run)
        return detail(run,store)

    def download(run):
        from .run_evidence import run_evidence
        from .run_review import review
        if not sections or not run.get('distanceMeters'):
            raise HTTPException(422,'Nema potvrđene udaljenosti.')
        with core.archive_connection() as db:
            report=run_evidence(db,date.fromisoformat(run['date']),str(run['id']),90,core.iso_today())
        if not report:
            raise HTTPException(404,'Trčanje nije pronađeno.')
        source=sections.load(report['anchor'])
        if source.get('limited'):
            raise HTTPException(429,'Garmin privremeno ograničava dohvat. Pokušaj kasnije.')
        if source.get('legs'):
            if run['plan']['intent']=='intervals':
                result=review(core,sections,report)
                store.review(run,result)
                if result.get('sourceStatus')=='limited' or any(
                        (result.get('series') or {}).get(k)=='limited' for k in ('chartState','planState')):
                    raise HTTPException(429,'Garmin privremeno ograničava dohvat.')
            else:
                from .run_structure import enrich
                store.review(run,dict(plan=enrich(report['anchor'],sections).get('blocks')))

    from .run_queue import History, register_history
    history=History(core,store,outdoor,download)
    from .full_run_archive import FullRunArchive, register_full_run_archive
    full_archive=FullRunArchive(core,store,all_runs)
    history.full_archive=full_archive
    register_full_run_archive(router,full_archive,check)
    from . import run_local_weather
    history.wind_ready = lambda run, data: run_local_weather.ready(core, run, data)

    def wind_load(run):
        from .run_progression import _projected_wind
        if not history.wind_allowed():
            return
        if run_local_weather.for_run(core, run, store, retry=True, allowed=history.wind_allowed) is not None:
            return
        source=sections.load(run)
        if source.get('limited'):
            raise HTTPException(429,'Garmin privremeno ograničava dohvat.')
        if source.get('legs') and history.wind_allowed():
            weather={}
            values=_projected_wind(source,weather=weather)
            if history.wind_allowed():
                store.wind(run,source,values)
                store.weather(run,weather)

    history.wind_load=wind_load

    def predict():
        today=core.iso_today()
        # The next day can already be prepared while today's plan is still open.
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            runs=outdoor(db,today-364*DAY,today)
            plan=preparation(db,today,runs,future=True,store=store)
        if not plan or not plan.get('km'):
            return
        ids=set(plan.pop('sources'))
        eligible=[summarize(r,store.read(r)) for r in runs if str(r['id']) in ids]
        plan['expected']=patterns.expectation(eligible,{r['date'] for r in eligible},plan['day'])
        if plan['expected']['pace']['n']>=3:
            history.save_auto(plan,today)

    from .run_monitor import register_monitor, evaluate, evaluate_many
    history.monitor=register_monitor(router,core,lambda watch:evaluate(core,outdoor,_RunSnapshot(store),watch,all_runs),
                                     lambda group:evaluate_many(core,outdoor,_RunSnapshot(store),group,all_runs))
    history.predict=predict
    register_history(router,history,check)

    @router.post('/run-fuel')
    def fuel(response:Response,request:Request,body:Fuel):
        run=selected(response,body.day,body.activityId,request)
        duration=store.read(run).get('elapsed') or run.get('durationSeconds')
        for e in body.events:
            if (not duration or e.minute*60>duration or e.kind=='water' and e.carbs
                    or (e.kind in ('drink','water') and not e.ml)
                    or (e.kind in ('gel','food') and not e.carbs)):
                raise HTTPException(422,'Provjeri minutu, grame UH i količinu napitka.')
        try:
            store.replace_events(run,body.revision,[e.model_dump() for e in sorted(body.events,key=lambda e:e.minute)])
        except RuntimeError:
            raise HTTPException(409,'Unosi su promijenjeni. Osvježi prikaz prije spremanja.') from None
        except (ValueError,OSError):
            raise HTTPException(503,'Lokalni zapis nije moguće ažurirati.') from None
        return detail(run,store)
