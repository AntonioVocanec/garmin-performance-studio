"""One registry entry for a verified, same-owner local MCP VO2 trend.
No alternate transport; no locally generated points. Enable only after the
actual transport contract and source owner have been established by Studio.
"""
from datetime import datetime, time as civil_time, timezone, timedelta
from .local_mcp_refresh import RefreshJob, Outcome, Observation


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
            receipt=retention.retain_mcp_vo2(retention.root(), core.ARCHIVE_PATH, payload,
                start=str(start), end=str(end), today=core.iso_today(),
                producer_scope=owner, current_producer=verified)
        # MCP's carried values are not new source measurements. Retain the
        # distinction in evidence; no invented dates for an empty trend.
        observed_days=[row['sourceDate'] or day for day,row in observations.items() if not row['carriedForward']]
        stamps=mcp.stamps() if hasattr(mcp,'stamps') else None
        fetched=stamps[1] if isinstance(stamps,tuple) and len(stamps)==2 else None
        changed=receipt if type(receipt) is int else None
        return Outcome('received' if observations else 'empty',evidence=Observation(
            changed=(changed>0 if type(changed) is int else None),coverage='current' if observed_days else 'unknown',
            source_day=max(observed_days,default=None),fetched_at=fetched,records=len(observed_days)))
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


def _prior_candidates(core, owner, day):
    from . import daily_source_archive as archive, period_archive_retention as retention
    first = archive._day(day) - timedelta(days=7)
    return archive.read_range(retention.root(), core.ARCHIVE_PATH, owner, first=str(first), last=day,
                              source='dailySummaries', zone=core.LOCAL_TZ)


def _prior_energy_ok(day, candidates, zone, rest, active, total):
    from nutrition.mcp_daily_energy import energy_sum_matches, prior_rest_unreliable
    from . import daily_source_archive as archive
    return (energy_sum_matches(rest, active, total)
            and not prior_rest_unreliable(rest, archive._day(day), candidates, zone))


def _needs_prior_summary(core, owner, day, candidates=None, *, threshold=None):
    from . import daily_source_archive as archive
    if candidates is None:
        candidates = _prior_candidates(core, owner, day)
    fields = candidates.get(day, {}).get('mcp', {})
    keys = ('restingCalories', 'activeCalories', 'totalCalories')
    if any(key not in fields for key in keys):
        return True
    # A per-field archive can retain parts of several incomplete responses.
    stamps = {(fields[key]['requestedAt'], fields[key]['fetchedAt']) for key in keys}
    requested = archive._instant(fields['restingCalories']['requestedAt'])
    if len(stamps) != 1 or requested.astimezone(core.LOCAL_TZ).date() <= archive._day(day):
        return True
    if threshold is not None and requested < threshold:
        return True
    return not _prior_energy_ok(day, candidates, core.LOCAL_TZ, *(fields[key]['value'] for key in keys))


def _short_wellness_interval(raw):
    # Optional source evidence only. Allow the short DST day and an inclusive
    # final minute. A missing interval is not evidence that the day was short.
    for suffix in ('Local', 'Gmt'):
        try:
            start = datetime.fromisoformat(raw.get('wellnessStartTime' + suffix))
            end = datetime.fromisoformat(raw.get('wellnessEndTime' + suffix))
            if end - start < timedelta(hours=22, minutes=59):
                return True
        except (ValueError, TypeError):
            continue
    return False


def _defer_prior(core, day, fetched_at):
    from . import daily_source_archive as archive
    fetched = archive._instant(fetched_at)
    local = fetched.astimezone(core.LOCAL_TZ)
    # Civil checkpoints at 06, 12, 18 and midnight. The scheduler still owns
    # the minimum retry gap and its durable hold for automatic and manual runs.
    midnight = datetime.combine(local.date(), civil_time.min, core.LOCAL_TZ)
    checkpoint = midnight + timedelta(hours=6 * (local.hour // 6 + 1))
    wait = (checkpoint.astimezone(timezone.utc) - fetched).total_seconds()
    if local.date() > archive._day(day) + timedelta(days=1):
        wait = 0  # The response crossed midnight. The next cycle has a new target.
    return Outcome('deferred', wait, Observation(changed=False, coverage='partial', source_day=day,
                                                 fetched_at=fetched_at, records=0))


# Minimal exact coverage per daily contract (optional fields are not assumed
# to exist on every device/day). These snapshots compare normalized values in
# memory only; requestedAt/fetchedAt alone are not new measurements.
_DAILY_EVIDENCE = {
    'get_user_summary': (('dailySummaries','stress','bodyBattery'), 'dailySummaries', ('activeCalories','restingCalories','totalCalories')),
    'get_sleep_data': (('sleep','hrv','healthStatus','sleepDetail'), 'sleep', ('totalSeconds','sleepTargetMinutes','interval')),
    'get_heart_rates': (('heartRate',), 'heartRate', ('points','restingHeartRate')),
    'get_daily_steps': (('steps',), 'steps', ('steps',)),
    'get_stress_data': (('bodyBatteryIntraday','stress'), 'bodyBatteryIntraday', ('stressPoints','batteryPoints')),
}


def _daily_snapshot(core,owner,tool,first,last):
    from . import daily_source_archive as archive, period_archive_retention as retention
    try:
        sources,_,_=_DAILY_EVIDENCE[tool]
        tables=archive.read_sources(retention.root(),core.ARCHIVE_PATH,owner,first=first,last=last,
                                    sources=sources,zone=core.LOCAL_TZ)
        return {(source,day):candidates.get('mcp',{}) for source,days in tables.items()
                for day,candidates in days.items() if candidates.get('mcp')}
    except (OSError,ValueError,TypeError,KeyError,AttributeError,ArithmeticError):
        return None  # optional evidence must not change source authorization


def _measurement_time(fields):
    stamps=[]
    for key,entry in fields.items():
        value=entry['value']
        if key in ('points','batteryPoints','stressPoints') and isinstance(value,list):
            stamps.extend(datetime.fromtimestamp(p['timestamp']/1000,timezone.utc) for p in value)
        elif key=='interval' and isinstance(value,dict):
            # Existing normalized sleepInterval stores explicit UTC milliseconds.
            stamps.append(datetime.fromtimestamp(value['endAt']/1000,timezone.utc))
    return max(stamps).astimezone(timezone.utc).isoformat() if stamps else None


def _daily_evidence(core,tool,target,before,after,stamps,prior=False):
    from . import daily_source_archive as archive
    if before is None or after is None:return Observation(fetched_at=stamps[1])
    def values(snapshot):
        return {key:{k:entry['value'] for k,entry in fields.items()} for key,fields in snapshot.items()}
    changed=values(before)!=values(after)
    started=archive._instant(stamps[0]); fresh={}
    for key,fields in after.items():
        accepted={k:entry for k,entry in fields.items() if archive._instant(entry['requestedAt'])==started}
        if accepted:fresh[key]=accepted
    if not fresh:return Observation(changed=changed,coverage='unknown',fetched_at=stamps[1],records=0)
    _,principal,required=_DAILY_EVIDENCE[tool]
    current=fresh.get((principal,target),{})
    complete=all(field in current for field in required)
    if tool=='get_sleep_data' and complete:
        complete=current['sleepTargetMinutes']['value']>0
    coverage=('current' if tool=='get_sleep_data' or prior else 'provisional') if complete else 'partial'
    # Do not synthesize source measurement time from fetchedAt. Use only a
    # proven observed source interval/point timestamp if provided.
    measurement=max((stamp for fields in fresh.values() if (stamp:=_measurement_time(fields)) is not None),default=None)
    day=max(d for source,d in fresh)
    return Observation(changed=changed,coverage=coverage,source_day=day,measurement_at=measurement,
                       fetched_at=stamps[1],records=len({d for _,d in fresh}),
                       event='sleep' if tool=='get_sleep_data' and complete and changed else None)


def _sleep_wait(core,observation,stamps):
    # Repeated, truly identical *complete* sleep evidence is measured proof
    # that another 10-minute read is unnecessary right now. Preserve 10m for
    # provisional/corrected sleep, retain manual refresh, and avoid carrying
    # the 30m optimization across a local civil midnight (including DST).
    if observation.changed is not False or observation.coverage!='current' or observation.source_day!=str(core.iso_today()):
        return 0
    fetched=datetime.fromisoformat(stamps[1]); local=fetched.astimezone(core.LOCAL_TZ)
    next_day=datetime.combine(local.date()+timedelta(days=1),civil_time.min,core.LOCAL_TZ)
    return max(0,min(1800,(next_day.astimezone(timezone.utc)-fetched.astimezone(timezone.utc)).total_seconds()))


def daily_job(core, mcp, scope, key, tool, *, prior=False, watch=None):
    def run():
        from . import daily_source_api as adapter, health
        if mcp.tools is None or tool not in mcp.tools:
            return Outcome('deferred',evidence=Observation(coverage='unsupported' if mcp.tools is not None else 'unknown'))
        with mcp.refresh_permission():
            owner = scope()
            if owner is None:
                return Outcome('blocked')
            today = core.iso_today()
            day = str(today-timedelta(days=1) if prior else today)
            if prior:
                from .mcp_watch_sync import morning_threshold
                now = datetime.now(timezone.utc)
                threshold = morning_threshold(core, owner, today, watch, now)
                candidates = _prior_candidates(core, owner, day)
                if not _needs_prior_summary(core, owner, day, candidates, threshold=threshold):
                    return Outcome('empty',evidence=Observation(changed=False,coverage='current',source_day=day,records=0))
                if now < threshold:
                    # The next regular cycle can use fresh sleep or upload evidence.
                    # No reservation or retry hold before a real source request.
                    return Outcome('empty',evidence=Observation(changed=False,coverage='provisional',source_day=day,records=0))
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
                if prior:
                    from . import daily_source_archive as archive
                    calories = data[0].get('calories', {})
                    if (archive._instant(stamps[0]).astimezone(core.LOCAL_TZ).date() <= archive._day(day)
                            or archive._instant(stamps[0]) < threshold
                            or _short_wellness_interval(raw)
                            or not _prior_energy_ok(day, candidates, core.LOCAL_TZ, calories.get('burnedResting'),
                                                    calories.get('burnedActive'), calories.get('burnedTotal'))):
                        # Guard both writers, including the independent SQLite total.
                        return _defer_prior(core, day, stamps[1])
                before=_daily_snapshot(core,owner,tool,first or day,day)
                # Existing normalized day shards and existing direct-observation
                # reader both consume the same verified provider response.
                saved=adapter.capture_mcp_observation(core,tool,day,path,params,data,raw,
                                                     owner,stamps[0],stamps[1])
                if not health.store_mcp_day(core,path,params,data,marker,stamps[1]):
                    return Outcome('blocked')
                if scope()!=owner or not mcp.marker_current(marker):
                    return Outcome('blocked')
                after=_daily_snapshot(core,owner,tool,first or day,day)
                if scope()!=owner or not mcp.marker_current(marker):return Outcome('blocked')
            try:
                observed=_daily_evidence(core,tool,day,before,after,stamps,prior)
                wait=_sleep_wait(core,observed,stamps) if tool=='get_sleep_data' and saved else 0
            except (ValueError,TypeError,ArithmeticError,KeyError,AttributeError):
                observed,wait=Observation(),0
            return Outcome('received' if saved else 'empty',wait,observed)
    return RefreshJob(key,600,run,retry=1800)
# Pinned stock 8358db9 / garminconnect 0.3.22 ordinary success paths:
# one base Connect read for these exact registered date/range contracts.
# VO2 and training load may fan out. The activity and endurance jobs
# identify their single-read branches on the actual outcome.
FAST_SINGLE_READS=frozenset({
    'daily_summary','prior_summary','heart_rate','sleep','steps','stress_battery',
    'weight','hill_score','pulse_ox','readiness_scores','running_tolerance','running_hr_zones',
})

# Exact settings, date-range composition and one page per inventory call.
# Race predictions and personal records can also load the social profile.
PROFILE_SINGLE_READS=frozenset({'settings_profile','profile_body'})
COMPANION_SINGLE_READS=frozenset({
    'running_economy','hrv_raw','hydration_raw','ecg_listing','ecg_waveform',
    'profile_gear','fitness_age','fitness_age_history','health_status',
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
    worker=None
    def activity_interest():
        return worker.activity_interest() if worker is not None else ()
    def available():
        return (mcp.session is not None and mcp.tools is not None and
                mcp.current_scope() is not None and mcp.guard.blocked() is None)
    from .mcp_watch_sync import WatchSync
    watch = WatchSync(core,mcp) if enabled and jobs is None else None
    registry = (watch.job,) if watch else ()
    registry += tuple(daily_job(core,mcp,mcp.current_scope,key,tool) for key,tool in DAILY_TOOLS)
    registry += (daily_job(core,mcp,mcp.current_scope,'prior_summary','get_user_summary',prior=True,watch=watch),
                 vo2_job(core,mcp,mcp.current_scope),)
    from nutrition.local_garmin import weight_job
    from . import mcp_hill_refresh
    registry += (weight_job(core,mcp,mcp.current_scope),)
    registry += mcp_hill_refresh.jobs(core,mcp,mcp.current_scope)
    from . import mcp_health_metrics
    registry += (mcp_health_metrics.make_job(core,mcp,mcp.current_scope,'pulse_ox','get_spo2_data'),
                 mcp_health_metrics.make_job(core,mcp,mcp.current_scope,'readiness_scores','get_training_readiness'))
    from .mcp_activity_refresh import activity_job
    registry += (activity_job(core,mcp,mcp.current_scope,history=history,interest=activity_interest),)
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
        if enabled and jobs is None:
            from . import mcp_profile_extra
            registry += mcp_profile_extra.jobs(core,mcp,mcp.current_scope)
    selected = registry if jobs is None else tuple(jobs)
    binding_keys = {key for key, _ in DAILY_TOOLS} & {job.key for job in selected}
    def binding_ready():
        owner = mcp.current_scope()
        return owner is not None and mcp.current_producer() == owner
    from . import mcp_sleep_debt_once as sleep_once
    tail_cursor=-1
    def eligible_tails():
        # No new worker, no extra session or calls on construction. Each ready
        # predicate only inspects local evidence/deadlines under the same owner.
        from . import mcp_history_recovery as recovery
        options=[('general',lambda:recovery.ready(core,mcp),
                            lambda deadline:recovery.run(core,mcp,history,deadline))]
        if extended:
            from . import mcp_ecg
            def ecg_run(deadline):
                import time
                with sleep_once.recent_idle(core,mcp,history) as idle:
                    if (not idle or deadline-time.monotonic()<sleep_once.IDLE_MARGIN or
                            not available() or not binding_ready()):return None
                    result=mcp_ecg.make_history_job(core,mcp,mcp.current_scope).run()
                    if not isinstance(result,Outcome):return None
                    changed=result.evidence.changed if result.evidence else None
                    return dict(state=result.state,publishedKeys=['ecg_listing','ecg_waveform']
                        if (result.state=='received' and changed is not False)
                        or (result.state=='empty' and changed is True)
                        or (result.state=='deferred' and changed is True and result.evidence.coverage=='partial') else [])
            options.append(('ecg',lambda:mcp_ecg.history_ready(core,mcp,mcp.current_scope),ecg_run))
            if ratio_service is not None:
                from . import mcp_training_refresh
                options.append(('ratio',lambda:mcp_training_refresh.history_ready(core,mcp,mcp.current_scope,ratio_service),
                    lambda deadline:mcp_training_refresh.run_history(core,mcp,mcp.current_scope,ratio_service,deadline)))
        return options
    def idle_tail_ready():
        if history is None:return False
        if sleep_once.ready(core,mcp):return True
        return any(ready() for _,ready,_ in eligible_tails())
    def idle_tail(deadline):
        nonlocal tail_cursor
        import time
        if not available() or not binding_ready() or deadline-time.monotonic()<sleep_once.IDLE_MARGIN:return None
        if sleep_once.ready(core,mcp):
            return sleep_once.run(core,mcp,history,deadline)
        options=eligible_tails()
        for step in range(1,len(options)+1):
            index=(tail_cursor+step)%len(options)
            _,ready,run=options[index]
            if ready():
                # Fair among the three optional classes, max one admission.
                tail_cursor=index
                return run(deadline)
        return None
    telemetry=getattr(mcp,'refresh_telemetry_snapshot',None)
    fast=FAST_SINGLE_READS
    if enabled:fast=fast|PROFILE_SINGLE_READS|{'device_upload'}
    if extended:fast=fast|COMPANION_SINGLE_READS
    worker=ServerRefresh(Path(str(core.ARCHIVE_PATH) + '-mcp-refresh.json'),
                         selected,
                         enabled=enabled, available=available,
                         watch=watch,
                         fast_keys=fast.intersection(job.key for job in selected) if jobs is None else (),
                         pacing_snapshot=(lambda reset: _pacing_snapshot(mcp,reset)) if jobs is None else None,
                         binding_ready=binding_ready if binding_keys else None,
                         binding_keys=binding_keys,
                         idle_tail=idle_tail if jobs is None else None,
                         idle_tail_ready=idle_tail_ready if jobs is None else None,
                         transport_snapshot=telemetry if callable(telemetry) and jobs is None else None)
    return worker
