"""Exact kilometer aggregates of the recorded indoor device, not GPS-grade routes."""
from .health import finite
from .run_archive import dynamics
from .run_track import bounds,_chart_points


def indoor_kilometers(run,summary,chart):
    if (run['type']!='treadmill_running' or str(chart.get('activityId'))!=str(run['id'])
            or chart.get('detailsAvailable') is False):
        return []
    clock=bounds(run,summary)
    if not clock:
        return []
    start,end=clock
    distance=finite(run.get('distanceMeters'))
    duration=finite(run.get('durationSeconds'))
    if distance is None or duration is None or min(distance,duration)<=0:
        return []
    try:points=_chart_points(chart,start)
    except (ValueError,TypeError,OverflowError,KeyError):return []
    if (len(points)<3 or len(points)>10000 or abs(points[0].time-start)>1.5 or abs(points[-1].time-end)>2
            or any(p.distance is None for p in points) or abs(points[0].distance)>1.5
            or abs(points[-1].distance-distance)>max(2,distance*.001)):
        return []
    if all(p.timer is not None for p in points) and abs(points[0].timer)<=1.5 and abs(points[-1].timer-duration)<=2:
        active=[p.timer for p in points]
    elif abs((end-start)-duration)<=2:
        active=[p.time-start for p in points]
    else:
        return [] # No safe assumption about the clock around paused time.
    samples=dynamics(chart)
    slots={i:dict(m=0.,seconds=0.,wall=0.,hr_seconds=0.,hr_sum=0.) for i in range(1,1+min(500,int(distance//1000)))}
    broken=set()
    for i,(a,b) in enumerate(zip(points,points[1:])):
        dt=b.time-a.time;da=active[i+1]-active[i];m=b.distance-a.distance
        if dt<=0 or m<0 or da<0 or da>dt+1 or m>12*max(0,da):
            return []
        left=max(1,int(a.distance//1000)+1);right=min(len(slots),int(b.distance//1000)+1)
        if dt>15:
            broken.update(range(left,right+1));continue
        if m==0:
            s=slots.get(left)
            if s:s['seconds']+=da;s['wall']+=dt
            continue
        if da<=0:return []
        valid_hr=all(p.hr is not None and 40<=p.hr<=240 for p in (a,b))
        for n in range(left,right+1):
            lo,hi=max(a.distance,(n-1)*1000),min(b.distance,n*1000)
            if hi<=lo:continue
            chunk=hi-lo;frac=chunk/m
            s=slots[n];s['m']+=chunk;s['seconds']+=da*frac;s['wall']+=dt*frac
            if valid_hr:
                fa,fb=(lo-a.distance)/m,(hi-a.distance)/m
                hr=a.hr+(b.hr-a.hr)*(fa+fb)/2
                s['hr_seconds']+=da*frac;s['hr_sum']+=hr*da*frac
    out=[]
    for km,s in slots.items():
        seconds=s['seconds']
        if km in broken or s['m']<999.0 or not 90<=seconds<=900:
            continue
        hr_fraction=s['hr_seconds']/seconds
        out.append(dict(km=km,pace=seconds,pulse=s['hr_sum']/s['hr_seconds'] if hr_fraction>=.9 else None,
                        moving=None,stopped=None,ascent=None,head=None,coverage=min(1.,s['m']/1000),
                        pulseCoverage=min(1.,hr_fraction),**samples.get(km,{})))
    return out

