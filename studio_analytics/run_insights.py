"""Derived evidence. Never persist an inferred purpose or assign planned splits from pace."""
from collections import Counter
from datetime import date
from statistics import median
import re

from .health import finite
from .run_repeats import fuel


def named_task(name):
    text = (name or '')[:500].lower()
    labels = {'easy': r'easy run|lagano trčanje', 'recovery': r'recovery run|rastrčavanje',
              'long': r'long run|dužina', 'tempo': r'tempo|threshold',
              'intervals': r'intervals?|intervali|repeats?|fartlek|pyramid'}
    keys = [k for k, pattern in labels.items() if re.search(r'\b(?:'+pattern+r')\b', text)]
    if len(keys) != 1 or re.search(r'\b(?:race|trial|utrka|warm[ -]?up|cool[ -]?down)\b', text):
        return None
    return keys[0]


def classify_name(run, plan, previous):
    if plan['manual'] or plan['intent'] != 'undecided':
        return
    name = str(run.get('name') or '')[:500].lower()
    kind = named_task(name)
    if not kind:
        return
    # Explicit labels only. A fast run, a long distance or a high HR alone tells us no intent.
    day = date.fromisoformat(run['date'])
    stamp = re.search(r'\bw\d{1,3}\s+(mon|tue|wed|thu|fri|sat|sun)\b', name)
    scheduled = stamp and stamp[1] == ('mon','tue','wed','thu','fri','sat','sun')[day.weekday()]
    lengths = {float(n.replace(',', '.'))*1000 for n in re.findall(r'(?<![\d.,])(\d{1,3}(?:[.,]\d+)?)\s*km\b', name)}
    meters, seconds = finite(run.get('distanceMeters')), finite(run.get('durationSeconds'))
    valid = meters and seconds and 0 < meters <= 500000 and 90 <= seconds*1000/meters <= 1200
    close = len(lengths)==1 and valid and any(abs(meters-m)<=.10*m for m in lengths)
    conflict = previous and any(k != kind for k in previous)
    structured = scheduled and (close or (kind=='intervals' and re.search(r'\bintervals\b', name)))
    high = (valid and plan['status']=='missing' and not conflict and (structured or
            (close and not stamp and len(previous)>=2)))
    if high:
        plan.update(status='inferred', intent=kind, source='activityName',
                    evidence='schedule' if scheduled else 'history')
    else:
        plan.update(suggestion=kind, evidence='conflict' if conflict or plan['status']!='missing'
                    else 'distance' if lengths and not close else 'label')


def annotate_names(records):
    # Only strictly earlier manual examples can support a suggestion.
    examples = {}
    for run in records:
        if run['plan']['manual']:
            examples.setdefault(named_task(run.get('name')), []).append((run['date'],run['plan']['intent']))
    for run in records:
        examples_for_kind = examples.get(named_task(run.get('name')), [])
        classify_name(run, run['plan'], [kind for day,kind in examples_for_kind if day<run['date']])


def efforts(series):
    """Match the accumulated fast work, without using HR to choose a peer."""
    if not series or not series.get('protocol'):
        return {}
    easy = {x['easy'] for x in series.get('links', [])}
    work = series['work']
    meters = seconds = active = rest = 0.
    result = {}
    for i, lap in enumerate(work):
        prev = work[i-1] if i else None
        if lap['number'] in easy:
            active += lap['seconds']
            continue
        if meters and prev and lap.get('target') and lap.get('planned') and lap.get('pace'):
            mode = 'active' if prev['number'] in easy else 'rest' if prev['rest'] else 'continuous'
            result[lap['number']] = dict(lap=lap, meters=meters, seconds=seconds, mode=mode,
                pause=prev['seconds'] if mode=='active' else prev['rest'] or 0,
                recoveryPace=prev['pace'] if mode=='active' else None, active=active, rest=rest)
        meters += lap['meters']
        seconds += lap['seconds']
        rest += lap['rest'] or 0
    return result


def peer(current, earlier):
    if not current:
        return None, 'selected'
    a = current['lap']
    reason = 'task'
    matches = []
    for row in efforts(earlier).values():
        b = row['lap']
        if (a['unit']!=b['unit'] or a['planned']!=b['planned'] or abs(a['target']-b['target'])>5
                or abs(a['pace']-b['pace'])>5):
            continue
        if reason == 'task':
            reason = 'work'
        fractions = [abs(current[k]-row[k])/max(current[k],row[k]) for k in ('meters','seconds')]
        if max(fractions)>.10:
            continue
        reason = 'recovery'
        if (row['mode']!=current['mode'] or abs(row['pause']-current['pause'])>10
                or any(abs(row[k]-current[k])>max(15,.15*max(row[k],current[k])) for k in ('active','rest'))
                or (row['mode']=='active' and abs(row['recoveryPace']-current['recoveryPace'])>10)):
            continue
        matches.append((sum(fractions),abs(a['pace']-b['pace']),b['number'],row))
    if not matches:
        return None, reason
    return min(matches)[-1], None


def peer_report(core, reader, report, series, number, batch):
    from .run_review import earlier_intervals, watch
    from .run_repeats import read_series, _pulse, series as with_samples
    current = efforts(series).get(number)
    eligible = sorted(earlier_intervals(report),key=lambda r:r['date'],reverse=True)
    rows = []
    if current:
        for run in eligible[batch*4:batch*4+4]:
            record = dict(day=run['date'], inferred=run.get('planStatus')=='inferred')
            rows.append(record)
            laps, status = watch(core,run,[])
            if status!='ready':
                record['reason'] = status
                continue
            older = read_series(reader,run,laps)
            if not older or not older['protocol']:
                record['reason'] = (older or {}).get('planState') or 'plan'
                continue
            chosen, reason = peer(current, older)
            if reason:
                from .run_baseline import relative_peer
                chosen, comparison = relative_peer(current,series,older)
                record.update(comparison=comparison, exactReason=reason)
                if not chosen:
                    record['reason'] = reason
                    continue
                record['tier'] = 'B'
            else:
                record['tier'] = 'A'
            # Only request pulse after the task, previous work and rest all match.
            status, samples, _ = _pulse(reader,run,laps,False)
            if status!='ready':
                record['reason'] = status
                continue
            prior = with_samples(laps,samples)['work'][chosen['lap']['number']-1]
            now = current['lap']
            point = 60 if min(now['seconds'],prior['seconds'])>=60 else 30
            mark = 'hr'+str(point)
            if any(x.get('startHR') is None or x.get(mark) is None or x['seconds']<point for x in (now,prior)):
                record['reason'] = 'pulse'
                continue
            start = now['startHR']-prior['startHR']
            end = now[mark]-prior[mark]
            record.update(number=prior['number'],meters=chosen['meters'],seconds=chosen['seconds'],
                          pace=prior['pace'],pause=chosen['pause'],point=point,start=start,end=end,rise=end-start)
    return dict(number=number,selected={k:v for k,v in current.items() if k!='lap'} if current else None,
                rows=rows,total=len(eligible),more=bool(current and (batch+1)*4<len(eligible)))


def scan(kilometers):
    """Compare with the first two valid km of a single continuous task, excluding km one."""
    baseline, streak, best, last = [], [], None, None
    tested = 0
    for r in kilometers:
        if not r or r['block']!=last:
            baseline, streak = [], []
        if not r:
            continue
        last = r['block']
        if len(baseline)<2:
            baseline.append(r)
            continue
        tested += 1
        diff = {k:r[k]-median([x[k] for x in baseline]) for k in ('pace','moving','pulse','ascent')}
        if diff['pulse']>=5 and max(abs(diff['pace']),abs(diff['moving']))<=8:
            kind = 'pulse'
        elif min(diff['pace'],diff['moving'])>=10 and diff['pulse']>=-3:
            kind = 'pace'
        else:
            streak = []
            continue
        if streak and streak[-1]['kind']!=kind:
            streak = []
        streak.append(dict(diff,kind=kind,km=r['km'],target=r.get('target')))
        if len(streak)>=2 and (not best or best['start']==streak[0]['km']):
            best = dict(start=streak[0]['km'],end=r['km'],kind=kind,base=baseline[0]['km'],
                        targetGap=median([x['target'] for x in streak]) if r.get('target') is not None else None,
                        **{k:median([x[k] for x in streak]) for k in ('pulse','pace','ascent')})
    return dict(event=best,tested=tested,valid=sum(bool(r) for r in kilometers),total=len(kilometers))


def drift(reader, anchor, actual):
    from .run_sections import compare_sections
    # Reuse the already loaded finish trace; never request another route here.
    if not hasattr(reader,'cached') or anchor['intent'] not in ('easy','long','tempo','recovery'):
        return None
    source = reader.cached(anchor)
    if not source or not source.get('legs'):
        return None
    blocks = anchor.get('blocks') or (actual if len(actual)>1 else [])
    km = []
    for i in range(1,min(100,int(anchor['distanceMeters']//1000))):
        block = next((b for b in blocks if b['startMeters']<=i*1000+5 and b['endMeters']>=(i+1)*1000-5),None)
        if blocks and (not block or block['kind'] in ('warmup','recovery','cooldown','progression')):
            km.append(None)
            continue
        row = compare_sections(None,dict(anchor=anchor,candidates=[],day=anchor['date']),i*1000,1000,
                               sources={anchor['id']:source})['anchor']
        if row.get('reason') or row['section']['movingPace'] is None or (row['section']['stoppedSeconds'] or 0)>5:
            km.append(None)
            continue
        target = (block or {}).get('targetPace') or (block or {}).get('target')
        km.append(dict(km=i+1,block=(block or {}).get('startMeters',0),pace=row['paceSecondsPerKm'],
                       pulse=row['avgHeartRate'],moving=row['section']['movingPace'],ascent=row['elevationGain'],
                       target=row['paceSecondsPerKm']-target if target else None))
    result = scan(km)
    result['structured'] = bool(blocks)
    return result


def intake_pairs(report, days, outcome):
    """Match earlier independent dates on conditions before inspecting their outcome."""
    anchor = report['anchor']
    key = 'grams' if days==1 else 'two'
    intake = fuel(anchor)[key]
    candidates = []
    skipped = Counter()
    seen = set()
    for r in sorted(report['candidates'],key=lambda x:x['date'],reverse=True):
        if (r['date']>=anchor['date'] or r['id']==anchor['id'] or r['type']!=anchor['type']
                or r['intent']!=anchor['intent'] or r['intent'] in ('undecided','intervals')):
            continue
        if r['date'] in seen:
            continue
        seen.add(r['date'])
        values = fuel(r)
        if values[key] is None:
            skipped['diary'] += 1
            continue
        if (r.get('reason') not in (None,'distance') or None in (values['load'],values['sleep'],values['ascent'],
                r.get('avgHeartRate'),r.get('paceSecondsPerKm'),r.get('distanceMeters'))):
            skipped['context'] += 1
            continue
        candidates.append(dict(id=r['id'],day=r['date'],grams=values[key],load=values['load'],sleep=values['sleep'],
            ascent=values['ascent'],meters=r['distanceMeters'],pulse=r['avgHeartRate'],pace=r['paceSecondsPerKm'],
            inferred=r.get('planStatus')=='inferred'))
    options = []
    gates = {'ascent':20,'sleep':3600,'load':30, **({'pace':8} if outcome=='pulse' else {'pulse':3})}
    for i, a in enumerate(candidates):
        for b in candidates[i+1:]:
            small, large = sorted((a,b),key=lambda r:r['grams'])
            if large['grams']-small['grams'] < max(30*days,.15*large['grams']):
                continue
            gaps = [abs(a[k]-b[k])/limit for k,limit in gates.items()]
            gaps.append(abs(a['meters']-b['meters'])/(.1*max(a['meters'],b['meters'])))
            if max(gaps)<=1:
                options.append((sum(gaps),small,large))
    pairs, used = [], set()
    for _,lo,hi in sorted(options,key=lambda row:row[0]):
        stamps = {date.fromisoformat(x['day']).toordinal()-i for x in (lo,hi) for i in range(1,days+1)}
        if used.intersection(stamps) or len(stamps)!=2*days:
            continue
        used.update(stamps)
        pairs.append(dict(low=lo,high=hi,delta=lo[outcome]-hi[outcome]))
    values = [r['delta'] for r in pairs]
    center = median(values) if values else None
    limit = 3 if outcome=='pulse' else 5
    stable = len(values)>=3 and abs(center)>=limit and all(
        median(values[:i]+values[i+1:])*(1 if center>0 else -1)>=limit for i in range(len(values)))
    return dict(days=days,metric=outcome,intake=intake,available=len(candidates),dates=len(seen),
                skipped=dict(skipped),pairs=pairs,center=center,stable=stable)


def summary(report, result, reader, anchor, actual):
    from .run_baseline import demand_profile
    from .run_structure import enrich
    # Reuse the selected plan and already available history, without requesting extra watch data.
    history = [enrich(r,reader,cached_only=True) if r.get('intent')=='long' else r
               for r in report.get('candidates',[])]
    result['demand'] = demand_profile(dict(report,anchor=anchor,candidates=history))
    if anchor.get('intent') in ('long','easy','recovery','tempo'):
        result['intakePairs'] = [intake_pairs(report,n,metric) for n in (1,2) for metric in ('pulse','pace')]
        if (anchor.get('distanceMeters') or 0)>=10000:
            result['drift'] = drift(reader,anchor,actual)
    if anchor.get('intent')=='undecided' and result.get('series',{}):
        s = result['series']
        if s.get('protocol') and (s.get('links') or any(r.get('rest') for r in s['work'])):
            result['watchSuggestion'] = 'intervals'
    return result


def recurrence(results, windows, anchor, cohort, series):
    """Reuse the 1 km chart's exact cohort, including opt-in wind, with no new reads."""
    def trace(run_id):
        rows = []
        for i, (result, window) in enumerate(zip(results,windows)):
            if not i or window['tail']:
                continue
            row = (result['anchor'] if run_id==anchor['id'] else
                   next((r for r in result['candidates'] if r['id']==run_id),None))
            if not row or row.get('reason') or (row['section']['stoppedSeconds'] or 0)>5:
                rows.append(None)
                continue
            blocks = row.get('blocks') or []
            b = next((b for b in blocks if b['startMeters']<=i*1000+5 and b['endMeters']>=(i+1)*1000-5),None)
            if blocks and (not b or b['kind'] in ('warmup','cooldown','progression','recovery')):
                rows.append(None)
                continue
            rows.append(dict(km=i+1,block=(b or {}).get('startMeters',0),pace=row['paceSecondsPerKm'],
                moving=row['section']['movingPace'],pulse=row['avgHeartRate'],ascent=row['elevationGain']))
        return scan(rows)
    current = trace(anchor['id'])
    event = current['event']
    if not event:
        return current
    matches, checked = [], 0
    for run_id, meta in cohort.items():
        past = trace(run_id)
        if past['tested']<2 or past['valid']!=past['total']:
            continue
        checked += 1
        older = past['event']
        if older and event['kind']==older['kind'] and abs(older['start']-event['start'])<=1:
            matches.append(meta['date'])
    wind = series.get(anchor['id'],[])
    before = wind[event['base']-1:event['base']+1]
    after = wind[event['start']-1:event['end']]
    current.update(checked=checked,matches=matches,wind=None)
    if len(before)==2 and len(after)==event['end']-event['start']+1 and None not in before+after:
        current['wind'] = median(after)-median(before)
    return current
