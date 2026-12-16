"""Private execution evidence for the selected run. Never infer laps from pace changes."""
from datetime import UTC, datetime
from math import floor
from statistics import median
from concurrent.futures import ThreadPoolExecutor
from .run_repeats import read_series, fuel, comparison, source_issue, delay
from .health import finite
from .run_structure import enrich


def execution(data, anchor, plan, *, timed=False):
    if not isinstance(data, dict) or str(data.get('activityId')) != str(anchor['id']):
        return []
    raw = data.get('splits')
    if not isinstance(raw, list) or not raw or len(raw)>1000:
        return []
    rows = []
    for r in raw:
        if not isinstance(r,dict):
            return []
        kind = str(r.get('type'))
        if not kind.startswith('INTERVAL_'):
            continue
        try:
            a,b = (datetime.fromisoformat(r[k].replace('Z','+00:00')).replace(tzinfo=UTC).timestamp()
                   for k in ('startTimeGMT','endTimeGMT'))
        except (ValueError, KeyError, AttributeError, OSError, OverflowError):
            return []
        distance, seconds, pulse = (finite(r.get(k)) for k in ('distance','duration','averageHR'))
        if distance is None or distance<0 or (not distance and kind not in ('INTERVAL_REST','INTERVAL_RECOVERY')) or not seconds or seconds<0 or b<a or seconds>b-a+3:
            return []
        rows.append((a,b,distance,seconds,pulse,kind))
    total, timer = anchor.get('distanceMeters'),anchor.get('durationSeconds')
    if not total or len(rows)<2 or len(rows)>150:
        return []
    rows.sort(key=lambda r:r[0])
    if (abs(sum(r[2] for r in rows)-total)>max(3,total*.001) or
        timer and abs(sum(r[3] for r in rows)-timer)>max(4,timer*.01)):
        return []
    result = []
    start = 0.
    for i,(a,b,d,s,hr,kind) in enumerate(rows):
        if i and not -1<=a-rows[i-1][1]<=4:
            return []
        role = {'INTERVAL_WARMUP':'warmup','INTERVAL_COOLDOWN':'cooldown',
                'INTERVAL_RECOVERY':'recovery','INTERVAL_REST':'recovery'}.get(kind,'active')
        result.append(dict(startMeters=round(start,3),endMeters=round(start+d,3),seconds=s,
                           pulse=hr if hr and 40<=hr<=240 else None, pace=1000*s/d if d else None,kind=role))
        if timed:
            result[-1].update(_from=a,_to=b)
        start+=d
    # Match the entire sequence, never shift an instruction across a missing lap.
    def compatible(step, actual):
        length=step['endMeters']-step['startMeters']
        return (abs(length-(actual['endMeters']-actual['startMeters']))<=max(20,.05*length)
                and (actual['kind']=='active' or step['kind']==actual['kind']))
    if len(plan)==len(result) and all(compatible(p,r) for p,r in zip(plan,result)):
        for p,r in zip(plan,result):
            r.update(kind=p['kind'],plannedEnd=p['endMeters'],target=p.get('targetPace'))
    return result


def watch(core, run, plan, retry=False, hints=None):
    if not hasattr(core,'run_intervals'):
        return [],'unavailable'
    try:
        data=core.run_intervals(run['id'],True) if retry else core.run_intervals(run['id'])
    except TimeoutError:
        return [],'timeout'
    except (OSError,ValueError,OverflowError):
        return [],'unavailable'
    if hints is not None:
        hints['retryAfter']=delay(data)
    issue=source_issue(data)
    if issue:
        return [],issue
    raw=data.get('data')
    if not isinstance(raw,dict) or not isinstance(raw.get('splits'),list):
        return [],'partial'
    if str(raw.get('activityId'))!=str(run['id']):
        return [],'identity'
    rows=execution(raw,run,plan,timed=True)
    if rows:
        return rows,'ready'
    parts=[r for r in raw['splits'] if isinstance(r,dict) and str(r.get('type')).startswith('INTERVAL_')]
    if len(parts)<2:
        return [],'none' if all(isinstance(r,dict) for r in raw['splits']) else 'partial'
    for k,field,minimum,ratio in [('distance','distanceMeters',3,.001),('duration','durationSeconds',4,.01)]:
        total=run.get(field)
        values=[finite(r.get(k)) for r in parts]
        if None in values:
            return [],'partial'
        if total and abs(sum(values)-total)>max(minimum,total*ratio):
            return [],'totals'
    return [],'partial'


def history_row(run,current,prev,status,wait=None):
    state=comparison(current,prev)
    delays=dict(prev.get('retryAfter') or {}) if prev else {}
    if wait:
        delays['watch']=wait
    return dict(day=run['date'],id=run['id'],status=status,match=state,food=fuel(run),
                snapshot=prev.get('snapshot') if prev else None,
                chartState=prev.get('chartState') if prev else None,retryAfter=delays,
                planState=prev.get('planState') if prev else None,count=len(prev['work']) if prev else None,
                links=prev['links'] if state=='same' else [],
                work=prev['work'] if state=='same' else [])


def prior_source(reader,report,current,baseline,token,source):
    from .run_repeats import cached_series, repeat_source
    anchor=report['anchor']
    run=next((r for r in report['candidates'] if r['type']==anchor['type'] and
              r['intent']==anchor['intent']=='intervals' and r['date']<anchor['date']
              and r['id']==baseline),None)
    if run is None or source not in ('plan','pulse'):
        return None
    existing=cached_series(reader,run,token)
    if not existing or (source=='pulse' and comparison(current,existing)!='same'):
        return None
    result=repeat_source(reader,run,token,source)
    if not result or result['state']!='ready':
        return result
    return dict(state='ready',row=history_row(run,current,result['series'],'ready'))


def earlier_intervals(report):
    anchor=report['anchor']
    eligible=[r for r in report['candidates'] if r['type']==anchor['type'] and
              r['intent']==anchor['intent']=='intervals' and r['date']<anchor['date']]
    return eligible


def past(core,reader,report,current,batch,baseline,retry=False):
    eligible=earlier_intervals(report)
    if baseline:
        eligible=[r for r in eligible if r['id']==baseline]
    eligible.sort(key=lambda r:r['date'],reverse=True)
    def earlier(run):
        hints={}
        laps,status=watch(core,run,[],bool(retry and baseline),hints)
        prev=read_series(reader,run,laps,with_recovery=True,reference=current,remember=True)
        return history_row(run,current,prev,status,hints.get('retryAfter'))
    selected=eligible[batch*4:batch*4+4]
    with ThreadPoolExecutor(max_workers=2) as pool:
        rows=list(pool.map(earlier, selected))
    return dict(rows=rows,total=len(eligible),more=(batch+1)*4<len(eligible))


def review(core, reader, report, *, history=None, retry=False, baseline=None):
    from .run_insights import summary
    result = _review(core, reader, report, history=history, retry=retry, baseline=baseline)
    if history is not None:
        return result
    anchor = dict(report['anchor'],blocks=result['plan'])
    return summary(report,result,reader,anchor,result['actual'])


def _review(core, reader, report, *, history=None, retry=False, baseline=None):
    anchor = report['anchor']
    if anchor.get('intent') != 'intervals':
        anchor = enrich(anchor,reader)
    plan = anchor.get('blocks') or []
    hints={}
    actual,status=watch(core,anchor,[] if anchor.get('intent')=='intervals' else plan,retry,hints)
    intervals=read_series(reader,anchor,actual,with_recovery=True,remember=history is None) if anchor.get('intent') in ('intervals','undecided') else None
    for row in actual:
        row.pop('_from',None)
        row.pop('_to',None)
    total=anchor.get('distanceMeters') or 0
    result=dict(ok=True,day=anchor['date'],activityId=anchor['id'],actual=actual,plan=plan,
                planReason=anchor.get('blockReason'),finish=None,sourceStatus=status,retryAfter=hints.get('retryAfter'),
                series=intervals,food=fuel(anchor),relevant=[])
    if intervals:
        # Only the local archive. Fetching watch laps still requires a user action.
        if history is None and anchor.get('intent') == 'intervals':
            result['diaries'] = [dict(id=r['id'], day=r['date'], food=fuel(r))
                                 for r in earlier_intervals(report)]
        if history is not None:
            result['history']=past(core,reader,report,intervals,history,baseline,retry)
        return result
    if total<10000 or anchor['intent']=='undecided':
        return result
    last=(actual or plan or [None])[-1]
    end=floor(total/1000)*1000
    start=max(end-6000, int((last['startMeters']+0.999999)) if last else end-5000)
    if end-start<1000:
        return result
    result['relevant']=[r['id'] for r in report['candidates']
                        if (r['intent']=='undecided' or
                            r.get('planStatus')=='inferred' and r['intent']==anchor['intent'])
                        and r['type']==anchor['type'] and (r.get('distanceMeters') or 0)>=end
                        and r['date']<anchor['date']]
    # Read once. The wider sample keeps other block roles for an explicit contrast only.
    comparison=reader.compare(report,start,end-start,0,False,match_roles=False)
    current=comparison['anchor']
    if current.get('reason'):
        result['finishReason']=current['reason']
        return result
    broad=[r for r in comparison['candidates'] if not r['reason'] and r['date']<anchor['date']]
    accepted=[r for r in broad if r['section']['roleConfirmed'] is True
              and r['section']['movingPace'] is not None and current['section']['movingPace'] is not None
              and abs(current['section']['movingPace']-r['section']['movingPace'])<=10
              and abs(current['paceSecondsPerKm']-r['paceSecondsPerKm'])<=10]
    def deltas(row):
        return dict(day=row['date'],pulse=current['avgHeartRate']-row['avgHeartRate'],
                    pace=current['paceSecondsPerKm']-row['paceSecondsPerKm'])
    out=result['finish']=dict(start=start,end=end,partial=comparison['section']['partial'],pair=None,
                              pairs=[deltas(r) for r in accepted],wide=None)
    if broad:
        out['wide']=dict(days=[r['date'] for r in broad],
                         pulse=current['avgHeartRate']-median(r['avgHeartRate'] for r in broad),
                         pace=current['paceSecondsPerKm']-median(r['paceSecondsPerKm'] for r in broad),
                         roles=sum(r['section']['roleConfirmed'] is not True for r in broad))
    if accepted:
        earlier=max(accepted,key=lambda r:r['date'])
        def delta(k):
            a,b=current.get(k),earlier.get(k)
            return a-b if a is not None and b is not None and all(k not in r['retained'] for r in (current,earlier)) else None
        a,b=fuel(current),fuel(earlier)
        out['pair']=dict(**deltas(earlier),sleep=delta('sleepSeconds'),load=delta('load'),ascent=delta('elevationGain'),
                         carbs=a['grams']-b['grams'] if None not in (a['grams'],b['grams']) else None,
                         diary=b['day'] if b['grams'] is None else None)
    return result
