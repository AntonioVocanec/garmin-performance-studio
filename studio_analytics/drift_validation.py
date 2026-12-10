"""Offline engineering comparison. No network, archive writes or dashboard imports."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
from statistics import median

from .pace_pulse import number, series, graph_series, halves, supports, integrate, drift


def utc(v):
    if isinstance(v,str):
        v=datetime.fromisoformat(v)
    return v.timestamp() if isinstance(v,datetime) and v.tzinfo else None


def timer_intervals(events,origin,total):
    spans=[];start=None;triggers=[]
    for row in sorted((e for e in events if e.get('event')=='timer'),key=lambda e:e['timestamp']):
        t=utc(row.get('timestamp'))
        if t is None:return [],[]
        t-=origin
        kind=row.get('event_type')
        if kind=='start' and start is None:start=t
        elif kind in ('stop','stop_all','stop_disable','stop_disable_all') and start is not None and t>start:
            spans.append((start,t));triggers.append(row.get('timer_trigger','unknown'));start=None
        else:return [],[]
    if start is not None or not number(total) or abs(sum(b-a for a,b in spans)-total)>2:return [],[]
    return spans,triggers


def intersect(a,b):
    i=j=0
    while i<len(a) and j<len(b):
        lo=max(a[i][0],b[j][0]);hi=min(a[i][1],b[j][1])
        if hi>lo:yield lo,hi,a[i],b[j]
        first=a[i][1];second=b[j][1]
        if first<=second:i+=1
        if second<=first:j+=1


def compare_segment(fit,graph,active,lo,hi,channel,prepared=None):
    windows=halves(active,lo,hi)
    f,g=prepared if prepared is not None else (supports(fit,channel,active),supports(graph,channel,active))
    common=[(a,b) for a,b,*_ in intersect(f,g)]
    def parts(source):
        result=[]
        for half in windows:
            clipped=[(a,b) for a,b,*_ in intersect(common,half)]
            # Keep original active denominator and include unsupported boundary gaps.
            val=integrate(source,clipped)
            full=sum(b-a for a,b in half)
            gap=0.
            for lo,hi in half:
                last=lo
                for a,b,*_ in intersect(clipped,[(lo,hi)]):
                    gap=max(gap,a-last);last=b
                gap=max(gap,hi-last)
            val.update(activeSeconds=full,coverage=val['supportedSeconds']/full if full else 0,longestGap=gap)
            result.append(val)
        return result
    fp,gp=parts(f),parts(g)
    df,dg=drift(fp),drift(gp)
    delta=dg-df if df is not None and dg is not None else None
    passed=delta is not None and abs(delta)<=1 and all(
        x['coverage']>=.9 and x['longestGap']<=30 and abs(x['meanHR']-y['meanHR'])<=1
        and abs(x['meanSignal']-y['meanSignal'])<=(.05 if channel=='speed' else 5) for x,y in zip(fp,gp))
    return dict(fit=fp,chart=gp,fitD=df,chartD=dg,deltaPP=delta,withinEngineeringBounds=passed)


def validate(directory):
    from garmin_fit_sdk import Decoder, Stream
    def load(name):return json.loads((directory/name).read_text('utf8'))
    meta=load('provenance.json')
    for name in ('original.fit','detail.json','chart.json'):
        if sha256((directory/name).read_bytes()).hexdigest()!=meta['sources'][name]['sha256']:raise ValueError('source fingerprint differs')
    local,detail,chart=load('local.json'),load('detail.json'),load('chart.json')
    if str(local['id'])!=str(detail['activityId']) or str(local['id'])!=meta['activityId']:raise ValueError('source identity mismatch')
    stream=lambda:Stream.from_file(str(directory/'original.fit'))
    if not Decoder(stream()).check_integrity():raise ValueError('FIT integrity')
    msgs,errors=Decoder(stream()).read()
    if errors or len(msgs.get('session_mesgs',[]))!=1:raise ValueError('FIT decode or ambiguous session')
    s=msgs['session_mesgs'][0];summary=detail['summaryDTO']
    origin=utc(s['start_time'])
    start=datetime.fromisoformat(summary['startTimeGMT'])
    connect=(start if start.tzinfo else start.replace(tzinfo=timezone.utc)).timestamp()
    elapsed=s['total_elapsed_time'];timer=s['total_timer_time']
    differences=dict(startSeconds=connect-origin,elapsedSeconds=summary['elapsedDuration']-elapsed,
        timerSeconds=summary['duration']-timer,distanceMeters=summary['distance']-s['total_distance'],
        localDistanceMeters=local['distanceMeters']-summary['distance'] if local.get('distanceMeters') is not None else None,
        localDurationSeconds=local['durationSeconds']-summary['duration'] if local.get('durationSeconds') is not None else None)
    aligned=abs(differences['startSeconds'])<=2 and abs(differences['elapsedSeconds'])<=2 and abs(differences['distanceMeters'])<=max(2,.001*s['total_distance']) and local['date']==summary['startTimeLocal'][:10]
    if differences['localDistanceMeters'] is None or differences['localDurationSeconds'] is None:
        aligned=False
    elif abs(differences['localDistanceMeters'])>max(2,.001*s['total_distance']) or abs(differences['localDurationSeconds'])>2 or abs(differences['timerSeconds'])>2:
        aligned=False
    records=msgs.get('record_mesgs',[])
    rows=[]
    for r in records:
        t=utc(r.get('timestamp'))
        if t is not None:rows.append((t-origin,dict(heartRate=r.get('heart_rate'),speed=r.get('enhanced_speed') if r.get('enhanced_speed') is not None else r.get('speed'),power=r.get('power'))))
    f=series(rows);g=graph_series(chart,origin)
    active,triggers=timer_intervals(msgs.get('event_mesgs',[]),origin,timer)
    steps={r.get('message_index'):r.get('intensity','unknown') for r in msgs.get('workout_step_mesgs',[]) if r.get('message_index') is not None}
    laps=msgs.get('lap_mesgs',[])
    boundaries=[('session',0,elapsed,None,'unknown')]
    for index,lap in enumerate(laps):
        a,b=utc(lap.get('start_time')),utc(lap.get('timestamp'))
        length=lap.get('total_elapsed_time')
        if a is not None and number(length) and length>0 and (b is None or abs(b-a-length)>2):
            # Some exported laps carry the session start in timestamp. The lap's own
            # recorded elapsed duration measures its performed length independently.
            b=a+length
        next_start=utc(laps[index+1].get('start_time')) if index+1<len(laps) else None
        if next_start is not None and b is not None and b>next_start+2:continue
        if a is not None and b is not None and origin<=a<b<=origin+elapsed+2:
            idx=lap.get('wkt_step_index')
            boundaries.append((f'lap-{index+1}',a-origin,b-origin,idx,steps.get(idx) or lap.get('intensity') or 'unknown'))
    out=dict(method='fit-chart-paired-v1',nomination=meta.get('nomination'),aligned=aligned,differences=differences,
        durations=dict(elapsed=elapsed,timer=timer,moving=summary.get('movingDuration'),catalogue=local.get('durationSeconds')),
        activeIntervals=active,interiorStopReasons=triggers[:-1],fitTiming=f[2],graphTiming=g[2],
        planSteps=len(steps),executedLaps=len(laps),linkedLaps=sum(l.get('wkt_step_index') in steps for l in laps),
        stepsCompletedEvents=sum(e.get('event')=='workout_step' for e in msgs.get('event_mesgs',[])),
        stepEventTypes=sorted({str(e.get('event_type')) for e in msgs.get('event_mesgs',[]) if e.get('event')=='workout_step'}),
        recordFields={k:sum(r.get(k) is not None for r in records) for k in ('speed','enhanced_speed','distance','power','grade')},
        deviceSourceTypes=sorted({str(d.get('source_type')) for d in msgs.get('device_info_mesgs',[]) if d.get('source_type')}),
        recordGrade=sum(number(r.get('grade')) for r in records),speedSource='unknown',treadmillCalibration='unknown',
        segments=[])
    extent=g[0]
    allowance=max(2,min(10,g[2]['medianSpacing'] or 0))
    graph_bounds=bool(extent and abs(extent[0][0]-(connect-origin))<=allowance and
                      abs(extent[-1][0]-(connect-origin)-summary['elapsedDuration'])<=allowance)
    out['chartSessionExtentConsistent']=graph_bounds
    out['fitSessionEndOffset']=utc(s['timestamp'])-origin if utc(s.get('timestamp')) is not None else None
    if not aligned:return out
    pair_support={ch:(supports(f,ch,active),supports(g,ch,active)) for ch in ('speed','power')}
    for name,lo,hi,idx,purpose in boundaries:
        seg=dict(name=name,start=lo,end=hi,stepIndex=idx,purpose=purpose,matched={},chartOnly={})
        seg['sampling']={}
        for label,source in (('fit',f),('chart',g)):
            samples=[(t,v) for t,v in source[0] if lo<=t<=hi]
            gaps=sorted(b[0]-a[0] for a,b in zip(samples,samples[1:]))
            seg['sampling'][label]=dict(uniqueTimes=len(samples),spacingMedian=median(gaps) if gaps else None,
                spacingP90=gaps[int(.9*(len(gaps)-1))] if gaps else None,longestGap=max(gaps,default=None),
                missingByChannel={k:sum(not number(v.get(k)) for _,v in samples) for k in ('heartRate','speed','power')})
        for ch in ('speed','power'):
            if active:
                comp=compare_segment(f,g,active,lo,hi,ch,pair_support[ch])
                if hi-lo>4:comp['trimmedDeltaPP']=compare_segment(f,g,active,lo+2,hi-2,ch,pair_support[ch])['deltaPP']
                seg['matched'][ch]=comp
                standalone=[integrate(pair_support[ch][0],w) for w in halves(active,lo,hi)]
                comp['fitOnly']=standalone
                comp['fitOnlyD']=drift(standalone)
            # The chart cannot borrow performed laps or stop timestamps from the FIT.
            if name=='session' and graph_bounds and abs(summary['elapsedDuration']-summary['duration'])<=2:
                offset=connect-origin
                parts=[integrate(supports(g,ch),h) for h in halves([(offset,offset+summary['elapsedDuration'])],offset,offset+summary['elapsedDuration'])]
                dg=drift(parts)
                df=seg['matched'].get(ch,{}).get('fitOnlyD')
                delta=dg-df if dg is not None and df is not None else None
                comparable=seg['matched'].get(ch,{}).get('fitOnly',[])
                ok=delta is not None and abs(delta)<=1 and len(comparable)==2 and all(
                    min(a['coverage'],b['coverage'])>=.9 and max(a['longestGap'],b['longestGap'])<=30 and
                    abs(a['meanHR']-b['meanHR'])<=1 and abs(a['meanSignal']-b['meanSignal'])<=(.05 if ch=='speed' else 5)
                    for a,b in zip(parts,comparable))
                seg['chartOnly'][ch]=dict(halves=parts,D=dg,deltaPP=delta,withinEngineeringBounds=ok,basis='Connect session start and elapsed≈timer within 2s')
        out['segments'].append(seg)
    return out


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    print(json.dumps(validate(parser.parse_args().directory),indent=2,allow_nan=False))
