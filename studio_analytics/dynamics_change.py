"""Paired observations from the existing fixed-anchor, similar-pace cohort."""
from datetime import date
from statistics import median

from .performance_change import describe, MIN_DAYS, MIN_SPAN, MIN_AGREEMENT
from .running import DYNAMICS, measured, treadmill_context

METHOD = 'anchored-running-dynamics-change-v1'
CONTEXT = ('paceSecondsPerKm', 'avgHeartRate', 'distanceMeters', 'elevationGain')


def observed(row):
    return {key: measured(row, key) for key in (*CONTEXT, *DYNAMICS)}


def identity_status(left, right):
    if not left or not right:
        return 'unknown'
    return 'same' if left == right else 'different'


def pair_record(link, older, newer, belt_conditions):
    a, b = observed(older), observed(newer)
    sensors_a = older.get('confirmedMetricSources') or {}
    sensors_b = newer.get('confirmedMetricSources') or {}
    equipment = identity_status(treadmill_context(older)['equipmentId'] or older.get('confirmedEquipmentId'),
                                treadmill_context(newer)['equipmentId'] or newer.get('confirmedEquipmentId'))
    return dict(olderId=link['olderId'], newerId=link['newerId'],
                olderDate=link['olderDate'], newerDate=link['newerDate'], older=a, newer=b,
                contextDelta={k:b[k]-a[k] if a[k] is not None and b[k] is not None else None for k in CONTEXT},
                equipment=equipment, sources={k:identity_status(sensors_a.get(k),sensors_b.get(k)) for k in DYNAMICS},
                beltConditions=[belt_conditions.get(str(r['id']),'unknown') for r in (older,newer)])


def span(pairs, field):
    dates = [date.fromisoformat(p[field]) for p in pairs]
    return (max(dates)-min(dates)).days if dates else None


def metric_change(metric, pairs, complete, belt):
    coverage = dict(both=0,olderOnly=0,newerOnly=0,neither=0)
    indices, valid, before, after, differences, relative = [], [], [], [], [], []
    for i, pair in enumerate(pairs):
        a,b = pair['older'][metric], pair['newer'][metric]
        if a is None or b is None:
            coverage['neither' if a is b is None else 'olderOnly' if b is None else 'newerOnly'] += 1
            continue
        indices.append(i)
        valid.append(pair)
        before.append(a)
        after.append(b)
        differences.append(b-a)
        if a>0:
            relative.append(100*(b-a)/a)
    n = len(valid)
    coverage.update(both=n,total=len(pairs),percent=100*n/len(pairs) if pairs else None)
    old, new, diff = map(describe,(before,after,differences))
    center = diff['median'] if diff else None
    sign = (center>0)-(center<0) if center is not None else 0
    positive = sum(x>0 for x in differences)
    negative = sum(x<0 for x in differences)
    agree = (positive if sign>0 else negative if sign<0 else 0)/n if n else None
    probes = [median(differences[:i]+differences[i+1:]) for i in range(n)] if n>1 else []
    stable = all(sign*x>0 for x in probes) if probes and sign else None
    spans = [span(valid,k) for k in ('olderDate','newerDate')]
    reasons = []
    if n<MIN_DAYS: reasons.append('few_pairs')
    if any((v or 0)<MIN_SPAN for v in spans): reasons.append('short_span')
    if not complete: reasons.append('partial_archive')
    if diff and abs(center)<=max(old['mad'],new['mad'],diff['mad']): reasons.append('within_variability')
    if agree is not None and agree<MIN_AGREEMENT: reasons.append('mixed_direction')
    if stable is False: reasons.append('pair_sensitive')
    if any(p['equipment']=='different' or p['sources'][metric]=='different' for p in valid):
        reasons.append('equipment_change')
    if belt and any(s!='confirmed' for p in valid for s in p['beltConditions']):
        reasons.append('belt_context')
    status = ('unavailable' if not n else 'single_pair' if n==1 else 'descriptive' if reasons
              else 'mostly_higher' if sign>0 else 'mostly_lower')
    return dict(metric=metric,unit=DYNAMICS[metric],deltaUnit='pp' if metric=='verticalRatio' else DYNAMICS[metric],
                status=status,reasons=reasons,coverage=coverage,validPairIndices=indices,older=old,newer=new,
                differenceOfMedians=new['median']-old['median'] if n else None, pairedDifferences=differences,
                paired=diff,relativeMedianPercent=median(relative) if relative else None,relativeCount=len(relative),
                positive=positive,negative=negative,equal=n-positive-negative,agreement=agree,spanDays=spans,
                stability=dict(sameDirection=stable,minimum=min(probes,default=None),maximum=max(probes,default=None)))


def dynamics_report(history, runs):
    change = history['performanceChange']
    if change is None:
        return None
    cohort = next(g for g in change['groups'] if g['metric']=='avgHeartRate')
    members = next(g['accepted'] for g in history['groups'] if g['metric']=='avgHeartRate')
    conditions = {str(r['id']):r.get('conditions',{}).get('status','unknown') for r in members}
    records = {str(r['id']):r for r in runs}
    pairs = [pair_record(link,records[str(link['olderId'])],records[str(link['newerId'])],conditions)
             for link in cohort['matching']['pairs']]
    windows = [{key:cohort[k][key] for key in ('start','end','expected','covered')} for k in ('older','newer')]
    complete = all(w['covered']==w['expected'] for w in windows)
    belt = change['subtype']=='treadmill_running'
    return dict(method=METHOD,anchorId=change['anchorId'],policy=change['policy'],subtype=change['subtype'],
                interpretation='descriptive_only',windows=windows,basePairs=pairs,
                criteria=dict(paceSecondsPerKm=cohort['matching']['tolerance'],distanceFraction=change['limits']['distanceFraction'],
                              ascentMeters=change['limits']['ascentMeters'],uniqueDates=True),
                metrics=[metric_change(k,pairs,complete,belt) for k in DYNAMICS])
