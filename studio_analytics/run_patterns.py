"""Personal observations with dated controls, no fitted causal effects."""
from collections import defaultdict
from datetime import date, timedelta
from hashlib import sha256
from statistics import median

from .health import finite
from .run_archive import LOCK
from .run_evidence import _diaries
from .run_queue import read_state, save_state
from .training import daily_loads, quantile

DAY=timedelta(days=1)


def spread(values):
    rows=[v for v in values if v is not None]
    result=dict(n=len(rows),center=None,low=None,high=None)
    if len(rows)>=3:
        result.update(center=median(rows),low=quantile(rows,.25),high=quantile(rows,.75))
    return result


def fast(parts):
    return any(b['kind'] in ('fast','progression') for b in parts) if parts else None


def structure(row,data=None):
    return row['plan'].get('blocks') or (data or {}).get('blocks') or []


def same_task(anchor,r,data=None,prior=None,*,prior_only=True):
    if anchor['plan']['intent'] in ('long','tempo'):
        left,right=structure(anchor,data),structure(r,prior)
        if [b['kind'] for b in left]!=[b['kind'] for b in right]:
            return False
        if any(abs((a.get('targetPace') or a.get('target') or 0)-
                   (b.get('targetPace') or b.get('target') or 0))>5 for a,b in zip(left,right)):
            return False
    return ((not prior_only or r['date']<anchor['date']) and r['type']==anchor['type']
            and r['plan']['intent']==anchor['plan']['intent']!='undecided'
            and anchor.get('distanceMeters') and r.get('distanceMeters')
            and .8<=r['distanceMeters']/anchor['distanceMeters']<=1.2)


def headwind(data,km,absolute=False):
    rows=[r['head'] for r in data.get('km',[]) if r.get('head') is not None]
    return median(map(abs,rows) if absolute else rows) if len(rows)>=max(1,int(km)*.9) else None


def measure_work(data):
    easy=set(data.get('easy',[]))
    work=[w for w in data.get('work',[]) if w['number'] not in easy]
    if not work or not data.get('protocol'):
        return None,None
    def value(key):
        v=[w[key] for w in work if w.get(key) is not None]
        return median(v) if len(v)>=.9*len(work) else None
    return value('pace'),value('pulse')


def pulse_quality(data, distance):
    """Missing local splits are different from explicitly incomplete HR measurements."""
    splits = data.get('km', [])
    expected = int((distance or 0) / 1000)
    good = {s['km'] for s in splits if valid_pair(s.get('pace'),s.get('pulse'))
            and (s.get('pulseCoverage') or 0)>=.9 and 1<=s['km']<=expected}
    checked = any(s.get('pulseCoverage') is not None for s in splits)
    return dict(measured=len(good), expected=expected, partial=checked and len(good)<.9*expected)


def stability(value, peers, floor):
    """Would removing any single reference date change the displayed verdict?"""
    if len(peers)<=3:
        return None
    def verdict(values):
        center=median(values)
        threshold=max(floor,1.5*median(abs(v-center) for v in values))
        return 0 if abs(value-center)<threshold else (1 if value>center else -1)
    original=verdict(peers)
    return all(verdict(peers[:i]+peers[i+1:])==original for i in range(len(peers)))


def explain(anchor,prior,store,food,loads,sleep,*,readiness=None):
    is_series=anchor['plan']['intent']=='intervals'
    data=store.read(anchor)
    def sample(r,local):
        km=(r.get('distanceMeters') or 0)/1000
        yesterday=str(date.fromisoformat(r['date'])-DAY)
        intake=food.get(yesterday,{})
        valid=intake.get('entries') and intake.get('complete') and not intake.get('estimated')
        pace,pulse=measure_work(local) if is_series else (r.get('paceSecondsPerKm'),r.get('avgHeartRate'))
        if pulse_quality(local,r.get('distanceMeters'))['partial']:
            pulse=None
        climb=finite(r.get('elevationGain'))
        return dict(date=r['date'],pace=finite(pace),pulse=finite(pulse),head=headwind(local,km),
                    temp=finite(local.get('temperature')),humidity=finite(local.get('humidity')),
                    climb=climb/km if km and climb is not None else None,
                    load=loads.get(yesterday,{}).get('load'),sleep=sleep.get(r['date']),
                    carbs=intake.get('carbs') if valid else None)
    a=sample(anchor,data)
    def valid(r):
        return r['pulse'] and r['pace'] and 40<=r['pulse']<=240 and 90<=r['pace']<=900
    if not valid(a):
        return None
    # Select one run per earlier day by distance before inspecting outcomes.
    sources={}
    for r in sorted(prior,key=lambda r:abs((r.get('distanceMeters') or 0)-anchor['distanceMeters'])):
        if r['date']>=anchor['date'] or r['date'] in sources or r['plan']['intent']!=anchor['plan']['intent']:
            continue
        local=store.read(r)
        if not same_task(anchor,r,data,local):
            continue
        if is_series and local.get('protocol')!=data.get('protocol'):
            continue
        row=sample(r,local)
        if valid(row):
            sources[r['date']]=row
    result=[]
    for metric,match,tol,floor in [('pulse','pace',6,4),('pace','pulse',3,6)]:
        peers=[r for r in sources.values() if abs(a[match]-r[match])<=tol]
        center=spread(r[metric] for r in peers)
        if readiness is not None:
            readiness[metric]=center['n']
        if center['n']<3:
            continue
        gap=a[metric]-center['center']
        threshold=max(floor,1.5*median(abs(r[metric]-center['center']) for r in peers))
        result.append(dict(**center,key=metric,delta=gap,threshold=threshold,
                           stable=stability(a[metric],[r[metric] for r in peers],floor),
                           dates=sorted(r['date'] for r in peers)))
    if not result:
        return None
    main=max(result,key=lambda r:(abs(r['delta'])>=r['threshold'],r['n'],abs(r['delta'])/r['threshold']))
    key=main['key']
    factors=[]
    comparisons={}
    for name,direction,floor in [('head',1,3),('climb',1,2),('load',1,15),('sleep',-1,30),
                                 ('carbs',-1,25),('temp',0,4),('humidity',0,10)]:
        available=[sources[d] for d in main['dates'] if sources[d][name] is not None]
        if readiness is not None:
            readiness[name]=dict(n=len(available),present=a[name] is not None)
        if len(available)<3 or a[name] is None:
            continue
        center=median(r[name] for r in available)
        diff=(a[name]-center)*direction
        scale=max(floor,1.5*median(abs(r[name]-center) for r in available))
        comparisons[name]=dict(current=a[name],center=center,n=len(available),threshold=scale)
        if not direction or diff<scale:
            continue
        raised=[r[key] for r in available if (r[name]-center)*direction>=scale]
        base=[r[key] for r in available if (r[name]-center)*direction<=0]
        contrast=median(raised)-median(base) if min(len(raised),len(base))>=3 else None
        factors.append(dict(key=name,delta=diff*direction,n=len(available),ratio=diff/scale,
                            contrast=contrast,count=len(raised),control=len(base)))
    factors.sort(key=lambda f:(f['contrast'] is not None and f['contrast']>=main['threshold'],
                               f['ratio']),reverse=True)
    return dict(main=main,other=next((x for x in result if x!=main),None),intervals=is_series,
                factors=factors,comparisons=comparisons,conflict=any(r['delta']>=r['threshold'] for r in result)
                and any(r['delta']<=-r['threshold'] for r in result))


def insight(db,anchor,prior,store,*,inputs=None,readiness=None):
    if not anchor.get('distanceMeters') or anchor['plan']['intent']=='undecided':
        return None
    end=date.fromisoformat(anchor['date'])
    first=end-180*DAY
    food,loads=inputs if inputs is not None else (_diaries(db,first,end),daily_loads(db,first-DAY,end-DAY))
    sleep={day:v/60 for day,v in db.execute("""SELECT observation_date,value FROM health_observations
        WHERE metric='sleepSeconds' AND observation_date BETWEEN ? AND ?""",(str(first),str(end)))
        if finite(v) and v>0}
    return explain(anchor,prior,store,food,loads,sleep,readiness=readiness)


def valid_pair(pace,pulse):
    return (finite(pace) is not None and 90<=pace<=900 and
            finite(pulse) is not None and 40<=pulse<=240)


def validation(runs,first,store):
    """Retrospective whole-run check, conditioning only on task and recorded distance.
    Never evaluates a date against itself. Each date has equal weight within an intent.
    """
    history=defaultdict(list)
    errors=defaultdict(lambda:defaultdict(list))
    for r in sorted(runs,key=lambda r:r['date']):
        intent=r['plan']['intent']
        km=(r.get('distanceMeters') or 0)/1000
        if (intent=='undecided' or r['plan'].get('status')=='inferred' or km<1
                or not valid_pair(r['paceSecondsPerKm'],r['avgHeartRate'])):
            continue
        d=r['date']
        local=store.read(r) if intent in ('tempo','long','intervals') else {}
        task=local.get('protocol') if intent=='intervals' else (
            fast(structure(r,local)) if intent in ('tempo','long') else None)
        if intent=='intervals' and not task:
            continue
        group=history[intent,r['type'],task]
        if d>=first:
            since=str(date.fromisoformat(d)-365*DAY)
            peers=[x for x in group if since<=x['date']<d and .8<=x['km']/km<=1.2]
            expected=expectation(peers,{x['date'] for x in peers},d)
            if expected['pace']['n']>=3:
                errors[intent][d].append(dict(pace=r['paceSecondsPerKm']-expected['pace']['center'],
                                              pulse=r['avgHeartRate']-expected['pulse']['center']))
        group.append(dict(date=d,km=km,pace=r['paceSecondsPerKm'],pulse=r['avgHeartRate']))
    out=[]
    for intent,dates in errors.items():
        row=dict(intent=intent,n=len(dates))
        for key in ('pace','pulse'):
            # Absolute errors before grouping prevent opposite misses from cancelling out.
            row[key]=dict(error=median(median(abs(x[key]) for x in group) for group in dates.values()),
                          bias=median(median(x[key] for x in group) for group in dates.values()))
        out.append(row)
    return sorted(out,key=lambda r:-r['n'])


def expectation(rows,dates,day):
    # One observation per date. Median within a day removes ordering dependence.
    source=defaultdict(list)
    for r in rows:
        if r['date'] in dates and r['date']<day and valid_pair(r['pace'],r['pulse']):
            source[r['date']].append(r)
    result={k:spread(median(x[k] for x in group) for group in source.values()) for k in ('pace','pulse')}
    result['dates']=sorted(source,reverse=True)
    return result


def save_prediction(folder,plan,today):
    if (not plan or plan['day']<=str(today) or plan['expected']['pulse']['n']<3
            or not plan.get('revision') or not plan.get('km')):
        raise ValueError('ineligible')
    with LOCK:
        state=read_state(folder,'expectations.json')
        key=plan['revision']
        if key not in state:
            state[key]=dict(created=str(today),day=plan['day'],intent=plan['intent'],km=plan['km'],
                            **{k:plan['expected'][k]['center'] for k in ('pace','pulse')})
            save_state(folder,'expectations.json',state)


def revision_id(revision):
    return sha256(str(revision).encode()).hexdigest()


def evaluations(db,folder,day,plan,store=None):
    try:
        state=read_state(folder,'expectations.json')
    except (OSError,ValueError,TypeError,AttributeError):
        return None
    if plan:
        frozen=state.get(plan['revision'])
        plan['saved']=bool(frozen and frozen['created']<=str(day))
        if plan['saved']:
            plan['frozen']={k:frozen[k] for k in ('pace','pulse')}
    if not state:
        return []
    from .training import read_activities
    from .training_nutrition import annotate_runs
    out=[]
    reserved={str(r[0]) for r in db.execute("""SELECT l.activity_id FROM overview_link_history l
        JOIN overview_plan_history p ON p.revision=l.revision WHERE p.current=1 AND p.removed=0
        AND l.current=1 AND l.action='confirm'""")}
    for key,p in sorted(state.items(),key=lambda x:x[1]['day'],reverse=True):
        if not p['created']<=str(day) or p['created']>=p['day']:
            continue
        check=dict(day=p['day'],intent=p['intent'],status='waiting',pace=None,pulse=None,expectedPace=p['pace'],expectedPulse=p['pulse'])
        out.append(check)
        when=date.fromisoformat(p['day'])
        revisions=list(db.execute("""SELECT p.revision,l.activity_id,l.action
            FROM overview_plan_history p LEFT JOIN overview_link_history l ON p.revision=l.revision
            AND l.current=1 WHERE p.day=? AND p.current=1 AND p.removed=0""",(p['day'],)))
        matched=[(link,action) for rev,link,action in revisions if revision_id(rev)==key]
        if not matched:
            check.update(status='changed')
            continue
        link,action=matched[0]
        if action=='revoke':
            check.update(status='revoked')
            continue
        explicit=action=='confirm'
        begin,end=(when-DAY,min(day,when+DAY)) if explicit else (when,when)
        if begin>day:
            continue
        runs=[r for r in read_activities(db,begin,end) if r['isRun'] and not r['isSauna']]
        if not explicit:
            annotate_runs(db,runs,when,when)
        candidates=[r for r in runs if p['created']<r['date']<=str(day) and r['distanceMeters']
                    and .8<=r['distanceMeters']/1000/p['km']<=1.2 and r['type'] in ('running','track_running','trail_running')
                    and (str(r['id'])==str(link) if explicit else str(r['id']) not in reserved and len(runs)==len(revisions)==1
                         and r['plan']['status']=='matched' and r['plan']['intent']==p['intent'])]
        if len(candidates)!=1:
            check.update(status='unconfirmed' if when<=day else 'waiting')
            continue
        r=candidates[0]
        check.update(actual=r['date'])
        if store:
            from .run_duel import sensor
            if sensor(dict(r,plan={'intent':p['intent']}),store.read(r))['status']=='check':
                check.update(status='missing')
                continue
        if valid_pair(r['paceSecondsPerKm'],r['avgHeartRate']):
            check.update(status='linked' if explicit else 'unique',
                         pace=r['paceSecondsPerKm']-p['pace'],pulse=r['avgHeartRate']-p['pulse'])
        else:
            check.update(status='missing')
    return out


def interval_shifts(data):
    groups=defaultdict(list)
    efforts=[w for w in data.get('work',[]) if w['number'] not in data.get('easy',[])]
    position={w['number']:i for i,w in enumerate(efforts)}
    for w in efforts:
        if w.get('planned') and w.get('target'):
            groups[w['unit'],w['planned'],w['target']].append(w)
    result=[]
    if not groups:
        return result
    group=max(groups.values(),key=len)
    if len(group)<4:
        return result
    for key,limit in [('pace',6),('pulse',5)]:
        values=[w.get(key) for w in group]
        if None in values:
            continue
        base=median(values[:2])
        first=next((group[i]['number'] for i in range(2,len(values)-1)
                    if position[group[i+1]['number']]==position[group[i]['number']]+1
                    and min(values[i:i+2])>=base+limit),None)
        result.append(dict(key=key,first=first,delta=median(values[-2:])-base))
    return result


def profiles(rows,store,history,food):
    out=[]
    by_id={str(r['id']):r for r in history}
    for intent in ('long','tempo','intervals','easy','recovery'):
        runs=[r for r in rows if r['intent']==intent and r['changes']]
        if not runs:
            continue
        if intent=='intervals':
            protocols={r['protocol'] for r in runs if r['protocol']}
            if not protocols:
                continue
            key=max(sorted(protocols),key=lambda p:len({r['date'] for r in runs if r['protocol']==p}))
            runs=[r for r in runs if r['protocol']==key]
        items=[]
        for r in runs:
            source=by_id[r['id']]
            try:
                events=store.read(source,'fuel').get('events',[])
            except ValueError:
                events=[]
            d=food.get(str(date.fromisoformat(r['date'])-DAY),{})
            confirmed=d.get('complete') and d.get('entries') and not d.get('estimated')
            items.append(dict(date=r['date'],km=r['km'],changes=r['changes'],
                              before=d.get('carbs') if confirmed else None,
                              during=sum(e['carbs'] for e in events) if events else None))
        out.append(dict(intent=intent,items=items))
    return out
