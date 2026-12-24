"""Passive projections of previously verified MCP observations into rich tools.

No source dispatch or fallback is permitted by a page or force GET. Legacy
native report contracts are retained for installations without MCP, and
existing native archives are never altered or relabelled as MCP.
"""
from datetime import date, timedelta
from statistics import median, fmean
from copy import deepcopy
from . import mcp_health_metrics as health, mcp_running_tolerance as tolerance, period_archive_retention as retention


def enabled(core):
    return bool(getattr(core, 'GARMIN_MCP_EXECUTABLE', None))


def verified_scope(core,client):
    # The current private installation pin permits the existing legacy-local
    # display contract; it does not retroactively bind an old historic row.
    scope=client.current_scope()
    if scope is None:return None
    try:
        return scope if retention.checked_bound_scope(retention.root(),core.ARCHIVE_PATH,{'account':scope[1]})==scope and client.current_scope()==scope else None
    except (OSError,ValueError,TypeError,AttributeError,IndexError):
        return None


def context(core):
    client=core.garmin_mcp_source.client
    return client,verified_scope(core,client)


def _unavailable(scope):
    return dict(ok=False,status=503,_noSourceRead=True,partial=True,
                scopeAvailable=scope is not None, message="Lokalna mjerenja još nisu dostupna.")


def certified_cache(core, key, client, scope):
    # The historic native RAM report contains no producer marker. Never
    # infer same-account ownership from its key, requested day or local pin.
    if scope is None:
        return None
    data=core._cached_snapshot(key)
    marker=data.get('_mcpProducer') if isinstance(data,dict) else None
    if (not isinstance(marker,tuple) or len(marker)!=2 or marker[1]!=scope
            or not data.get('ok') or not client.marker_current(marker)
            or client.current_scope()!=scope):
        return None
    return {k:v for k,v in data.items() if k!='_mcpProducer'}


def health_status(core, through):
    client,scope=context(core)
    local=health.nightly_measurements(core,through,scope,client.current_scope)
    # Only independently bound cached native coverage can coexist. This does
    # not mix individual readings or compare MCP values to native boundaries.
    weeks=[]
    for offset in range(0,56,7):
        end=through-timedelta(days=offset)
        key=f"garmin-health-status:{'latest' if not offset else 'archive'}:{end}"
        cached=certified_cache(core,key,client,scope)
        if not cached or not isinstance(cached.get('days'),list) or len(cached['days'])!=7:
            break
        if not all(isinstance(r,dict) for r in cached['days']) or [r.get('date') for r in cached['days']]!=[
                str(end-timedelta(days=n)) for n in reversed(range(7))]:
            break
        weeks.append(cached)
    if scope is None or client.current_scope()!=scope:
        return _unavailable(None)
    if len(weeks)==8:
        return dict(ok=True,through=str(through),days=[r for w in reversed(weeks) for r in w['days']],
                    fetchedAt=weeks[0]['_fetchedAt'],stale=True,partial=True,
                    measuredOnly=False,localMeasurements=local,_noSourceRead=True)
    return local or _unavailable(scope)


def skin_temperature(core, through, days=28):
    client,scope=context(core)
    cached=certified_cache(core,f'garmin-connect-skin:{through}:{days}',client,scope)
    if cached and isinstance(cached.get('data'),dict) and cached['data'].get('date')==str(through):
        return {**cached,'_noSourceRead':True}
    report=health.nightly_measurements(core,through,scope,client.current_scope)
    if not report or client.current_scope()!=scope:
        return _unavailable(scope)
    end=str(through); start=str(through-timedelta(days=days-1))
    rows=[dict(date=row['date'],deviationC=row['readings']['temperature']['value'],calibrationDays=None)
          for row in report['days'] if start<=row['date']<=end]
    available=[r['deviationC'] for r in rows if r['deviationC'] is not None]
    if not available:
        return _unavailable(scope)
    return dict(ok=True,partial=True,freshness='stale',_noSourceRead=True,
                message="Lokalna Garmin mjerenja; trajanje kalibracije nije dostupno.",
                data=dict(date=end,periodStart=start,periodEnd=end,currentDeviationC=rows[-1]['deviationC'],
                          meanDeviationC=round(fmean(available),2),medianDeviationC=round(median(available),2),
                          nightsAvailable=len(available),nightsExpected=days,calibrationDays=None,
                          calibrationStatus=None,history=rows,measurementSource="local-garmin"))


def pulse_ox(core, through):
    client,scope=context(core)
    local=health.pulse_ox_daily(core,through-timedelta(days=27),through,scope,client.current_scope)
    cached=certified_cache(core,f'pulse-ox:{through}',client,scope)
    if scope is None or client.current_scope()!=scope:
        return _unavailable(None)
    if cached and isinstance(cached.get('analysis'),dict) and cached['analysis'].get('end')==str(through):
        return {**cached,'localMeasurements':local,'_noSourceRead':True}
    if not local:
        return _unavailable(scope)
    return dict(ok=True,partial=True,freshness='stale',profiles=[],analysis=None,
                localMeasurements=local,_noSourceRead=True,measuredOnly=True)


def readiness(core, service):
    # Existing previously validated 90-day local snapshot is kept separately,
    # never mixed into MCP readings or labelled as same-account source proof.
    with service.lock:
        snapshot=deepcopy(service.data)
        refreshing=service.running
        message=service.error
    client,scope=context(core)
    end=core.iso_today()
    local=health.readiness_scores(core,end-timedelta(days=89),end,scope,client.current_scope)
    visible=scope is not None and verified_scope(core,client)==scope
    if not visible:
        local=None
        snapshot=None  # retain bytes; never expose unbound history under a missing/foreign pin
        refreshing=False
        message="Lokalni profil nije potvrden."
    return dict(ok=True,snapshot=snapshot,refreshing=refreshing,stale=True,
                message=message or ("Lokalno spremljeni izvještaj." if snapshot is not None else
                                    "Dostupne su lokalne ocjene; puni izvještaj nije dostupan." if local else
                                    "Lokalna snimka spremnosti još nije dostupna."),retryAfter=0,
                localMeasurements=local,snapshotSource='legacy-local' if snapshot is not None else None,
                scopeAvailable=visible,_noSourceRead=True)


def tolerance_reported(core, through):
    client,scope=context(core)
    value=tolerance.read_reported(core,through,scope,client.current_scope)
    return value if scope is not None and client.current_scope()==scope else None
