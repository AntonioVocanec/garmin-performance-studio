"""Join measured laps to an ordered workout. No classification by observed speed."""
from collections import OrderedDict, namedtuple
from secrets import token_hex
from hashlib import sha256
import json
from time import monotonic
from statistics import median
from .health import finite
from .run_structure import _TARGET
from .run_interval_fatigue import interval_fatigue
from .run_track import _chart_points


def instructions(data, run_id):
    if not isinstance(data, list) or len(data)!=1 or not isinstance(data[0],dict):
        return []
    w=data[0]
    if w.get('activityId') is not None and str(w['activityId'])!=str(run_id):
        return []
    steps=w.get('steps')
    if not isinstance(steps,list) or len(steps)>150:
        return []
    out=[]
    positions={}
    for i,step in enumerate(steps):
        if not isinstance(step,dict) or step.get('stepIndex',i)!=i:
            return []
        positions[i]=len(out)
        kind=step.get('durationType')
        n=finite(step.get('durationValue'))
        if n is None:
            return []
        if kind=='REPEAT_UNTIL_STEPS_CMPLT':
            count=finite(step.get('targetValue'))
            if n not in positions or n>=i or not count or not count.is_integer() or not 2<=count<=75:
                return []
            chunk=out[positions[n]:]
            if not chunk or len(out)+len(chunk)*(count-1)>150:
                return []
            out.extend(chunk*(int(count)-1))
            continue
        if kind not in ('TIME','DISTANCE') or not 0<n<=500000:
            return []
        role={'WARMUP':'warmup','COOLDOWN':'cooldown','RECOVERY':'recovery',
              'REST':'recovery','ACTIVE':'active'}.get(step.get('intensity'))
        if not role:
            return []
        targets=_TARGET.findall(str(step.get('notes') or step.get('name') or '')[:500].lower())
        pace=int(targets[0][0])*60+int(targets[0][1]) if len(targets)==1 else None
        out.append((role,kind,n,pace if pace and 60<=pace<=1800 else None))
    return out


def resolve(rows, steps):
    if not rows or len(steps)!=len(rows):
        return False
    for r,(role,unit,n,_) in zip(rows,steps):
        if role!=r['kind']:
            return False
        actual=r['seconds'] if unit=='TIME' else r['endMeters']-r['startMeters']
        limit=.1 if role in ('warmup','cooldown') else .05
        if abs(actual-n)>max(2 if unit=='TIME' else 5,limit*n):
            return False
    for r,(role,unit,n,pace) in zip(rows,steps):
        r.update(unit=unit,planned=n)
        if role=='active' and pace:
            r['target']=pace
    return True


def recovery(samples, start, end):
    """Difference between two observed edge windows, not average work HR minus rest HR."""
    if end-start<20:
        return None
    def edge(a,b):
        values=[p.hr for p in samples if a<=p.time<=b and p.hr and 40<=p.hr<=240]
        return median(values) if len(values)>=2 else None
    x,y=edge(start,start+8),edge(end-8,end)
    return round(x-y,1) if x is not None and y is not None else None


def fuel(run):
    food=(run.get('food') or [{}])[0]
    def grams(d):
        return d.get('carbs') if d.get('complete') and d.get('entries') and not d.get('estimated') else None
    def valid(k):
        return run.get(k) if k not in run.get('retained',[]) else None
    other=(run.get('food') or [])[1:2]
    g=grams(food)
    earlier=grams(other[0]) if other else None
    return dict(day=food.get('date'),secondDay=other[0].get('date') if other else None,
                secondGrams=earlier,grams=g,two=g+earlier if None not in (g,earlier) else None,
                sleep=valid('sleepSeconds'),hrv=valid('hrv'),load=valid('load'),ascent=valid('elevationGain'))


def lap_dynamics(chart, rows):
    """Use only chart samples inside a measured work lap with known units."""
    from bisect import bisect_right
    from .activity_quality import clock_value, columns, converter
    from .run_archive import DYNAMICS
    time, fields = columns(chart)
    if not time or not rows or any('_from' not in r or '_to' not in r for r in rows):
        return
    starts = [r['_from'] for r in rows]
    scale = {k:converter(k, fields[k]) for k in DYNAMICS}
    values = [{k:{} for k in DYNAMICS} for r in rows]
    for item in chart.get('activityDetailMetrics') or []:
        raw = item.get('metrics') if isinstance(item,dict) else None
        if not isinstance(raw,list) or len(raw)<=time[0]:
            continue
        clock = clock_value(raw[time[0]],time)
        if not clock:
            continue
        stamp = clock[1]+(starts[0] if clock[0]=='relative' else 0)
        i = bisect_right(starts,stamp)-1
        if i<0 or rows[i]['kind']!='active' or stamp>=rows[i]['_to']:
            continue
        for key,(low,high) in DYNAMICS.items():
            if scale[key] and fields[key][0]<len(raw):
                v = finite(raw[fields[key][0]])
                if v is not None and low<=v*scale[key]<=high:
                    values[i][key][stamp]=v*scale[key]
    for row,bucket in zip(rows,values):
        for key,points in bucket.items():
            if len(points)>=5 and max(points)-min(points)>=row['seconds']*.8:
                row[key]=round(median(points.values()),3)


def easier_numbers(work, links):
    """Include a final planned float only when it repeats the preceding alternation."""
    easy = {link['easy'] for link in links}
    if len(work)>=4:
        a,b,c,d = work[-4:]
        if (b['number'] in easy and c.get('rest') is None
                and all(b.get(k)==d.get(k) and a.get(k)==c.get(k) for k in ('planned','target','unit'))):
            easy.add(d['number'])
    return sorted(easy)


def rest_metrics(samples, row, pause):
    if not pause:
        return dict(restReason="none")
    dist = pause.get('endMeters',0)-pause.get('startMeters',0)
    mode = 'active' if dist>=max(10,pause['seconds']*.7) else 'still' if dist<=5 else 'mixed'
    result = dict(restKind=mode, restReason=None)
    if ('_to' not in row or '_from' not in pause or '_to' not in pause
            or abs(row['_to']-pause['_from'])>2
            or not -2 <= pause['_to']-pause['_from']-pause['seconds'] <= 1):
        result['restReason']='gap'
        return result
    end = {p.time:p.hr for p in (samples or ()) if row['_to']-8<=p.time<row['_to'] and p.hr and 40<=p.hr<=240}
    if len(end)>=2 and max(end)>=row['_to']-3:
        for t in (30,60,90):
            point = checkpoint(samples,pause,t)
            if point is not None:
                result['drop'+str(t)] = median(end.values())-point
    for t in (30,60,90):
        if pause['seconds']>=t and 'drop'+str(t) not in result:
            result['restReason']='boundary' if pause['_from']+t>pause['_to'] else 'samples'
            break
    return result


def series(rows,samples=()):
    def edge(r,first):
        if not samples or '_from' not in r or r['seconds']<20:
            return None
        a=r['_from'] if first else r['_to']-8
        values={p.time:p.hr for p in samples if a<=p.time<a+8 and p.hr and 40<=p.hr<=240}
        return median(values.values()) if len(values)>=2 else None
    work=[]
    signature=[]
    for i,r in enumerate(rows):
        if r['kind'] in ('warmup','cooldown'):
            continue
        signature.append((r['kind'],r.get('unit'),r.get('planned'),r.get('target')))
        if r['kind']!='active':
            continue
        pause=rows[i+1] if i+1<len(rows) and rows[i+1]['kind']=='recovery' else None
        drop=None
        rest=rest_metrics(samples,r,pause)
        if pause and samples and rest['restReason']!='gap':
            drop=recovery(samples,pause['_from'],pause['_to'])
        work.append(dict(**rest, **{k:r[k] for k in ('cadence','strideLength','power','groundContactTime') if k in r},
                         pulseCoverage=pulse_coverage(samples,r) if samples else None,
                         hr30=checkpoint(samples,r,30),hr60=checkpoint(samples,r,60),
                         startHR=edge(r,True),endHR=edge(r,False),number=len(work)+1,pace=r['pace'],pulse=r['pulse'],seconds=r['seconds'],
                         meters=round(r['endMeters']-r['startMeters'],2),target=r.get('target'),
                         unit=r.get('unit'),planned=r.get('planned'),
                         rest=pause['seconds'] if pause else None,drop=drop))
    if len(work)<2:
        return None
    groups={}
    for r in work:
        if r['unit']:
            key=(r['unit'],r['planned'],r['target'])
        else:
            # Unknown protocol: show measured rows only. Never assign fast/slow
            # roles or a duration target from actual pace or lap length.
            continue
        groups.setdefault(key,[]).append(r)
    trends=[]
    for group in groups.values():
        if len(group)<2:
            continue
        a,b=group[0],group[-1]
        dp=b['pace']-a['pace']
        dh=b['pulse']-a['pulse'] if a['pulse'] is not None and b['pulse'] is not None else None
        trends.append(dict(pattern=pattern(group),numbers=[x['number'] for x in group],pace=dp,pulse=dh,
                           similarPace=abs(dp)<=10,similarPulse=dh is not None and abs(dh)<=5))
    links=transitions(work)
    indices=[i for i,r in enumerate(rows) if r['kind']=='active']
    active=[rows[i] for i in indices]
    easy=easier_numbers(work,links)
    for number in easy:
        prev=work[number-2]
        if prev['rest'] is None:
            float_lap=active[number-1]
            prev.update(rest_metrics(samples,active[number-2],float_lap))
            prev.update(floatSeconds=float_lap['seconds'])
    for trend in trends:
        group=[work[n-1] for n in trend['numbers']]
        trend['fatigue']=interval_fatigue(group,rows,indices,easy)
    return dict(work=work,trends=trends,links=links,protocol=signature if groups else None)


def checkpoint(samples, row, offset):
    """Median of the last six seconds up to the mark, excluding the next lap."""
    if not samples or '_from' not in row or row['seconds'] < offset:
        return None
    t = row['_from'] + offset
    # Elapsed time cannot locate a timer checkpoint through a watch pause.
    # Garmin may end the lap at its last whole-second sample, before the
    # timer boundary. Never extend the sample window across that boundary.
    if t > row['_to'] or not -2 <= row['_to'] - row['_from'] - row['seconds'] <= 1:
        return None
    points = {p.time:p.hr for p in samples if t-6 <= p.time < t and p.hr and 40 <= p.hr <= 240}
    if len(points) < 2 or max(points) < t-3 or max(points)-min(points) < 1:
        return None
    return median(points.values())


def source_issue(reply):
    """Expose a bounded retry delay, never provider messages or identifiers."""
    if not isinstance(reply, dict):
        return 'unavailable'
    status = reply.get('status')
    if status == 429:
        return 'limited'
    if status in (408, 504):
        return 'timeout'
    if status == 503:
        return 'busy'
    if status == 404:
        return 'missing'
    if reply.get('freshness') == 'stale':
        return 'stale'
    if reply.get('partial'):
        return 'partial'
    return None if reply.get('ok') else 'unavailable'


def delay(reply):
    raw = reply.get('retryAfter') if isinstance(reply, dict) else None
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw)<=6:
        raw = int(raw)
    return raw if type(raw) is int and 0 < raw <= 86400 else None


def _plan(reader, run, rows, force=False):
    path = reader.paths(run['id']).get('workouts')
    if not path:
        return 'missing', None
    try:
        reply = reader.read(*path, True) if force else reader.read(*path)
        issue = source_issue(reply)
        if issue:
            return issue, delay(reply)
        data = reply.get('data')
        if not data:
            return 'missing', None
        if isinstance(data, list) and any(isinstance(w,dict) and w.get('activityId') is not None
                                          and str(w['activityId']) != str(run['id']) for w in data):
            return 'identity', None
        steps = instructions(data, run['id'])
        return ('ready' if resolve(rows, steps) else 'mismatch' if steps else 'partial'), None
    except TimeoutError:
        return 'timeout', None
    except (OSError, ValueError, OverflowError):
        return 'unavailable', None


_Pulse = namedtuple('_Pulse', 'time hr')


def _pulse(reader, run, rows, force=False):
    from .run_conditions import _valid_source
    path = reader.paths(run['id']).get('chart')
    if not path:
        return 'missing', (), None
    try:
        reply = reader.read(*path, True) if force else reader.read(*path)
        issue = source_issue(reply)
        if issue:
            return issue, (), delay(reply)
        chart = _valid_source(reply)
        if not chart or chart.get('pendingData'):
            return 'partial', (), None
        if str(chart.get('activityId')) != str(run['id']):
            return 'identity', (), None
        lap_dynamics(chart,rows)
        samples = tuple(_Pulse(p.time, p.hr) for p in _chart_points(chart, rows[0]['_from'])
                        if p.hr and 40 <= p.hr <= 240 and rows[0]['_from'] <= p.time < rows[-1]['_to'])
        return ('ready' if samples else 'missing'), samples, None
    except TimeoutError:
        return 'timeout', (), None
    except (ValueError, OSError, OverflowError):
        return 'unavailable', (), None


def _identity(run):
    return tuple(run.get(k) for k in ('id','date','type','intent','distanceMeters','durationSeconds'))


def _remember(reader, run, rows, samples, result):
    # Per-process, bounded cache. No coordinates, raw Garmin responses or diary.
    token = token_hex(16)
    with reader.lock:
        if not hasattr(reader, 'repeat_cache'):
            reader.repeat_cache = OrderedDict()
        cache = reader.repeat_cache
        now = monotonic()
        while cache and (len(cache) >= 48 or next(iter(cache.values()))[0] <= now):
            cache.popitem(last=False)
        cache[token] = (now+900, _identity(run), [dict(r) for r in rows], samples,
                        result['planState'], result['chartState'])
    result['snapshot'] = token


def _snapshot(reader, run, token):
    with reader.lock:
        saved = getattr(reader, 'repeat_cache', {}).get(token)
        if not saved or saved[0] <= monotonic() or saved[1] != _identity(run):
            return None
        return [dict(r) for r in saved[2]], *saved[3:]


def cached_series(reader, run, token):
    saved = _snapshot(reader, run, token)
    if saved is None:
        return None
    rows, samples, plan, pulse = saved
    current = series(rows, samples)
    current.update(planState=plan, chartState=pulse)
    return current


def pulse_coverage(samples, row):
    """Fraction of wall-clock seconds supported by a nearby pulse reading."""
    if '_from' not in row:
        return None
    start, end = row['_from'], row['_to']
    if end <= start or abs(end-start-row['seconds']) > 2:
        return None
    covered = 0.
    cursor = start
    for t in sorted({p.time for p in samples if start <= p.time < end and p.hr and 40 <= p.hr <= 240}):
        left, right = max(cursor,t-2.5), min(end,t+2.5)
        covered += max(0., right-left)
        cursor = max(cursor,right)
    return round(covered/(end-start),3)


def _archived_plan(reader,run,rows):
    """Reuse only an identified plan matching the entire current lap sequence."""
    if not hasattr(getattr(reader,'local',None),'read') or run.get('intent')!='intervals':
        return False
    saved=reader.local.read(run)
    steps=saved.get('steps') or []
    work=saved.get('work') or []
    actual=[r for r in rows if r['kind']=='active']
    if not steps or not work or len(work)!=len(actual) or len(steps)!=len(rows):
        return False
    if not all(isinstance(s,list) and len(s)==4 and s[1] in ('TIME','DISTANCE')
               and finite(s[2]) and s[2]>0 and (s[3] is None or finite(s[3])) for s in steps):
        return False
    signature=[s for s in steps if s[0] not in ('warmup','cooldown')]
    if sha256(json.dumps(signature).encode()).hexdigest()!=saved.get('protocol'):
        return False
    if any((w.get('seconds'),w.get('meters'))!=(r['seconds'],round(r['endMeters']-r['startMeters'],2))
           for w,r in zip(work,actual)):
        return False
    return resolve(rows,steps)


def read_series(reader, run, rows, *, with_recovery=False, reference=None, remember=False):
    if len(rows)<2 or sum(r['kind']=='active' for r in rows)<2:
        return None
    samples = ()
    plan_wait = pulse_wait = None
    plan_state = chart_state = 'unavailable'
    begin = monotonic()
    if hasattr(reader,'paths'):
        plan_state, plan_wait = _plan(reader, run, rows)
    if (remember and reference is None and plan_state in ('timeout','busy','unavailable','limited','stale')
            and _archived_plan(reader,run,rows)):
        plan_state='archived'
    planned = monotonic()
    if reference is not None:
        preview = series(rows)
        if comparison(reference, preview) != 'same':
            preview.update(planState=plan_state, chartState='skipped', retryAfter=dict(plan=plan_wait))
            if remember and hasattr(reader, 'lock'):
                _remember(reader, run, rows, (), preview)
            return preview
    if with_recovery and hasattr(reader, '_source'):
        chart_state, samples, pulse_wait = _pulse(reader, run, rows)
    loaded = monotonic()
    result = series(rows, samples)
    result.update(planState=plan_state, chartState=chart_state,
                  retryAfter=dict(plan=plan_wait, pulse=pulse_wait),
                  timing=dict(plan=round(1000*(planned-begin)), pulse=round(1000*(loaded-planned))))
    if remember and hasattr(reader, 'lock'):
        _remember(reader, run, rows, samples, result)
    return result


def repeat_source(reader, run, token, source):
    cached = _snapshot(reader, run, token)
    if cached is None:
        return None
    rows, samples, plan, pulse = cached
    start = monotonic()
    if source == 'terrain':
        values = terrain(reader.load(run), rows)
        return dict(terrain=values, elapsed=round(1000*(monotonic()-start)))
    if source == 'plan':
        for row in rows:
            for field in ('unit', 'planned', 'target'):
                row.pop(field, None)
        plan, wait = _plan(reader, run, rows, True)
    elif source == 'pulse':
        pulse, samples, wait = _pulse(reader, run, rows, True)
    else:
        raise ValueError('unknown source')
    state = plan if source == 'plan' else pulse
    elapsed = round(1000*(monotonic()-start))
    if state != 'ready':
        return dict(state=state, elapsed=elapsed, retryAfter=wait)
    result = series(rows, samples)
    result.update(planState=plan, chartState=pulse)
    _remember(reader, run, rows, samples, result)
    actual = [{k:v for k,v in row.items() if not k.startswith('_')} for row in rows]
    return dict(state=state, elapsed=elapsed, series=result, actual=actual)


def terrain(source, rows):
    """Clip the measured path to watch times, verify distance and time coverage independently."""
    from .run_progression import _projected_wind
    active = [r for r in rows if r['kind']=='active']
    legs = source.get('legs', ()) if source else ()
    projected = _projected_wind(source) if legs else ()
    result = []
    for i, row in enumerate(active, 1):
        meters = row['endMeters']-row['startMeters']
        distance = duration = climbed = head = elevation_m = wind_m = 0.
        count = 0
        for j, leg in enumerate(legs):
            overlap = min(row['_to'],leg.end)-max(row['_from'],leg.start)
            if overlap <= 0 or leg.meters <= 0 or leg.end-leg.start > 15:
                continue
            fraction = overlap/(leg.end-leg.start)
            d = leg.meters*fraction
            distance += d
            duration += overlap
            count += 1
            if leg.ascent is not None:
                climbed += leg.ascent*fraction
                elevation_m += d
            if j < len(projected) and projected[j] is not None:
                head += projected[j]*d
                wind_m += d
        valid = (count >= 5 and meters >= 100 and .90*meters <= distance <= 1.10*meters
                 and .90*row['seconds'] <= duration <= 1.10*row['seconds'])
        def fraction(n, base):
            return round(min(1., n/base),3) if base > 0 else None
        result.append(dict(number=i, durationCoverage=fraction(duration,row['seconds']),
                           elevationCoverage=fraction(elevation_m,distance), windCoverage=fraction(wind_m,distance),
                           valid=valid, coverage=round(min(1,distance/meters),3) if meters else 0,
                           ascent=round(climbed,2) if valid and elevation_m >= .90*distance else None,
                           head=round(head/wind_m,2) if valid and wind_m >= .90*distance else None))
    return result


def comparison(current,older):
    if not current or not older or not current['protocol'] or not older['protocol']:
        return 'unverified'
    if current['protocol']!=older['protocol']:
        return 'different'
    return 'same'


def pattern(group):
    """Equal-sized ends, omitting the centre of an odd series. Never infer goals."""
    half=len(group)//2
    first,last=group[:half],group[-half:]
    def middle(items,k):
        values=[x[k] for x in items if x[k] is not None]
        return median(values) if len(values)==len(items) else None
    def describe(items):
        return dict(pace=middle(items,'pace'),pulse=middle(items,'pulse'))
    result=dict(half=half,first=describe(first),last=describe(last),bands=None,streaks=[])
    if not group[0]['target']:
        return result
    bands={'fast':0,'slow':0,'hit':0}
    sections=[]
    for r in group:
        delta=r['pace']-r['target']
        band='fast' if delta < -5 else 'slow' if delta>5 else 'hit'
        bands[band]+=1
        if not sections or sections[-1]['band']!=band:
            sections.append(dict(band=band,start=r['number'],count=0))
        part=sections[-1]
        part.update(end=r['number'],count=part['count']+1)
        # Actual length, including variable-length timed repetitions.
        r['secondsOff']=delta*r['meters']/1000
    result.update(bands=bands,streaks=[s for s in sections if s['band']!='hit'])
    return result


def transitions(work):
    """Only explicit fast / easier / same fast tasks, with no rest in between."""
    links=[]
    for a,b,c in zip(work,work[1:],work[2:]):
        if not all(x['target'] for x in (a,b,c)) or b['target']<=a['target']:
            continue
        if a['rest'] is not None or b['rest'] is not None or not all(a[k]==c[k] for k in ('target','planned','unit')):
            continue
        links.append(dict(easy=b['number'],fast=c['number'],off=b['pace']-b['target'],
                          start=b['startHR'],end=b['endHR'],nextStart=c['startHR'],
                          nextPace=c['pace'],nextOff=c['pace']-c['target'],
                          hr30=c.get('hr30'),hr60=c.get('hr60'),nextPulse=c['pulse'],goal=c['target'],length=c['planned'],unit=c['unit'],
                          easyGoal=b['target'],easyLength=b['planned'],easyUnit=b['unit']))
    return links
