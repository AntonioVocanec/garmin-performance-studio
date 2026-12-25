"""Per-calendar-day observations. Failed refreshes never erase saved measurements."""
import json
import math
import logging
from time import perf_counter
from datetime import date, datetime, timedelta, timezone

METRICS = {
    'hrv': ('hrv', 'HRV tijekom noći', 'ms'),
    'restingHeartRate': ('dailySummaries', 'Puls u mirovanju', 'bpm'),
    'sleepSeconds': ('sleepHistory', 'Trajanje sna', 's'),
    'sleepScore': ('sleepHistory', 'Sleep Score', '/100'),
    'stress': ('stress', 'Stres', '/100'),
    'bodyBattery': ('dailySummaries', 'Body Battery', '/100'),
    'dayRespiration': ('dailySummaries', 'Disanje', '/min'),
    'daySpO2': ('dailySummaries', 'SpO₂', '%'),
    'skinTemperature': ('skinTemperature', 'Temperatura kože · odstupanje', '°C'),
}


def days(start, end):
    return [(start+timedelta(days=i)).isoformat() for i in range((end-start).days+1)]


def validate_range(start, end, metrics, maximum=365):
    if end < start or (end-start).days >= maximum:
        raise ValueError(f'Odaberi razdoblje od 1 do {maximum} dana.')
    if not metrics or len(metrics) != len(set(metrics)) or any(m not in METRICS for m in metrics):
        raise ValueError('Odaberi podržane zdravstvene metrike bez ponavljanja.')


def finite(value):
    try:
        number = float(value) if value is not None and not isinstance(value, bool) else None
        return number if number is not None and math.isfinite(number) else None
    except (ValueError, TypeError):
        return None


_UPSERT_OBSERVATION = """INSERT INTO health_observations VALUES (?,?,?,?,?)
    ON CONFLICT(observation_date,metric) DO UPDATE SET value=excluded.value,
    source=excluded.source,fetched_at=excluded.fetched_at
    WHERE CASE gps_health_time_order(excluded.fetched_at,health_observations.fetched_at)
      WHEN 1 THEN 1 WHEN 0 THEN
      (excluded.value IS NOT health_observations.value OR excluded.source IS NOT health_observations.source)
      ELSE 0 END"""
_UPSERT_COVERAGE = """INSERT INTO health_fetches VALUES (?,?,?,?,?) ON CONFLICT(observation_date,source)
    DO UPDATE SET status=excluded.status,attempted_at=excluded.attempted_at,message=excluded.message
    WHERE CASE gps_health_time_order(excluded.attempted_at,health_fetches.attempted_at)
      WHEN 1 THEN 1 WHEN 0 THEN
      (excluded.status IS NOT health_fetches.status OR excluded.message IS NOT health_fetches.message)
      ELSE 0 END"""


def instant(value):
    """Archive timestamps must identify an instant without guessing a timezone."""
    try:
        stamp = datetime.fromisoformat(value)
        return stamp.astimezone(timezone.utc) if stamp.tzinfo else None
    except (TypeError, ValueError, OverflowError):
        return None


def _health_time_order(db):
    # Compare exact aware instants, including offsets and microseconds. SQLite
    # julianday rounds sub-millisecond values and textual order is not UTC order.
    # Preserve the existing equal-instant re-normalization and repair a legacy
    # invalid/future stamp only with a valid observation.
    def compare(incoming, previous):
        # The actual conflict can occur after waiting for another writer's
        # transaction. Judge future timestamps only at that point, not at
        # registration of this SQLite function.
        now = datetime.now(timezone.utc)
        new, old = instant(incoming), instant(previous)
        if new is None or new > now:
            return None
        if old is None or old > now:
            return 1
        return (new > old) - (new < old)
    db.create_function('gps_health_time_order', 2, compare)


def _observation_rows(day, values, source, fetched_at):
    date.fromisoformat(day)
    fetched = instant(fetched_at)
    if fetched is None or fetched > datetime.now(timezone.utc):
        return
    for metric, value in values.items():
        number = finite(value)
        if number is None or (metric in ('hrv', 'restingHeartRate') and number <= 0):
            continue
        if metric == 'sleepSeconds' and number < 0:
            continue
        if metric in METRICS:
            yield day, metric, number, source, fetched_at


def store_observations(core, day, values, source, fetched_at):
    with core.archive_connection() as db:
        _health_time_order(db)
        db.executemany(_UPSERT_OBSERVATION, _observation_rows(day, values, source, fetched_at))



def store_mcp_day(core,path,params,data,marker,fetched_at):
    # Direct dated fields only. Do not turn a daily DTO into a complete range,
    # estimate omitted values, infer Body Battery from dense streams, or merge
    # a different owner's response. No table/schema change.
    from . import period_archive_retention as retention
    mcp=getattr(core,'garmin_mcp_source',None)
    if mcp is None or not mcp.client.marker_current(marker):return False
    scope=marker[1]
    try:
        if retention._ref(core.ARCHIVE_PATH)!=scope[0]:return False
    except (OSError,ValueError,TypeError):return False
    day=(params or {}).get('date')
    tool=None;values={}
    def add(key,value,low,high):
        # Only numeric wire values. Zero remains an observation, not absence.
        if type(value) in (int,float) and low<=value<=high and math.isfinite(value):
            values[key]=value
    if day and path=='sleep-service/sleep/dailySleep':
        dto=data.get('dailySleepDTO') if isinstance(data,dict) else None
        if not isinstance(dto,dict) or dto.get('calendarDate')!=day:return False
        add('sleepSeconds',dto.get('sleepTimeSeconds'),0,90000)
        scores=dto.get('sleepScores')
        overall=scores.get('overall') if isinstance(scores,dict) else None
        if isinstance(overall,dict):add('sleepScore',overall.get('value'),0,100)
        tool='get_sleep_data'
    elif day and path=='wellness-service/wellness/dailyHeartRate':
        if not isinstance(data,dict) or data.get('calendarDate')!=day:return False
        add('restingHeartRate',data.get('restingHeartRate'),25,240)
        tool='get_heart_rates'
    elif path.startswith('wellness-service/wellness/dailyStress/'):
        day=path.rsplit('/',1)[1]
        if not isinstance(data,dict) or data.get('calendarDate')!=day:return False
        add('stress',data.get('avgStressLevel'),0,100)
        tool='get_stress_data'
    else:
        return True  # No existing measured metric here; separate adapter required.
    try:
        if not isinstance(day,str) or str(date.fromisoformat(day))!=day or date.fromisoformat(day)>core.iso_today():
            return False
    except (ValueError,TypeError,AttributeError):return False
    if not values:return True
    obs=list(_observation_rows(day,values,'mcp:'+tool,fetched_at))
    if not obs:return False
    try:
        with mcp.client.producer_lease(scope):
            if not mcp.client.marker_current(marker):return False
            with core.archive_connection() as db:
                _health_time_order(db)
                db.executemany(_UPSERT_OBSERVATION,obs)
                if not mcp.client.marker_current(marker):raise mcp.SourceBlocked(403,'identity')
        return True
    except mcp.SourceBlocked:
        return False



def read_local_mcp_day(core,path,params,scope):
    # Partial exact-date representation of previously owner-verified fields.
    # No fabricated raw sensor streams or claims of complete source coverage.
    from . import period_archive_retention as retention
    try:
        if not isinstance(scope,tuple) or len(scope)!=2 or retention._ref(core.ARCHIVE_PATH)!=scope[0]:return None
    except (OSError,ValueError,TypeError):return None
    day=(params or {}).get('date')
    if day and path=='sleep-service/sleep/dailySleep':
        source='mcp:get_sleep_data';metrics=('sleepSeconds','sleepScore')
    elif day and path=='wellness-service/wellness/dailyHeartRate':
        source='mcp:get_heart_rates';metrics=('restingHeartRate',)
    elif path.startswith('wellness-service/wellness/dailyStress/'):
        day=path.rsplit('/',1)[1];source='mcp:get_stress_data';metrics=('stress',)
    else:return None
    try:
        if not isinstance(day,str) or str(date.fromisoformat(day))!=day:return None
        with core.archive_connection() as db:
            rows=db.execute('SELECT metric,value,fetched_at FROM health_observations WHERE observation_date=? AND source=?',(day,source)).fetchall()
    except (OSError,ValueError,TypeError):return None
    vals={}
    stamps=[]
    for metric,value,stamp in rows:
        number=finite(value);when=instant(stamp)
        if metric not in metrics or number is None or when is None or when>datetime.now(timezone.utc):continue
        vals[metric]=number;stamps.append((when,stamp))
    if not vals:return None
    if source=='mcp:get_sleep_data':
        dto={'calendarDate':day}
        if 'sleepSeconds' in vals:dto['sleepTimeSeconds']=vals['sleepSeconds']
        if 'sleepScore' in vals:dto['sleepScores']={'overall':{'value':vals['sleepScore']}}
        data={'dailySleepDTO':dto}
    elif source=='mcp:get_heart_rates':
        data={'calendarDate':day,'restingHeartRate':vals['restingHeartRate']}
    else:
        data={'calendarDate':day,'avgStressLevel':vals['stress']}
    return {'ok':True,'data':data,'partial':True,'freshness':'stale','_noSourceRead':True,
            '_fetchedAt':max(stamps)[1],'_localArchive':True}


def _completed_energy(core, result, calendar, fetched):
    # Use only finalized measured totals from the existing summary request.
    # A configured calorie goal can include a rolling baseline instead.
    if result.get('partial') or not hasattr(core,'records'):
        return
    stamp = instant(fetched)
    if not stamp or stamp>datetime.now(timezone.utc):
        return
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    try:
        local = getattr(core,'LOCAL_TZ',None) or ZoneInfo('Europe/Zagreb')
    except ZoneInfoNotFoundError:
        return
    through = str(stamp.astimezone(local).date())
    observed = {}
    data = result.get('data') or {}
    dated = (core._dated_measurements(data) if hasattr(core,'_dated_measurements') else
             ((row.get('calendarDate'),row) for row in core.records(data) if isinstance(row,dict)))
    for measured,row in dated:
        day = str(measured)
        if day not in calendar or day>=through:
            continue
        calories = row.get('calories')
        if not isinstance(calories,dict) or 'burnedTotal' not in calories:
            continue
        value = finite(calories.get('burnedTotal'))
        observed[day] = None if day in observed else value
    for day,value in observed.items():
        if value is not None and value>0:
            yield day,'burnedTotal',value,'dailySummaries',fetched


def store_results(core, results, start, end, sleep=None, *, rows=None, intervals=()):
    if rows is None:
        if sleep is None:
            sleep = core.normalize_sleep({}, results.get('sleepHistory', {}).get('data', []))
        rows = core.daily_trends(results, sleep)
    started = perf_counter()
    observations, coverage = [], []
    sources = [(source, result, start, end) for source, result in results.items()]
    for source, result, first, last in [*sources, *intervals]:
        # A marked MCP day is written at its exact transport boundary above.
        # Aggregated/derived trend rows cannot re-author the same observation
        # under another source or after the producing generation was retired.
        if result.get('_mcpProducer') is not None:
            continue
        relevant = [k for k, definition in METRICS.items() if definition[0] == source]
        if not relevant or result.get("_noSourceRead") or (result.get("freshness") == "stale" and not result.get("_attemptedAt")):
            continue
        calendar = days(first, last)
        fetched = result.get('_fetchedAt', datetime.now(timezone.utc).isoformat())
        if result.get('ok') and result.get('freshness') != 'stale':
            if source=='dailySummaries':
                observations.extend(_completed_energy(core,result,calendar,result.get('_fetchedAt')))
            for row in rows:
                day = str(row.get('date', ''))[:10]
                if calendar and calendar[0] <= day <= calendar[-1]:
                    observations.extend(_observation_rows(day, {k: row.get(k) for k in relevant}, source, fetched))
        status = 'partial' if result.get('partial') else 'available' if result.get('ok') else 'failed'
        message = str(result.get('message') or '')[:200] or None
        attempted = result.get('_attemptedAt', fetched)
        status = result.get('_attemptStatus') or status
        attempt = instant(attempted)
        if attempt is not None and attempt > datetime.now(timezone.utc):
            # A clock error must not supersede a prior successful check.
            continue
        if attempt is None:
            # Only the time of processing is known. A malformed source stamp cannot confirm a value.
            attempted = datetime.now(timezone.utc).isoformat()
            status = 'unknown'
        coverage.extend((day, source, status, attempted, message) for day in calendar)
    if not coverage and not observations:
        return
    with core.archive_connection() as db:
        opening = perf_counter()
        _health_time_order(db)
        db.execute("BEGIN IMMEDIATE")
        locked = perf_counter()
        db.executemany(_UPSERT_OBSERVATION, observations)
        db.executemany(_UPSERT_COVERAGE, coverage)
        executed = perf_counter()
        changed = db.total_changes
    committed = perf_counter()
    from studio_diagnostics import observe
    observe("health archive", committed-started)
    observe("health write lock", locked-opening)
    observe("health sql", executed-locked)
    logging.getLogger(__name__).log(logging.WARNING if committed-started > .25 else logging.DEBUG,
        "health archive prepare_and_open_ms=%.1f write_lock_ms=%.1f sql_ms=%.1f commit_and_close_ms=%.1f "
        "rows=%d changed=%d total_ms=%.1f", 1000*(opening-started), 1000*(locked-opening),
        1000*(executed-locked), 1000*(committed-executed), len(coverage)+len(observations),
        changed, 1000*(committed-started))


def archived_rows(db, start, end):
    bounds = (str(start), str(end))
    observations = db.execute('SELECT * FROM health_observations WHERE observation_date BETWEEN ? AND ?', bounds).fetchall()
    attempts = db.execute('SELECT * FROM health_fetches WHERE observation_date BETWEEN ? AND ?', bounds).fetchall()
    return observations, attempts


_BOUND_METRICS = {
    'hrv': (('hrv','hrvLastNight'),),
    'restingHeartRate': (('heartRate','restingHeartRate'),('dailySummaries','summaryRestingHeartRate')),
    'sleepSeconds': (('sleep','totalSeconds'),),
    'sleepScore': (('sleep','score'),),
    'stress': (('stress','stressLevel'),),
    'bodyBattery': (('dailySummaries','bodyBatteryLatest'),),
    'dayRespiration': (('dailySummaries','dayRespiration'),),
    'daySpO2': (('dailySummaries','daySpO2'),),
    'skinTemperature': (('healthStatus','skinTemperatureDeviationC'),),
}


def _bound_history(core,start,end,metrics):
    """Existing historical chart reads retained source observations too.

    Legacy SQLite archives are preserved, not re-tagged as MCP. A bound field
    wins only if independently verified for this account/date. Corrupt or
    missing scoped shards are unavailable, never a request to Garmin.
    """
    from . import daily_source_archive as archive, period_archive_retention as retention
    client=getattr(getattr(core,'garmin_mcp_source',None),'client',None)
    current=getattr(client,'current_scope',None)
    scope=current() if callable(current) else None
    if scope is None:return {}
    contracts={source for metric in metrics for source,_ in _BOUND_METRICS.get(metric,())}
    try:
        table=archive.read_sources(retention.root(),core.ARCHIVE_PATH,scope,first=str(start),last=str(end),
                                   sources=sorted(contracts),zone=core.LOCAL_TZ)
        if current()!=scope:return {}
    except (OSError,ValueError,TypeError):
        return {}
    result={}
    for day in days(start,end):
        for metric in metrics:
            candidates=_BOUND_METRICS.get(metric,())
            for producer in archive.PRODUCERS:
                chosen=next(((source,entry) for source,field in candidates
                    if (entry:=table[source].get(day,{}).get(producer,{}).get(field)) is not None),None)
                if chosen is not None:
                    source,entry=chosen
                    result[(day,metric)]=(entry['value'],producer+':'+source,entry['fetchedAt'])
                    break
    return result if current()==scope else {}


# Only the already published, scalar daily chart contracts. Never expand a
# legacy value into a complete DTO, current status, personal range or series.
_LEGACY_CHART_FIELDS = {
    'hrv': (1,1000,{'hrv'}),
    'restingHeartRate': (1,300,{'dailySummaries','mcp:get_heart_rates'}),
    'sleepSeconds': (0,86400,{'sleepHistory','mcp:get_sleep_data'}),
    'bodyBattery': (0,100,{'dailySummaries'}),
}


def legacy_chart_rows(core,start,end):
    """Display-only previous local chart data, not bound MCP evidence.

    The existing private single-profile archive was not owner-scoped. Require
    the current verified archive binding even when MCP transport is offline.
    Preserve the original value/stamp/source and explicit unbound label; never
    supply these values to new capture, energy, recovery or reference math.
    """
    from . import period_archive_retention as retention
    client=getattr(getattr(core,'garmin_mcp_source',None),'client',None)
    current=getattr(client,'current_scope',None)
    scope=current() if callable(current) else None
    if not isinstance(scope,tuple) or len(scope)!=2:return False,[]
    try:
        if retention.checked_bound_scope(retention.root(),core.ARCHIVE_PATH,{'account':scope[1]})!=scope:
            return False,[]
        rows={}
        now=datetime.now(timezone.utc)
        calendar=set(days(start,end))
        with core.archive_connection() as db:
            observations=db.execute('SELECT observation_date,metric,value,source,fetched_at FROM health_observations '
                                    'WHERE observation_date BETWEEN ? AND ?', (str(start),str(end))).fetchall()
        for day,metric,value,source,stamp in observations:
            contract=_LEGACY_CHART_FIELDS.get(metric)
            when=instant(stamp);number=finite(value)
            if (not contract or day not in calendar or source not in contract[2] or when is None or when>now
                    or str(when.astimezone(core.LOCAL_TZ).date())<day or number is None
                    or not contract[0]<=number<=contract[1]):
                continue
            row=rows.setdefault(day,{'date':day,'observations':{}})
            row[metric]=number
            row['observations'][metric]={'source':source,'fetchedAt':stamp,'profileBound':False}
        if current()!=scope or retention.checked_bound_scope(retention.root(),core.ARCHIVE_PATH,{'account':scope[1]})!=scope:
            return False,[]
    except (OSError,ValueError,TypeError):
        return False,[]
    return True,[rows[day] for day in sorted(rows)]


def read_history(core, start, end, metrics):
    validate_range(start,end,metrics)
    calendar = days(start,end)
    # The existing Pulse Ox daily chart is permitted to read old private
    # scalar data only for the current valid installation pin. This does not
    # relabel a legacy row as owner-bound or infer a nightly/hourly profile.
    from .mcp_rich_passive import enabled
    guarded_oxygen='daySpO2' in metrics and enabled(core)
    oxygen_scope=None
    if guarded_oxygen:
        from .mcp_rich_passive import verified_scope
        client=getattr(getattr(core,'garmin_mcp_source',None),'client',None)
        oxygen_scope=verified_scope(core,client) if client is not None else None
    indexed = {day:{'date':day, **{m:None for m in metrics}, 'observations':{}} for day in calendar}
    with core.archive_connection() as db:
        observations, fetches = archived_rows(db, start, end)
    fetched = {(r[0],r[1]):r for r in fetches}
    for day,metric,value,source,stamp in observations:
        if metric in metrics:
            if guarded_oxygen and metric=='daySpO2':
                when=instant(stamp);number=finite(value)
                if (oxygen_scope is None or source!='dailySummaries' or when is None or
                        when>datetime.now(timezone.utc) or str(when.astimezone(core.LOCAL_TZ).date())<day or
                        number is None or not 1<=number<=100):
                    continue
            indexed[day][metric] = value
            indexed[day]['observations'][metric] = {'source':source,'fetchedAt':stamp,'profileBound':False}
    # Existing unbound observations retain their original source stamps.
    # Overlay only currently bound local data (not a newly attempted read).
    for (day,metric),(value,source,stamp) in _bound_history(core,start,end,metrics).items():
        indexed[day][metric]=value
        indexed[day]['observations'][metric]={'source':source,'fetchedAt':stamp,'profileBound':True}
    oxygen_visible=not guarded_oxygen or (oxygen_scope is not None and
        client is not None and verified_scope(core,client)==oxygen_scope)
    if not oxygen_visible:
        for row in indexed.values():
            row['daySpO2']=None
            row['observations'].pop('daySpO2',None)
    coverage = {}
    now = datetime.now(timezone.utc)
    for metric in metrics:
        source,label,unit = METRICS[metric]
        available = [d for d in calendar if indexed[d][metric] is not None]
        missing = []
        fetched_days = 0
        for day in calendar:
            record = None if metric=='daySpO2' and not oxygen_visible else fetched.get((day,source))
            stamp = instant(record[3]) if record else None
            # A legacy status alone cannot prove when a read took place.
            # Existing valid older attempts still count, even when stale.
            verified = bool(record and record[2]=='available' and stamp is not None and stamp<=now)
            if verified:
                fetched_days += 1
                age = (now-stamp).total_seconds()
            if not verified or age > (300 if day==str(core.iso_today()) else 86400):
                missing.append(day)
        coverage[metric] = {'label':label,'unit':unit,'source':source,'days':len(available),'expectedDays':len(calendar),
            'fetchedDays':fetched_days,
            'availableStart':available[0] if available else None,'availableEnd':available[-1] if available else None,
            'missingDates':missing,'stale':bool(missing)}
        if guarded_oxygen and metric=='daySpO2':
            coverage[metric]['scopeAvailable']=oxygen_visible
    return {'ok':True,'start':str(start),'end':str(end),'rows':list(indexed.values()),'coverage':coverage}


def fetch_chunk(core,start,end,metrics):
    validate_range(start,end,metrics,14)
    results = {}
    limited = False
    for source in dict.fromkeys(METRICS[m][0] for m in metrics):
        if source == 'skinTemperature':
            result = core.safe_garmin_skin_temperature_call(end,days=(end-start).days+1)
            for row in (result.get('data') or {}).get('history',[]):
                if not result.get('_noSourceRead') and str(start)<=str(row.get('date'))<=str(end):
                    store_observations(core,row['date'],{'skinTemperature':row.get('deviationC')},source,result.get('_fetchedAt') or datetime.now(timezone.utc).isoformat())
        else:
            paths = {
                'dailySummaries':('usersummary-service/v2/dailysummaries',{'startDate':str(start),'endDate':str(end)}),
                'hrv':(f'hrv-service/hrv/daily/{start}/{end}',None),
                'sleepHistory':('sleep-service/sleep/dailySleepSummariesByDate',{'startDate':str(start),'endDate':str(end)}),
                'stress':(f'usersummary-service/stats/stress/daily/{start}/{end}',None),
            }
            path,params = paths[source]
            result = core.safe_call(path,params)
        results[source] = result
        store_results(core,{source:result},start,end)
        if result.get('status')==429:
            limited=True
            break
    return {'ok':True,'rateLimited':limited,'sources':{k:{'ok':bool(v.get('ok')),'partial':bool(v.get('partial')),'status':v.get('status')} for k,v in results.items()}}


def store_activities(core,activities,source,start,end,*,connection=None,persist_base=False):
    if not source.get('ok') or source.get('freshness') == 'stale' or source.get('_noSourceRead'):
        return
    supplied=source.get('_fetchedAt')
    observed=instant(supplied)
    if supplied is not None and observed is None:
        return
    stamp=supplied or datetime.now(timezone.utc).isoformat(timespec='microseconds')
    def compare(prior):
        old=instant(prior)
        if observed is None or old is None:
            return None  # No source order is proven. Never replace an established record.
        return (observed>old)-(observed<old)
    from contextlib import nullcontext
    with (core.archive_connection() if connection is None else nullcontext(connection)) as db:
        # The snapshot is the existing observation-time ledger. Only mirror a row
        # accepted by it, on the same connection/transaction, before serving consumers.
        if persist_base and not db.in_transaction:
            db.execute('BEGIN IMMEDIATE')
        db.create_function('gps_activity_observation_order',1,compare,deterministic=True)
        accepted, anonymous, rejected = [], [], {}
        def chunks(keys):
            keys=list(keys)
            return (keys[i:i+400] for i in range(0,len(keys),400))
        unversioned_existing=set()
        if persist_base and observed is None:
            for keys in chunks({str(item['id']) for item in activities if item.get('id') is not None}):
                marks=','.join('?'*len(keys))
                unversioned_existing.update(row[0] for row in db.execute(
                    f'SELECT activity_id FROM activities WHERE activity_id IN ({marks})',keys))
        for item in activities:
            if item.get('id') is None:
                if persist_base:anonymous.append(item)
                continue
            key=str(item['id'])
            if key in unversioned_existing:
                continue
            write=db.execute('''INSERT INTO analytics_activity_snapshots VALUES (?,?,?) ON CONFLICT(activity_id)
                DO UPDATE SET data_json=excluded.data_json,fetched_at=excluded.fetched_at
                WHERE gps_activity_observation_order(analytics_activity_snapshots.fetched_at)>0''',
                (key,json.dumps(item,ensure_ascii=False),stamp))
            if persist_base:
                if write.rowcount:accepted.append(item)
                elif observed is not None:rejected[key]=item
        if accepted:core.persist_activities(accepted,connection=db)
        # Some archives contain a confirmed snapshot without its base row. An
        # equally timed, matching fresh read may restore that row, never replace it.
        restored=[]
        fields=('date','type','name','isRun','distanceMeters','durationSeconds','paceSecondsPerKm',
                'avgHeartRate','trainingLoad','elevationGain')
        for keys in chunks(rejected):
            marks=','.join('?'*len(keys))
            missing=db.execute(f'''SELECT s.activity_id,s.data_json,s.fetched_at
                FROM analytics_activity_snapshots s LEFT JOIN activities a ON a.activity_id=s.activity_id
                WHERE s.activity_id IN ({marks}) AND a.activity_id IS NULL''',keys)
            for key,body,prior in missing:
                if compare(prior)!=0:continue
                try:saved=json.loads(body)
                except (TypeError,ValueError):continue
                if (isinstance(saved,dict) and str(saved.get('id'))==key
                        and all(saved.get(field)==rejected[key].get(field) for field in fields)):
                    restored.append(saved)
        if restored:core.persist_activities(restored,connection=db,insert_only=True)
        # Rows without a provider ID have no versioned snapshot. Preserve the existing
        # fallback identity, but never let an unorderable update replace a stored row.
        if anonymous:core.persist_activities(anonymous,connection=db,insert_only=True)
        # A partial page says nothing about omitted dates. Keep earlier complete
        # snapshots of those days, but mark every day it actually touched partial.
        touched = {str(item.get('date', ''))[:10] for item in activities}
        conflicts = set(source.get('_conflictDays', ()))
        touched.update(conflicts)
        partial = source.get('partial') and not source.get('_conflictOnly')
        for day in days(start,end):
            if partial and day not in touched and day != str(end):
                continue
            db.execute('''INSERT INTO analytics_activity_coverage VALUES (?,?,?) ON CONFLICT(activity_date)
                DO UPDATE SET complete=excluded.complete,fetched_at=excluded.fetched_at
                WHERE gps_activity_observation_order(analytics_activity_coverage.fetched_at)>0
                OR (gps_activity_observation_order(analytics_activity_coverage.fetched_at)=0
                    AND excluded.complete<analytics_activity_coverage.complete)''',(day,int(bool(source.get('ok') and not partial and day not in conflicts)),stamp))
