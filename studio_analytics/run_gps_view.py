"""Only the selected activity leaves the reader as a relative, local drawing."""
from math import cos,radians,hypot,isfinite
from statistics import median
from datetime import datetime
from zoneinfo import ZoneInfo
import zlib
from . import gps_private

def record(db,scope,run):
    # read checks the bound database/account again, owner, activity, day, digest and every sample.
    if not scope:
        return None
    try:
        return gps_private.read(db,scope,run['id'],run['day'])
    except (OSError,ValueError,TypeError,EOFError,OverflowError,zlib.error):
        return None

def status(entry):
    if not entry:return 'unavailable'
    if entry['state']=='no_gps':return 'no_gps'
    if entry['state']=='recorded' and entry['count']>=2 and entry['points'][0][0]<entry['points'][-1][0]:
        return 'recorded'
    return 'unavailable'

def project(entry, *, frame_only=False):
    state=status(entry)
    missing=dict(path=[],gpsState='unavailable')
    if state!='recorded':return dict(path=[],gpsState=state)
    points=entry['points']
    t0=points[0][0]
    times=[(p[0]-t0)/1000 for p in points]
    steps=[b-a for a,b in zip(times,times[1:])]
    # Map geometry is dimensionless. No location, start instant or access key in the response.
    if min(steps)<=0:return missing
    limit=max(10,min(30,4*median(steps)))
    top=max(p[1] for p in points)
    bottom=min(p[1] for p in points)
    factor=cos(radians((top+bottom)/2))
    xs=[0.]
    lengths=[0.]
    breaks=[]
    for i,dt in enumerate(steps,1):
        a,b=points[i-1],points[i]
        delta=((b[2]-a[2]+180)%360)-180
        xs.append(xs[-1]+delta*factor)
        meters=111195*hypot(delta*cos(radians((b[1]+a[1])/2)),b[1]-a[1])
        if dt>limit or meters>max(12,dt*12):
            breaks.append(i)
            # Reserve an interval in the time axis without inventing a connecting line.
            if meters>dt*12:meters=0.
        lengths.append(lengths[-1]+meters)
    length=lengths[-1]
    left,right=min(xs),max(xs)
    scale=max((right-left)/430,(top-bottom)/290)
    if not scale or not isfinite(length) or length<=0 or len(breaks)==len(steps):return missing
    if frame_only:
        return points[0][2]+(left+right)/2/factor,(top+bottom)/2,factor,scale
    path=[[round(250+(x-(left+right)/2)/scale,3),round(180+((top+bottom)/2-p[1])/scale,3)]
          for x,p in zip(xs,points)]
    # Keep immobile points distinguishable in a binary search, with a negligible (< 0.001 mm/km)
    # tie-breaker. The distance fraction is an estimate, never a new activity measurement.
    fractions=[(v/length)*(1-1e-10)+(t/times[-1])*1e-10 for v,t in zip(lengths,times)]
    fractions[-1]=1.
    return dict(path=path,gpsState='recorded',gps=dict(times=times,fractions=fractions,breaks=breaks,meters=round(length,3)))

def selected(db,scope,run):
    entry=record(db,scope,run)
    result=project(entry)
    if 'gps' in result and len(run.get('date') or '')>10:
        try:
            t=datetime.fromisoformat(run['date'])
            if t.tzinfo is None:t=t.replace(tzinfo=ZoneInfo('Europe/Zagreb'))
            result['gps']['offset']=round(entry['points'][0][0]/1000-t.timestamp(),3)
        except (ValueError,OverflowError,OSError):
            result['gps']['offset']=None
    return result
