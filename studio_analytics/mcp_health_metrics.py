"""Bound MCP health measurements, deliberately not the full native reports.

This module never calls Garmin on a read, does not own another worker and does
not synthesize a source baseline, UTC timestamp, waveform or hourly column.
An optional job factory uses the already-owned, guarded MCP scheduler/session.
"""
from datetime import date, timedelta
from math import isfinite
from . import daily_source_archive as archive, period_archive_retention as retention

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


def capture_bound(core, mcp, tool, day, raw, owner, marker, stamps, *, directory=None):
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
    elif tool=='get_training_readiness':
        source, values = _readiness(raw, day, core.LOCAL_TZ, fetched)
    else:
        raise ValueError('Unregistered source')
    folder = retention.root() if directory is None else directory
    with mcp.producer_lease(owner):
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError('Retired source producer')
        saved = archive.save_day(folder, core.ARCHIVE_PATH, owner, day=day, source_date=day,
            source=source, producer='mcp', values=values, requested_at=stamps[0],
            fetched_at=stamps[1], zone=core.LOCAL_TZ)
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError('Retired source producer')
    return {"observed":bool(values),"saved":saved}


def _local_range(core, first, last, source, owner, current_scope, directory=None):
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
    return selected, archive._iso(min(stamps))


def nightly_measurements(core, through, owner, current_scope, *, directory=None):
    """A 56-date measured-only view. Not a Garmin Health Status assessment.

    Never pass as a replacement for a known full native Health Status report.
    Existing UI can render the exact night values and unknown comparison; the
    caller must prominently preserve `measuredOnly` / baseline availability.
    """
    if type(through) is not date or through>core.iso_today():
        return None
    first = through-timedelta(days=55)
    result = _local_range(core,str(first),str(through),'healthStatus',owner,current_scope,directory)
    if result is None:
        return None
    rows, stamp = result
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
    return {'ok':True,'through':str(through),'days':days,'fetchedAt':stamp,'stale':True,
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


def readiness_scores(core, first, last, owner, current_scope, *, directory=None):
    """Source-reported local-time/context scores, not the 90-day native report.

    No assumed UTC order, primary tracker, raw recovery minutes, valid sleep,
    long feedback or reconstructed readiness factor grade.
    """
    result = _local_range(core,str(first),str(last),'readinessScores',owner,current_scope,directory)
    if result is None:
        return None
    rows, stamp = result
    return {'ok':True,'data':[{'date':day,**fields} for day,fields in sorted(rows.items())],
            'fetchedAt':stamp,'freshness':'stale','partial':True,'_noSourceRead':True,
            'primaryTrackerKnown':False,'utcTimestampsKnown':False,'fullFactorsAvailable':False}


def make_job(core,mcp,scope,key,tool):
    """Optional registered slot, not a separate worker or automatic opt-in."""
    from .local_mcp_refresh import RefreshJob, Outcome
    if tool not in ('get_spo2_data','get_training_readiness'):
        raise ValueError('Unknown health job')
    def run():
        if mcp.tools is None or tool not in mcp.tools:
            return Outcome('deferred')
        with mcp.refresh_permission():
            owner=scope()
            if owner is None or mcp.current_producer()!=owner:
                return Outcome('blocked')
            day=str(core.iso_today())
            raw=mcp.read_bound(tool,{'date':day},owner)
            if raw is None:
                return Outcome('deferred')
            marker=mcp.marker()
            if isinstance(raw,dict) and raw.get('_studioConfirmedEmpty') is True:
                expected={'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedDate':day}
                if raw!=expected or not mcp.marker_current(marker) or mcp.current_producer()!=owner:
                    raise ValueError('Unverified empty source outcome')
                return Outcome('empty')  # exact known no-data; never delete existing shard
            result=capture_bound(core,mcp,tool,day,raw,owner,marker,mcp.stamps())
            return Outcome('received' if result['observed'] else 'deferred')
    return RefreshJob(key,600,run,retry=1800)
