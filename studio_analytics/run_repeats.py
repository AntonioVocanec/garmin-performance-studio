"""Join measured laps to an ordered workout. No classification by observed speed."""
from statistics import median
from .health import finite
from .run_structure import _TARGET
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
        values=[p.hr for p in samples if a<=p.time<=b and p.hr and 0<p.hr<260]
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
    return dict(day=food.get('date'),grams=g,two=g+earlier if None not in (g,earlier) else None,
                sleep=valid('sleepSeconds'),hrv=valid('hrv'),load=valid('load'),ascent=valid('elevationGain'))


def series(rows,samples=()):
    def edge(r,first):
        if not samples or '_from' not in r or r['seconds']<20:
            return None
        a=r['_from'] if first else r['_to']-8
        values={p.time:p.hr for p in samples if a<=p.time<a+8 and p.hr and 0<p.hr<260}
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
        if pause and samples and '_from' in pause:
            drop=recovery(samples,pause['_from'],pause['_to'])
        work.append(dict(startHR=edge(r,True),endHR=edge(r,False),number=len(work)+1,pace=r['pace'],pulse=r['pulse'],seconds=r['seconds'],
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
    return dict(work=work,trends=trends,links=transitions(work),protocol=signature if groups else None)


def read_series(reader,run,rows,*,with_recovery=False):
    if len(rows)<2 or sum(r['kind']=='active' for r in rows)<2:
        return None
    samples=[]
    plan_state=chart_state='unavailable'
    if hasattr(reader,'paths'):
        paths=reader.paths(run['id'])
        if paths.get('workouts'):
            try:
                reply=reader.read(*paths['workouts'])
                if reply.get('ok') and not reply.get('partial') and reply.get('freshness')!='stale':
                    steps=instructions(reply.get('data'),run['id'])
                    plan_state='ready' if resolve(rows,steps) else 'mismatch' if steps else 'missing'
            except (OSError,ValueError,OverflowError):
                pass
        if with_recovery and paths.get('chart') and hasattr(reader,'_source'):
            try:
                chart=reader._source(*paths['chart'])
                if str(chart.get('activityId'))==str(run['id']):
                    samples=_chart_points(chart,rows[0]['_from'])
                    chart_state='ready' if any(p.hr for p in samples) else 'missing'
            except (ValueError,OSError,OverflowError):
                pass
    result=series(rows,samples)
    if result:
        result.update(planState=plan_state,chartState=chart_state)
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
                          nextPulse=c['pulse'],goal=c['target'],length=c['planned'],unit=c['unit'],
                          easyGoal=b['target'],easyLength=b['planned'],easyUnit=b['unit']))
    return links
