"""One owner-bound run at a time. No provider requests or writes."""
from datetime import datetime
import hashlib
import json
import math
import sqlite3

from fastapi import HTTPException

from . import activity_review, mcp_overview_settings as zones, mcp_profile_refresh
from . import osm_local, period_archive_retention as retention, run_gps_view, run_insights_fit, user_profile
from .mcp_activity_details import num
from .mcp_activity_refresh import bound_record
from .run_archive import LocalRuns
from .run_duel import _measurements


PRIVATE = {"Cache-Control": "private, no-store"}
SQL = """SELECT a.*,s.data_json,coalesce(v.manual_rpe,p.rpe,v.watch_rpe) AS rpe,
        coalesce(v.manual_feel,v.watch_feel) AS feel FROM activities a
        LEFT JOIN analytics_activity_snapshots s ON s.activity_id=a.activity_id
        LEFT JOIN activity_reviews v ON v.activity_id=a.activity_id
        LEFT JOIN activity_rpe p ON p.activity_id=a.activity_id AND p.activity_date=a.activity_date
        """


def scope_for(core, request, expected=None):
    """Use only the already-loaded Hill state. HillSync.read can schedule work."""
    hill = getattr(getattr(request.app.state, "hill", None), "data", None)
    try:
        scope = retention.checked_bound_scope(retention.root(), core.ARCHIVE_PATH, hill)
        if expected is not None and scope != expected:
            raise ValueError("Scope changed")
        return scope
    except (OSError, ValueError, TypeError):
        raise HTTPException(503, "Lokalna arhiva nije dostupna za odabrani profil.",
                            headers=PRIVATE) from None


def _selected(db, key, day, sport):
    cursor = db.cursor()
    cursor.row_factory = sqlite3.Row
    if key.isascii() and key.isdigit() and 0 < len(key) <= 20:
        row = cursor.execute(SQL + """WHERE a.activity_id=? AND a.activity_date=? AND a.sport=?
            AND a.is_run=1 AND a.distance_meters>0 AND a.duration_seconds>0""",
            (key, str(day), sport)).fetchone()
        if row and str(row["activity_id"]) == key:
            return row
    raise HTTPException(404, "Trčanje nije pronađeno za odabrani datum i vrstu.", headers=PRIVATE)


def selected(core, key, day, sport):
    with core.archive_connection() as db:
        return _selected(db, key, day, sport)


def number(n):
    return n if type(n) in (float,int) and math.isfinite(n) else None

def numeric(obj, keys):
    return {k:number(obj[k]) for k in keys.split() if number(obj.get(k)) is not None}

def same(a,b,tol=.05):
    return number(a) is not None and number(b) is not None and abs(a-b)<=tol

def config(core, scope):
    body=mcp_profile_refresh.read(core,scope,'profile_body') or []
    # Only unique measured weights on the same calendar day. Do not copy the history into the viewer.
    daily={}
    for row in body:
        w=number(row.get('weight'))
        if w and w>0:
            kg=w/1000 if w>=1000 else w
            daily.setdefault(row['calendarDate'],set()).add(kg)
    kg_by_date={d:next(iter(v)) for d,v in daily.items() if len(v)==1}
    try:
        observed=zones.read_exact(core,zones.PATH,None,scope) or {}
    except (OSError, ValueError, TypeError, KeyError):
        observed={}
    settings=(observed.get('data') or [{}])[0]
    try:
        user=user_profile.load(core).personal.sex
    except HTTPException:
        user=None
    return kg_by_date,dict(max=number(settings.get('maxHeartRateUsed')),rest=number(settings.get('restingHeartRateUsed')),
        coefficients=user if user in ('male','female') else None, date=str(observed.get('_fetchedAt',''))[:10],
        floors=[number(settings.get(f'zone{i}Floor')) for i in range(1,6)])

def hill_for(run,hill):
    name=hashlib.sha256(str(run['id']).encode()).hexdigest()[:20]+'.json'
    h=hill.get('profiles',{}).get(name,{})
    meta=h.get('metadata') or {}
    detail=h.get('summary') or {}
    if h.get('retry') or meta.get('file')!=name:return {}
    for rec in (meta,detail):
        if (rec.get('date')!=run['date'][:10] or rec.get('kind')!='run' or
            not same(run['distanceMeters'],rec.get('distance'),max(2,run['distanceMeters']*.001))):return {}
    return dict(points=[number(v) for v in detail.get('profile',[])], gaps=detail.get('breaks',[]))

def samples(track,run):
    period=number(track.get('periodSeconds'))
    if not period or period<1 or period>120:return []
    results=[]
    for b in track.get('bins') or []:
        start=number(b.get('fromSeconds'))
        if start is None or start<0 or (results and start<results[-1][0]+period):return []
        m=b.get('metrics',{})
        def val(key):
            item=m.get(key) or {}
            return number(item.get('v')) if (number(item.get('n')) or 0)>0 else None
        d=val('distance')
        if d is None or d<0 or d>run['distanceMeters']+max(5,run['distanceMeters']*.005) or (results and d<results[-1][1]):return []
        results.append([start,d,val('heartRate'),val('speed'),val('power'),val('altitude'),val('cadence')])
    return results

def _lap_values(rows):
    if not isinstance(rows,list) or not rows or not all(isinstance(row,dict) for row in rows):return []
    return [{k:number(row.get(k)) for k in ('distanceMeters','durationSeconds','power','avgHeartRate','elevationGain')} for row in rows]

def _cadence_unit(average, observed):
    if average and observed and observed>0:
        if abs(average*2/observed-1)<=.07:return 'rpm'
        if abs(average/observed-1)<=.07:return 'spm'
    return None

def laps_for(rows,s):
    laps=_lap_values(rows)
    if not laps:return []
    if any((l['durationSeconds'] or 0)<=0 or (l['distanceMeters'] or 0)<=0 for l in laps):return []
    for key in ('distanceMeters','durationSeconds'):
        if not same(sum(l[key] for l in laps),s[key],max(1,s[key]*.001)):return []
    cadence=[num(row.get('cadence'),0,300) for row in rows]
    if all(v is not None for v in cadence):
        mean=sum(v*l['durationSeconds'] for v,l in zip(cadence,laps))/sum(l['durationSeconds'] for l in laps)
        unit=_cadence_unit(mean,s.get('averageCadence'))
        if unit:
            for value,lap in zip(cadence,laps):
                steps=value*2 if unit=='rpm' else value
                if 0<=steps<=300:lap['cadenceSpm']=steps
    return laps

def _unaligned_laps(mcp):
    """Keep ordered watch measurements separate from the activity's time/distance axes."""
    attempts=mcp.get('attempts')
    attempt=attempts.get('splits') if isinstance(attempts,dict) else None
    if not isinstance(attempt,dict) or attempt.get('state') not in ('verified','partial'):return []
    rows=mcp.get('splits')
    laps=_lap_values(rows)
    if not laps or len(laps)>1000:return []
    first=rows[0].get('lap')
    if first not in (0,1) or any(type(r.get('lap')) is not int or r['lap']!=first+i for i,r in enumerate(rows)):return []
    for key in ('distanceMeters','durationSeconds'):
        values=[l[key] for l in laps]
        if any(v is None or v<0 for v in values) or sum(values)<=0:return []
    return laps

def one(row,store,scope,hill):
    try:
        snap=json.loads(row['data_json'] or '{}')
    except (ValueError,TypeError):
        snap={}
    if not isinstance(snap,dict) or not isinstance(snap.get('date'),str):
        snap={}
    if not scope or not isinstance(hill,dict) or hill.get('account')!=scope[1]:
        raise HTTPException(503, 'Profil arhive se promijenio.', headers=PRIVATE)
    aid=str(row['activity_id'])
    date=row['activity_date']
    distance=number(row['distance_meters'])
    timer=number(row['duration_seconds'])
    if not distance or not timer or min(distance,timer)<=0:return None
    if not (str(snap.get('id'))==aid and snap.get('date','')[:10]==date and snap.get('type')==row['sport']
          and snap.get('isRun') and same(distance,snap.get('distanceMeters')) and same(timer,snap.get('durationSeconds'))):
        snap={}
    run=dict(id=aid,date=snap.get('date',date),type=row['sport'],distanceMeters=distance,durationSeconds=timer,
             elapsedSeconds=snap.get('elapsedSeconds'),isRun=True)
    record=store.read(run)
    record={**record,'mcpActivity':bound_record(record,scope)}
    details=record.get('multisport') or {}
    mcp=record['mcpActivity'] or {}
    detail=mcp.get('summary') or details.get('summary') or {}
    if not same(detail.get('distanceMeters'),distance,2) or not same(detail.get('durationSeconds'),timer,1):
        detail={}
    summary=numeric(snap,'maxHeartRate averageCadence strideLength groundContactTime verticalOscillation verticalRatio calories trainingEffect anaerobicEffect elapsedSeconds trainingLoad')
    for key,v in numeric(detail,'maxHeartRate calories power elevationLoss maxSpeedMps maxPower trainingEffect anaerobicEffect elapsedSeconds trainingLoad').items():
        summary.setdefault(key,v)
    for k,v in [('avgHeartRate',row['average_heart_rate']),('elevationGain',row['elevation_gain']),('power',snap.get('averagePower')),
                ('trainingLoad',row['training_load']),('rpe',row['rpe']),('feel',row['feel'])]:
        if number(v) is not None:summary[k]=v
    summary.update(distanceMeters=distance,durationSeconds=timer)
    dto=run_insights_fit.summary_for(run,mcp)
    # Garmin activity summaries use cm for stride length. Preserve already
    # normalized activity measurements, including zero where recorded.
    for key,source,lo,hi in (
            ('averageCadence','averageRunCadence',40,300), ('strideLength','strideLength',20,400),
            ('groundContactTime','groundContactTime',40,800), ('verticalOscillation','verticalOscillation',.1,100),
            ('verticalRatio','verticalRatio',.01,100)):
        value=num(dto.get(source),lo,hi)
        if value is not None:summary.setdefault(key,value/100 if key=='strideLength' else value)
    zone_seconds=snap.get('zoneSeconds') or []
    if not isinstance(zone_seconds,list) or len(zone_seconds)!=5 or not all(number(v)!=None and v>=0 for v in zone_seconds) or not sum(zone_seconds):zone_seconds=[]
    track=details.get('track') or {}
    bins=samples(track,run)
    laps=laps_for(mcp.get('splits'),summary) or laps_for(details.get('splits'),summary)
    unaligned=[] if laps else _unaligned_laps(mcp)
    checked=_measurements(run,record)[1]
    measured=[v[6] for v in bins if v[6] and v[6]>0]
    unit=_cadence_unit(sum(measured)/len(measured),summary.get('averageCadence')) if measured else None
    km=[]
    for b in record.get('km') or []:
        index=b.get('km')
        if type(index)!=int or not 1<=index<=distance/1000 or (km and index<=km[-1]['km']):continue
        point=numeric(b,'km pulse power pace ascent coverage pulseCoverage head cadence strideLength groundContactTime verticalOscillation verticalRatio moving stopped')
        if (point.get('coverage') or 0)<.95:continue
        if (point.get('pulseCoverage') or 0)<.95:point.pop('pulse',None)
        point['cadenceSpm']=(checked.get(index) or {}).get('cadence')
        point.pop('cadence',None)
        km.append(point)
    profile=hill_for(run,hill)
    period=track.get('periodSeconds') if bins else None
    if mcp.get('fitTrace'):
        need_hill=not any(p is not None for p in profile.get('points',[]))
        need_km=len(km)<int(distance//1000) or any(
            k.get(field) is None for k in km for field in ('cadenceSpm','strideLength','groundContactTime','verticalOscillation','verticalRatio'))
        if not bins or need_km or need_hill or 'verticalRatio' not in summary:
            measured_bins,measured_km,measured_hill,dynamics=run_insights_fit.projection(
                run,mcp,need_bins=not bins,need_km=need_km,need_hill=need_hill)
            for key,value in dynamics.items():
                summary.setdefault(key,value)
            if measured_bins:
                bins=measured_bins
                period=run_insights_fit.PERIOD
                unit='rpm' if any(b[6] is not None for b in bins) else None
            if measured_hill:profile=measured_hill
            if measured_km:
                by_km={k['km']:k for k in km}
                for extra in measured_km:
                    prior=by_km.setdefault(extra['km'],extra)
                    for field,value in extra.items():
                        if prior.get(field) is None:prior[field]=value
                km=[by_km[n] for n in sorted(by_km)]
    weather={}
    if run['type']!='treadmill_running':
        weather=numeric(record,'humidity temperature')
        try:w=store.read(run,'wind')
        except (ValueError,OSError,TypeError):w={}
        wsum=(w.get('summary') or {}) if w.get('version')==1 else {}
        obs=wsum.get('weather') or {}
        if obs.get('status') in ('available','partial'):
            weather.update(numeric(obs,'humidity wind gust direction rain'))
            if number(obs.get('temp'))!=None:weather['temperature']=obs['temp']
    return dict(id=aid,type=run['type'],day=date,cadenceUnit=unit,date=run['date'],name=str(row['name'] or 'Trčanje')[:150],indoor=run['type']=='treadmill_running',
                s=summary, zones=zone_seconds, km=km, laps=laps, unalignedLaps=unaligned,
                bins=bins, period=period, hill=profile,weather=weather,path=[])

def detail(core, request, key, day, sport, route):
    scope = scope_for(core, request)
    with core.archive_connection() as db:
        if not db.in_transaction:
            db.execute("BEGIN")
        row = _selected(db, key, day, sport)
        review = activity_review.read(db, key, day)
    review.pop("ok", None)
    run = one(row, LocalRuns(core.ARCHIVE_PATH), scope, request.app.state.hill.data)
    if run is None:
        raise HTTPException(404, "Trčanje nema valjane podatke.", headers=PRIVATE)
    weights, profile = config(core, scope)
    weight = weights.get(str(day))
    if weight and run["s"].get("power") is not None:
        run["s"]["powerPerKg"] = round(run["s"]["power"] / weight, 5)
    if route:
        run.update(run_gps_view.selected(core.ARCHIVE_PATH, scope, run))
    scope_for(core, request, expected=scope)
    return dict(ok=True, run=run, profile=profile, review=review,
                created=datetime.now(core.LOCAL_TZ).isoformat(timespec="minutes"))


def local_map(core, request, key, day, sport, w, h):
    if not (250 <= w <= 1400 and 180 <= h <= 1400 and min(w, h) <= 400):
        raise HTTPException(400, "Nepodržan okvir karte.", headers=PRIVATE)
    scope = scope_for(core, request)
    selected(core, key, day, sport)
    entry = run_gps_view.record(core.ARCHIVE_PATH, scope, dict(id=key, day=str(day)))
    frame = run_gps_view.project(entry, frame_only=True)
    packet = osm_local.packet(frame, w, h)
    scope_for(core, request, expected=scope)
    return dict(ok=True, **packet)
