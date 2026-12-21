"""Explicit offline adoption of one already-verified private pilot, never an HTTP route."""
from .full_run_archive import metric_result,store_watch_values
from .run_archive import identity

_FIELDS={'km','elapsed','pace','pulse','moving','stopped','ascent','coverage','pulseCoverage','head',
         'cadence','strideLength','power','groundContactTime'}


def adopt_measured_pilot(core,run,from_store,dest_store):
    """Call only for the already approved pilot and after the normal pre-activation backup."""
    record=from_store.read(run)
    meta=record.get('historicalMetrics') or {}
    points=record.get('km')
    if (record.get('identity')!=identity(run) or not isinstance(points,list)
            or not points or len(points)>500 or meta.get('contract')!='historical-exact-track-v1'
            or meta.get('status')!='saved' or meta.get('source')!='garmin-sampled-distance'
            or any(not isinstance(row,dict) or not set(row)<=_FIELDS for row in points)):
        raise ValueError('Pilot archive contract or identity does not match')
    expected,counts=metric_result(run,record)
    if expected!=meta.get('expected') or counts!=meta.get('observed') or not expected or counts['pace']!=expected or counts['pulse']!=expected:
        raise ValueError('Pilot measurement coverage does not match')
    rating=meta.get('watchReview',{})
    if not isinstance(rating,dict) or rating.get('summaryVerified') is not True:
        raise ValueError('Pilot watch rating evidence not verified')
    rpe,feel=rating.get('rpe'),rating.get('feel')
    if (rpe is not None and not(type(rpe) is int and 0<=rpe<=10)) or (feel is not None and (type(feel) not in (int,float) or feel not in (0,25,50,75,100))):
        raise ValueError('Invalid native rating')
    with core.archive_connection() as db:
        raw=db.execute('SELECT activity_date,sport,is_run,distance_meters,duration_seconds FROM activities WHERE activity_id=?',
                       (str(run['id']),)).fetchone()
        if not raw or not raw[2] or identity(run)!=identity(dict(id=run['id'],date=raw[0],type=raw[1],distanceMeters=raw[3],durationSeconds=raw[4])):
            raise ValueError('Local activity currently has a different identity')
        old={r['km']:r for r in dest_store.read(run).get('km',[])}
        for p in points:
            old[p['km']]={**p,**{k:v for k,v in old.get(p['km'],{}).items() if v is not None}}
        merged=[old[i] for i in sorted(old)]
        _,coverage=metric_result(run,dict(km=merged))
        dest_store.update(run,km=merged,historicalMetrics=dict(contract=meta['contract'],source=meta['source'],
                          expected=expected,observed=coverage,status='saved'))
    # Existing manual or already verified native fields have precedence.
    if rpe is not None or feel is not None:
        store_watch_values(core,run,dict(summaryDTO=dict(directWorkoutRpe=rpe*10 if rpe is not None else None,directWorkoutFeel=feel)))
    return dict(ok=True,km=expected,coverage=coverage,rpePresent=rpe is not None,feelPresent=feel is not None)

