"""Descriptive change within the already classified, fixed-anchor history."""
from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from .running import measured
from .training import quantile

METHOD = 'anchored-performance-change-v1'
MIN_DAYS, MIN_SPAN, MIN_PAIRS = 5, 14, 3
MIN_AGREEMENT = 0.75
RULES = {'paceSecondsPerKm': ('avgHeartRate', 5, 2),
         'avgHeartRate': ('paceSecondsPerKm', 3, 5)}


def describe(values):
    if not values:
        return None
    center = median(values)
    q1, q3 = (quantile(values, p) for p in (0.25, 0.75))
    return dict(median=center, minimum=min(values), maximum=max(values), q1=q1, q3=q3,
                iqr=q3-q1, mad=median(abs(x-center) for x in values))


def window(rows, metric, companion, start, end, covered):
    days = defaultdict(list)
    for row in rows:
        if start <= row['date'] <= end and measured(row, metric) is not None:
            days[row['date']].append(row)
    daily = []
    context = defaultdict(list)
    for day, entries in sorted(days.items()):
        daily.append(dict(date=day, value=median(measured(r, metric) for r in entries),
                          activityIds=[r['id'] for r in entries]))
        for field in (companion, 'distanceMeters', 'elevationGain'):
            values = [v for r in entries if (v := measured(r, field)) is not None]
            if values:
                context[field].append(median(values))
    dates = sorted(days)
    span = (date.fromisoformat(dates[-1])-date.fromisoformat(dates[0])).days if dates else None
    return dict(start=start, end=end, activities=sum(map(len, days.values())), dates=len(days),
                first=dates[0] if dates else None, last=dates[-1] if dates else None, spanDays=span,
                covered=sum(start <= d <= end for d in covered), expected=42, daily=daily,
                stats=describe([d['value'] for d in daily]),
                context={k:describe(v) for k,v in context.items()})


def strict_pairs(older, newer, metric, companion, tolerance, belt):
    candidates = []
    for a in older:
        for b in newer:
            difference = abs(a[companion]-b[companion])
            distance = abs(a['distanceMeters']-b['distanceMeters']) / ((a['distanceMeters']+b['distanceMeters'])/2)
            if difference > tolerance or distance > 0.05:
                continue
            cost = difference/tolerance + distance/0.05
            if not belt:
                ascent = abs(a['elevationGain']-b['elevationGain'])
                if ascent > 10:
                    continue
                cost += ascent/10
            key = cost, a['date'], b['date'], str(a['id']), str(b['id'])
            candidates.append((key,a,b))
    used = set()
    pairs = []
    for _,a,b in sorted(candidates,key=lambda x:x[0]):
        if a['date'] in used or b['date'] in used:
            continue
        used.update((a['date'],b['date']))
        pairs.append(dict(olderId=a['id'],newerId=b['id'],olderDate=a['date'],newerDate=b['date'],
                          delta=b[metric]-a[metric]))
    return pairs


def compare(group, bounds, covered, belt):
    metric = group['metric']
    companion, threshold, tolerance = RULES[metric]
    rows = group['accepted']
    old, new = [window(rows,metric,companion,lo,hi,covered) for lo,hi in bounds]
    a,b = ([d['value'] for d in w['daily']] for w in (old,new))
    delta = new['stats']['median']-old['stats']['median'] if a and b else None
    sign = 0 if not delta else (1 if delta>0 else -1)
    pairs_total = len(a)*len(b)
    matches = sum(sign*(y-x)>0 for x in a for y in b)
    agreement = matches/pairs_total if pairs_total else None
    probes = []
    if len(a)>1 and len(b)>1:
        probes = [median(b)-median(a[:i]+a[i+1:]) for i in range(len(a))]
        probes += [median(b[:i]+b[i+1:])-median(a) for i in range(len(b))]
    # A probe cannot overturn a practical change that was absent in the full sample.
    stable = all(sign*p >= threshold for p in probes) if probes and abs(delta) >= threshold else None
    older,newer = ([r for r in rows if w['start']<=r['date']<=w['end']] for w in (old,new))
    pairs = strict_pairs(older,newer,metric,companion,tolerance,belt)
    paired_delta = median(p['delta'] for p in pairs) if pairs else None
    context_delta = (new['context'][companion]['median']-old['context'][companion]['median']) if a and b else None
    reasons = []
    basic, magnitude, context = [], [], []
    if min(len(a),len(b)) < MIN_DAYS: basic.append('few_dates')
    if min(old['spanDays'] or 0,new['spanDays'] or 0)<MIN_SPAN: basic.append('short_span')
    if min(old['covered'],new['covered'])<42: basic.append('partial_archive')
    if delta is not None:
        if abs(delta)<threshold: magnitude.append('small_change')
        if abs(delta)<=max(w['stats']['mad'] for w in (old,new)): magnitude.append('within_mad')
        if agreement<MIN_AGREEMENT: magnitude.append('low_agreement')
    if len(pairs)<MIN_PAIRS: context.append('few_matches')
    elif paired_delta*sign<threshold: context.append('matched_difference')
    if context_delta is not None and abs(context_delta)>tolerance: context.append('companion_shift')
    statuses = {r.get('conditions',{}).get('status','unknown') for r in older+newer}
    if belt and statuses-{'confirmed'}: context.append('different_belt' if 'different' in statuses else 'unknown_belt')
    if delta is None: reasons.append('missing_period')
    reasons.extend(basic+magnitude)
    if stable is False: reasons.append('leave_one_out')
    reasons.extend(context)
    if delta is None: status='insufficient_data'
    elif basic: status='descriptive_difference'
    elif magnitude: status='no_clear_change'
    elif stable is not True: status='boundary_or_sample_sensitive'
    elif context: status='context_limited'
    else: status='consistent_lower_values' if sign<0 else 'consistent_higher_values'
    return dict(metric=metric,older=old,newer=new,delta=delta,absolute=abs(delta) if delta is not None else None,
                percent=100*delta/old['stats']['median'] if delta is not None and old['stats']['median'] else None,
                threshold=threshold, agreement=agreement, agreeingPairs=matches,totalPairs=pairs_total,
                sensitivity=dict(count=len(probes),stable=stable,
                                 results=[dict(omittedDate=d['date'],delta=p) for d,p in zip(old['daily']+new['daily'],probes)],
                                 minimum=min(probes,default=None),maximum=max(probes,default=None)),
                matching=dict(pairs=pairs,medianDelta=paired_delta,companionDelta=context_delta,tolerance=tolerance),
                status=status,reasons=reasons)


def change_report(history, coverage):
    day = date.fromisoformat(history['end'])
    bounds = [(str(day-timedelta(days=i)),str(day-timedelta(days=j))) for i,j in ((84,43),(42,1))]
    belt = history['anchor']['type']=='treadmill_running'
    if belt and 'treadmillContext' not in history:
        return None
    return dict(method=METHOD,anchorId=history['anchor']['id'],subtype=history['anchor']['type'],
                policy=history['method'],criteria=history['criteria'],interpretation='descriptive_only',
                limits=dict(minDates=MIN_DAYS,minSpanDays=MIN_SPAN,minPairs=MIN_PAIRS,agreement=MIN_AGREEMENT,
                            distanceFraction=0.05,ascentMeters=None if belt else 10),
                limitations=history['limitations'],groups=[compare(g,bounds,coverage,belt) for g in history['groups']])
