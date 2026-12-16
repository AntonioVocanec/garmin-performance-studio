"""Local evidence for a specific run. Never infer a planned pace from a measured pace."""
from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from .health import finite
from .run_patterns import same_task, valid_pair
from . import run_comparison as comparison
from .run_pairing import choose_pairs
from .run_evidence import _diaries
from .training import daily_loads

DAY = timedelta(days=1)


def middle(values):
    rows = [v for v in values if v is not None]
    return median(rows) if rows else None


def blocks(run, data):
    """Use whole, uninterrupted km inside each block. Never bridge plan boundaries."""
    parts = run['plan'].get('blocks') or data.get('blocks', [])
    out = []
    for part in parts:
        start, end = part['startMeters'], part['endMeters']
        target = part.get('targetPace')
        rows = [r for r in data.get('km', []) if (r['km']-1)*1000 >= start-5 and r['km']*1000 <= end+5
                and r.get('pace') and r.get('moving') and (r.get('stopped') or 0) <= 5]
        miss = None
        if target and part['kind'] not in ('warmup','recovery','cooldown','progression'):
            for a,b in zip(rows,rows[1:]):
                if b['km']==a['km']+1 and min(a['pace'],a['moving'],b['pace'],b['moving'])>target+5:
                    miss = a['km']
                    break
        pace = middle(r['pace'] for r in rows)
        prev = out[-1] if out else None
        eased = bool(prev and prev['kind']=='fast' and part['kind'] in ('easy','cooldown','recovery')
                     and prev['pace'] and pace and pace>prev['pace']+5)
        out.append(dict(kind=part['kind'],start=start,end=end,target=target,pace=pace,n=len(rows),
                        pulse=middle(r.get('pulse') for r in rows),miss=miss,eased=eased,peers=[]))
    return out


def tasks(data):
    """Comparable work includes position, prior work and the kind and length of recovery."""
    if not data.get('protocol'):
        return []
    out = []
    prev = None
    load = 0
    from .run_repeats import easier_numbers
    easy = easier_numbers(data.get('work',[]),[{'easy':n} for n in data.get('easy',[])])
    for w in data.get('work', []):
        if w['number'] in easy:
            prev = w
            continue
        if not (w.get('unit') and w.get('planned') and w.get('target') and w.get('pace')):
            return []
        rest = 'start' if not prev else 'float' if prev['number'] in data.get('easy',[]) else (
            prev.get('restKind') or 'unknown' if prev.get('rest') else 'continuous')
        seconds = (prev['seconds'] if rest=='float' else prev.get('rest')) if prev else None
        out.append(dict(w,recovery=w.get('floatSeconds') or w.get('rest'),position=len(out)+1,prior=load,restBefore=seconds,mode=rest,
                        floatPace=prev.get('target') if rest=='float' else None,peers=[]))
        prev = w
        load += w['seconds']
    return out


def comparable(a,b):
    if (a['unit']!=b['unit'] or a['planned']!=b['planned'] or abs(a['target']-b['target'])>5
            or a['position']!=b['position'] or a['mode']!=b['mode'] or a['mode']=='unknown'
            or abs(a['prior']-b['prior'])>max(5,.1*a['prior'])):
        return False
    if a['mode']=='float' and (not a['floatPace'] or not b['floatPace'] or abs(a['floatPace']-b['floatPace'])>5):
        return False
    return abs((a['restBefore'] or 0)-(b['restBefore'] or 0))<=5


def series_summary(work):
    groups = defaultdict(list)
    for w in work:
        groups[w['unit'],w['planned'],w['target']].append(w)
    result = []
    for rows in groups.values():
        if len(rows)<2:
            continue
        first = next((a['number'] for a,b in zip(rows,rows[1:])
                      if b['position']==a['position']+1 and min(a['pace'],b['pace'])>a['target']+5),None)
        delta = {}
        for k in ('pace','pulse','startHR','cadence','power','strideLength','groundContactTime'):
            a,b = rows[0].get(k),rows[-1].get(k)
            if None not in (a,b):
                delta[k] = round(b-a,3)
        result.append(dict(numbers=[r['number'] for r in rows],delta=delta,first=first))
    return result


def confirmed(food,day):
    item = food.get(day,{})
    if item.get('complete') and item.get('entries') and not item.get('estimated'):
        return finite(item.get('carbs'))


def diary_issue(food, day):
    item = food.get(day, {})
    if not item.get('entries'):
        return 'empty'
    if not item.get('complete'):
        return 'open'
    if item.get('estimated'):
        return 'estimate'
    if finite(item.get('carbs')) is None:
        return 'unknown'
    return None


def observation(run, data, food, loads, store):
    from .run_performance import fatigue
    from .run_patterns import interval_shifts, measure_work
    yesterday = date.fromisoformat(run['date'])-DAY
    d1,d2 = str(yesterday),str(yesterday-DAY)
    one, two = confirmed(food,d1), confirmed(food,d2)
    try:
        events = store.read(run,'fuel').get('events',[])
    except ValueError:
        events = []
    interval = run['plan']['intent']=='intervals'
    if interval:
        pace,pulse = measure_work(data)
        shift = next((r for r in interval_shifts(data) if r['key']=='pace'),{})
        finish = shift.get('delta')
        onset = shift.get('first')
    else:
        pace,pulse = run.get('paceSecondsPerKm'),run.get('avgHeartRate')
        f = fatigue(run,data) or {}
        finish = (f.get('finish') or {}).get('pace')
        onset = (f.get('event') or {}).get('start') if f.get('structured') else None
    return dict(activityId=str(run['id']),day=run['date'],diary=d1,second=d2,carbs=one,two=one+two if None not in (one,two) else None,
                diaryIssue=diary_issue(food,d1),secondIssue=diary_issue(food,d2),
                during=sum(e['carbs'] for e in events) if events else None,load=loads.get(d1,{}).get('load'),
                pace=pace,pulse=pulse,onset=onset,finish=finish)


def match_pairs(rows, current, key, outcome, *, status=None):
    # The furthest gate reached with any candidate explains an unpaired date.
    gates = ('alone', 'gap', 'paceGap', 'loadGap', 'overlap', 'taken')
    choices, eligible, omitted, progress = [], [], {}, {}
    reserved = {current['day'], current['diary']} if current and key == 'two' else set()
    for row in rows:
        day = row['day']
        if current and day >= current['day']:
            continue
        missing = next((field for field in (key, outcome, 'load', 'pace') if row[field] is None), None)
        if missing:
            omitted[day] = missing
        elif key == 'two' and {day, row['diary']} & reserved:
            omitted[day] = 'overlap'
        else:
            eligible.append(row)
            progress[day] = 0

    minimum = {'carbs': 30, 'two': 60, 'during': 15}[key]
    for i, a in enumerate(eligible):
        for b in eligible[i+1:]:
            lo, hi = sorted((a,b), key=lambda x:x[key])
            pace = abs(a['pace'] - b['pace'])
            load = abs(a['load'] - b['load'])
            days = {a['day'], b['day']}
            if key == 'two':
                days.update((a['diary'], b['diary']))
            if hi[key] - lo[key] < max(minimum, hi[key]*.15):
                gate = 1
            elif pace > 6:
                gate = 2
            elif load > 30:
                gate = 3
            elif key == 'two' and len(days) < 4:
                gate = 4
            else:
                gate = 5
                left = (lo['day'],lo['diary']) if key=='two' else (lo['day'],)
                right = (hi['day'],hi['diary']) if key=='two' else (hi['day'],)
                choices.append((pace/6 + load/30, left, right, (lo,hi)))
            for day in (a['day'], b['day']):
                progress[day] = max(progress[day], gate)

    pairs = []
    matches, exact = choose_pairs(choices)
    if not exact:
        if status is not None:
            status['limited'] = True
        return [], omitted
    for lo, hi in matches:
        for day in (lo['day'],hi['day']):
            progress.pop(day, None)
        pairs.append(dict(low=lo['day'], high=hi['day'], delta=lo[outcome]-hi[outcome]))
    omitted.update({day:gates[gate] for day,gate in progress.items()})
    return pairs, omitted


def period_summary(pairs):
    values = [p['delta'] for p in pairs]
    return dict(n=len(values), delta=middle(values) if len(values)>=3 else None,
                up=sum(v>0 for v in values), down=sum(v<0 for v in values))


def contrasts(rows, current=None, end=None):
    # Keep the all-history matching independent of the two time windows.
    result = []
    if end:
        split = str(end - 90*DAY)
    for key in ('carbs','two','during'):
        for outcome in ('pulse','finish','onset'):
            status = {}
            pairs, omitted = match_pairs(rows, current, key, outcome, status=status)
            item = dict(key=key, outcome=outcome, pairs=pairs, omitted=omitted,
                        delta=middle(r['delta'] for r in pairs) if len(pairs)>=3 else None)
            if end:
                # The first recent two-day diary shares a day with the older window.
                windows = ([r for r in rows if r['day'] < split],
                           [r for r in rows if r['day'] >= split and (key!='two' or r['day']!=split)])
                grouped = [match_pairs(w,current,key,outcome,status=status)[0] for w in windows]
                if not status:
                    item['periods'] = [period_summary(p) for p in grouped]
                    item['pattern'] = comparison.pattern(item, {r['day']:r for r in rows}, grouped)
            if status:
                item.update(limited=True, pairs=[], delta=None, omitted={})
            result.append(item)
    return result


def report(db, run, history, store, *, inputs=None, history_days=180, observations_only=False,
           flagged_ids=frozenset(), monitor_through=None):
    if monitor_through is not None and not observations_only:
        raise ValueError('Forward monitoring is separate from historical conclusions')
    end = monitor_through or date.fromisoformat(run['date'])
    food, loads = inputs if inputs is not None else (_diaries(db,end-181*DAY,end), daily_loads(db,end-181*DAY,end-DAY))
    data = store.read(run)
    interval = run['plan']['intent']=='intervals'
    parts = [] if interval else blocks(run,data)
    work = tasks(data) if interval else []
    current = observation(run,data,food,loads,store)
    sleep = {d:v/60 for d,v in db.execute("""SELECT observation_date,value FROM health_observations
        WHERE metric='sleepSeconds' AND observation_date BETWEEN ? AND ?""",(str(end-history_days*DAY),str(end)))
        if finite(v) and v>0}
    current.update(comparison.measurements(run,data,sleep))
    previous_data = {}
    past = {}
    flagged_days = set()
    excluded = []
    distance = run.get('distanceMeters') or 0
    for old in sorted(history,key=lambda r:abs((r.get('distanceMeters') or 0)-distance)):
        day = old['date']
        if day==run['date'] or day>str(end):
            continue
        reason = None
        if old['type']!=run['type']:
            reason = 'type'
        elif 'undecided' in (old['plan']['intent'],run['plan']['intent']):
            reason = 'intentUnknown'
        elif old['plan']['intent']!=run['plan']['intent']:
            reason = 'intent'
        elif not old.get('distanceMeters') or not distance:
            reason = 'noDistance'
        if reason:
            excluded.append(dict(day=day,reason=reason))
            continue
        prior = store.read(old)
        if work:
            for a,b in zip(work,tasks(prior)):
                if comparable(a,b) and not any(p['day']==day for p in a['peers']):
                    a['peers'].append(dict(day=day,number=b['number'],pace=b['pace'],pulse=b.get('pulse'),
                                           startHR=b.get('startHR'),same=data['protocol']==prior['protocol']))
        if day in past:
            reason = 'duplicate'
        elif not same_task(run,old,data,prior,prior_only=monitor_through is None):
            reason = 'distance' if not .8<=old['distanceMeters']/distance<=1.2 else 'structure'
        elif interval and (not work or prior.get('protocol')!=data.get('protocol')):
            reason = 'protocol'
        if reason:
            excluded.append(dict(day=day,reason=reason))
            continue
        other = blocks(old,prior) if parts else []
        if not interval and run['plan']['intent'] in ('long','tempo'):
            if not parts or [b['kind'] for b in parts]!=[b['kind'] for b in other]:
                excluded.append(dict(day=day,reason='structure'))
                continue
            if any(abs((x['target'] or 0)-(y['target'] or 0))>5 for x,y in zip(parts,other)):
                excluded.append(dict(day=day,reason='structure'))
                continue
        if observations_only and str(old['id']) in flagged_ids:
            # Count only same-task dates. A trusted run later on that day takes priority.
            flagged_days.add(day)
            continue
        for a,b in zip(parts,other):
            if (a['kind']==b['kind'] and a['n'] and b['n'] and abs(a['start']-b['start'])<=1000
                    and abs(a['end']-b['end'])<=1000 and abs((a['target'] or 0)-(b['target'] or 0))<=5):
                a['peers'].append(dict(day=day,pace=b['pace'],pulse=b['pulse']))
        row = observation(old,prior,food,loads,store)
        row.update(comparison.measurements(old,prior,sleep))
        if not valid_pair(row['pace'],row['pulse']) or comparison.quality(row)=='partial':
            row['pulse'] = None
        past[day] = row
        if day==current['diary']:
            previous_data = prior
    rows = sorted(past.values(),key=lambda x:x['day'],reverse=True)
    if observations_only:
        return rows, len(flagged_days - past.keys())
    overview = comparison.overview(end,run,current,past.get(current['diary']),data,previous_data,food,loads,rows,diary_issue)
    items = contrasts(rows,current,end)
    limited = any(r.get('limited') for r in [*items,*overview['weather'],overview['earlier']])
    return dict(parts=parts,work=work,groups=series_summary(work),current=current,overview=overview,
                history=rows,excluded=excluded,contrasts=items,pairingLimited=limited)
