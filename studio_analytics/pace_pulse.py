"""Pure sampled-signal arithmetic shared by activity details and offline validation."""
from bisect import bisect_left
from collections import Counter
from datetime import datetime, timezone
from math import isfinite
from statistics import median

from .activity_quality import columns, clock_value, converter


def number(v):
    return isinstance(v,(int,float)) and not isinstance(v,bool) and isfinite(v)


def series(rows):
    counts=Counter(t for t,*_ in rows if number(t))
    points=sorted((t, v if counts[t]==1 else {}) for t,v in {t:v for t,v in rows if number(t)}.items())
    intervals=[b[0]-a[0] for a,b in zip(points,points[1:])]
    spacing=median(intervals) if intervals else None
    return points, min(10,3*spacing) if spacing else 0, dict(rows=len(rows), unique=len(points),
        duplicatedTimes=sum(n>1 for n in counts.values()), reversedTimes=sum(b[0]<a[0] for a,b in zip(rows,rows[1:]) if number(a[0]) and number(b[0])),
        medianSpacing=spacing,longestSpacing=max(intervals,default=None))


def graph_series(chart,origin):
    time,fields=columns(chart)
    factors={key:converter(key,fields[key]) for key in ('heartRate','speed','power')}
    rows=[]
    raw=chart.get('activityDetailMetrics')
    untimed=0
    axes=set()
    for row in raw if isinstance(raw,list) else []:
        values=row.get('metrics') if isinstance(row,dict) else None
        if not isinstance(values,list):values=[]
        def read(col):
            return values[col[0]] if col and col[0]<len(values) else None
        clock=clock_value(read(time),time)
        if not clock:
            untimed+=1
            continue
        axes.add(clock[0])
        point={}
        for key in ('heartRate','speed','power'):
            col=fields[key];v=read(col);factor=factors[key]
            if number(v) and factor is not None:point[key]=v*factor
        rows.append((clock[1]-origin if clock[0]=='absolute' else clock[1],point))
    points,limit,info=series(rows)
    info.update(untimed=untimed,axes=sorted(axes))
    return points,limit,info


def halves(spans,lo,hi):
    spans=[(max(lo,a),min(b,hi)) for a,b in spans if min(hi,b)>max(lo,a)]
    left=sum(b-a for a,b in spans)/2
    result=[[],[]]
    for a,b in spans:
        n=min(left,b-a)
        if n>0:result[0].append((a,a+n))
        if a+n<b:result[1].append((a+n,b))
        left-=n
    return result


def supports(source,key,active=None):
    points,limit,_=source
    result=[]
    ends=[b for a,b in active] if active is not None else []
    for (a,va),(b,vb) in zip(points,points[1:]):
        if b-a>limit:continue
        if active is not None:
            i=bisect_left(ends,b)
            if i==len(active) or a<active[i][0]:continue
        y=[va.get('heartRate'),vb.get('heartRate'),va.get(key),vb.get(key)]
        if all(number(v) and v>=0 for v in y) and min(y[:2])>0:
            result.append((a,b,*y))
    return result


def integrate(support,windows):
    duration=sum(b-a for a,b in windows)
    length=hr=signal=0.
    longest=0.
    # The cursor advances once across the source, including empty timer intervals.
    i=0
    for start,end in windows:
        last=start
        while i<len(support) and support[i][0]<end:
            t,u,h,k,x,y=support[i]
            lo=max(start,t);hi=min(end,u)
            if hi>lo:
                mid=((lo+hi)/2-t)/(u-t)
                dt=hi-lo
                hr+=dt*(h+(k-h)*mid);signal+=dt*(x+(y-x)*mid)
                length+=dt;longest=max(longest,lo-last);last=hi
            if u>end:break
            i+=1
        longest=max(longest,end-last)
    return dict(activeSeconds=duration,supportedSeconds=length,coverage=length/duration if duration else 0,
        longestGap=longest,meanHR=hr/length if length else None,meanSignal=signal/length if length else None,
        efficiency=60*signal/hr if hr else None)


def drift(parts):
    a,b=[h['efficiency'] for h in parts]
    if not number(a) or not a or not number(b):return None
    value=100*(1-b/a)
    return value if number(value) else None


METHOD = 'whole-session-speed-hr-v1'
MIN_SECONDS = 120
MIN_PAIRED_POINTS = 6


RANGE_METHOD = 'selected-range-speed-hr-v1'


def prepare_session(activity, detail, chart, summary_state='available', chart_state='available',
                    *, bounds=None, trace_out=None):
    """Only activity-service summaryDTO.duration has the validated timer mapping."""
    identifier=str(activity.get('id'))
    reasons=[]
    result=dict(activityId=identifier,method=METHOD,source='garmin_connect_chart_1200',
                scope='whole_session',interpretation='descriptive_only',status='unavailable',
                sourceState=dict(summary=summary_state,chart=chart_state),reasons=reasons,
                timeBasis=None,startUTC=None,elapsedSeconds=None,timerSeconds=None,halves=[],
                firstPointSeconds=None,lastPointSeconds=None,sampling=None,changePercent=None,
                limitations=['whole_session','sampled_chart'])
    if bounds is not None:
        lo,hi=bounds
        if not number(lo) or not number(hi) or not 0<=lo<hi:
            raise ValueError('Nevaljane vremenske granice odabira.')
        result.update(method=RANGE_METHOD,scope='selected_range',startSeconds=lo,endSeconds=hi,
                      durationSeconds=hi-lo,limitations=['user_selected','sampled_chart'],boundarySensitivityPP=None)
    if 'treadmill' in str(activity.get('type','')):
        result['limitations'].append('treadmill_context_unknown')
    if not isinstance(detail,dict):detail={}
    if not isinstance(chart,dict):chart={}
    summary=detail.get('summaryDTO')
    if not isinstance(summary,dict):summary={}
    if not summary or summary_state=='unavailable':reasons.append('summary_unavailable')
    if not chart or chart_state=='unavailable':reasons.append('chart_unavailable')
    if any(str(payload.get('activityId'))!=identifier for payload in (detail,chart) if payload):
        reasons.append('identity_unconfirmed')
    if 'stale' in (summary_state,chart_state) and summary_state!=chart_state:
        reasons.append('source_revision_unconfirmed')
    if reasons:return result,None

    start=summary.get('startTimeGMT')
    try:
        dt=datetime.fromisoformat(start)
        if 'T' not in start and ' ' not in start:raise ValueError('missing clock')
        origin=(dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp()
    except (TypeError,ValueError,OverflowError,OSError):
        reasons.append('unknown_clock')
        return result,None
    elapsed=summary.get('elapsedDuration')
    timer=summary.get('duration')
    result.update(startUTC=datetime.fromtimestamp(origin,timezone.utc).isoformat(),
                  elapsedSeconds=elapsed if number(elapsed) else None,timerSeconds=timer if number(timer) else None)
    if not all(number(v) and v>0 for v in (elapsed,timer)):
        reasons.append('unknown_duration')
        return result,None
    lo,hi=bounds if bounds is not None else (0,elapsed)
    if hi>elapsed:raise ValueError('Odabir završava nakon kraja aktivnosti.')
    if timer>elapsed+2:reasons.append('clock_mismatch')
    elif elapsed-timer>2:reasons.append('pause_boundaries_unknown')
    if hi-lo<MIN_SECONDS:reasons.append('range_too_short' if bounds else 'too_short')
    local_date=str(activity.get('date') or '')[:10]
    summary_date=str(summary.get('startTimeLocal') or '')[:10]
    if local_date and summary_date and local_date!=summary_date:reasons.append('source_revision_unconfirmed')
    local_distance=activity.get('distanceMeters')
    distance=summary.get('distance')
    if number(local_distance) and number(distance) and abs(local_distance-distance)>max(2,.001*distance):
        reasons.append('source_revision_unconfirmed')
    local_duration=activity.get('durationSeconds')
    if number(local_duration) and abs(local_duration-timer)>2:reasons.append('source_revision_unconfirmed')

    clock,fields=columns(chart)
    relative=clock and (clock[2].startswith('elapsed') or clock[2]=='sumelapsedduration')
    expected_axis='relative' if relative else 'absolute'
    relative_units={'elapsedseconds':('','s'),'elapsedmilliseconds':('','ms'),'sumelapsedduration':('s','ms')}
    if not clock or (relative and clock[1] not in relative_units[clock[2]]):
        reasons.append('unknown_clock')
    for key in ('heartRate','speed'):
        field=fields[key]
        if not field:reasons.append('missing_'+key)
        elif not field[1] or converter(key,field) is None:reasons.append('unknown_unit_'+key)
    src=graph_series(chart,origin)
    points,limit,info=src
    if info['axes']!=[expected_axis] or info['untimed']:
        reasons.append('unknown_clock')
    result.update(timeBasis='utc_start_plus_elapsed' if relative else 'utc_timestamps',sampling=info)
    if points:
        first,last=points[0][0],points[-1][0]
        result.update(firstPointSeconds=first,lastPointSeconds=last)
        tolerance=max(2,min(10,info['medianSpacing'] or 0))
        if abs(first)>tolerance or abs(last-elapsed)>tolerance:reasons.append('graph_extent_mismatch')
    else:reasons.append('no_timed_samples')
    # Unsupported clocks and pause boundaries cannot define meaningful active halves.
    if any(r in reasons for r in ('pause_boundaries_unknown','unknown_clock','clock_mismatch','source_revision_unconfirmed')):
        result['reasons']=list(dict.fromkeys(reasons))
        return result,None
    if trace_out is not None and points and 'graph_extent_mismatch' not in reasons:
        for t,values in points:
            speed=values.get('speed')
            trace_out.append(dict(elapsedSeconds=t,heartRate=values.get('heartRate'),powerWatts=values.get('power'),
                                  speedMetersPerSecond=speed,paceSecondsPerKm=1000/speed if speed and speed>0 else None))
    if bounds and any(r in reasons for r in ('range_too_short','graph_extent_mismatch','no_timed_samples','unknown_unit_heartRate','unknown_unit_speed','missing_speed','missing_heartRate')):
        return result,None
    return result,src


def compare_session(activity, detail, chart, summary_state='available', chart_state='available',
                    *, bounds=None, trace_out=None):
    result,src=prepare_session(activity,detail,chart,summary_state,chart_state,bounds=bounds,trace_out=trace_out)
    if src is None:return result
    reasons=result['reasons']
    points,limit,_=src
    lo,hi=bounds if bounds is not None else (0,result['elapsedSeconds'])
    support=supports(src,'speed')
    result['halves'],local=range_halves(support,lo,hi)
    if bounds:
        result['channelCoverage'] = channel_coverage(points,limit,result['halves'])
    reasons.extend(local)
    change=drift(result['halves'])
    if change is None and not reasons:reasons.append('undefined_ratio')
    if not reasons:
        result.update(status='available',changePercent=change)
        if bounds:
            trimmed,issues=range_halves(support,lo+2,hi-2)
            probe=drift(trimmed)
            if not issues and probe is not None:
                result['boundarySensitivityPP']=probe-change
                if abs(probe-change)>1:result['limitations'].append('boundary_sensitive')
    result['reasons']=list(dict.fromkeys(reasons))
    return result


def range_halves(support,start,end):
    parts=[];reasons=[]
    for i,window in enumerate(halves([(start,end)],start,end),1):
        a,b=window[0]
        part=integrate(support,window)
        times={t for lo,hi,*_ in support if lo<b and hi>a for t in (lo,hi) if a<=t<=b}
        part.update(startSeconds=a,endSeconds=b,pairedPoints=len(times),paceSecondsPerKm=None)
        speed=part['meanSignal']
        if number(speed) and speed>0:
            pace=1000/speed
            if number(pace):part['paceSecondsPerKm']=pace
        if part['coverage']<.9 or len(times)<MIN_PAIRED_POINTS:reasons.append(f'insufficient_half_{i}')
        if part['longestGap']>30:reasons.append(f'gap_half_{i}')
        if any(v is not None and not number(v) for v in part.values()):
            reasons.append('nonfinite_result')
            part={k:v if number(v) else None for k,v in part.items()}
        parts.append(part)
    return parts,reasons


def channel_coverage(points, limit, halves):
    coverage = []
    for half in halves:
        start, end = half['startSeconds'], half['endSeconds']
        seconds = dict(heartRate=0.,speed=0.)
        for (a, first), (b, last) in zip(points,points[1:]):
            if a >= end:
                break
            overlap = min(b,end) - max(a,start)
            if overlap <= 0 or b-a > limit:
                continue
            for key in seconds:
                x,y = first.get(key),last.get(key)
                if number(x) and number(y) and min(x,y)>=0 and (key!='heartRate' or min(x,y)>0):
                    seconds[key] += overlap
        coverage.append({key:value/(end-start) for key,value in seconds.items()})
    return coverage
