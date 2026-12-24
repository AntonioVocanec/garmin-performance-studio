"""Descriptive phase comparison from saved native measurements; never a source reader."""
from collections import defaultdict
from .health import finite
from .run_similarity import _task
from .run_similarity_segments import compare_segments

KINDS = {'warmup', 'active', 'recovery', 'cooldown'}
WATCH_KINDS = {'ACTIVE':'active','WARMUP':'warmup','COOLDOWN':'cooldown',
               'REST':'recovery','RECOVERY':'recovery',
               'INTERVAL_ACTIVE':'active','INTERVAL_WARMUP':'warmup','INTERVAL_COOLDOWN':'cooldown',
               'INTERVAL_REST':'recovery','INTERVAL_RECOVERY':'recovery'}


def _n(value, lower, upper):
    n = finite(value) if type(value) in (int, float) else None
    return n if n is not None and lower <= n <= upper else None


def _read(data):
    source = data.get('actualBlocks')
    if not isinstance(source, list) or not 1 <= len(source) <= 150:
        return []
    out, edge = [], 0
    for raw in source:
        if not isinstance(raw, dict) or raw.get('kind') not in KINDS:
            return []
        a,b = (_n(raw.get(k), 0, 500000) for k in ('startMeters','endMeters'))
        sec = _n(raw.get('seconds'), .001, 604800)
        if a is None or b is None or sec is None or abs(a-edge)>.02 or b<a or (a==b and raw['kind']!='recovery'):
            return []
        distance=b-a
        pace=1000*sec/distance if distance else None
        out.append(dict(kind=raw['kind'],meters=round(distance,3),seconds=sec,
                        pace=_n(pace,90,900),pulse=None,pulseSource=None))
        edge=b
    return out


def _exact(phase, meters, seconds):
    return _n(meters,0,500000) is not None and _n(seconds,.001,604800) is not None and (
           abs(phase['meters']-meters)<=.5 and abs(phase['seconds']-seconds)<=.25)


def _legacy_pulse(phases,data):
    if not data.get('protocol'):
        return
    work=data.get('work')
    active=[p for p in phases if p['kind']=='active']
    if not isinstance(work,list) or len(work)!=len(active) or not all(isinstance(w,dict) and w.get('number')==i and
            _exact(p,w.get('meters'),w.get('seconds')) for i,(p,w) in enumerate(zip(active,work),1)):
        return
    for p,w in zip(active,work):
        # The strict archive only stores resolved series; any explicit low coverage still wins.
        value=_n(w.get('pulse'),40,240)
        coverage=w.get('pulseCoverage')
        if value is not None and (coverage is None or _n(coverage,.9,1) is not None):
            p.update(pulse=value,pulseSource='archiveWork')


def _mcp_pulse(phases,data,scope):
    if scope is None:
        return
    from .mcp_activity_refresh import bound_record
    entry=bound_record(data,scope)
    attempts=entry.get('attempts',{})
    recorded=entry.get('splits')
    if (not isinstance(attempts,dict) or not isinstance(attempts.get('splits'),dict)
            or attempts['splits'].get('state')!='verified' or not isinstance(recorded,list)
            or not len(phases)<=len(recorded)<=1000):
        return
    numbers=[r.get('lap') for r in recorded if isinstance(r,dict)]
    if not len(numbers)==len(recorded) or not all(type(n) is int for n in numbers) or any(b<=a for a,b in zip(numbers,numbers[1:])):
        return
    found,index=[],0
    # Match the entire measured sequence by role, distance and duration. No
    # arbitrary time window, incomplete joins, or nearest-neighbour matching.
    for phase in phases:
        meters=seconds=weight=0
        complete=True
        count=0
        for r in recorded[index:]:
            m=_n(r.get('distanceMeters'),0,500000)
            t=_n(r.get('durationSeconds'),.001,604800)
            if WATCH_KINDS.get(r.get('intensity'))!=phase['kind'] or m is None or t is None:
                return
            meters+=m;seconds+=t;count+=1;index+=1
            pulse=_n(r.get('avgHeartRate'),40,240)
            if pulse is None:
                complete=False
            else:
                weight+=pulse*t
            if _exact(phase,meters,seconds):
                found.append((weight/seconds if complete else None,count))
                break
            if meters>phase['meters']+.5 or seconds>phase['seconds']+.25:
                return
        else:
            return
    if index!=len(recorded) or len(found)!=len(phases):
        return
    for phase,(pulse,count) in zip(phases,found):
        if pulse is not None and phase['pulse'] is None:
            phase.update(pulse=pulse,pulseSource='recordedSplit' if count==1 else 'weightedSplits')


def _parts(phases):
    groups=defaultdict(list)
    work=[]
    for phase in phases:
        kind=phase['kind']
        if kind=='active':
            work.append(phase)
        else:
            groups[kind,len(work) if kind=='recovery' else 0].append(phase)
    return work,groups


def _group(first,second,kind,after,combine=True):
    # Multiple warmups/cooldowns are presented separately rather than pretending
    # their grouping is equivalent. Rest groups match only in the same position.
    if kind!='recovery' and (len(first)>1 or len(second)>1):
        combine=False
    for i in range(max(len(first),len(second))):
        a,b=first[i] if i<len(first) else None,second[i] if i<len(second) else None
        if combine or not (a and b):
            yield dict(kind=kind,number=i+1,after=after,first=a,second=b)
        else:
            yield dict(kind=kind,number=i+1,after=after,first=a,second=None)
            yield dict(kind=kind,number=i+1,after=after,first=None,second=b)


def phase_comparison(first,second,left,right,mcp_scope=None):
    if (first.get('type')!=second.get('type') or first['plan']['intent']!='intervals'
            or second['plan']['intent']!='intervals'):
        return None
    label,other=_task(first),_task(second)
    if not label or not other or label.casefold()!=other.casefold() or compare_segments(left,right) is not False:
        return None
    a,b=_read(left),_read(right)
    if not a or not b:
        return None
    aw,ag=_parts(a);bw,bg=_parts(b)
    if not aw or not bw:
        return None
    for phases,source in ((a,left),(b,right)):
        _legacy_pulse(phases,source)
        _mcp_pulse(phases,source,mcp_scope)
    rows=list(_group(ag['warmup',0],bg['warmup',0],'warmup',0))
    rows.extend(_group(ag['recovery',0],bg['recovery',0],'recovery',0))
    pairs=0
    for i in range(max(len(aw),len(bw))):
        x,y=aw[i] if i<len(aw) else None,bw[i] if i<len(bw) else None
        number=i+1
        # The fallback intentionally matches only observed kilometre-length
        # work; timed/other-length mixed sessions remain unpaired here.
        paired=bool(x and y and all(950<=p['meters']<=1050 for p in (x,y))
                    and abs(x['meters']-y['meters'])<=50)
        if paired or not (x and y):
            rows.append(dict(kind='active',number=number,after=number,first=x,second=y))
            pairs+=paired
        else:
            rows.extend([dict(kind='active',number=number,after=number,first=x,second=None),
                         dict(kind='active',number=number,after=number,first=None,second=y)])
        rows.extend(_group(ag['recovery',number],bg['recovery',number],'recovery',number,combine=paired))
    rows.extend(_group(ag['cooldown',0],bg['cooldown',0],'cooldown',0))
    return dict(rows=rows,firstWork=len(aw),secondWork=len(bw),pairedWork=pairs)