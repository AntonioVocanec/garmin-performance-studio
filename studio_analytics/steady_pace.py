"""On-demand descriptive speed suggestions from a single verified Connect snapshot."""
from bisect import bisect_left, bisect_right
from itertools import groupby
from math import ceil, floor, isfinite, sqrt

from .pace_pulse import MIN_PAIRED_POINTS, number, prepare_session, range_halves, supports

METHOD = 'steady-speed-window-v1'
MIN_SECONDS = 600
MIN_SPEED = 0.8
MAX_CV = 0.08
MAX_TREND = 0.08
GRID_SECONDS = 30
MAX_BLOCKS = 96


def speed_runs(points, limit):
    """Split at unsupported speed and long gaps in paired coverage, retaining short gaps in HR."""
    spans = []
    for (a, first), (b, last) in zip(points, points[1:]):
        x, y = first.get('speed'), last.get('speed')
        if b-a <= limit and all(number(v) and v >= 0 for v in (x,y)):
            paired = all(number(p.get('heartRate')) and p['heartRate'] > 0 for p in (first,last))
            spans.append((a,b,x,y,paired))
    contiguous = []
    for span in spans:
        if contiguous and contiguous[-1][1] != span[0]:
            yield from split_sensor_gaps(contiguous)
            contiguous = []
        contiguous.append(span)
    yield from split_sensor_gaps(contiguous)


def split_sensor_gaps(spans):
    run = []
    for paired, group in groupby(spans, key=lambda span: span[4]):
        block = list(group)
        if not paired and block[-1][1] - block[0][0] > 30:
            if run:
                yield run
                run = []
        else:
            run.extend(block)
    if run:
        yield run


def window_candidates(run, elapsed, measured):
    """Prefix integrals at grid edges. Every supported speed contributes, including missing-HR intervals."""
    start = max(0,ceil(run[0][0]))
    end = min(floor(elapsed),floor(run[-1][1]))
    duration = end-start
    if duration < MIN_SECONDS:
        return
    step = GRID_SECONDS * max(1,ceil(duration/(MAX_BLOCKS*GRID_SECONDS)))
    edges = [*range(start,end,step),end]
    # At every candidate edge and midpoint, integrate speed, speed squared, t*speed and paired seconds.
    knots = sorted(set(edges) | {(a+b)/2 for a in edges for b in edges if b-a >= MIN_SECONDS})
    moments = {}
    total = [0.,0.,0.,0.]
    index = 0
    left = start
    for right in knots:
        while left < right:
            a,b,x,y,paired = run[index]
            stop = min(b,right)
            dt = stop-left
            if dt > 0:
                v = x+(y-x)*(left-a)/(b-a)
                w = x+(y-x)*(stop-a)/(b-a)
                distance = dt*(v+w)/2
                total[0] += distance
                total[1] += dt*(v*v+v*w+w*w)/3
                total[2] += (left-start)*distance + dt*dt*(v+2*w)/6
                if paired:
                    total[3] += dt
                left = stop
            if b <= right:
                index += 1
        moments[right] = tuple(total)
    for i,a in enumerate(edges):
        for b in edges[i+1:]:
            seconds = b-a
            if seconds < MIN_SECONDS:
                continue
            mid = (a+b)/2
            ma, mb = moments[a], moments[b]
            avg = (mb[0]-ma[0])/seconds
            second = (mb[1]-ma[1])/seconds
            if not all(isfinite(v) for v in (avg,second,mb[2],ma[2])) or avg <= 0:
                continue
            cv = sqrt(max(0,second-avg*avg))/avg
            trend = 12*((mb[2]-ma[2])/seconds-(mid-start)*avg)/(seconds*avg)
            coverage = [(moments[y][3]-moments[x][3])/(seconds/2) for x,y in ((a,mid),(mid,b))]
            counts = [bisect_right(measured,y)-bisect_left(measured,x) for x,y in ((a,mid),(mid,b))]
            yield a,b,avg,cv,trend,coverage,min(counts)>=MIN_PAIRED_POINTS and min(coverage)>=.9


def suggest(activity, detail, chart, summary_state='available', chart_state='available', *, snapshot):
    info, src = prepare_session(activity,detail,chart,summary_state,chart_state)
    reasons = info['reasons']
    result = dict(activityId=str(activity.get('id')), snapshotId=snapshot,method=METHOD,
                  parameters=dict(minSeconds=MIN_SECONDS,minSpeedMps=MIN_SPEED,maxCV=MAX_CV,
                                  maxRelativeTrend=MAX_TREND,gridSeconds=GRID_SECONDS,maxBlocks=MAX_BLOCKS),
                  status='unreliable_source',reasons=list(reasons),suggestions=[],considered=0,
                  limitations=[s for s in info['limitations'] if s!='whole_session'])
    if reasons:
        if all(r=='too_short' for r in reasons):
            result.update(status='no_candidates',reasons=['short_session'])
        elif all(r in ('missing_speed','missing_heartRate','no_timed_samples','summary_unavailable','chart_unavailable') for r in reasons):
            result['status']='insufficient_data'
        return result
    elapsed = info['elapsedSeconds']
    if elapsed < MIN_SECONDS:
        result.update(status='no_candidates',reasons=['short_session'])
        return result

    points,limit,sampling = src
    # Discard HR magnitude before any numerical validation or ranking.
    masked = [(t,dict(speed=v.get('speed'),heartRate=1 if number(v.get('heartRate')) and v['heartRate']>0 else None)) for t,v in points]
    paired = supports((masked,limit,sampling),'speed')
    measured = sorted({t for a,b,*_ in paired for t in (a,b)})
    ranked = []
    long_support = False
    missing_support = False
    for block in speed_runs(masked,limit):
        if block[-1][1]-block[0][0] < MIN_SECONDS:
            continue
        long_support = True
        for moving, group in groupby(block,key=lambda span:min(span[2],span[3])>=MIN_SPEED):
            if not moving:
                continue
            for a,b,mean,cv,trend,coverage,eligible in window_candidates(list(group),elapsed,measured):
                result['considered'] += 1
                if cv>MAX_CV or abs(trend)>MAX_TREND:
                    continue
                if not eligible:
                    missing_support = True
                    continue
                ranked.append((a,b,mean,cv,trend))
    ranked.sort(key=lambda c:(c[0]-c[1],round(c[3],10),c[0]))
    selected = result['suggestions']
    for a,b,mean,cv,trend in ranked:
        if any(min(b,s['endSeconds'])-max(a,s['startSeconds']) >= min(b-a,s['durationSeconds'])/2 for s in selected):
            continue
        halves, issues = range_halves(paired,a,b)
        if issues:
            missing_support = True
            continue
        selected.append(dict(id=f'{snapshot}:{METHOD}:{a}-{b}',startSeconds=a,endSeconds=b,durationSeconds=b-a,
                        meanSpeedMps=mean,paceSecondsPerKm=1000/mean,speedCV=cv,relativeSpeedTrend=trend,
                        halfCoverage=[h['coverage'] for h in halves],measuredPairs=[h['pairedPoints'] for h in halves],
                        rank=len(selected)+1,reason='longest_eligible' if not selected else 'distinct_eligible'))
        if len(selected)==3:
            break
    if selected:
        result.update(status='available',reasons=[])
    elif missing_support or not long_support:
        result.update(status='insufficient_data',reasons=['insufficient_contiguous_support'])
    else:
        result.update(status='no_candidates',reasons=['no_steady_moving_window'])
    return result
