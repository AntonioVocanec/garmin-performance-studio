"""Local-calendar recovery history, computed exclusively from one archive snapshot."""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from .baseline import UNITS, WINDOW, reference
from .health import METRICS, archived_rows, days, instant
from .training import daily_loads, read_activities

DAY = timedelta(days=1)


def tail(values):
    """Count the final documented run, including the selected end date."""
    if not values or values[-1] is None:
        return 0
    count = 0
    for value in reversed(values):
        if value != values[-1]:
            break
        count += 1
    return count


CURRENT_TTL = timedelta(minutes=5)


def cache_state(day, today, attempt, measured, now):
    if not attempt or measured is None:
        return 'unknown'
    attempted = instant(attempt[3])
    if attempted is None:
        return 'unknown'
    if attempt[2] != 'available' or measured != attempted:
        return 'stale'
    ttl = CURRENT_TTL if day == str(today) else DAY
    return 'fresh' if measured <= now < measured+ttl else 'stale'


def previous_training(db, start, end):
    activities = read_activities(db,start,end)
    loads = daily_loads(db,start,end,items=activities)
    bounds = (str(start),str(end))
    ratings = {str(r[0]):r[1:] for r in db.execute(
        'SELECT activity_id,rpe,updated_at FROM activity_rpe WHERE activity_date BETWEEN ? AND ?',bounds)}
    fatigue = {r[0]:r[1:] for r in db.execute(
        'SELECT entry_date,fatigue,updated_at FROM daily_journal WHERE entry_date BETWEEN ? AND ?',bounds)}
    groups = defaultdict(list)
    for a in activities:
        if not a['isSauna']:
            value,stamp = ratings.get(str(a['id']),(None,None))
            groups[a['date']].append(dict(type=a['type'],id=a['id'],duration=a['durationSeconds'],
                distance=a['distanceMeters'],isRun=a['isRun'],rpe=value,rpeUpdatedAt=stamp))
    for day,load in loads.items():
        group = groups[day]
        def total(key, rows):
            if load['activityCoverage'] and all(r[key] is not None for r in rows):
                return sum(r[key] for r in rows)
            return None
        value,stamp = fatigue.get(day,(None,None))
        load.update(date=day,activities=group,durationSeconds=total('duration',group),
                    runningMeters=total('distance',[r for r in group if r['isRun']]),
                    fatigue=value,fatigueUpdatedAt=stamp)
    return loads


def recovery_history(db,end,length,today,now=None):
    now = now or datetime.now(timezone.utc)
    start = end-(length-1)*DAY
    observations,attempts = archived_rows(db,start-WINDOW*DAY,end)
    records = {(r[0],r[1]):r for r in observations}
    fetches = {(r[0],r[1]):r for r in attempts}
    loads = previous_training(db,start-DAY,end-DAY)
    rows = []
    for key in days(start,end):
        day = date.fromisoformat(key)
        metrics = {}
        for metric in UNITS:
            obs = records.get((key,metric))
            source = obs[3] if obs else METRICS[metric][0]
            attempt = fetches.get((key,source))
            history = ((k, records[k,metric][2]) for k in days(day-WINDOW*DAY,day-DAY) if (k,metric) in records)
            measured = instant(obs[4]) if obs else None
            attempted = instant(attempt[3]) if attempt else None
            ref = reference(metric,day,obs[2] if obs else None,history,cache_state(key,today,attempt,measured,now))
            status = attempt[2] if attempt else 'unknown'
            metrics[metric] = dict(reference=ref,source=source,fetchedAt=obs[4] if obs else None,
                attemptStatus=status,attemptedAt=attempt[3] if attempt else None,
                retained=bool(ref['current'] is not None and attempted and measured and
                              (attempted > measured or (attempted == measured and status == 'failed'))),
                aligned=ref['current'] is not None)
        refs = {m:v['reference'] for m,v in metrics.items()}
        pos = [refs[m]['position'] for m in UNITS]
        pair = None if None in pos[:2] else pos[:2]==['below','above']
        triple = None if None in pos else pair and pos[2]=='below'
        rows.append(dict(date=key,metrics=metrics,currentCount=sum(r['current'] is not None for r in refs.values()),
            referenceCount=sum(r['median28d'] is not None for r in refs.values()),
            comparable=sum(p is not None for p in pos),outside=sum(p in ('above','below') for p in pos),
            lowHrvHighRhr=pair,withShortSleep=triple,previousTraining=loads[str(day-DAY)]))
    summary = {}
    for m in UNITS:
        refs = [row['metrics'][m]['reference'] for row in rows]
        positions = [r['position'] for r in refs]
        summary[m] = dict(current=sum(r['current'] is not None for r in refs),
            references=sum(r['median28d'] is not None for r in refs),unavailable=positions.count(None),
            below=positions.count('below'),within=positions.count('within'),above=positions.count('above'),
            finalPosition=positions[-1],consecutive=tail(positions))
    patterns = {}
    for name in ('lowHrvHighRhr','withShortSleep'):
        values = [r[name] for r in rows]
        patterns[name] = dict(documented=sum(v is not None for v in values),days=values.count(True),
                              consecutive=tail(values) if values[-1] is True else 0)
    return dict(ok=True,method='daily-recovery-context-v1',timezone='Europe/Zagreb',end=str(end),start=str(start),
                dateBasis='source_calendar_date',rows=rows,summary=summary,patterns=patterns,
                completeDays=sum(r['comparable']==3 for r in rows))
