"""Descriptive personal ranges, conditional on the loaded history, not predictions of cause."""
from datetime import date
from statistics import median, quantiles

from .run_repeats import fuel


def stability(current, rows, threshold, partial=False, inferred=False, day=None):
    """One vote per date. Rows are (day, value, inferred purpose)."""
    values = [v for _, v, _ in rows]
    confirmed = [v for _, v, auto in rows if not auto and not inferred]
    if current is None or len(values) < 3:
        return None
    diff = current - median(values)
    leave = [current - median(values[:i]+values[i+1:]) for i in range(len(values))]
    strict = current - median(confirmed) if len(confirmed) >= 3 else None
    windows = []
    if day:
        end = date.fromisoformat(day)
        for period in (28,56,90):
            group = [v for d,v,_ in rows if 0 < (end-date.fromisoformat(d)).days <= period]
            if len(group)>=3:
                windows.append(dict(days=period,n=len(group),delta=current-median(group)))
    checks = leave + ([strict] if strict is not None else []) + [w['delta'] for w in windows]
    direction = lambda d: 1 if d >= threshold else -1 if d <= -threshold else 0
    consistent = sum(direction(d)==direction(diff) for d in leave)
    state = ('partial' if partial else 'sensitive' if any(direction(d)!=direction(diff) for d in checks)
             else 'limited' if strict is None else 'stable')
    return dict(n=len(values), confirmed=len(confirmed), delta=diff, strict=strict, state=state, windows=windows,
                low=min(leave), high=max(leave), consistent=consistent,
                changed=[r[0] for r,d in zip(rows,leave) if direction(d)!=direction(diff)])


def _range(values):
    bounds = quantiles(values, n=10, method='inclusive')
    return bounds[0], bounds[-1]


def _usable(row):
    return (not row.get('reason') and (row['section'].get('stoppedSeconds') or 0)<=5
            and all(row.get(k) is not None for k in ('avgHeartRate','paceSecondsPerKm','elevationGain'))
            and row['section'].get('movingPace') is not None)


def _match(a, b, key):
    if abs(a['elevationGain']-b['elevationGain'])>8:
        return False
    if key=='pace':
        return abs(a['avgHeartRate']-b['avgHeartRate'])<=5
    return (abs(a['paceSecondsPerKm']-b['paceSecondsPerKm'])<=10 and
            abs(a['section']['movingPace']-b['section']['movingPace'])<=10)


def personal_ranges(results, windows, cohort, partial):
    from .run_sections import role_confirmed
    totals = {k:[] for k in ('pulse','pace')}
    for window, data in zip(windows, results):
        if not data or window['tail'] or not _usable(data['anchor']):
            continue
        a = data['anchor']
        if a.get('intent') in (None,'undecided','intervals'):
            continue
        prior = sorted((r for r in data['candidates'] if r['id'] in cohort and r['id']!=a['id']
                        and r['date']<a['date'] and r.get('intent')==a['intent'] and _usable(r)),
                       key=lambda r:r['date'])
        left,right = window['startMeters'],window['endMeters']
        window['ranges'] = {}
        # Test each date against older dates only, within the available cohort.
        for key,field,threshold in [('pulse','avgHeartRate',3),('pace','paceSecondsPerKm',5)]:
            for i, target in enumerate(prior+[a]):
                sample = [(b['date'],b[field],b.get('planStatus')=='inferred' or role is None)
                          for b in prior[:i] if b['date']<target['date'] and _match(target,b,key)
                          and (role:=role_confirmed(target,b,left,right)) is not False]
                actual = target[field]
                if len(sample)<3:
                    continue
                values = [v for _,v,_ in sample]
                low,high = _range(values)
                if target is not a:
                    totals[key].append((target['date'],abs(actual-median(values)),low<=actual<=high))
                    continue
                check = stability(actual,sample,threshold,partial,target.get('planStatus')=='inferred',target['date'])
                window['ranges'][key] = dict(low=low,high=high,center=median(values),check=check,
                                              dates=[d for d,_,_ in sample])
    stats = {}
    for key,tests in totals.items():
        stats[key] = dict(tests=len(tests),dates=len({d for d,_,_ in tests}),
                          error=median(v for _,v,_ in tests) if tests else None,
                          inside=sum(flag for _,_,flag in tests))
    return stats


def demand_profile(report):
    """Group by purpose, volume and presence of a faster block where known."""
    anchor = report['anchor']
    distance = anchor.get('distanceMeters')
    intent = anchor.get('intent')
    if not distance or intent in (None,'undecided'):
        return None

    def fast(run):
        blocks = run.get('blocks')
        return any(b['kind'] in ('fast','progression') for b in blocks) if blocks else None

    def missing(day):
        if not day.get('entries'):
            return 'empty'
        if not day.get('complete'):
            return 'open'
        if day.get('estimated'):
            return 'estimated'
        if day.get('carbs') is None:
            return 'missing'
        return None

    rows, seen = [], set()
    for r in sorted(report['candidates'],key=lambda x:x['date'],reverse=True):
        if (r['id']==anchor['id'] or r['date']>=anchor['date'] or r['date'] in seen
                or r['intent']!=intent or r['type']!=anchor['type']
                or abs((r.get('distanceMeters') or 0)-distance)>.20*distance):
            continue
        if intent=='long' and None not in (fast(anchor),fast(r)) and fast(anchor)!=fast(r):
            continue
        rows.append(r)
        seen.add(r['date'])
    spans = []
    for days,key in [(1,'grams'),(2,'two')]:
        used, sample, issues = set(), [], []
        for r in [anchor]+rows:
            when = date.fromisoformat(r['date']).toordinal()
            stamps = set(range(when-days,when))
            if r is not anchor and stamps & used:
                continue
            value = fuel(r)[key]
            if value is not None or r is anchor:
                used.update(stamps)
            if value is None:
                for diary in r.get('food',[])[:days]:
                    reason = missing(diary)
                    if reason and diary.get('date') and not any(x['day']==diary['date'] for x in issues):
                        issues.append(dict(day=diary['date'],reason=reason,forRun=r['date']))
            elif r is not anchor:
                sample.append((r['date'],value,r.get('planStatus')=='inferred' or
                               intent=='long' and fast(r) is None))
        current = fuel(anchor)[key]
        center = median(v for _,v,_ in sample) if len(sample)>=3 else None
        check = stability(current,sample,max(30*days,.15*(center or 0)),
                          inferred=anchor.get('planStatus')=='inferred' or intent=='long' and fast(anchor) is None,
                          day=anchor['date'])
        spans.append(dict(days=days,current=current,center=center,check=check,
                          dates=[d for d,_,_ in sample],issues=issues))
    return dict(intent=intent,meters=distance,fast=fast(anchor),count=len(rows),spans=spans,
                unknownBlocks=sum(fast(r) is None for r in rows) if intent=='long' else 0)


def relative_peer(current, series, earlier):
    """Tier B is a separate, descriptive comparison. Never relax the exact match."""
    from .run_insights import efforts
    a = current['lap']

    def position(s, lap):
        numbers = [r['number'] for r in s['work'] if r['unit']==lap['unit']
                   and r['planned']==lap['planned'] and r['target']==lap['target']]
        if len(numbers)>=3:
            return (numbers.index(lap['number'])+1)/len(numbers)

    here = position(series,a)
    if here is None:
        return None, None
    nearest = None
    for row in efforts(earlier).values():
        b = row['lap']
        there = position(earlier,b)
        if there is None:
            continue
        limits = dict(phase=abs(here-there)*100/20,
                      duration=abs(a['seconds']-b['seconds'])/(.2*a['seconds']),
                      target=abs(a['target']-b['target'])/15,
                      pace=abs(a['pace']-b['pace'])/15,
                      pause=abs(row['pause']-current['pause'])/30)
        if current['mode']!=row['mode']:
            limits['mode']=10
        elif row['mode']=='active':
            limits['easyPace']=abs(current['recoveryPace']-row['recoveryPace'])/20
        worst=max(limits,key=limits.get)
        score=(limits[worst],sum(limits.values()))
        if nearest is None or score<nearest[0]:
            nearest=score,row,dict(here=here,there=there,limit=worst,
                gap=dict(phase=20,duration=20,target=15,pace=15,pause=30,mode=0,easyPace=20)[worst]*limits[worst])
    if not nearest:
        return None,None
    return (nearest[1] if nearest[0][0]<=1 else None),nearest[2]
