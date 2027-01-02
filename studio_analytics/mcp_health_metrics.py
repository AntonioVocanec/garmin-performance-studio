"""Bound MCP health measurements, deliberately not the full native reports.

This module never calls Garmin on a read, does not own another worker and does
not synthesize a source baseline, UTC timestamp, waveform or hourly column.
An optional job factory uses the already-owned, guarded MCP scheduler/session.
"""
from datetime import date, datetime, time, timedelta, timezone
from math import isfinite
from . import daily_source_archive as archive, period_archive_retention as retention
from . import mcp_health_contracts as contracts, pulse_ox as pulse_model

NIGHT_FIELDS = {
    'heart': 'nightHeartRate', 'hrv': 'nightHrv', 'respiration': 'nightRespiration',
    'temperature': 'skinTemperatureDeviationC', 'oxygen': 'nightSpO2',
}
PULSE_FIELDS = {
    'avg_spo2_percent': 'average', 'lowest_spo2_percent': 'minimum',
    'avg_sleep_spo2_percent': 'sleepAverage',
}


def _pulse(raw, day, zone, fetched):
    if not isinstance(raw, dict) or raw.get('date') != day:
        raise ValueError('Unverified Pulse Ox date')
    values = {dst: raw[src] for src, dst in PULSE_FIELDS.items()
              if archive._number(raw.get(src), (1, 100))}
    if 'minimum' in values and 'average' in values and values['minimum'] > values['average']:
        raise ValueError('Contradictory daily oxygen values')
    # The source supplies a local timestamp. Retain the pair together, never
    # derive a UTC instant or label a different day's last-reading as today's.
    if archive._number(raw.get('latest_spo2_percent'), (1, 100)):
        try:
            stamp = archive._local_source_stamp(raw.get('latest_reading_time'), archive._day(day), zone, fetched)
        except (ValueError, TypeError, OverflowError):
            pass
        else:
            values['latest'] = {'timestampLocal': stamp, 'value': raw['latest_spo2_percent']}
    return 'pulseOxDaily', values


def _raw_pulse(raw, day, zone, fetched):
    """Raw original descriptors identify hourly columns; no positional guess.

    Return only confirmed hour-start oxygen measurements. We deliberately do
    not project altitude until a distinct altitude source contract is approved.
    Contradictory duplicates leave the earlier persisted series authoritative.
    """
    if not isinstance(raw,dict) or raw.get('calendarDate')!=day:
        raise ValueError('Unverified Pulse Ox source date')
    def scalar(*keys):
        v=[raw[k] for k in keys if k in raw and raw[k] is not None]
        return v[0] if v and all(x==v[0] and archive._number(x,(1,100)) for x in v) else None
    summary={'date':day,'avg_spo2_percent':scalar('averageSpO2','averageSpo2'),
             'lowest_spo2_percent':scalar('lowestSpO2','lowestSpo2'),
             'avg_sleep_spo2_percent':scalar('avgSleepSpO2'),
             'latest_spo2_percent':scalar('latestSpO2'),
             'latest_reading_time':raw.get('latestSpO2TimestampLocal')}
    _,scalars=_pulse(summary,day,zone,fetched)
    columns=pulse_model._columns(raw,'spO2HourlyAveragesDescriptorList','spo2ValueDesc')
    hours=raw.get('spO2HourlyAverages')
    if 'timestamp' not in columns or 'spo2Level' not in columns or not isinstance(hours,list):
        return scalars,{}  # preserving valid scalar readings is independent of series availability
    if len(hours)>25:
        raise ValueError('Overlarge hourly oxygen series')
    ti,vi=columns['timestamp'],columns['spo2Level']
    target=archive._day(day)
    first=int(datetime.combine(target,time.min,zone).timestamp()*1000)
    stop=int(datetime.combine(target+timedelta(days=1),time.min,zone).timestamp()*1000)
    points={}
    for row in hours:
        if not isinstance(row,list) or len(row)<=max(ti,vi):
            continue
        stamp,value=row[ti],row[vi]
        if not archive._number(value,(1,100)):
            continue
        if (type(stamp) is not int or not first<=stamp<stop or (stamp-first)%3600000
                or stamp>int(fetched.timestamp()*1000)):
            continue
        if stamp in points and points[stamp]!=value:
            raise ValueError('Contradictory same-hour oxygen values')
        points[stamp]=value
    return scalars,{'oxygen':[{'timestamp':t,'value':points[t]} for t in sorted(points)]} if points else {}


def _readiness(raw, day, zone, fetched):
    if not isinstance(raw, list) or len(raw)>1440:
        raise ValueError('Invalid source readiness response')
    rows = []
    for r in raw:
        if not isinstance(r, dict) or r.get('date') != day:
            raise ValueError('Unverified readiness date')
        score = r.get('score')
        if type(score) is not int or not 1<=score<=100:
            continue  # no confirmed score; zero is not a valid readiness score
        context = r.get('context')
        if context not in ('AFTER_WAKEUP_RESET','AFTER_POST_EXERCISE_RESET','UPDATE_REALTIME_VARIABLES'):
            continue  # not a verified context; do not infer a morning reading
        rows.append({'timestampLocal': r.get('timestamp'), 'context': context, 'score': score})
    return ('readinessScores', {'readings': archive._local_scores(rows, archive._day(day), zone, fetched)}
            if rows else {})


def post_exercise(raw, day, zone, fetched):
    """Keep the original post-exercise snapshots, never the current countdown."""
    if not isinstance(raw, list) or len(raw) > 1440:
        raise ValueError('Invalid source readiness response')
    readings = []
    for r in raw:
        if not isinstance(r, dict) or r.get('date') != day:
            raise ValueError('Unverified readiness date')
        if r.get('context') != 'AFTER_POST_EXERCISE_RESET':
            continue
        hours = r.get('recovery_time_hours')
        if not archive._number(hours, (0, 168)):
            continue
        try:
            stamp = archive._local_source_stamp(r.get('timestamp'), archive._day(day), zone, fetched)
        except (ValueError, TypeError, OverflowError):
            continue
        readings.append(dict(timestampLocal=stamp, context=r['context'], recoveryHours=hours))
    return {'readings': readings} if readings else {}


def capture_bound(core, mcp, tool, day, raw, owner, marker, stamps, *, directory=None, include_evidence=False):
    """Use only after an admitted read_bound(); generation lease spans write."""
    if (owner is None or mcp.current_scope()!=owner or mcp.current_producer()!=owner
            or not mcp.marker_current(marker) or not isinstance(stamps, tuple) or len(stamps)!=2):
        raise ValueError('Missing source producer')
    archive._day(day)
    if archive._day(day)>core.iso_today():
        raise ValueError('Future source date')
    fetched = archive._instant(stamps[1])
    # MCP read_bound already rejects explicit contradictory numeric owner
    # declarations; repeat that same check at this narrow persistence boundary.
    mcp._validate_explicit_owner(raw, owner)
    if tool=='get_spo2_data':
        source, values = _pulse(raw, day, core.LOCAL_TZ, fetched)
    elif tool=='get_studio_dated_spo2_raw':
        scalars,hourly=_raw_pulse(raw,day,core.LOCAL_TZ,fetched)
        captures=[('pulseOxDaily',scalars),('pulseOxHourly',hourly)]
    elif tool=='get_studio_dated_hrv_raw':
        hrv,extra=contracts.raw_hrv_report(raw,day,owner)
        captures=[('hrv',hrv),('hrvRaw',extra)]
    elif tool=='get_studio_dated_hydration_raw':
        captures=[('dailySummaries',contracts.raw_hydration_fields(raw,day,owner))]
    elif tool=='get_training_readiness':
        source, values = _readiness(raw, day, core.LOCAL_TZ, fetched)
    else:
        raise ValueError('Unregistered source')
    if tool in ('get_spo2_data','get_training_readiness'):
        captures=[(source,values)]
        if tool == 'get_training_readiness':
            recovery = post_exercise(raw, day, core.LOCAL_TZ, fetched)
            if recovery:
                # Preserve conflicting hours even when the readiness score
                # for the same moment has changed and will be rejected.
                captures.insert(0, ('postExerciseRecovery', recovery))
    folder = retention.root() if directory is None else directory
    def snapshot():
        try:
            return {source:{key:entry['value'] for key,entry in archive.read_day(folder,core.ARCHIVE_PATH,owner,
                        day=day,source=source,zone=core.LOCAL_TZ).get('mcp',{}).items()}
                    for source,_ in captures}
        except (OSError,ValueError,TypeError,KeyError,ArithmeticError):return None
    with mcp.producer_lease(owner):
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError('Retired source producer')
        before=snapshot() if include_evidence else None
        saved = 0
        for source,values in captures:
            if not values:
                continue
            saved += archive.save_day(folder, core.ARCHIVE_PATH, owner, day=day, source_date=day,
                source=source, producer='mcp', values=values, requested_at=stamps[0],
                fetched_at=stamps[1], zone=core.LOCAL_TZ)
        after=snapshot() if include_evidence else None
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError('Retired source producer')
    observed=any(bool(values) for name,values in captures if name!='postExerciseRecovery')
    if not include_evidence:return {'observed':observed,'saved':saved}
    changed=before!=after if before is not None and after is not None else None
    # These are narrow health projections, not proof of full Garmin reports.
    coverage='partial' if observed else 'unknown'
    parts=dict(captures)
    if tool=='get_studio_dated_spo2_raw' and {'average','minimum'}<=parts.get('pulseOxDaily',{}).keys() and parts.get('pulseOxHourly',{}).get('oxygen'):
        coverage='provisional'  # same day may still add actual hourly samples
    if tool=='get_studio_dated_hrv_raw' and {'hrvLastNight','hrvWeeklyAvg'}<=parts.get('hrv',{}).keys() and {'baselineBalancedLow','baselineBalancedUpper','status'}<=parts.get('hrvRaw',{}).keys():
        coverage='current'
    if tool=='get_studio_dated_hydration_raw' and {'hydrationMl','hydrationGoalMl'}<=parts.get('dailySummaries',{}).keys():coverage='provisional'
    # Avoid persisting/telemetry of a fabricated UTC instant when the source
    # supplies only local timestamps. Hourly oxygen provides actual UTC ms.
    times=[point['timestamp'] for source,values in captures if source=='pulseOxHourly'
           for point in values.get('oxygen',())]
    instant=datetime.fromtimestamp(max(times)/1000,timezone.utc).isoformat() if times else None
    return {'observed':observed,'saved':saved,'changed':changed,'coverage':coverage,'measurementAt':instant}


def _local_range(core, first, last, source, owner, current_scope, directory=None, *, include_latest=False):
    """Current verified local pin, not a requirement for network availability."""
    if owner is None or current_scope()!=owner:
        return None
    folder = retention.root() if directory is None else directory
    try:
        rows = archive.read_range(folder, core.ARCHIVE_PATH, owner, first=first, last=last,
                                  source=source, zone=core.LOCAL_TZ)
    except (OSError,ValueError,TypeError,ArithmeticError):
        return None
    if current_scope()!=owner:
        return None
    selected, stamps = {}, []
    for day, candidates in rows.items():
        entry = archive.choose_producer(candidates)
        if entry:
            selected[day] = {'producer': entry['producer'], **entry['fields']}
            stamps.extend(archive._instant(v['fetchedAt']) for v in entry['stamps'].values())
    if not selected or current_scope()!=owner:
        return None
    # The oldest stamp still bounds coverage. A label for the most recent
    # successful read must not imply that every day in the range was updated.
    result = (selected, archive._iso(min(stamps)))
    return (*result, archive._iso(max(stamps))) if include_latest else result


def nightly_measurements(core, through, owner, current_scope, *, directory=None):
    """A 56-date measured-only view. Not a Garmin Health Status assessment.

    Never pass as a replacement for a known full native Health Status report.
    Existing UI can render the exact night values and unknown comparison; the
    caller must prominently preserve `measuredOnly` / baseline availability.
    """
    if type(through) is not date or through>core.iso_today():
        return None
    first = through-timedelta(days=55)
    result = _local_range(core,str(first),str(through),'healthStatus',owner,current_scope,directory,include_latest=True)
    if result is None:
        return None
    rows, stamp, latest = result
    days = []
    measured = 0
    for n in range(56):
        key = str(first + timedelta(days=n))
        fields = rows.get(key, {})
        readings = {}
        for metric, field in NIGHT_FIELDS.items():
            value = fields.get(field)
            # Skin-temperature deviation zero is real. Oxygen zero in an
            # archived permissive scalar is not a valid physiological reading.
            if (type(value) not in (int,float) or not isfinite(value) or
                    (metric!='temperature' and value<=0) or (metric=='oxygen' and value>100)):
                value = None
            measured += int(value is not None)
            readings[metric] = {'value': value,'low':None,'high':None,'count':None,
                                'status':'unknown' if value is not None else 'missing'}
        row={'date':key,'readings':readings,'outliers':None}
        if any(r['value'] is not None for r in readings.values()):
            row['producer']=fields.get('producer')
        days.append(row)
    if not measured or current_scope()!=owner:
        return None
    return {'ok':True,'through':str(through),'days':days,'fetchedAt':stamp,'latestFetchedAt':latest,'stale':True,
            'measuredOnly':True,'baselinesAvailable':False,'partial':True,'_noSourceRead':True}


def pulse_ox_daily(core, first, last, owner, current_scope, *, directory=None):
    """Exact explicit day scalars only. No hourly / altitude profile."""
    result = _local_range(core,str(first),str(last),'pulseOxDaily',owner,current_scope,directory)
    if result is None:
        return None
    rows, stamp = result
    return {'ok':True,'data':[{'date':day,**fields} for day,fields in sorted(rows.items())],
            'fetchedAt':stamp,'freshness':'stale','partial':True,'_noSourceRead':True,
            'hourlyAvailable':False,'altitudeAvailable':False}


def pulse_ox_profiles(core, first, last, owner, current_scope, *, directory=None):
    """Owner-bound measured hours, explicitly no elevation or range analysis."""
    result=_local_range(core,str(first),str(last),'pulseOxHourly',owner,current_scope,directory)
    if result is None:
        return []
    rows,_=result
    # Daily averages are separate bound observations; never calculate them from
    # hourly means or attach them to a different producer's hourly report.
    daily=_local_range(core,str(first),str(last),'pulseOxDaily',owner,current_scope,directory)
    averages=daily[0] if daily else {}
    profiles=[]
    for key,fields in sorted(rows.items()):
        target=archive._day(key)
        scalars=averages.get(key,{})
        average=scalars.get('average') if scalars.get('producer')==fields.get('producer') else None
        data={'averageSpO2':average}
        oxygen={p['timestamp']:p['value'] for p in fields.get('oxygen',[]) if p['value'] is not None}
        profile=pulse_model._profile(target,core.LOCAL_TZ,data,(oxygen,{},{}))
        if profile:
            profiles.append(profile)
    return profiles if current_scope()==owner else []


def hrv_raw_report(core, first, last, owner, current_scope, *, directory=None):
    """Original HRV baseline/status, not formal five-metric Health Status."""
    result=_local_range(core,str(first),str(last),'hrvRaw',owner,current_scope,directory)
    if result is None:
        return None
    rows,stamp=result
    return {'ok':True,'data':[{'date':day,**fields} for day,fields in sorted(rows.items())],
            '_noSourceRead':True,'partial':True,'freshness':'stale','fetchedAt':stamp}


def readiness_scores(core, first, last, owner, current_scope, *, directory=None):
    """Source-reported local-time/context scores, not the 90-day native report.

    No assumed UTC order, primary tracker, raw recovery minutes, valid sleep,
    long feedback or reconstructed readiness factor grade.
    """
    result = _local_range(core,str(first),str(last),'readinessScores',owner,current_scope,directory,include_latest=True)
    if result is None:
        return None
    rows, stamp, latest = result
    return {'ok':True,'through':str(last),'data':[{'date':day,**fields} for day,fields in sorted(rows.items())],
            'fetchedAt':stamp,'latestFetchedAt':latest,'freshness':'stale','partial':True,'_noSourceRead':True,
            'primaryTrackerKnown':False,'utcTimestampsKnown':False,'fullFactorsAvailable':False}


def make_job(core,mcp,scope,key,tool):
    """Optional registered slot, not a separate worker or automatic opt-in."""
    from .local_mcp_refresh import RefreshJob, Outcome, Observation
    if tool not in ('get_spo2_data','get_training_readiness','get_studio_dated_hrv_raw','get_studio_dated_hydration_raw'):
        raise ValueError('Unknown health job')
    def run():
        # Use the richer tool in the very same Pulse Ox slot; never retry the
        # old tool after a rejected/failed richer dispatch.
        chosen='get_studio_dated_spo2_raw' if tool=='get_spo2_data' and mcp.tools and 'get_studio_dated_spo2_raw' in mcp.tools else tool
        if mcp.tools is None or chosen not in mcp.tools:
            return Outcome('deferred',evidence=Observation(coverage='unsupported' if mcp.tools is not None else 'unknown'))
        with mcp.refresh_permission():
            owner=scope()
            if owner is None or mcp.current_producer()!=owner:
                return Outcome('blocked')
            day=str(core.iso_today())
            raw=mcp.read_bound(chosen,{'date':day},owner)
            if raw is None:
                return Outcome('deferred')
            marker=mcp.marker()
            if chosen=='get_studio_dated_hrv_raw' and isinstance(raw,dict) and raw.get('hrvAvailability')=='deferred':
                owner_keys={'ownerId','userProfilePK','userProfilePk','userProfileId','profileId'}
                summary=raw.get('hrvSummary',{})
                if (raw.get('requestedDate')!=day or raw.get('reason') not in ('missing_summary','unverified_date')
                        or set(raw)-({'requestedDate','hrvAvailability','reason','hrvSummary'}|owner_keys)
                        or not isinstance(summary,dict) or set(summary)-({'baseline'}|owner_keys)
                        or not isinstance(summary.get('baseline',{}),dict) or set(summary.get('baseline',{}))-owner_keys
                        or not mcp.marker_current(marker) or mcp.current_producer()!=owner):
                    raise ValueError('Unverified HRV deferred outcome')
                mcp._validate_explicit_owner(raw,owner)
                stamps=mcp.stamps()
                # Existing deferred path, not confirmed empty. No archive write
                # or extra provider call, and ordinary retry spacing is kept.
                return Outcome('deferred',evidence=Observation(changed=False,coverage='unknown',
                    fetched_at=stamps[1] if isinstance(stamps,tuple) and len(stamps)==2 else None,records=0))
            if isinstance(raw,dict) and raw.get('_studioConfirmedEmpty') is True:
                expected={'_studioConfirmedEmpty':True,'emptyTool':chosen,'requestedDate':day}
                if raw!=expected or not mcp.marker_current(marker) or mcp.current_producer()!=owner:
                    raise ValueError('Unverified empty source outcome')
                stamps=mcp.stamps()
                return Outcome('empty',evidence=Observation(changed=False,coverage='confirmed_empty',
                    fetched_at=stamps[1] if isinstance(stamps,tuple) and len(stamps)==2 else None,records=0))
            stamps=mcp.stamps()
            result=capture_bound(core,mcp,chosen,day,raw,owner,marker,stamps,include_evidence=True)
            return Outcome('received' if result['observed'] else 'deferred',evidence=Observation(
                changed=result['changed'],coverage=result['coverage'],source_day=day if result['observed'] else None,
                measurement_at=result['measurementAt'],fetched_at=stamps[1],records=int(result['observed'])))
    return RefreshJob(key,600,run,retry=1800)
