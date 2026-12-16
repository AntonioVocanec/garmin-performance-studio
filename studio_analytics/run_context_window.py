"""Dated evidence for a run. Calendar diaries never stand in for elapsed hours."""
from datetime import date, timedelta
from statistics import median
from zoneinfo import ZoneInfo

from .health import finite
from .run_diagnostics import confirmed
from .training import read_activities
from .training_nutrition import activity_start, preceding_load

DAY = timedelta(days=1)
WINDOWS = (24, 48, 72, 96)


def carb_reference(food, end):
    # Use a fixed earlier baseline shared by the three reported days.
    days = [confirmed(food, str(end - i*DAY)) for i in range(4,32)]
    values = [x for x in days if x is not None and x>=0]
    return dict(n=len(values), center=median(values) if len(values)>=7 else None)


def since_long(run, runs, coverage):
    at = activity_start(run)
    if not at:
        return None
    local = ZoneInfo('Europe/Zagreb')
    start = (at - timedelta(hours=96)).astimezone(local).date()
    end = at.astimezone(local).date()
    if not all(coverage.get(str(start+i*DAY)) for i in range((end-start).days+1)):
        return None
    latest = None
    for other in runs:
        if other['id']==run['id'] or not str(start)<=other['date']<=str(end):
            continue
        if other['plan']['intent']!='long':
            continue
        stamp = activity_start(other)
        if stamp is None:
            return None
        elapsed = (at-stamp).total_seconds()/3600
        if 0<elapsed<=96 and (latest is None or elapsed<latest['hours']):
            meters = finite(other.get('distanceMeters'))
            latest = dict(activityId=str(other['id']), day=other['date'], hours=elapsed, bucket=next(t for t in WINDOWS if t>=elapsed),
                          inferred=other['plan'].get('status')=='inferred',
                          km=meters/1000 if meters and meters>0 else None)
    return latest or dict(bucket=0)


def recovery_bins(run, runs, history, coverage, current):
    by_id = {str(r['id']):r for r in runs}
    buckets = {h:[] for h in (*WINDOWS,0)}
    if run['plan']['intent'] in ('easy','recovery') and current.get('pace'):
        for obs in history:
            old = by_id.get(obs.get('activityId'))
            if (not old or not obs['pace'] or not obs['pulse'] or abs(current['pace']-obs['pace'])>6
                    or obs.get('partial') or obs.get('expected',0)<1
                    or obs.get('measured',0)<.9*obs['expected']):
                continue
            prior = since_long(old,runs,coverage)
            if prior is not None:
                buckets[prior['bucket']].append(obs['pulse'])
    return [dict(hours=h,n=len(samples),pulse=median(samples) if len(samples)>=3 else None)
            for h,samples in buckets.items()]


def screen(run, rows, store):
    """Only rule out a historical record if a sensor check actually finds a conflict."""
    from .run_duel import sensor
    keep, skipped = [], []
    for row in rows:
        if (row['date']<run['date'] and row['type']==run['type']
                and row['plan']['intent']==run['plan']['intent']
                and sensor(row,store.read(row))['status']=='check'):
            skipped.append(dict(day=row['date'],reason='sensor'))
        else:
            keep.append(row)
    return keep, skipped


def evidence(db, run, rows, store, diagnostics, food):
    from .run_duel import sensor, compare_splits
    end = date.fromisoformat(run['date'])
    history = diagnostics['history']
    current = diagnostics['current']
    starts = {str(r['id']):activity_start(r) for r in rows}
    for obs in history:
        stamp = starts.get(obs.get('activityId'))
        obs['startMs'] = int(stamp.timestamp()*1000) if stamp else None
    data = store.read(run)
    activities = read_activities(db,end-5*DAY,end)
    coverage = dict(db.execute("""SELECT activity_date,complete FROM analytics_activity_coverage
        WHERE activity_date BETWEEN ? AND ?""",(str(end-185*DAY),str(end))))
    # The first comparisons require a lookback older than the 180-day sample.
    complete = {k:v for k,v in coverage.items() if k>=str(end-180*DAY)}
    prior = since_long(run, rows, complete)
    now = activity_start(run)
    facts = dict(startMs=int(now.timestamp()*1000) if now else None,
                 sensor=sensor(run,data), previousSensor=None, splits=None,
                 longRun=prior, previousLong=None, reference=carb_reference(food,end),
                 windows=preceding_load(run,activities,coverage,windows=WINDOWS),
                 bins=recovery_bins(run,rows,history,complete,current))
    previous = diagnostics['overview']['previous']
    if previous:
        prior_id = next((h.get('activityId') for h in history if h['day']==previous['day']),None)
        earlier = next((r for r in rows if r['date']==previous['day'] and str(r['id'])==prior_id),None)
        # Keep the older overview in sync with the stricter per-kilometre comparison.
        if not earlier:
            previous.update(n=0,lower=0,higher=0)
        else:
            old = store.read(earlier)
            compare = compare_splits(run,earlier,data,old)
            previous.update(n=compare['matched'],lower=compare['lower'],higher=compare['higher'])
            facts.update(economy=compare['economy'],previousSensor=sensor(earlier,old), previousLong=since_long(earlier,rows,complete),
                         splits={k:compare[k] for k in ('matched','lower','higher','continuous','firstKm','lastKm')})
    return facts
