"""One registry entry for a verified, same-owner local MCP VO2 trend.
No alternate transport; no locally generated points. Enable only after the
actual transport contract and source owner have been established by Studio.
"""
from datetime import timedelta
from .local_mcp_refresh import RefreshJob, Outcome


def vo2_job(core, mcp, scope):
    def run_bound():
        from . import period_archive_retention as retention, vo2_reported
        if mcp.tools is None or "get_vo2max_trend" not in mcp.tools:
            return Outcome("deferred")
        owner = scope()
        if owner is None:
            return Outcome('blocked')
        # Never dispatch for a known unusable optional native pack. Validate
        # the immutable same-owner pin separately; only a verified local pack
        # gap may defer this job without stopping independent source jobs.
        from . import vo2_dated_archive as native
        folder=retention._plain(retention.root())
        try:
            with retention._lock(folder):
                if retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]})!=owner:
                    return Outcome('blocked')
        except (OSError,ValueError,TypeError):
            return Outcome('blocked')
        try:
            with retention._lock(folder):
                path=retention._plain(folder/native.private_destination().name)
                if not path.is_file():raise ValueError('VO2 archive not provisioned')
                native._load(path)
        except (OSError,ValueError,TypeError):
            try:
                with retention._lock(folder):
                    bound=retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]})
            except (OSError,ValueError,TypeError):
                return Outcome('blocked')
            return Outcome('deferred' if bound==owner and scope()==owner and mcp.current_producer()==owner else 'blocked')
        end = core.iso_today()
        start = end - timedelta(days=2)
        payload = mcp.read_bound('get_vo2max_trend', {
            'start_date': str(start), 'end_date': str(end), 'sport': 'running'}, owner)
        if payload is None:
            return Outcome('deferred')
        marker = mcp.marker()
        if marker is None or not mcp.marker_current(marker):
            return Outcome('blocked')
        observations = vo2_reported.rows(payload, str(start), str(end))
        with mcp.producer_lease(owner):
            def verified():
                if scope() != owner or not mcp.marker_current(marker):
                    return None
                return mcp.current_producer()
            if verified() != owner:
                return Outcome('blocked')
            retention.retain_mcp_vo2(retention.root(), core.ARCHIVE_PATH, payload,
                start=str(start), end=str(end), today=core.iso_today(),
                producer_scope=owner, current_producer=verified)
        return Outcome('received' if observations else 'empty')
    def run():
        with mcp.refresh_permission():
            return run_bound()

    # Same 10-minute cadence as the registered source package.
    # A three-day source window admits delayed Garmin publication after midnight.
    return RefreshJob('vo2max', 600, run, retry=1800)



# These five raw contracts are independently evidenced by the installed MCP's
# unchanged SDK methods and the local daily archive's actual projection tests.
# Broader fields cannot be registered merely because a tool advertises a name.
DAILY_TOOLS = (
    ('daily_summary', 'get_user_summary'),
    ('heart_rate', 'get_heart_rates'),
    ('sleep', 'get_sleep_data'),
    ('steps', 'get_daily_steps'),
    ('stress_battery', 'get_stress_data'),
)


def _daily_contract(tool, day, raw, owner, *, range_start=None):
    """Return exact canonical source shape; never infer a missing source day."""
    if tool == 'get_user_summary':
        from .daily_source_api import mcp_summary_row
        row = mcp_summary_row(raw, day, owner)
        return ('usersummary-service/v2/dailysummaries', {'startDate': day, 'endDate': day}, [row])
    if tool == 'get_sleep_data':
        row = raw.get('dailySleepDTO') if isinstance(raw, dict) else None
        path, params = 'sleep-service/sleep/dailySleep', {'date': day}
    elif tool == 'get_daily_steps':
        from .daily_source_archive import _day
        from hashlib import sha256
        from nutrition.mcp_daily_energy import _profile_id
        first = range_start or day
        if not 0 <= (_day(day)-_day(first)).days <= 1 or not isinstance(raw,list) or len(raw)>2:
            raise ValueError('Unverified steps range')
        seen=set()
        for row in raw:
            if not isinstance(row,dict):
                raise ValueError('Invalid steps observation')
            observed=row.get('calendarDate')
            if not isinstance(observed,str) or str(_day(observed))!=observed or not first<=observed<=day or observed in seen:
                raise ValueError('Unverified steps dates')
            seen.add(observed)
            for name in ('userProfilePK','userProfilePk','userProfileId','ownerId','profileId'):
                if name in row and row[name] is not None and (_profile_id(row[name]) is None
                        or sha256(str(row[name]).encode()).hexdigest()!=owner[1]):
                    raise ValueError('Unverified steps owner')
        return ('usersummary-service/stats/steps/daily/'+first+'/'+day, None, raw)
    else:
        row = raw
        if tool == 'get_heart_rates':
            path, params = 'wellness-service/wellness/dailyHeartRate', {'date': day}
        elif tool == 'get_stress_data':
            path, params = 'wellness-service/wellness/dailyStress/'+day, None
        else:
            raise ValueError('Unregistered source')
    if not isinstance(row, dict) or row.get('calendarDate') != day:
        raise ValueError('Unverified daily source date')
    # The envelope can repeat the date; contradictory source markers cannot
    # be relabeled as the selected day. Authenticate any explicit profile ids.
    from hashlib import sha256
    from nutrition.mcp_daily_energy import _profile_id
    for part in (raw,row):
        if part.get('calendarDate',day)!=day:
            raise ValueError('Contradictory daily source date')
        for field in ('userProfilePK','userProfilePk','userProfileId','ownerId','profileId'):
            if field in part and part[field] is not None and (_profile_id(part[field]) is None
                    or sha256(str(part[field]).encode()).hexdigest()!=owner[1]):
                raise ValueError('Unverified daily source owner')
    return path, params, raw


def _needs_prior_summary(core, owner, day):
    from . import daily_source_archive as archive, period_archive_retention as retention
    fields=archive.read_day(retention.root(),core.ARCHIVE_PATH,owner,day=day,source='dailySummaries',
                            zone=core.LOCAL_TZ).get('mcp',{})
    # The previous day's last intraday reading is not a finalized baseline.
    # Require source-observed energy fields from a request sent after midnight.
    return any(key not in fields or str(archive._instant(fields[key]['requestedAt']).astimezone(core.LOCAL_TZ).date())<=day
               for key in ('activeCalories','restingCalories','totalCalories'))


def daily_job(core, mcp, scope, key, tool, *, prior=False):
    def run():
        from . import daily_source_api as adapter, health
        if mcp.tools is None or tool not in mcp.tools:
            return Outcome('deferred')
        with mcp.refresh_permission():
            owner = scope()
            if owner is None:
                return Outcome('blocked')
            today = core.iso_today()
            day = str(today-timedelta(days=1) if prior else today)
            if prior and not _needs_prior_summary(core,owner,day):
                # No provider call for finalized previous-day evidence.
                return Outcome('empty')
            if mcp.current_producer() != owner:
                # One verification via the existing generation. The central
                # adapter can reuse its exact dated summary once for this read.
                proof = mcp.probe_binding(day=str(today))
                if proof.get('state') != 'verified':
                    return Outcome('blocked')
            first = str(today-timedelta(days=1)) if tool == 'get_daily_steps' else None
            args = ({'start_date': first, 'end_date': day} if first else {'date': day})
            raw = mcp.read_bound(tool, args, owner)
            if raw is None:
                return Outcome('deferred')
            marker, stamps = mcp.marker(), mcp.stamps()
            if (not mcp.marker_current(marker) or not isinstance(stamps, tuple) or len(stamps)!=2):
                return Outcome('blocked')
            try:
                path, params, data = _daily_contract(tool, day, raw, owner,range_start=first)
            except (ValueError, TypeError, ArithmeticError):
                return Outcome('deferred')  # incompatible response, not an alternate-provider signal
            with mcp.producer_lease(owner):
                if scope()!=owner or not mcp.marker_current(marker):
                    return Outcome('blocked')
                # Existing normalized day shards and existing direct-observation
                # reader both consume the same verified provider response.
                saved=adapter.capture_mcp_observation(core,tool,day,path,params,data,raw,
                                                     owner,stamps[0],stamps[1])
                if not health.store_mcp_day(core,path,params,data,marker,stamps[1]):
                    return Outcome('blocked')
                if scope()!=owner or not mcp.marker_current(marker):
                    return Outcome('blocked')
            return Outcome('received' if saved else 'empty')
    return RefreshJob(key,600,run,retry=1800)
# Pinned stock 8358db9 / garminconnect 0.3.2 ordinary success paths:
# one base Connect read for these exact registered date/range contracts.
# VO2 can internally fan out; recent activity may download FIT and has its
# own UTC256/337.5s ledger. Neither belongs in the shortened class.
FAST_SINGLE_READS=frozenset({
    'daily_summary','prior_summary','heart_rate','sleep','steps','stress_battery',
    'weight','hill_score','pulse_ox','readiness_scores','running_tolerance','running_hr_zones',
})


def _pacing_snapshot(mcp,reset=False):
    # No probes, network, credential reads or logs. Capture only stable
    # already-verified producer and durable logical admissions in memory.
    if reset:mcp.clear_marker()
    generation=mcp.ratio_generation
    producer=mcp.current_producer()
    if producer is None or mcp.current_scope()!=producer or mcp.guard.blocked() is not None:
        return None
    fresh=mcp.marker_current(mcp.marker())
    if (mcp.ratio_generation!=generation or mcp.current_producer()!=producer or
            mcp.current_scope()!=producer):
        return None
    with mcp.guard.lock:
        if mcp.guard.phase!='clear':return None
        count=mcp.guard.reserved_attempts
    return generation,producer,count,fresh


def create(core, mcp, *, enabled=False, jobs=None, history=None, ratio_service=None):
    """The local installed MCP is this process's existing session, not chat.
    No opt-in inferred from the presence of the executable alone.
    """
    from pathlib import Path
    from .local_mcp_refresh import ServerRefresh
    def available():
        return (mcp.session is not None and mcp.tools is not None and
                mcp.current_scope() is not None and mcp.guard.blocked() is None)
    registry = tuple(daily_job(core,mcp,mcp.current_scope,key,tool) for key,tool in DAILY_TOOLS)
    registry += (daily_job(core,mcp,mcp.current_scope,'prior_summary','get_user_summary',prior=True),
                 vo2_job(core,mcp,mcp.current_scope),)
    from nutrition.local_garmin import weight_job
    from . import mcp_hill_refresh
    registry += (weight_job(core,mcp,mcp.current_scope),)
    registry += mcp_hill_refresh.jobs(core,mcp,mcp.current_scope)
    from . import mcp_health_metrics
    registry += (mcp_health_metrics.make_job(core,mcp,mcp.current_scope,'pulse_ox','get_spo2_data'),
                 mcp_health_metrics.make_job(core,mcp,mcp.current_scope,'readiness_scores','get_training_readiness'))
    from .mcp_activity_refresh import activity_job
    registry += (activity_job(core,mcp,mcp.current_scope,history=history),)
    from .mcp_running_tolerance import make_job as tolerance_job
    registry += (tolerance_job(core,mcp,mcp.current_scope),)
    from .mcp_overview_settings import make_job as running_zones_job
    registry += (running_zones_job(core,mcp,mcp.current_scope),)
    from .mcp_endurance import make_job as endurance_job
    registry += (endurance_job(core,mcp,mcp.current_scope),)
    if enabled and jobs is None:
        from . import mcp_profile_refresh
        registry += mcp_profile_refresh.jobs(core,mcp,mcp.current_scope)
    companion=getattr(core,'GARMIN_MCP_RATIO_COMPANION',None)
    extended=bool(getattr(core,'GARMIN_MCP_RATIO_HISTORY',False) and companion and len(companion)==3 and companion[2]=='studio-mcp-direct-v1')
    if extended:
        from .mcp_running_economy import make_job as economy_job
        registry += (economy_job(core,mcp,mcp.current_scope),
                     mcp_health_metrics.make_job(core,mcp,mcp.current_scope,'hrv_raw','get_studio_dated_hrv_raw'),
                     mcp_health_metrics.make_job(core,mcp,mcp.current_scope,'hydration_raw','get_studio_dated_hydration_raw'))
        from . import mcp_ecg
        registry += (mcp_ecg.make_job(core,mcp,mcp.current_scope,'ecg_listing',mcp_ecg.LIST_TOOL),
                     mcp_ecg.make_job(core,mcp,mcp.current_scope,'ecg_waveform',mcp_ecg.DETAIL_TOOL))
        if ratio_service is not None:
            from .mcp_training_refresh import make_job as training_job
            registry += (training_job(core,mcp,mcp.current_scope,ratio_service),)
    selected = registry if jobs is None else tuple(jobs)
    binding_keys = {key for key, _ in DAILY_TOOLS} & {job.key for job in selected}
    def binding_ready():
        owner = mcp.current_scope()
        return owner is not None and mcp.current_producer() == owner
    from . import mcp_sleep_debt_once as sleep_once
    return ServerRefresh(Path(str(core.ARCHIVE_PATH) + '-mcp-refresh.json'),
                         selected,
                         enabled=enabled, available=available,
                         fast_keys=(FAST_SINGLE_READS | ({'running_economy','hrv_raw','hydration_raw','ecg_listing','ecg_waveform'} if extended else set())) if jobs is None else (),
                         pacing_snapshot=(lambda reset: _pacing_snapshot(mcp,reset)) if jobs is None else None,
                         binding_ready=binding_ready if binding_keys else None,
                         binding_keys=binding_keys,
                         idle_tail=(lambda deadline: sleep_once.run(core,mcp,history,deadline)) if jobs is None else None,
                         idle_tail_ready=(lambda: sleep_once.ready(core,mcp)) if jobs is None else None)
