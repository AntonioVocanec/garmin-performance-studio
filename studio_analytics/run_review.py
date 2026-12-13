"""Private execution evidence for the selected run. Never infer laps from pace changes."""
from datetime import UTC, datetime
from math import floor
from .health import finite
from .run_structure import enrich


def execution(data, anchor, plan):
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
        if not distance or distance<0 or not seconds or seconds<0 or b<a or seconds>b-a+3:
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
                           pulse=hr if hr and 0<hr<260 else None, pace=1000*s/d,kind=role))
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


def review(core, reader, report):
    anchor = enrich(report['anchor'],reader)
    plan = anchor.get('blocks') or []
    actual = []
    if hasattr(core,'run_intervals'):
        data = core.run_intervals(anchor['id'])
        if data.get('ok') and data.get('freshness')!='stale' and not data.get('partial'):
            actual = execution(data.get('data'),anchor,plan)
    total=anchor.get('distanceMeters') or 0
    result=dict(ok=True,day=anchor['date'],activityId=anchor['id'],actual=actual,plan=plan,
                planReason=anchor.get('blockReason'),finish=None)
    if total<10000 or anchor['intent']=='undecided':
        return result
    last=(actual or plan or [None])[-1]
    # Choose the last complete kilometres of the last block before reading outcomes.
    end=floor(total/1000)*1000
    start=max(end-6000, int((last['startMeters']+0.999999)) if last else end-5000)
    if end-start<1000:
        return result
    comparison=reader.compare(report,start,end-start,0,False)
    current=comparison['anchor']
    if current.get('reason'):
        return result
    earlier=next((r for r in comparison['candidates'] if not r['reason']
                  and r['section']['roleConfirmed'] is True and r['date']<anchor['date']
                  and r['section']['movingPace'] is not None and current['section']['movingPace'] is not None
                  and abs(current['section']['movingPace']-r['section']['movingPace'])<=10
                  and abs(current['paceSecondsPerKm']-r['paceSecondsPerKm'])<=10),None)
    out=result['finish']=dict(start=start,end=end,partial=comparison['section']['partial'],pair=None)
    if earlier:
        def known(row):
            food=row['food'][0]
            return food['carbs'] if food['complete'] and food['entries'] and not food['estimated'] else None
        def delta(k):
            a,b=current.get(k),earlier.get(k)
            return a-b if a is not None and b is not None and all(k not in r['retained'] for r in (current,earlier)) else None
        a,b=known(current),known(earlier)
        out['pair']=dict(day=earlier['date'],pulse=delta('avgHeartRate'),pace=delta('paceSecondsPerKm'),
                         sleep=delta('sleepSeconds'),load=delta('load'),ascent=delta('elevationGain'),
                         carbs=a-b if a is not None and b is not None else None,
                         diary=earlier['food'][0]['date'] if b is None else None)
    return result
