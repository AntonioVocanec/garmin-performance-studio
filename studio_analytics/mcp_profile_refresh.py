"""Passive local profile projections owned by the existing MCP scheduler.

Only owner-bound, reduced display fields are retained. The settings file
contains the existing browser draft scope, never a Garmin display name.
"""
from datetime import date, datetime, timedelta, timezone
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


def _body(rows, day, *, first=None):
    if first is None:first=day-timedelta(days=364)
    if not isinstance(rows, list) or len(rows) > 4000:
        raise ValueError('Invalid composition range')
    result = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Invalid composition record')
        measured = archive._day(row.get('calendarDate'))
        if not first <= measured <= day:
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
        if not isinstance(data,list) or _body(data,day)!=data or not data and record.get('coverage')!='confirmed_empty':
            raise ValueError('Invalid composition snapshot')
        retained=record.get('retainedData',[])
        if _body(retained,day,first=date.min)!=retained:
            raise ValueError('Invalid retained composition observations')
        if 'rangeStart' in record and not day-timedelta(days=364)<=archive._day(record['rangeStart'])<=day:
            raise ValueError('Invalid composition request interval')
        if 'coverage' in record and record['coverage'] not in ('confirmed_empty','current','partial'):
            raise ValueError('Invalid composition observation coverage')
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


def _body_args(day,previous):
    first=day-timedelta(days=364)
    if previous:
        # The old implementation queried 365 days for every successful
        # snapshot. Sparse dates are not missing mandatory measurements. Read
        # a recent correction window, extending across actual downtime.
        previous_day=archive._day(previous['day'])
        first=max(first,min(day-timedelta(days=13),previous_day-timedelta(days=1)))
    return {'start_date':str(first),'end_date':str(day)}


def _body_merge(old,fresh,day):
    """Keep earlier actual data; do not combine partial same-day measurements."""
    previous=old['data'] if old else []
    retained=list(old.get('retainedData',[])) if old else []
    left=day-timedelta(days=364)
    grouped={}
    def preserve(row):
        if row not in retained:retained.append(row)
    for row in previous:
        d=archive._day(row['calendarDate'])
        if d<left:preserve(row)
        else:grouped.setdefault(row['calendarDate'],[]).append(row)
    incoming={}
    for row in fresh:
        bucket=incoming.setdefault(row['calendarDate'],[])
        if row not in bucket:bucket.append(row)
    partial=False
    for d,rows in incoming.items():
        prior=grouped.get(d,[])
        if not prior or all(r in rows for r in prior):
            grouped[d]=rows
        elif len(prior)==len(rows)==1 and set(prior[0])<=set(rows[0]):
            # New complete daily source observation supersedes its same-day
            # predecessor; preserve the earlier original separately.
            preserve(prior[0]);grouped[d]=rows
        else:
            # Distinct readings without an explicit measurement ID/time cannot
            # be merged field-by-field or relabelled as equal.
            partial=True
            for row in rows:
                if row not in prior:preserve(row)
    data=[r for d in sorted(grouped) for r in grouped[d]]
    if len(data)>4000 or len(retained)>4000:raise ValueError('Composition retention safety bound')
    return data,retained,partial


def _evidence(state,*,changed=None,coverage='unknown',source_day=None,fetched_at=None,records=None):
    from . import local_mcp_refresh as refresh
    observation=getattr(refresh,'Observation',None)
    if observation is None:return Outcome(state)
    return Outcome(state,evidence=observation(changed=changed,coverage=coverage,
                                             source_day=source_day,fetched_at=fetched_at,records=records))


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
                prior = _load(core,owner,key) if key=='profile_body' else None
            except (OSError,ValueError,TypeError,KeyError,OverflowError):
                return Outcome('blocked')
            args = _body_args(day,prior) if key=='profile_body' else {}
            raw = mcp.read_bound(tool, args, owner)
            if raw is None:
                return Outcome('deferred')
            marker, stamps = mcp.marker(), mcp.stamps()
            if not mcp.marker_current(marker) or scope()!=owner or not isinstance(stamps,tuple) or len(stamps)!=2:
                return Outcome('blocked')
            mcp._validate_explicit_owner(raw,owner)
            explicit_empty=isinstance(raw,dict) and raw.get('_studioConfirmedEmpty') is True
            if explicit_empty and key!='profile_body':
                return _evidence('empty',coverage='confirmed_empty',changed=False,records=0,fetched_at=stamps[1])
            try:
                requested, observed = archive._instant(stamps[0]), archive._instant(stamps[1])
                if requested > observed or observed > datetime.now(timezone.utc):
                    return Outcome('deferred')
                if key=='profile_body':
                    if explicit_empty:
                        # read_bound only accepts the typed empty contract; the
                        # requested interval is checked before any merge.
                        if raw!={'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedStart':args['start_date'],'requestedEnd':args['end_date']}:
                            return Outcome('deferred')
                        fresh=[]
                    else:
                        if not isinstance(raw,dict):return Outcome('deferred')
                        source_rows=raw.get('dateWeightList')
                        fresh=_body(source_rows,day,first=archive._day(args['start_date']))
                        if source_rows and not fresh:return Outcome('deferred')
                    sparse_fields=not explicit_empty and len(fresh)!=len(source_rows)
                else:
                    data = _projection(core,key,raw,day)
                    if not data:return Outcome('deferred')
                with mcp.producer_lease(owner), retention._lock(retention.root()):
                    previous = _load(core,owner,key)
                    if previous and (archive._instant(previous['requestedAt'])>=requested or
                                     archive._instant(previous['observedAt'])>observed):
                        return Outcome('deferred')
                    record = dict(kind=key+'-v1', archive=owner[0], account=owner[1], day=str(day),
                                  requestedAt=archive._iso(requested), observedAt=archive._iso(observed))
                    if key=='profile_body':
                        # If another path modified the baseline after request
                        # admission, refuse to claim this query covered its data.
                        if previous!=prior:return Outcome('deferred')
                        data,retained,partial=_body_merge(previous,fresh,day)
                        partial=partial or sparse_fields
                        record.update(rangeStart=args['start_date'],coverage='partial' if partial else 'current' if fresh else 'confirmed_empty',
                                      retainedData=retained)
                    changed=previous is None or previous['data']!=data or (key=='profile_body' and previous.get('retainedData',[])!=record['retainedData'])
                    record['data']=data
                    encoded = json.dumps(record,allow_nan=False,separators=(',',':')).encode()
                    if len(encoded)>MAX_BYTES:return Outcome('deferred')
                    path = _path(core,owner,key)
                    path.parent.mkdir(parents=True,exist_ok=True)
                    if not mcp.marker_current(marker) or scope()!=owner:
                        return Outcome('blocked')
                    if key=='profile_body':
                        # Companion archive is intentionally outside the
                        # legacy writer: a controlled rollback cannot delete
                        # old or newly received real daily observations.
                        from .mcp_profile_extra import retain_body_history_locked
                        retain_body_history_locked(core,mcp,owner,marker,requested,observed,
                                                   [*data,*retained])
                    if key=='profile_race':
                        # Keep the prior real local point before the existing
                        # latest snapshot is replaced. No new job or request.
                        from .mcp_profile_extra import retain_race_history_locked
                        if previous:
                            old_req,old_obs=(archive._instant(previous[name]) for name in ('requestedAt','observedAt'))
                            retain_race_history_locked(core,mcp,owner,marker,old_req,old_obs,[previous['data']])
                        retain_race_history_locked(core,mcp,owner,marker,requested,observed,[data])
                    archive._replace(path,encoded)
                    if key=='settings_profile':
                        bands = rating_profile(dict(ok=True,data=raw),None,day)
                        mcp._rating_bands = (day,marker,bands)
            except (ValueError,TypeError,KeyError,OSError,OverflowError):
                return Outcome('deferred')
            if key=='profile_body':
                source_day=max((row['calendarDate'] for row in fresh),default=None)
                return _evidence('received' if fresh else 'empty',changed=changed,coverage=record['coverage'],
                                 source_day=source_day,fetched_at=stamps[1],records=len(fresh))
            return _evidence('received',changed=changed,coverage='current',fetched_at=stamps[1],records=1,
                             source_day=data.get('calendarDate') if isinstance(data,dict) else None)

    return RefreshJob(key, interval, run, retry=3600, manual_interval=interval)


def jobs(core, mcp, scope):
    return tuple(_job(core,mcp,scope,key,*config) for key,config in SOURCES.items())
