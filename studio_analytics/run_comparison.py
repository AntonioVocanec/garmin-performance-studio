"""Within-runner descriptions. Keep calendar context separate from paired history."""
from datetime import date, timedelta
from statistics import median

from .health import finite
from .run_patterns import valid_pair, headwind, pulse_quality

DAY = timedelta(days=1)


def measurements(run, data, sleep):
    km = (run.get('distanceMeters') or 0) / 1000
    return dict(km=km, head=headwind(data, km), temp=finite(data.get('temperature')),
                humidity=finite(data.get('humidity')), sleep=sleep.get(run['date']),
                **pulse_quality(data,run.get('distanceMeters')))


def quality(row):
    if not valid_pair(row['pace'], row['pulse']):
        return 'missing'
    if row.get('partial'):
        return 'partial'
    if row['expected'] and row['measured'] < .9 * row['expected']:
        return 'partial' if row['measured'] else 'unverified'
    return 'ok' if row['expected'] else 'unverified'


def direct_comparison(current, previous, first, second):
    if not previous or not all(valid_pair(row['pace'], row['pulse']) for row in (current, previous)):
        return None
    def splits(data):
        return {s['km']: s for s in data.get('km', [])
                if valid_pair(s.get('pace'), s.get('pulse')) and (s.get('pulseCoverage') or 0) >= .9
                and (s.get('stopped') or 0) <= 5}
    now, old = splits(first), splits(second)
    deltas = [s['pulse']-old[i]['pulse'] for i,s in now.items()
              if i in old and abs(s['pace']-old[i]['pace']) <= 6]
    return dict(day=previous['day'], pace=previous['pace'], pulse=previous['pulse'],
                km=previous['km'], head=previous['head'], temp=previous['temp'], humidity=previous['humidity'],
                quality=quality(previous), sleep=previous['sleep'], n=len(deltas),
                lower=sum(v < 0 for v in deltas), higher=sum(v > 0 for v in deltas))


def conditions(rows):
    """Match earlier, distinct days. Positive means higher pulse in the higher exposure."""
    result = []
    eligible = [r for r in rows if r['load'] is not None and quality(r) == 'ok']
    for key, gap in [('temp', 4), ('humidity', 10), ('head', 3)]:
        known = [r for r in eligible if r[key] is not None]
        candidates = []
        for i, a in enumerate(known):
            for b in known[i+1:]:
                pace, load = abs(a['pace']-b['pace']), abs(a['load']-b['load'])
                if pace <= 6 and load <= 30 and abs(a[key]-b[key]) >= gap:
                    low, high = (a,b) if a[key]<b[key] else (b,a)
                    candidates.append((pace/6 + load/30, low, high))
        used, pairs = set(), []
        for _, low, high in sorted(candidates, key=lambda x:x[0]):
            if low['day'] in used or high['day'] in used:
                continue
            used.update([low['day'], high['day']])
            pairs.append(high['pulse']-low['pulse'])
        result.append(dict(key=key, gap=gap, n=len(pairs), known=len(known),
                           delta=median(pairs) if len(pairs)>=3 else None,
                           up=sum(v>0 for v in pairs), down=sum(v<0 for v in pairs)))
    return result


def direction(values, minimum):
    if len(values)<3 or abs(median(values))<minimum:
        return 0
    sign = 1 if median(values)>0 else -1
    return sign if sum(v*sign >= minimum for v in values)*3 >= len(values)*2 else 0


def pattern(item, samples, windows):
    # Require a meaningful change as well as consistent direction. These are display gates.
    minimum = dict(pulse=4, finish=6, onset=1)[item['outcome']]
    values = [p['delta'] for p in item['pairs']]
    sign = direction(values, minimum)
    stable = bool(sign and len(values)>3 and all(
        direction(values[:i]+values[i+1:], minimum) == sign for i in range(len(values))))
    periods = [direction([p['delta'] for p in w], minimum) for w in windows]
    repeats = stable and all(v==sign for v in periods)
    controlled = []
    for p in item['pairs']:
        a,b = (samples[k].get('sleep') for k in (p['low'],p['high']))
        if a and b and 180<=min(a,b)<=max(a,b)<=720 and abs(a-b)<=60:
            controlled.append(p['delta'])
    return dict(level='insufficient' if len(values)<3 else 'mixed' if not sign else
                'repeated' if repeats else 'possible', minimum=minimum, sign=sign,
                supporting=sum(v*sign>=minimum for v in values), stable=stable,
                periodSigns=periods, matchedSleep=len(controlled), sleepSign=direction(controlled, minimum))


def earlier_intake(rows, end, food, diary_issue):
    """D-2 + D-3 exposure with D-1 intake held similar. Avoid shared diary dates."""
    candidates = []
    reserved = {str(end-i*DAY) for i in (1,2,3)}
    for row in rows:
        day = date.fromisoformat(row['day'])
        days = {str(day-i*DAY) for i in (1,2,3)}
        if (row['carbs'] is None or row['load'] is None or quality(row)!='ok'
                or days & reserved or any(diary_issue(food,d) for d in days)):
            continue
        earlier = sum(food[d]['carbs'] for d in days if d!=row['diary'])
        candidates.append((earlier, row, days))
    matches = []
    for i, a in enumerate(candidates):
        for b in candidates[i+1:]:
            (lo,x,dx),(hi,y,dy) = sorted((a,b),key=lambda t:t[0])
            pace, load, carbs = (abs(x[k]-y[k]) for k in ('pace','load','carbs'))
            if not dx & dy and hi-lo>=max(60,hi*.15) and pace<=6 and load<=30 and carbs<=30:
                matches.append((pace/6+load/30+carbs/30,dx|dy,y['pulse']-x['pulse']))
    values = []
    for _, days, delta in sorted(matches,key=lambda t:t[0]):
        if not days & reserved:
            reserved.update(days)
            values.append(delta)
    return dict(n=len(values),delta=median(values) if len(values)>=3 else None,
                lower=sum(v<0 for v in values),higher=sum(v>0 for v in values))


def overview(end, run, current, previous, data, prior_data, food, loads, rows, diary_issue):
    days = []
    for i in (3,2,1):
        day = str(end-i*DAY)
        record, load = food.get(day,{}), loads.get(day,{})
        issue = diary_issue(food,day)
        days.append(dict(day=day, issue=issue, carbs=None if issue else finite(record.get('carbs')),
                         kcal=None if issue else finite(record.get('kcal')), load=load.get('load'),
                         count=load.get('activityCount') if load.get('activityCoverage') else None))
    # Interval observations are medians of work reps, not whole-run measurements.
    direct = None
    if run['plan']['intent'] in ('easy','recovery','long','tempo'):
        direct = direct_comparison(current,previous,data,prior_data)
    return dict(days=days, previous=direct, quality=quality(current), weather=conditions(rows),
                earlier=earlier_intake(rows,end,food,diary_issue))
