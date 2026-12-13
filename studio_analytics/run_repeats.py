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
    return dict(day=food.get('date'),grams=food.get('carbs') if food.get('complete') and
                food.get('entries') and not food.get('estimated') else None)


def series(rows,samples=()):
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
        work.append(dict(number=len(work)+1,pace=r['pace'],pulse=r['pulse'],seconds=r['seconds'],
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
        trends.append(dict(numbers=[x['number'] for x in group],pace=dp,pulse=dh,
                           similarPace=abs(dp)<=10,similarPulse=dh is not None and abs(dh)<=5))
    return dict(work=work,trends=trends,protocol=signature if groups else None)


def read_series(reader,run,rows,*,with_recovery=False):
    if len(rows)<2 or sum(r['kind']=='active' for r in rows)<2:
        return None
    samples=[]
    if hasattr(reader,'paths'):
        paths=reader.paths(run['id'])
        if paths.get('workouts'):
            try:
                reply=reader.read(*paths['workouts'])
                if reply.get('ok') and not reply.get('partial') and reply.get('freshness')!='stale':
                    resolve(rows,instructions(reply.get('data'),run['id']))
            except (OSError,ValueError,OverflowError):
                pass
        if with_recovery and paths.get('chart') and any(r['kind']=='recovery' for r in rows):
            try:
                chart=reader._source(*paths['chart'])
                if str(chart.get('activityId'))==str(run['id']):
                    samples=_chart_points(chart,rows[0]['_from'])
            except (ValueError,OSError,OverflowError):
                pass
    return series(rows,samples)


def comparison(current,older):
    if not current or not older or not current['protocol'] or not older['protocol']:
        return 'unverified'
    if current['protocol']!=older['protocol']:
        return 'different'
    return 'same'
