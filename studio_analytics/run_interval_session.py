"""An interval comparison within one verified workout, independent of historical dates."""
from itertools import groupby
from statistics import median

from .health import finite
from .run_patterns import valid_pair

# Use the same displayed bands as run_interval_fatigue, not a physiological cutoff.
PACE_BAND = 5
PULSE_BAND = 5


def _halves(rows):
    n = len(rows)//2
    return rows[:n], rows[len(rows)-n:]


def _metric(rows, key, low, high):
    # Missing optional measurements remove the corresponding pair at BOTH ends.
    first, last = _halves(rows)
    paired = []
    for a,b in zip(first,last):
        v,w = finite(a.get(key)),finite(b.get(key))
        if v is not None and w is not None and low <= v <= high and low <= w <= high:
            paired.append((a['number'],b['number'],v,w))
    if len(paired) < 2:
        return None
    early = median(p[2] for p in paired)
    late = median(p[3] for p in paired)
    return dict(early=early,late=late,delta=round(late-early,9),n=len(paired),
                earlyNumbers=[p[0] for p in paired],lateNumbers=[p[1] for p in paired])


def _spacing(group, steps):
    """Compare only intervening gaps. A cooldown is never a measured recovery."""
    planned = []
    if steps:
        if any(not isinstance(s,(tuple,list)) or len(s)!=4 for s in steps):
            return False
        active = [i for i,s in enumerate(steps) if s[0]=='active']
        for left,right in zip(group,group[1:]):
            if right['number']>len(active):
                return False
            i,j = active[left['number']-1],active[right['number']-1]
            gap = steps[i+1:j]
            if len(gap)>1 or (gap and (not gap[0][1] or not gap[0][2])):
                return False
            planned.append(gap)
        if any(gap!=planned[0] for gap in planned):
            return False

    types, durations, paces = [], [], []
    for i,(left,right) in enumerate(zip(group,group[1:])):
        float_lap = left.get('floatAfter')
        kind = left.get('restKind')
        if left.get('restReason')=='gap':
            return False
        if left.get('floatSeconds') is not None:
            if (not float_lap or left.get('rest') or float_lap.get('rest')
                    or right['number']!=left['number']+2 or right['mode']!='float'
                    or float_lap['target']<=left['target'] or float_lap.get('restReason')=='gap'):
                return False
            paces.append(float_lap['pace'])
            mode = ('active',kind,float_lap['unit'],float_lap['planned'],float_lap['target'])
        elif left.get('rest') is not None:
            if right['number']!=left['number']+1:
                return False
            mode = ('recovery',kind)
        else:
            if right['number']!=left['number']+1 or right['mode']!='continuous':
                return False
            mode = ('continuous',)
        if planned and mode[0]!=(planned[i][0][0] if planned[i] else 'continuous'):
            return False
        if mode[0]!='continuous':
            duration = finite(left.get('recovery'))
            if kind not in ('active','still') or not duration or duration<0:
                return False
            durations.append(duration)
        types.append(mode)
    return (len(set(types))==1 and (not durations or max(durations)-min(durations)<=5)
            and (not paces or max(paces)-min(paces)<=10))


def _rise(late, pace, pulse):
    previous = None
    for lap in late:
        if (abs(lap['pace']-pace)<=PACE_BAND+1e-9
                and lap['pulse']-pulse>PULSE_BAND+1e-9):
            if previous is not None:
                return previous
            previous = lap['number']
        else:
            previous = None
    return None


def session(work, steps):
    """Select by plan and length only, never by the magnitude of an observed change."""
    result = dict(status='short',early=[],late=[],workBefore=None,pace=None,pulse=None,
                  startHR=None,endHR=None,power=None,drop30=None,drop60=None,
                  paceBand=None,pulseBand=None,firstRise=None)
    def task(lap):
        return lap['unit'],lap['planned'],lap['target']
    group = max((list(rows) for _,rows in groupby(work,task)),key=len,default=[])
    if len(group)<4:
        return result
    early,late = _halves(group)
    result.update(early=[r['number'] for r in early],late=[r['number'] for r in late],
                  workBefore=late[0]['prior'])
    if any(r['seconds']<20 or ('meters' in r and (finite(r['meters']) or 0)<50) for r in group):
        return dict(result,status='pulse')
    if any(not .9 <= (finite(r.get('pulseCoverage')) or 0) <= 1
           or not valid_pair(r['pace'],r.get('pulse')) for r in early+late):
        return dict(result,status='pulse')

    pace = _metric(group,'pace',90,900)
    pulse = _metric(group,'pulse',40,240)
    result.update(pace=pace,pulse=pulse,startHR=_metric(group,'startHR',40,240),
                  endHR=_metric(group,'endHR',40,240),power=_metric(group,'power',1,2000))
    if not _spacing(group,steps):
        return dict(result,status='rest')
    for seconds in (30,60):
        key = 'drop'+str(seconds)
        # Keep the original order, including a placeholder for too-short rests.
        rests = [r if (r.get('recovery') or 0)>=seconds else dict(number=r['number'])
                 for r in group[:-1]]
        result[key] = _metric(rests,key,-200,200)
    result.update(status='ok',
                  paceBand='faster' if pace['delta'] < -PACE_BAND else
                           'slower' if pace['delta'] > PACE_BAND else 'similar',
                  pulseBand='lower' if pulse['delta'] < -PULSE_BAND else
                            'higher' if pulse['delta'] > PULSE_BAND else 'similar',
                  firstRise=_rise(late,pace['early'],pulse['early']))
    return result
