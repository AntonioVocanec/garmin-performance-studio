"""Passive local profile projections owned by the existing MCP scheduler.

Only owner-bound, reduced display fields are retained. The settings file
contains the existing browser draft scope, never a Garmin display name.
"""
from datetime import datetime, timedelta, timezone
import json
import re

from . import daily_source_archive as archive, mcp_overview_settings as settings, period_archive_retention as retention
from .local_mcp_refresh import Outcome, RefreshJob
from .overview_archive import profile_scope
from .vo2_rating_reference import rating_profile

SOURCES = {
    'settings_profile': ('get_userprofile_settings', 86400),
    'profile_race': ('get_race_predictions', 3600),
    'profile_body': ('get_body_composition', 3600),
}
RACES = {'5K':'time5K', '10K':'time10K', 'half_marathon':'timeHalfMarathon', 'marathon':'timeMarathon'}
BODY = ('weight','bodyFat','bodyWater','bmi','boneMass','muscleMass','visceralFat','metabolicAge')
MAX_BYTES = 524288


def _body(rows, day):
    if not isinstance(rows, list) or len(rows) > 4000:
        raise ValueError('Invalid composition range')
    result = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Invalid composition record')
        measured = archive._day(row.get('calendarDate'))
        if not day-timedelta(days=364) <= measured <= day:
            raise ValueError('Composition date outside requested interval')
        fields = {}
        for key in BODY:
            value = row.get(key)
            if value is not None:
                if not archive._number(value, (0, 1000000)):
                    raise ValueError('Invalid numeric measurement')
                fields[key] = value
        if fields:
            result.append(dict(calendarDate=str(measured), **fields))
    return result


def _projection(core, key, raw, day):
    if not isinstance(raw,dict):
        raise ValueError('Unexpected profile envelope')
    if key=='settings_profile':
        return profile_scope(dict(ok=True,data=raw), core.ARCHIVE_PATH)
    if key=='profile_body':
        return _body(raw.get('dateWeightList'), day)
    observed = archive._day(raw.get('prediction_date'))
    if observed > day or not isinstance(raw.get('predictions'),dict):
        raise ValueError('Invalid prediction day')
    result = {}
    for distance, field in RACES.items():
        row = raw['predictions'].get(distance)
        if row is None:
            continue
        if not isinstance(row,dict):
            raise ValueError('Invalid prediction record')
        seconds = row.get('time_seconds')
        if seconds is not None:
            if not archive._number(seconds, (1, 86400)):
                raise ValueError('Invalid predicted time')
            result[field] = seconds
    return dict(calendarDate=str(observed), **result) if result else None


def _path(core, owner, key):
    folder = settings._scope(retention.root(), core.ARCHIVE_PATH, owner)
    return retention._plain(folder / (key + '-v1.json'))


def _load(core, owner, key):
    try:
        raw = retention._get(_path(core, owner, key), MAX_BYTES)
    except FileNotFoundError:
        return None
    record = json.loads(raw, object_pairs_hook=settings._pairs)
    if (not isinstance(record,dict) or record.get('kind') != key + '-v1'
            or (record.get('archive'),record.get('account')) != owner):
        raise ValueError('Different profile source')
    day = archive._day(record['day'])
    requested, observed = archive._instant(record['requestedAt']), archive._instant(record['observedAt'])
    if requested > observed or observed > datetime.now(timezone.utc) or day > core.iso_today():
        raise ValueError('Invalid profile timestamp')
    data = record['data']
    if key=='settings_profile':
        if not isinstance(data,str) or not re.fullmatch('[a-f0-9]{64}',data):
            raise ValueError('Invalid profile binding')
    elif key=='profile_body':
        if not data or _body(data,day) != data:
            raise ValueError('Invalid composition snapshot')
    elif (not isinstance(data,dict) or archive._day(data['calendarDate']) > day or
          not set(data) <= {'calendarDate',*RACES.values()} or
          not all(archive._number(v,(1,86400)) for k,v in data.items() if k!='calendarDate')):
        raise ValueError('Invalid predictions snapshot')
    return record


def read(core, owner, key):
    """Cold reads require the immutable installation pin, not a live session."""
    if owner is None or key not in SOURCES:
        return None
    try:
        record = _load(core,owner,key)
        if record and core.garmin_mcp_source.client.current_scope()==owner:
            return record['data']
    except (OSError,ValueError,TypeError,KeyError,OverflowError):
        pass
    return None


def rating_bands(core, through):
    # The existing VO2 selector requires fresh settings. Retain its reduced
    # age bands in this generation only. Never persist sex or date of birth.
    mcp = core.garmin_mcp_source.client
    cached = getattr(mcp, '_rating_bands', None)
    if cached and cached[0]==through==core.iso_today() and mcp.marker_current(cached[1]):
        return cached[2]
    return None


def _job(core, mcp, scope, key, tool, interval):
    def run():
        if mcp.tools is None or tool not in mcp.tools:
            return Outcome('deferred')
        with mcp.refresh_permission():
            owner = scope()
            if owner is None or mcp.current_producer() != owner:
                return Outcome('blocked')
            day = core.iso_today()
            try:
                _path(core, owner, key)
            except (OSError,ValueError,TypeError):
                return Outcome('blocked')
            args = {'start_date':str(day-timedelta(days=364)), 'end_date':str(day)} if key=='profile_body' else {}
            raw = mcp.read_bound(tool, args, owner)
            if raw is None:
                return Outcome('deferred')
            marker, stamps = mcp.marker(), mcp.stamps()
            if not mcp.marker_current(marker) or scope()!=owner or not isinstance(stamps,tuple) or len(stamps)!=2:
                return Outcome('blocked')
            mcp._validate_explicit_owner(raw,owner)
            if isinstance(raw,dict) and raw.get('_studioConfirmedEmpty') is True:
                return Outcome('empty')
            try:
                data = _projection(core,key,raw,day)
                if not data:
                    return Outcome('empty' if key=='profile_body' else 'deferred')
                requested, observed = archive._instant(stamps[0]), archive._instant(stamps[1])
                if requested > observed or observed > datetime.now(timezone.utc):
                    return Outcome('deferred')
                record = dict(kind=key+'-v1', archive=owner[0], account=owner[1], day=str(day),
                              requestedAt=archive._iso(requested), observedAt=archive._iso(observed), data=data)
                encoded = json.dumps(record,allow_nan=False,separators=(',',':')).encode()
                if len(encoded)>MAX_BYTES:
                    return Outcome('deferred')
                with mcp.producer_lease(owner), retention._lock(retention.root()):
                    previous = _load(core,owner,key)
                    if previous and archive._instant(previous['requestedAt'])>=requested:
                        return Outcome('deferred')
                    path = _path(core,owner,key)
                    path.parent.mkdir(parents=True,exist_ok=True)
                    if not mcp.marker_current(marker) or scope()!=owner:
                        return Outcome('blocked')
                    archive._replace(path,encoded)
                    if key=='settings_profile':
                        bands = rating_profile(dict(ok=True,data=raw),None,day)
                        mcp._rating_bands = (day,marker,bands)
            except (ValueError,TypeError,KeyError,OSError,OverflowError):
                return Outcome('deferred')
            return Outcome('received')
    return RefreshJob(key, interval, run, retry=3600, manual_interval=interval)


def jobs(core, mcp, scope):
    return tuple(_job(core,mcp,scope,key,*config) for key,config in SOURCES.items())
