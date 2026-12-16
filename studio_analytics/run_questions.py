"""Personal comparisons. One result per earlier day, no shared exposure windows."""
from datetime import date, timedelta
from statistics import median

from .run_comparison import direction, quality
from .run_diagnostics import diary_issue
from .run_pairing import choose_pairs

DAY = timedelta(days=1)
GAPS = dict(carbs=30, earlier=60, rest=1, sleep=60, load=40, temp=4, head=3, long=18, deficit=300)


def _windows(row):
    day = date.fromisoformat(row['day'])
    return tuple(str(day-i*DAY) for i in (1, 2, 3))


def _exposure(row, key):
    day = row['day']
    if key=='earlier':
        return row[key], row['window']
    if key=='long' and row.get('longDay'):
        return row[key], (row['longDay'],)
    if key in ('rest', 'load', 'carbs', 'deficit'):
        return row[key], (row['diary'],)
    return row[key], (day,)


def _pair(row, value):
    return dict(day=row['day'], value=value, pulse=row['pulse'], pace=row['pace'])


def _question(key, rows, *, control=None):
    # Different questions control for different background factors. Don't match on
    # yesterday's load when testing load itself or comparing rest to activity.
    candidates = []
    eligible = []
    for row in rows:
        value, window = _exposure(row, key)
        if value is None:
            continue
        eligible.append((row, value, window))
    for i, (a, x, left) in enumerate(eligible):
        for b, y, right in eligible[i+1:]:
            gap = GAPS[key]
            if key in ('carbs','earlier'):
                gap = max(gap, .15*max(x,y))
            pace = abs(a['pace']-b['pace'])
            if pace>6+1e-9 or abs(x-y)+1e-9<gap or not set(left).isdisjoint(right):
                continue
            if control:
                other, tolerance = control
                if None in (a[other], b[other]) or abs(a[other]-b[other])>tolerance+1e-9:
                    continue
            cost = pace/6
            if key not in ('load','rest'):
                if a['load'] is None or b['load'] is None or abs(a['load']-b['load'])>30+1e-9:
                    continue
                cost += abs(a['load']-b['load'])/30
            if key=='earlier':
                diff = abs(a['carbs']-b['carbs'])
                if diff>30+1e-9:
                    continue
                cost += diff/30
            low, high = (_pair(a,x),_pair(b,y)) if x<y else (_pair(b,y),_pair(a,x))
            candidates.append((cost, left, right, dict(low=low,high=high,delta=high['pulse']-low['pulse'])))
    pairs, exact = choose_pairs(candidates)
    pairs.sort(key=lambda p:max(p['high']['day'],p['low']['day']),reverse=True)
    values = [p['delta'] for p in pairs]
    sign = direction(values, 4)
    stable = bool(sign and len(values)>3 and all(
        direction(values[:i]+values[i+1:],4)==sign for i in range(len(values))))
    level = 'insufficient' if len(values)<3 else 'mixed' if not sign else 'stable' if stable else 'possible'
    return dict(key=key,known=len(eligible),pairs=pairs,limited=not exact,level=level,stable=stable,
                delta=median(values) if len(values)>=3 else None,
                lower=sum(v<0 for v in values),higher=sum(v>0 for v in values))


def extra_factors(db, history, runs, food, start, end):
    from .run_context_window import since_long
    from .health import finite
    coverage = dict(db.execute("""SELECT activity_date,complete FROM analytics_activity_coverage
        WHERE activity_date BETWEEN ? AND ?""",(str(start-5*DAY),str(end))))
    energy = dict(db.execute("""SELECT observation_date,value FROM health_observations
        WHERE metric='burnedTotal' AND observation_date BETWEEN ? AND ?""",(str(start-DAY),str(end-DAY))))
    by_id = {str(r['id']):r for r in runs}
    for item in history:
        run = by_id.get(item['activityId'])
        long = (since_long(run,runs,coverage) if run else None) or {}
        diary = food.get(item['diary'],{})
        kcal = finite(diary.get('kcal'))
        burn = finite(energy.get(item['diary']))
        known = (diary.get('complete') and diary.get('entries') and not diary.get('estimated')
                 and kcal is not None and kcal>=0 and burn is not None and burn>0)
        item.update(long=long.get('hours'),longDay=long.get('day'),deficit=burn-kcal if known else None)


def prepare(run, history, food, loads, days, *, through=None):
    end = through+DAY if through else date.fromisoformat(run['date'])
    # Retrospective reports hold out the selected run's own exposure.
    # A monitor uses that run only to define the task, never as an outcome.
    # Its neighbours may use those diaries, once each across all selected pairs.
    reserved = set() if through else set(_windows(dict(day=run['date'])))
    unique = {}
    for item in history:
        if str(end-days*DAY)<=item['day']<str(end) and item['day']!=run['date']:
            unique.setdefault(item['day'], item)
    issues, rows = {}, []
    for item in unique.values():
        if quality(item)!='ok':
            continue
        row = dict({'long':None,'deficit':None}, **item)
        window = _windows(row)
        row['window'] = window
        previous = loads.get(window[0],{})
        count = previous.get('activityCount')
        row['rest'] = (int(count==0) if previous.get('activityCoverage') and count is not None else None)
        if row.get('sleep') is None or not 180<=row['sleep']<=720:
            row['sleep'] = None
        row['earlier'] = None
        for day in window:
            if issue := diary_issue(food,day):
                issues[day] = issue
        if not reserved.intersection(window) and not any(day in issues for day in window) and row['carbs'] is not None:
            row['earlier'] = sum(food[day]['carbs'] for day in window[1:])
        rows.append(row)
    return rows, issues, len(unique)


def questions(run, history, food, loads, days, *, sensor_excluded=0):
    rows, issues, total = prepare(run, history, food, loads, days)
    # Give priority to diaries the runner can review and to the most recent dates.
    ordered = sorted(sorted(issues,reverse=True),key=lambda d: ('open','unknown','estimate','empty').index(issues[d]))
    diaries = {r['diary'] for r in rows}
    available = {key:sum(row[key] is not None for row in rows) for key in ('carbs','sleep','load','head')}
    available['weather'] = sum(r['temp'] is not None and r['humidity'] is not None for r in rows)
    # Offer prior runs with compatible controls first. This list never triggers
    # external acquisition by itself and doesn't depend on the pulse outcome.
    def potential(a):
        return sum(b is not a and abs(a['pace']-b['pace'])<=6+1e-9
                   and None not in (a['load'],b['load']) and abs(a['load']-b['load'])<=30+1e-9 for b in rows)
    pending = sorted((r for r in rows if None in (r['temp'],r['humidity'],r['head'])),
                     key=potential,reverse=True)
    return dict(ok=True,activityId=str(run['id']),day=run['date'],days=days,intent=run['plan']['intent'],
                total=total+sensor_excluded,sensorExcluded=sensor_excluded,usable=len(rows),coverage=available,
                issues=[dict(day=d,issue=issues[d],previous=d in diaries) for d in ordered],
                nextWeather=[dict(day=r['day'],activityId=r['activityId']) for r in pending],
                questions=[_question(key,rows) for key in GAPS])
