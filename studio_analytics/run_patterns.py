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


def same_task(anchor,r):
    if anchor['plan']['intent'] in ('long','tempo'):
        def fast(row):
            return any(b['kind'] in ('fast','progression') for b in row['plan'].get('blocks') or [])
        if fast(anchor)!=fast(r):
            return False
    return (r['date']<anchor['date'] and r['type']==anchor['type']
            and r['plan']['intent']==anchor['plan']['intent']!='undecided'
            and anchor.get('distanceMeters') and r.get('distanceMeters')
            and .8<=r['distanceMeters']/anchor['distanceMeters']<=1.2)


def headwind(data,km):
    rows=[r['head'] for r in data.get('km',[]) if r.get('head') is not None]
    return median(rows) if len(rows)>=max(1,int(km)*.9) else None


def measure_work(data):
    easy=set(data.get('easy',[]))
    work=[w for w in data.get('work',[]) if w['number'] not in easy]
    if not work or not data.get('protocol'):
        return None,None
    def value(key):
        v=[w[key] for w in work if w.get(key) is not None]
        return median(v) if len(v)>=.9*len(work) else None
    return value('pace'),value('pulse')


def explain(anchor,prior,store,food,loads,sleep):
    is_series=anchor['plan']['intent']=='intervals'
    data=store.read(anchor)
    def sample(r,local):
        km=(r.get('distanceMeters') or 0)/1000
        yesterday=str(date.fromisoformat(r['date'])-DAY)
        intake=food.get(yesterday,{})
        valid=intake.get('entries') and intake.get('complete') and not intake.get('estimated')
        pace,pulse=measure_work(local) if is_series else (r.get('paceSecondsPerKm'),r.get('avgHeartRate'))
        climb=finite(r.get('elevationGain'))
        return dict(date=r['date'],pace=finite(pace),pulse=finite(pulse),head=headwind(local,km),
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
        if not same_task(anchor,r) or r['date'] in sources:
            continue
        local=store.read(r)
        if is_series and local.get('protocol')!=data.get('protocol'):
            continue
        row=sample(r,local)
        if valid(row):
            sources[r['date']]=row
    result=[]
    for metric,match,tol,floor in [('pulse','pace',6,4),('pace','pulse',3,6)]:
        peers=[r for r in sources.values() if abs(a[match]-r[match])<=tol]
        center=spread(r[metric] for r in peers)
        if center['n']<3:
            continue
        gap=a[metric]-center['center']
        threshold=max(floor,1.5*median(abs(r[metric]-center['center']) for r in peers))
        result.append(dict(**center,key=metric,delta=gap,threshold=threshold,
                           dates=sorted(r['date'] for r in peers)))
    if not result:
        return None
    main=max(result,key=lambda r:(abs(r['delta'])>=r['threshold'],r['n'],abs(r['delta'])/r['threshold']))
    key=main['key']
    factors=[]
    for name,direction,floor in [('head',1,3),('climb',1,2),('load',1,15),('sleep',-1,30),('carbs',-1,25)]:
        available=[sources[d] for d in main['dates'] if sources[d][name] is not None]
        if len(available)<3 or a[name] is None:
            continue
        center=median(r[name] for r in available)
        diff=(a[name]-center)*direction
        scale=max(floor,1.5*median(abs(r[name]-center) for r in available))
        if diff<scale:
            continue
        raised=[r[key] for r in available if (r[name]-center)*direction>=scale]
        base=[r[key] for r in available if (r[name]-center)*direction<=0]
        contrast=median(raised)-median(base) if min(len(raised),len(base))>=3 else None
        factors.append(dict(key=name,delta=diff*direction,n=len(available),ratio=diff/scale,
                            contrast=contrast,count=len(raised),control=len(base)))
    factors.sort(key=lambda f:(f['contrast'] is not None and f['contrast']>=main['threshold'],
                               f['ratio']),reverse=True)
    return dict(main=main,other=next((x for x in result if x!=main),None),intervals=is_series,
                factors=factors,conflict=any(r['delta']>=r['threshold'] for r in result)
                and any(r['delta']<=-r['threshold'] for r in result))


def insight(db,anchor,prior,store):
    if not anchor.get('distanceMeters') or anchor['plan']['intent']=='undecided':
        return None
    end=date.fromisoformat(anchor['date'])
    first=end-180*DAY
    food=_diaries(db,first,end)
    loads=daily_loads(db,first-DAY,end-DAY)
    sleep={day:v/60 for day,v in db.execute("""SELECT observation_date,value FROM health_observations
        WHERE metric='sleepSeconds' AND observation_date BETWEEN ? AND ?""",(str(first),str(end)))
        if finite(v) and v>0}
    return explain(anchor,prior,store,food,loads,sleep)


def expectation(rows,dates,day):
    # One observation per date. Median within a day removes ordering dependence.
    source=defaultdict(list)
    for r in rows:
        if r['date'] in dates and r['date']<day and r['pace'] and r['pulse']:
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


def evaluations(db,folder,day,plan):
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
    for key,p in sorted(state.items(),key=lambda x:x[1]['day'],reverse=True):
        if not p['created']<=str(day) or p['created']>=p['day']:
            continue
        check=dict(day=p['day'],intent=p['intent'],status='waiting',pace=None,pulse=None,expectedPace=p['pace'],expectedPulse=p['pulse'])
        out.append(check)
        when=date.fromisoformat(p['day'])
        revisions=[(rev,link) for rev,link in db.execute("""SELECT p.revision,l.activity_id
            FROM overview_plan_history p LEFT JOIN overview_link_history l ON p.revision=l.revision
            AND l.current=1 AND l.action='confirm' WHERE p.day=? AND p.current=1 AND p.removed=0""",(p['day'],))]
        matched=[link for rev,link in revisions if revision_id(rev)==key]
        if not matched:
            check.update(status='changed')
        elif when<=day:
            runs=[r for r in read_activities(db,when,when) if r['isRun'] and not r['isSauna']]
            annotate_runs(db,runs,when,when)
            candidates=[r for r in runs if r['plan']['intent']==p['intent'] and r['distanceMeters']
                        and .8<=r['distanceMeters']/1000/p['km']<=1.2 and r['type'] in ('running','track_running','trail_running')
                        and (str(r['id'])==str(matched[0]) if matched[0] is not None else
                             len(runs)==len(revisions)==1 and r['plan']['status']=='matched')]
            if len(candidates)!=1:
                check.update(status='unconfirmed')
            else:
                r=candidates[0]
                if r['paceSecondsPerKm'] and r['avgHeartRate']:
                    check.update(status='linked' if matched[0] is not None else 'unique',
                                 pace=r['paceSecondsPerKm']-p['pace'],pulse=r['avgHeartRate']-p['pulse'])
    return out

def interval_shifts(data):
    groups=defaultdict(list)
    for w in data.get('work',[]):
        if w['number'] not in data.get('easy',[]) and w.get('planned') and w.get('target'):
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
                    if min(values[i:i+2])>=base+limit),None)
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
