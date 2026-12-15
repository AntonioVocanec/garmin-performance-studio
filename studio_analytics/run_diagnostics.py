"""Local evidence for a specific run. Never infer a planned pace from a measured pace."""
from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from .health import finite
from .run_patterns import same_task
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
    return dict(day=run['date'],diary=d1,second=d2,carbs=one,two=one+two if None not in (one,two) else None,
                during=sum(e['carbs'] for e in events) if events else None,load=loads.get(d1,{}).get('load'),
                pace=pace,pulse=pulse,onset=onset,finish=finish)


def contrasts(rows,current=None):
    """Disjoint pairs selected on inputs, never by the outcome being investigated."""
    result = []
    for key in ('carbs','two','during'):
        for outcome in ('pulse','finish','onset'):
            choices = []
            for i,a in enumerate(rows):
                for b in rows[i+1:]:
                    if any(r[k] is None for r in (a,b) for k in (key,outcome,'load','pace')):
                        continue
                    lo,hi = sorted((a,b),key=lambda x:x[key])
                    gap = hi[key]-lo[key]
                    if gap<max({'carbs':30,'two':60,'during':15}[key],hi[key]*.15):
                        continue
                    pace = abs(a['pace']-b['pace'])
                    load = abs(a['load']-b['load'])
                    if pace<=6 and load<=30:
                        choices.append((pace/6+load/30,lo,hi))
            # The prior day's run shares a diary with the selected two-day window.
            used = {current['day'],current['diary']} if current and key=='two' else set()
            pairs = []
            for _,lo,hi in sorted(choices,key=lambda x:x[0]):
                days = {lo['day'],hi['day']}
                if key=='two':
                    days.update([lo['diary'],hi['diary']])
                    if len(days)<4:
                        continue
                if used.intersection(days):
                    continue
                used.update(days)
                pairs.append(dict(low=lo['day'],high=hi['day'],delta=lo[outcome]-hi[outcome]))
            result.append(dict(key=key,outcome=outcome,pairs=pairs,
                               delta=middle(r['delta'] for r in pairs) if len(pairs)>=3 else None))
    return result


def report(db, run, history, store):
    end = date.fromisoformat(run['date'])
    food = _diaries(db,end-180*DAY,end)
    loads = daily_loads(db,end-181*DAY,end-DAY)
    data = store.read(run)
    interval = run['plan']['intent']=='intervals'
    parts = [] if interval else blocks(run,data)
    work = tasks(data) if interval else []
    current = observation(run,data,food,loads,store)
    past = {}
    distance = run.get('distanceMeters') or 0
    for old in sorted(history,key=lambda r:abs((r.get('distanceMeters') or 0)-distance)):
        day = old['date']
        if (day>=run['date'] or old['type']!=run['type'] or old['plan']['intent']!=run['plan']['intent']
                or old['plan']['intent']=='undecided' or not old.get('distanceMeters')):
            continue
        prior = store.read(old)
        if work:
            for a,b in zip(work,tasks(prior)):
                if comparable(a,b) and not any(p['day']==day for p in a['peers']):
                    a['peers'].append(dict(day=day,number=b['number'],pace=b['pace'],pulse=b.get('pulse'),
                                           startHR=b.get('startHR'),same=data['protocol']==prior['protocol']))
        if not same_task(run,old,data,prior) or day in past:
            continue
        if interval and (not work or prior.get('protocol')!=data['protocol']):
            continue
        other = blocks(old,prior) if parts else []
        if not interval and run['plan']['intent'] in ('long','tempo'):
            if not parts or [b['kind'] for b in parts]!=[b['kind'] for b in other]:
                continue
            if any(abs((x['target'] or 0)-(y['target'] or 0))>5 for x,y in zip(parts,other)):
                continue
        for a,b in zip(parts,other):
            if (a['kind']==b['kind'] and a['n'] and b['n'] and abs(a['start']-b['start'])<=1000
                    and abs(a['end']-b['end'])<=1000 and abs((a['target'] or 0)-(b['target'] or 0))<=5):
                a['peers'].append(dict(day=day,pace=b['pace'],pulse=b['pulse']))
        past[day] = observation(old,prior,food,loads,store)
    rows = sorted(past.values(),key=lambda x:x['day'],reverse=True)
    return dict(parts=parts,work=work,groups=series_summary(work),current=current,
                history=rows,contrasts=contrasts(rows,current))
