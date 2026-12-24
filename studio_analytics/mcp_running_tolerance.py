"""Exact-date, source-reported MCP Running Tolerance kilometers.

The installed stock daily range tool is a different representation than the
legacy full-precision native meter snapshot. Never reconstruct native meters,
ACWR, used-percent or a missing calendar date from this rounded result.
"""
from datetime import date, timedelta
from . import daily_source_archive as archive, period_archive_retention as retention

TOOL='get_running_tolerance_trend'
SOURCE='runningToleranceReportedKm'
SOURCE_LABEL='garmin-mcp-running-tolerance-daily-reported-km'
FIELDS={'tolerance_km':'acuteToleranceKm','acute_load_km':'acuteImpactLoadKm','distance_km':'acuteDistanceKm'}
MAX_RANGE=3  # current periodic package, not the manual historical backfill


def _window(start,end):
    lo,hi=archive._day(start),archive._day(end)
    if not 1<=(hi-lo).days+1<=MAX_RANGE:
        raise ValueError('Unapproved tolerance window')
    return lo,hi


def _km(value):
    return archive._number(value,(0,1_000_000)) and round(value,2)==value


def verified_rows(raw,start,end):
    lo,hi=_window(start,end)
    if (not isinstance(raw,dict) or raw.get('aggregation')!='daily' or
            raw.get('start_date')!=start or raw.get('end_date')!=end or
            ('request_errors' in raw and raw['request_errors']!=[])):
        raise ValueError('Unverified daily tolerance envelope')
    trend=raw.get('trend')
    if (not isinstance(trend,list) or len(trend)>MAX_RANGE*4 or
            type(raw.get('data_points')) is not int or raw['data_points']!=len(trend)):
        raise ValueError('Invalid source tolerance rows')
    rows, conflicts = {}, set()
    for item in trend:
        if not isinstance(item,dict):
            raise ValueError('Invalid source tolerance row')
        key=item.get('date')
        try:day=archive._day(key)
        except (ValueError,TypeError):continue  # actual stock output permits null: never relabel
        if not lo<=day<=hi or key in conflicts:
            continue
        values={}
        for wire,local in FIELDS.items():
            v=item.get(wire)
            if v is None:
                continue
            if not _km(v):
                conflicts.add(key);rows.pop(key,None);break
            values[local]=v
        if key in conflicts or not values:
            continue
        # A conflicting duplicate (even a different subset of fields) is not
        # a proof of which day's model should replace stored observations.
        if key in rows and rows[key]!=values:
            conflicts.add(key);rows.pop(key,None)
        else:
            rows[key]=values
    return rows


def capture_bound(core,mcp,raw,start,end,owner,marker,stamps,*,directory=None):
    _,hi=_window(start,end)
    if hi>core.iso_today() or owner is None or mcp.current_scope()!=owner or mcp.current_producer()!=owner:
        raise ValueError('Unverified tolerance owner or range')
    if not mcp.marker_current(marker) or not isinstance(stamps,tuple) or len(stamps)!=2:
        raise ValueError('Retired tolerance generation')
    mcp._validate_explicit_owner(raw,owner)
    rows=verified_rows(raw,start,end)
    folder=retention.root() if directory is None else directory
    saved=0
    with mcp.producer_lease(owner):
        for day,values in rows.items():
            if mcp.current_scope()!=owner or not mcp.marker_current(marker):
                raise ValueError('Retired tolerance producer')
            saved+=archive.save_day(folder,core.ARCHIVE_PATH,owner,day=day,source_date=day,
                source=SOURCE,producer='mcp',values=values,requested_at=stamps[0],
                fetched_at=stamps[1],zone=core.LOCAL_TZ)
        if mcp.current_scope()!=owner or not mcp.marker_current(marker):
            raise ValueError('Retired tolerance producer')
    return {'observedDays':len(rows),'savedFields':saved}


def read_reported(core,end,owner,current_scope,*,days=365,directory=None):
    """Owner-bound passive rows only; no native archive attribution or gap fill."""
    if (type(end) is not date or end>core.iso_today() or type(days) is not int or not 1<=days<=365
            or owner is None or current_scope()!=owner):
        return None
    if end<date.min+timedelta(days=days-1):
        return None
    first=end-timedelta(days=days-1)
    folder=retention.root() if directory is None else directory
    try:
        values=archive.read_range(folder,core.ARCHIVE_PATH,owner,first=str(first),last=str(end),
                                  source=SOURCE,zone=core.LOCAL_TZ)
    except (OSError,ValueError,TypeError,ArithmeticError):
        return None
    if current_scope()!=owner:
        return None
    rows,stamps=[],[]
    for day,records in sorted(values.items()):
        chosen=archive.choose_producer(records)
        if not chosen or chosen['producer']!='mcp':
            continue  # only this source and unit contract, not arbitrary fallback payload
        fields={key:v for key,v in chosen['fields'].items() if key in FIELDS.values() and _km(v)}
        if not fields:
            continue
        when=[archive._instant(chosen['stamps'][k]['fetchedAt']) for k in fields]
        observed={chosen['stamps'][k]['requestedAt'] for k in fields}
        rows.append({'date':day,**fields,'source':SOURCE_LABEL,
                     'fetchedAt':archive._iso(min(when)),
                     'sameSnapshot':len(observed)==1 and len(fields)==len(FIELDS)})
        stamps.extend(when)
    if not rows or current_scope()!=owner:
        return None
    return {'ok':True,'metric':'tolerance','day':str(end),'from':str(first),
            'rows':rows,'source':SOURCE_LABEL,'unit':'km','resolutionKm':0.01,
            'fetchedAt':archive._iso(min(stamps)),'freshness':'stale','partial':True,'_noSourceRead':True}


def fill_missing_days(core,native_rows,native_scope,end,owner,current_scope,*,days=365,directory=None):
    """Optional UI adapter; do not merge unscoped legacy native seed/history.

    If the caller independently verified the same native owner/binding, retain
    all existing richer native rows intact and add source-labelled MCP rows
    only when that date previously had no row. No within-day source mixing.
    """
    if not isinstance(native_rows,list):
        raise ValueError('Invalid existing history')
    if native_scope!=owner or owner is None or current_scope()!=owner:
        return native_rows
    reported=read_reported(core,end,owner,current_scope,days=days,directory=directory)
    if not isinstance(reported,dict) or reported.get('source')!=SOURCE_LABEL or reported.get('unit')!='km':
        return native_rows
    existing={}
    for row in native_rows:
        day=archive._day(row.get('date')) if isinstance(row,dict) else None
        if day is None or str(day) in existing:
            raise ValueError('Invalid or duplicate existing history date')
        existing[str(day)]=row
    count=len(existing)
    for row in reported.get('rows',[]):
        if isinstance(row,dict) and row.get('source')==SOURCE_LABEL:
            day=archive._day(row.get('date'))
            existing.setdefault(str(day),row)
    if current_scope()!=owner or len(existing)==count:
        return native_rows
    return [existing[key] for key in sorted(existing)]


def make_job(core,mcp,scope,*,key='running_tolerance'):
    """Optional slot of the existing guarded MCP scheduler, no new process."""
    from .local_mcp_refresh import RefreshJob, Outcome
    def run():
        if mcp.tools is None or TOOL not in mcp.tools:
            return Outcome('deferred')
        with mcp.refresh_permission():
            owner=scope()
            if owner is None or mcp.current_producer()!=owner:
                return Outcome('blocked')
            hi=core.iso_today();lo=hi-timedelta(days=MAX_RANGE-1)
            start,end=str(lo),str(hi)
            args={'start_date':start,'end_date':end,'aggregation':'daily'}
            raw=mcp.read_bound(TOOL,args,owner)
            if raw is None:
                return Outcome('deferred')
            marker=mcp.marker()
            if isinstance(raw,dict) and raw.get('_studioConfirmedEmpty') is True:
                expected={'_studioConfirmedEmpty':True,'emptyTool':TOOL,'requestedStart':start,'requestedEnd':end}
                if raw!=expected or not mcp.marker_current(marker) or mcp.current_producer()!=owner:
                    raise ValueError('Unverified empty tolerance response')
                return Outcome('empty')
            receipt=capture_bound(core,mcp,raw,start,end,owner,marker,mcp.stamps())
            return Outcome('received' if receipt['observedDays'] else 'deferred')
    return RefreshJob(key,600,run,retry=1800)
