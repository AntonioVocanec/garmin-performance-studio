import asyncio
from typing import Literal
from datetime import date, datetime, timedelta
from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field
from .health import METRICS, read_history, fetch_chunk


class TrainingDecisionRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    day: date
    intent: str = Field(default='undecided', max_length=16)
    feeling: str = Field(default='unknown', max_length=16)
    reportedAt: datetime | None = None
    runnaOnly: bool = False
    workoutReview: bool = False
    anchor: str | None = Field(default=None, max_length=64)
    treadmill: bool = False


class TrainingSelectionUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    intent: str | None = None
    feeling: str | None = None
    reportedAt: datetime | None = None
    importMissing: bool = False


class ActivityReviewInput(BaseModel):
    rpe: int | None = Field(default=None, ge=0, le=10)
    feel: Literal[0,25,50,75,100] | None = None


class HealthFetch(BaseModel):
    model_config = ConfigDict(extra='forbid')
    start: date
    end: date
    metrics: list[str] = Field(min_length=1,max_length=len(METRICS))


class RunComparison(BaseModel):
    model_config=ConfigDict(extra='forbid')
    activityIds:list[str]=Field(min_length=2,max_length=5)
    sameRouteConfirmed:bool=False


def create_router(core,detail_loader=None,detail_paths=None,*,local_comparison_detail=None):
    router=APIRouter(prefix='/api/analytics',tags=['analytics'])
    from .run_section_sources import SectionReader, connect_chart
    from .run_tracking import register_tracking
    from .overview_week import register_week
    register_week(router, core)
    from .summary_goals import register_summary_goals
    from .native_performance_history import register_native_performance_history
    register_summary_goals(router, core)
    from .vo2_profile import register_vo2_profile
    register_vo2_profile(router, core)
    from .user_profile import register_user_profile
    register_user_profile(router, core)
    register_native_performance_history(router, core)
    sections = SectionReader(core.safe_call, detail_paths,
                             lambda key, params: connect_chart(core, key, params)) if detail_paths else None
    from .run_performance import register_performance
    register_performance(router, core, sections)
    register_tracking(router, core, sections)
    from .run_purpose import register_purpose
    register_purpose(router, core, sections)

    def check(end):
        if end>core.iso_today(): raise HTTPException(422,'Razdoblje ne može završiti u budućnosti.')

    @router.get('/overview-archive')
    def overview_archive(response: Response):
        from .overview_archive import maintain
        response.headers['Cache-Control'] = 'private, no-store'
        return maintain(core)

    @router.post('/overview-archive')
    def repair_overview_archive(response: Response):
        from .overview_archive import maintain
        response.headers['Cache-Control'] = 'private, no-store'
        return maintain(core, repair=True)

    @router.get('/health')
    def health(start:date,end:date,metrics:str='hrv,restingHeartRate,sleepSeconds'):
        check(end)
        try: return read_history(core,start,end,metrics.split(','))
        except ValueError as exc: raise HTTPException(422,str(exc)) from exc

    @router.post('/health/fetch')
    def fetch(body:HealthFetch):
        check(body.end)
        try: return fetch_chunk(core,body.start,body.end,body.metrics)
        except ValueError as exc: raise HTTPException(422,str(exc)) from exc

    @router.get('/nutrition-training')
    def nutrition_training(start:date,end:date):
        check(end)
        if end<start or (end-start).days>=90:raise HTTPException(422,'Odaberi do 90 dana.')
        from .training import nutrition_context
        return nutrition_context(core,start,end)

    def selection(db, day):
        row = db.execute('SELECT intent, feeling, reported_at FROM training_selections WHERE day=?',
                         (day.isoformat(),)).fetchone()
        intent, feeling, stamp = row or (None, None, None)
        return dict(ok=True, intent=intent or 'undecided', feeling=feeling or 'unknown', reportedAt=stamp)

    @router.get('/training-selection/{day}')
    def get_training_selection(day: date):
        with core.archive_connection() as db:
            return selection(db, day)

    # All listeners live on the single dashboard server's event loop.
    selection_listeners: dict[date, set[asyncio.Event]] = {}

    @router.get('/training-selection/{day}/events')
    async def training_selection_events(day: date):
        async def events():
            changed = asyncio.Event()
            listeners = selection_listeners.setdefault(day, set())
            listeners.add(changed)
            try:
                # A fresh read on every connection also covers changes missed offline.
                yield 'data: sync\n\n'
                while True:
                    try:
                        await asyncio.wait_for(changed.wait(), timeout=20)
                    except TimeoutError:
                        yield ': keepalive\n\n'
                        continue
                    changed.clear()
                    yield 'data: sync\n\n'
            finally:
                listeners.discard(changed)
                if not listeners:
                    selection_listeners.pop(day, None)

        return StreamingResponse(events(), media_type='text/event-stream',
                                 headers={'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no'})

    def persist_training_selection(day: date, body: TrainingSelectionUpdate):
        from .training_decision import INTENTS, FEELINGS
        if ((body.intent is None and body.feeling is None)
                or (body.intent is not None and body.intent not in INTENTS)
                or (body.feeling is not None and body.feeling not in FEELINGS)):
            raise HTTPException(422, 'Provjeri namjeru treninga i osjećaj.')
        has_feeling = body.feeling not in (None, 'unknown')
        if has_feeling != (body.reportedAt is not None) or (body.reportedAt and not body.reportedAt.tzinfo):
            raise HTTPException(422, 'Provjeri vrijeme potvrde osjećaja.')
        with core.archive_connection() as db:
            db.execute('BEGIN IMMEDIATE')
            key = day.isoformat()
            db.execute('INSERT INTO training_selections(day) VALUES (?) ON CONFLICT(day) DO NOTHING', (key,))
            if body.intent is not None:
                db.execute('UPDATE training_selections SET intent=? WHERE day=? AND (?=0 OR intent IS NULL)',
                           (body.intent, key, body.importMissing))
            if body.feeling is not None:
                stamp = body.reportedAt.isoformat() if body.reportedAt else None
                db.execute('UPDATE training_selections SET feeling=?, reported_at=? WHERE day=? AND (?=0 OR feeling IS NULL)',
                           (body.feeling, stamp, key, body.importMissing))
            return selection(db, day)

    @router.post('/training-selection/{day}')
    async def save_training_selection(day: date, body: TrainingSelectionUpdate):
        saved = await run_in_threadpool(persist_training_selection, day, body)
        for listener in selection_listeners.get(day, ()):
            listener.set()
        return saved

    @router.get('/activity-review/{key}')
    def activity_review(key:str,day:date):
        from .activity_review import review
        return review(core,key,day)

    @router.post('/activity-review/{key}')
    def save_activity_review(key:str,day:date,body:ActivityReviewInput):
        from .activity_review import review
        return review(core,key,day,body)

    @router.post('/training-decision')
    def training_decision(body:TrainingDecisionRequest):
        from .training_decision import decision, INTENTS, FEELINGS
        if body.day.year < 2 or body.intent not in INTENTS or body.feeling not in FEELINGS:
            raise HTTPException(422,'Provjeri datum, namjeru i subjektivni osjećaj.')
        with core.archive_connection() as db:
            if not db.in_transaction: db.execute('BEGIN')
            return decision(db,body.day,core.iso_today(),body.intent,body.feeling,body.anchor,body.treadmill,reported_at=body.reportedAt,workout_review=body.workoutReview or body.runnaOnly,runna_only=body.runnaOnly)

    @router.get('/recovery-context')
    def recovery_context(end:date,days:int=14):
        check(end)
        if days not in (14,28) or end.year < 2:
            raise HTTPException(422,'Odaberi 14 ili 28 dana i valjani završni datum.')
        from .recovery_context import recovery_history
        with core.archive_connection() as db:
            if not db.in_transaction: db.execute('BEGIN')
            return recovery_history(db,end,days,core.iso_today())

    @router.get('/training-nutrition')
    def training_nutrition(day:date,treadmill:bool=False,window:str|None=None,confirmed:bool=False):
        if window not in (None, 'auto', '7', '28', '56', '84'):
            raise HTTPException(422,'Odaberi automatsko razdoblje ili 7, 28, 56 ili 84 dana.')
        check(day)
        if day.year<2: raise HTTPException(422,'Odaberi valjani datum.')
        from .training_nutrition import training_nutrition_day
        store = None
        if treadmill and window is not None:
            from .run_archive import LocalRuns
            store = LocalRuns(getattr(core, 'ARCHIVE_PATH', None))
        with core.archive_connection() as db:
            if not db.in_transaction: db.execute('BEGIN')
            return training_nutrition_day(db,day,core.iso_today(),treadmill,window,confirmed,store=store,core=core)

    @router.get('/run-evidence')
    def run_evidence_history(response: Response, day: date,
                             activity_id: str = Query(alias='activityId', pattern=r'^[0-9]{1,20}$'),
                             days: int = 28, treadmill: bool = False):
        check(day)
        if days not in (28, 90) or day.year < 2:
            raise HTTPException(422, 'Odaberi 28 ili 90 dana i valjani datum trčanja.')
        from .run_evidence import run_evidence
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            report = run_evidence(db, day, activity_id, days, core.iso_today(), treadmill)
        if report is None:
            raise HTTPException(404, 'Odabrano trčanje nije pronađeno za taj datum.')
        response.headers['Cache-Control'] = 'private, no-store'
        return report

    @router.get('/run-sections')
    def run_sections(response: Response, day: date,
                     activity_id: str = Query(alias='activityId', pattern=r'^[1-9][0-9]{0,19}$'),
                     days: int = 28, offset: int = Query(0, alias='offsetMeters', ge=0, le=500000),
                     length: int | None = Query(None, alias='lengthMeters', ge=1000, le=500000),
                     batch: int = Query(0, ge=0, le=100), unknown: bool = False, sectionWeather: bool = False):
        check(day)
        if days not in (28, 90) or day.year < 2:
            raise HTTPException(422, 'Odaberi 28 ili 90 dana i valjani datum trčanja.')
        if not sections:
            raise HTTPException(503, 'Izvor dionica nije dostupan.')
        from .run_evidence import run_evidence
        # Release the SQLite read snapshot before any Garmin requests.
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            report = run_evidence(db, day, activity_id, days, core.iso_today())
        if report is None:
            raise HTTPException(404, 'Odabrano trčanje nije pronađeno za taj datum.')
        response.headers['Cache-Control'] = 'private, no-store'
        try:
            return sections.compare(report, offset, length, batch, unknown, **({"weather":True} if sectionWeather else {}))
        except ValueError as exc:
            raise HTTPException(422, 'Provjeri duljinu i početak odabrane dionice.') from exc

    @router.get('/nutrition-patterns')
    def nutrition_pattern_history(end:date,days:int=28,subtype:str|None=Query(default=None,max_length=64),treadmill:bool=False,context:bool=False):
        check(end)
        if days not in (28,90) or end.year<2: raise HTTPException(422,'Odaberi 28 ili 90 dana.')
        from .nutrition_patterns import nutrition_patterns
        with core.archive_connection() as db:
            if not db.in_transaction: db.execute('BEGIN')
            return nutrition_patterns(db,end,days,core.iso_today(),subtype,treadmill,context)

    @router.get('/nutrition-recovery')
    def nutrition_recovery_history(start: date, end: date):
        check(end)
        if start < date.min.replace(year=2) or end < start or (end - start).days >= 366:
            raise HTTPException(422, 'Odaberi do 366 dana.')
        from .nutrition_recovery import nutrition_recovery
        return nutrition_recovery(core, start, end)

    @router.get('/run-records')
    def run_records(response: Response, end: date, type_id: int = Query(alias='typeId', ge=1, le=7)):
        from .run_records import record_history
        response.headers['Cache-Control'] = 'private, no-store'
        check(end)
        return record_history(core, end, type_id)

    @router.get('/running-history/{activity_id}')
    def running_history(activity_id:str,treadmill:bool=False):
        from .running import archived_history
        with core.archive_connection() as db:
            if not db.in_transaction:db.execute('BEGIN')
            result=archived_history(db,activity_id,treadmill)
        if result is None:raise HTTPException(404,'Trčanje nije pronađeno.')
        return {'ok':True,**result}

    @router.get('/activities')
    def activities(start:date,end:date,q:str=Query(default='',max_length=100),reference:str|None=None,offset:int=Query(default=0,ge=0),limit:int=Query(default=50,ge=1,le=100),windowDays:int=7,treadmill:bool=False):
        check(end)
        if end<start or (end-start).days>=365:raise HTTPException(422,'Odaberi do 365 dana.')
        from .training import read_activities
        if windowDays not in (7,28):raise HTTPException(422,'Odaberi 7 ili 28 dana.')
        from .running import comparison_activity, explain, suggestions
        with core.archive_connection() as db:
            items = [comparison_activity(i) for i in read_activities(db,start,end) if i.get('isRun') and not i.get('isSauna')]
            ref = next((i for i in items if str(i['id']) == reference), None)
            if reference and ref is None:
                saved = db.execute('SELECT activity_date FROM activities WHERE activity_id=? AND activity_date<=?', (reference,str(end))).fetchone()
                if saved:
                    ref = next((r for r in read_activities(db,saved[0],saved[0]) if str(r['id'])==reference and r['isRun'] and not r['isSauna']),None)
            report = None
            if ref:
                day = date.fromisoformat(ref['date'])
                first = day - timedelta(days=windowDays)
                candidates = [i for i in items if str(first) <= i['date'] <= ref['date']]
                if first < start:
                    candidates.extend(i for i in read_activities(db,first,min(day,start-timedelta(days=1)))
                                      if i.get('isRun') and not i.get('isSauna'))
                report = explain(ref, candidates, windowDays,treadmill)
                coverage = db.execute("SELECT COUNT(*), MIN(fetched_at), MAX(fetched_at) FROM analytics_activity_coverage WHERE complete=1 AND activity_date BETWEEN ? AND ?", (str(first),str(day))).fetchone()
                report['archiveCoverage'] = dict(completeDates=coverage[0], expectedDates=windowDays+1,
                                                 oldestFetch=coverage[1], newestFetch=coverage[2])
        proposed=suggestions(ref,items)[:10] if ref else []
        items=[i for i in reversed(items) if q.casefold() in str(i.get('name','')).casefold()]
        return {'ok':True,'items':items[offset:offset+limit],'total':len(items),'suggestions':proposed,'comparison':report,'offset':offset}

    @router.get('/training-response')
    def response(start:date,end:date,sport:str|None=Query(default=None,max_length=60)):
        check(end)
        if end<start or (end-start).days>=90:raise HTTPException(422,'Odaberi do 90 dana.')
        from .training import training_response
        return training_response(core,start,end,sport)

    @router.post('/running-comparison')
    def compare(body:RunComparison,response:Response):
        response.headers['Cache-Control']='private, no-store'
        if len(set(body.activityIds))!=len(body.activityIds) or any(not s.isascii() or not s.isdigit() or len(s)>20 for s in body.activityIds):
            raise HTTPException(422,'Identifikatori trcanja nisu valjani.')
        from .training import read_activities
        from .running import comparison
        from sqlite3 import Error as ArchiveError
        with core.archive_connection() as db:
            records=read_activities(db,date.min,core.iso_today())
        items=[]
        for key in body.activityIds:
            row=next((i for i in records if str(i['id'])==key),None)
            if not row or not row.get('isRun') or row.get('isSauna'):
                raise HTTPException(422,'Odabrana aktivnost nije dostupno trcanje.')
            item=dict(row)
            item['trace']=[]
            item['detailSource']={'ok':False,'kind':'local-summary','message':'Prikazan je sažetak iz lokalne arhive.'}
            if local_comparison_detail:
                try:
                    detail=local_comparison_detail(row)
                    if isinstance(detail,dict) and detail:
                        # Current catalogue fields and any verified archived value retain precedence.
                        for field in ('averageCadence','strideLength','groundContactTime','verticalOscillation','verticalRatio','averagePower'):
                            if item.get(field) is None and detail.get(field) is not None:item[field]=detail[field]
                        trace=detail.get('trace')
                        item['trace']=trace if isinstance(trace,list) else []
                        item['detailSource']={'ok':True,'kind':'local-cache','message':'Dodatna lokalno spremljena mjerenja.'}
                except (ArchiveError,HTTPException,ValueError,TypeError):
                    pass
            items.append(item)
        from .run_archive import LocalRuns
        from .run_duel import watch_records
        store = LocalRuns(getattr(core, 'ARCHIVE_PATH', None))
        for item, watch in zip(items, watch_records(core, store, items)):
            if watch:
                item['watch'] = watch
        try:return comparison(items,body.sameRouteConfirmed)
        except ValueError as exc:raise HTTPException(422,str(exc)) from exc

    return router
