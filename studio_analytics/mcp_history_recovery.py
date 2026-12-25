"""Conservative, private, owner-bound historical gap recovery through existing MCP.

No network on discovery, no second worker, session or provider, no new data DB.
The central scheduler may call run() only as its one natural-cycle idle tail.
Date coverage is NOT proof that Garmin ought to have measured that day.  A
bounded gap is an opportunity to verify an exact date, not a synthetic datum.
"""
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import json
import math
import os
import sqlite3
import time
from contextlib import closing

from . import daily_source_archive as archive, period_archive_retention as retention
from .local_mcp_refresh import _state_lock
from .mcp_sleep_debt_once import IDLE_MARGIN, recent_idle
from .native_performance_history import _unique
from .run_purpose import _save

NAME = 'mcp-history-recovery-v1.json'
HORIZON = 365
MAX_BYTES = 2 * 1024 * 1024
# A successful-but-partial verified response gets at most one later attempt. A
# dispatched request with unknown outcome is never automatically replayed.
MAX_ATTEMPTS = 2
PARTIAL_RETRY = 24 * 3600
INITIAL_REASONS = frozenset({'missing-required-display-field','dense-observed-period-gap'})
TERMINAL = frozenset({'received', 'confirmed_empty', 'checked_unknown', 'skipped', 'uncertain', 'unsupported'})
STATES = TERMINAL | {'partial', 'pending', 'admitted'}


@dataclass(frozen=True)
class Source:
    tool: str
    primary: str
    required: tuple
    # The regular scheduler already reads these most recent dates.
    recent: int = 1
    max_range: int = 1
    episodic: bool = False


SOURCES = {
    'daily_summary': Source('get_user_summary', 'dailySummaries', ('totalCalories','bodyBatteryLatest','summaryRestingHeartRate'), recent=2),
    'sleep': Source('get_sleep_data', 'sleep', ('totalSeconds','score')),
    'stress_battery': Source('get_stress_data', 'stress', ('stressLevel',)),
    'heart_rate': Source('get_heart_rates', 'heartRate', ('restingHeartRate',)),
    'steps': Source('get_daily_steps', 'steps', ('steps',), recent=2, max_range=2),
    'hrv_raw': Source('get_studio_dated_hrv_raw', 'hrv', ('hrvLastNight',)),
    'pulse_ox': Source('get_studio_dated_spo2_raw', 'pulseOxDaily', ('average',)),
    'readiness_scores': Source('get_training_readiness', 'readinessScores', ('readings',)),
    'running_tolerance': Source('get_running_tolerance_trend','runningToleranceReportedKm', ('acuteToleranceKm','acuteImpactLoadKm','acuteDistanceKm'), recent=3, max_range=3),
    'running_economy': Source('get_studio_running_economy_daily','runningEconomyDaily', ('reading',), recent=3, max_range=3, episodic=True),
    'endurance_score': Source('get_studio_endurance_daily','enduranceDailyScore', ('score',), recent=3, max_range=3),
    'hill_score': Source('get_hill_score','hill', ('score',), recent=3, max_range=3),
    'vo2max': Source('get_vo2max_trend','vo2', ('value',), recent=3, max_range=3, episodic=True),
    'weight': Source('get_weigh_ins','weight', ('rangeChecked',), recent=14, max_range=14, episodic=True),
    'health_status': Source('get_studio_health_status_range','profileHealthStatus', ('record',), recent=7, max_range=56),
    'fitness_age_history': Source('get_studio_fitness_age_daily','profileFitnessAge', ('record',), recent=28, max_range=365, episodic=True),
}

# Legacy scalar values remain display-only. The installation pin permits the
# same existing legacy UI read policy, not tagging them as new MCP evidence.
LEGACY_FIELDS = {
    'sleepSeconds': ('sleep','totalSeconds',(0,86400), {'sleepHistory','mcp:get_sleep_data'}),
    'sleepScore': ('sleep','score',(0,100), {'sleepHistory','mcp:get_sleep_data'}),
    'bodyBattery': ('dailySummaries','bodyBatteryLatest',(0,100), {'dailySummaries'}),
    'burnedTotal': ('dailySummaries','totalCalories',(0,100000), {'dailySummaries'}),
    'restingHeartRate': ('dailySummaries','summaryRestingHeartRate',(1,300), {'dailySummaries','mcp:get_heart_rates'}),
    'stress': ('stress','stressLevel',(0,100), {'stress','mcp:get_stress_data'}),
    'hrv': ('hrv','hrvLastNight',(1,1000), {'hrv'}),
    'daySpO2': ('pulseOxDaily','average',(1,100), {'dailySummaries'}),
}

DEPENDENCIES = {'steps':'daily_summary','heart_rate':'daily_summary','pulse_ox':'daily_summary',
                'stress_battery':'daily_summary','hrv_raw':'sleep'}

# These data types require separate policies (not one observation every day).
# Distinguish unsupported data from merely absent or not yet checked dates.
SEPARATE = {
    'ecg': 'episodic-list-and-detail-owner',
    'activities': 'activity-id-completeness-owner',
    'training_status_load': 'central-ratio-history-owner',
    'health_status_baselines': 'only-original-source-status-and-bounds-not-inferred',
    'pulse_ox_hourly': 'sparse-original-series-not-daily-scalar',
    'gear': 'inventory-not-daily',
    'personal_records': 'record-not-daily',
    'running_hr_zones': 'settings-not-daily',
    'race_predictions': 'current-estimate-not-daily',
    'hydration_raw': 'episodic-not-daily',
    'body_composition': 'episodic-samples-not-daily',
}


def _calendar(through, days):
    if type(through) is not date or type(days) is not int or not 1<=days<=HORIZON:
        raise ValueError('Invalid historical scope')
    return tuple(str(through-timedelta(days=i)) for i in range(days-1,-1,-1))


def _bound(core, folder, owner):
    if not isinstance(owner,tuple) or len(owner)!=2:
        raise ValueError('Unverified history owner')
    if retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]})!=owner:
        raise ValueError('Unverified history binding')


def _legacy(core, first, last):
    """Existing SQLite scalar metadata, in read-only mode; no profile retagging."""
    found={}; running=set(); active=set(); checks={}
    db=retention._plain(Path(core.ARCHIVE_PATH).resolve()).as_uri()+'?mode=ro'
    with closing(sqlite3.connect(db,uri=True,timeout=2)) as conn:
        now=datetime.now(timezone.utc)
        for day,metric,value,source,stamp in conn.execute('SELECT observation_date,metric,value,source,fetched_at FROM health_observations WHERE observation_date BETWEEN ? AND ?', (first,last)):
            contract=LEGACY_FIELDS.get(metric)
            if not contract:continue
            group,key,bounds,allowed=contract
            try:
                observed=archive._instant(stamp)
                valid=archive._day(day)<=observed.astimezone(core.LOCAL_TZ).date() and observed<=now
            except (TypeError,ValueError,OverflowError):continue
            if valid and source in allowed and archive._number(value,bounds):
                found.setdefault(group,{}).setdefault(day,set()).add(key)
                if metric=='restingHeartRate':found.setdefault('heartRate',{}).setdefault(day,set()).add('restingHeartRate')
        for day,source,status,stamp in conn.execute('SELECT observation_date,source,status,attempted_at FROM health_fetches WHERE observation_date BETWEEN ? AND ?', (first,last)):
            try:
                when=archive._instant(stamp)
                if when>now or archive._day(day)>when.astimezone(core.LOCAL_TZ).date():continue
            except (ValueError,TypeError,OverflowError):continue
            group={'dailySummaries':'daily_summary','sleepHistory':'sleep','stress':'stress_battery','hrv':'hrv_raw'}.get(source)
            if group:checks.setdefault(group,{})[day]='available' if status=='available' else 'error'
        for day,is_run in conn.execute('SELECT DISTINCT activity_date,is_run FROM activities WHERE activity_date BETWEEN ? AND ?', (first,last)):
            try: archive._day(day)
            except (ValueError,TypeError):continue
            active.add(day)
            if is_run==1:running.add(day)
    return found,running,active,checks


def evidence(core,owner,*,through=None,days=HORIZON,directory=None):
    """Read only owner-bound shards and already-visible scalar/native history.

    Return exact local date/field PRESENCE, never values. If an optional
    archive is corrupt, suppress that recovery source rather than treat it
    as a year of empty measurements. This is safe to use offline in an audit.
    """
    through=core.iso_today() if through is None else through
    if through>core.iso_today():raise ValueError('Future history')
    calendar=_calendar(through,days); first,last=calendar[0],calendar[-1]
    folder=retention._plain(retention.root() if directory is None else directory)
    _bound(core,folder,owner)
    legacy,running,active,checks=_legacy(core,first,last)
    bound={}; unavailable=set()
    all_sources=set(s.primary for s in SOURCES.values())-{'vo2','hill','profileHealthStatus','profileFitnessAge'}
    all_sources.update(('dailySummaries','enduranceCurrentScore'))
    # Group by private namespace; one parsing pass per day per namespace.
    groups={}
    for key in all_sources:
        namespace,_=archive._contract(key); groups.setdefault(namespace,[]).append(key)
    for group in groups.values():
        try:
            data=archive.read_sources(folder,core.ARCHIVE_PATH,owner,first=first,last=last,sources=group,zone=core.LOCAL_TZ)
            for source,rows in data.items():
                bound[source]={day:set().union(*producers.values()) for day,producers in rows.items()}
        except (OSError,ValueError,TypeError,ArithmeticError):unavailable.update(group)
    # Keep both exact native chart archives authoritative. Do not fetch a date
    # for which a higher-precision native point is already present.
    from . import hill_dated_archive as hill, vo2_dated_archive as vo2, vo2_reported as reported
    for source,module in (('hill',hill),('vo2',vo2)):
        try:
            path=retention._plain(folder/module.private_destination().name)
            if not path.is_file():raise ValueError('Missing native archive')
            rows=module._load(path)
            bound[source]={day:{'score' if source=='hill' else 'value'} for day in rows if first<=day<=last}
            if source=='vo2':
                rows=reported.load(retention._plain(folder/reported.FILE),owner[1])
                for day,row in rows.items():
                    if first<=day<=last and not row['carriedForward']:bound[source].setdefault(day,set()).add('value')
        except (OSError,ValueError,TypeError):unavailable.add(source)
    # Sealed native-performance and rolling Readiness cache remain legacy-only
    # evidence for avoiding duplicates; never copied to new shards.
    from . import native_performance_history as native, native_performance_observations as observed
    try:
        config=os.environ.get('GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH') or getattr(core,'ENV',{}).get('GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH')
        snapshot,stamp=native.read_snapshot(config,checkout=getattr(core,'ROOT',Path(core.ARCHIVE_PATH).parent))
        for metric,source,fields in (('endurance','enduranceDailyScore',('score',)),('tolerance','runningToleranceReportedKm',SOURCES['running_tolerance'].required)):
            try:pack=observed.with_observations(core,snapshot,stamp,metric)
            except (OSError,ValueError,TypeError,RuntimeError):pack=snapshot
            for row in native.window(pack,metric,through)['rows']:
                day=row['date']
                if first<=day<=last:legacy.setdefault(source,{}).setdefault(day,set()).update(k for k in fields if row.get(k) is not None)
    except (OSError,ValueError,TypeError,KeyError):
        # Requested configured seed unreadable: never substitute blind backfill.
        unavailable.update(('enduranceDailyScore','runningToleranceReportedKm'))
    try:
        from .readiness_sync import validate
        path=retention._plain(Path(str(core.ARCHIVE_PATH)+'-readiness.json'))
        if path.is_file():
            data=json.loads(retention._get(path,retention.MAX)); validate(data)
            for row in data['days']:
                if first<=row['date']<=last and row['readings']:
                    legacy.setdefault('readinessScores',{}).setdefault(row['date'],set()).add('readings')
    except (OSError,ValueError,TypeError,KeyError):unavailable.add('readinessScores')
    # New optional companion contracts retain exact source dates. A range
    # response with a sparse list is not proof of no data on the other dates.
    special={}
    try:
        from . import mcp_profile_extra as profile
    except ImportError:
        unavailable.update(('profileHealthStatus','profileFitnessAge'))
    else:
        for key in ('health_status','fitness_age_history'):
            try:
                dates=profile.recorded_dates(core,owner,key,archive._day(first),archive._day(last),directory=folder)
                source=SOURCES[key].primary
                if core.garmin_mcp_source.client.current_scope()!=owner:raise ValueError('Retired owner')
                bound[source]={day:{'record'} if state=='current' else {'partial'} for day,state in dates.items() if state in ('current','partial')}
                special[key]=dates
            except (OSError,ValueError,TypeError,AttributeError,KeyError):unavailable.add(SOURCES[key].primary)
    _bound(core,folder,owner)
    return dict(bound=bound,legacy=legacy,running=running,active=active,checks=checks,unavailable=unavailable,special=special)


def _fields(evidence,key,day):
    spec=SOURCES[key]; primary=spec.primary
    b=evidence['bound']; old=evidence['legacy']; bound=set(b.get(primary,{}).get(day,())); legacy=set(old.get(primary,{}).get(day,()))
    # Related exact-date sources may already supply the same *display* field.
    # No storage mixing or inference of e.g. a resting pulse series from scalar.
    if key=='heart_rate' and 'summaryRestingHeartRate' in b.get('dailySummaries',{}).get(day,()):bound.add('restingHeartRate')
    if key=='daily_summary' and 'restingHeartRate' in b.get('heartRate',{}).get(day,()):bound.add('summaryRestingHeartRate')
    if key=='steps' and 'steps' in b.get('dailySummaries',{}).get(day,()):bound.add('steps')
    if key=='pulse_ox' and 'daySpO2' in b.get('dailySummaries',{}).get(day,()):bound.add('average')
    return bound,legacy


def classify(evidence,through,*,days=HORIZON,tools=None,receipts=None):
    """Pure per-day classification plus exact recoverable gap set.

    Daily contracts are bounded to their observed lifetime (inclusive), not
    blindly extrapolated to all 365 dates. Recent ordinary work is never
    duplicated. Episodic sources require corroboration (a local run date or
    an internal uncovered weight RANGE), not assumed daily measurements.
    """
    calendar=_calendar(through,days); result={}; jobs={}; receipts=receipts or {}; inactive=evidence.get('unavailable',set())
    for key,spec in SOURCES.items():
        required=set(spec.required); fields={d:_fields(evidence,key,d) for d in calendar}
        proven=[d for d,(b,l) in fields.items() if required.intersection(b|l)]
        proven_days=set(proven)
        density=(len(proven)/((archive._day(proven[-1])-archive._day(proven[0])).days+1)) if len(proven)>=28 else 0
        rows={}
        for day,(b,l) in fields.items():
            available=b|l; code=None; reason=None; recover=False
            age=(through-archive._day(day)).days
            special=evidence.get('special',{}).get(key,{}).get(day)
            if special=='confirmed_empty':
                code='confirmed_empty'
            elif special=='unavailable':
                code='local_unavailable'
            elif required<=available:
                code='measured' if required<=b and key!='weight' else 'legacy_or_combined_display' if key!='weight' else 'range_checked'
                if key=='weight' and 'samples' in b:code='measured'
            elif spec.primary in inactive:
                code='local_unavailable'
            elif tools is not None and spec.tool not in tools:
                code='unsupported' # no alternate provider
            elif age<spec.recent:
                code='partial' if available or age==0 else 'current_window_unknown'
                reason='ordinary-refresh-window'
            else:
                prior=(receipts.get(key) or {}).get(day,{})
                if prior.get('state') in ('confirmed_empty','checked_unknown','uncertain','unsupported'):
                    code=prior['state']
                elif prior.get('state')=='admitted':code='uncertain'
                else:
                    within=bool(proven and proven[0]<=day<=proven[-1])
                    # No inference that every run produced a VO2/Economy point.
                    # Internal covered gaps are only candidates to verify.
                    if spec.episodic:
                        if key in ('weight','fitness_age_history'):recover=within
                        else:recover=within and day in evidence['running']
                    elif key=='health_status':
                        # A known measured night is evidence for checking the
                        # original status source range, not a claim that the
                        # server must have calculated five personal thresholds.
                        recover=within or any(evidence[provider].get(source,{}).get(day) for provider in ('bound','legacy') for source in ('sleep','hrv'))
                    else:recover=within
                    if available and (required.intersection(available) or special=='partial'):
                        code='partial';reason='missing-required-display-field'
                        recover=True
                    elif recover:
                        code='gap_unverified';reason='internal-observed-period-gap'
                        if key=='weight':reason='unchecked-weight-range'
                        elif not spec.episodic and key!='health_status' and density>=.9 and within:
                            # Only a short, truly bracketed hole in an otherwise
                            # dense daily series is in the one-time priority
                            # plan; never assume the underlying provider has a
                            # reading, even for this known local chart gap.
                            d=archive._day(day)
                            earlier=any(str(d-timedelta(days=i)) in proven_days for i in range(1,4))
                            later=any(str(d+timedelta(days=i)) in proven_days for i in range(1,4))
                            if earlier and later:reason='dense-observed-period-gap';code='local_chart_gap'
                    else:
                        check=evidence.get('checks',{}).get(key,{}).get(day)
                        code='legacy_checked_unknown' if check=='available' else 'temporary_error' if check=='error' else 'never_checked'
                    if prior.get('state')=='partial' and prior.get('attempts',0)>=MAX_ATTEMPTS:
                        recover=False
                    if recover:
                        jobs.setdefault(key,{})[day]={'reason':reason,'state':'pending','attempts':0,'nextAt':0}
            rows[day]=code
        result[key]=rows
    # Broad source dependencies are evaluated by select(), without changing
    # the original exact reason for the local gap.
    return {'days':calendar,'sources':result,'jobs':jobs,'separate':dict(SEPARATE)}


def inspect(core,owner,*,days=HORIZON,through=None,tools=None,directory=None):
    through=core.iso_today() if through is None else through
    return classify(evidence(core,owner,through=through,days=days,directory=directory),through,days=days,tools=tools)


def initial_only(report):
    """Exact priority subset: known local incomplete fields/dense chart holes.

    Older unchecked coverage is explicitly separate from this one-time plan.
    Narrow dependencies for the same date are omitted until the broader
    source has been retained and the actual remaining field re-verified.
    """
    jobs={key:{day:dict(row) for day,row in rows.items() if row['reason'] in INITIAL_REASONS}
          for key,rows in report['jobs'].items()}
    for key,predecessor in DEPENDENCIES.items():
        for day in list(jobs.get(key,{})):
            if day in jobs.get(predecessor,{}):del jobs[key][day]
    return {**report,'jobs':{key:rows for key,rows in jobs.items() if rows}}


def _state_path(folder):return retention._plain(folder/NAME)


def load(path,owner,today):
    try:env=json.loads(retention._get(path,MAX_BYTES),object_pairs_hook=_unique)
    except FileNotFoundError:return {'owner':list(owner),'anchor':None,'jobs':{}}
    if not isinstance(env,dict) or set(env)!={'version','choices'} or env['version']!=1:raise ValueError('Invalid recovery ledger')
    state=env['choices']
    if not isinstance(state,dict) or set(state)!={'owner','anchor','jobs'} or state['owner']!=list(owner):raise ValueError('Different recovery owner')
    anchor=archive._day(state['anchor'])
    if anchor>today or not isinstance(state['jobs'],dict) or set(state['jobs'])-set(SOURCES):raise ValueError('Unverified recovery plan')
    for group,rows in state['jobs'].items():
        if not isinstance(rows,dict) or len(rows)>HORIZON*2:raise ValueError('Unbounded recovery group')
        for day,row in rows.items():
            if (archive._day(day)>anchor or not isinstance(row,dict) or set(row)!={'reason','state','attempts','nextAt'}
                    or row['reason'] not in {'missing-required-display-field','dense-observed-period-gap','internal-observed-period-gap','unchecked-weight-range','after-related-source-if-still-missing'}
                    or row['state'] not in STATES or type(row['attempts']) is not int or not 0<=row['attempts']<=MAX_ATTEMPTS
                    or type(row['nextAt']) not in (int,float) or not math.isfinite(row['nextAt']) or row['nextAt']<0):
                raise ValueError('Invalid recovery receipt')
            if row['state']=='pending' and row['attempts']!=0 or row['state']=='admitted' and row['attempts']<1:
                raise ValueError('Invalid admission history')
    return state


def reconcile(state,report,today):
    floor=str(today-timedelta(days=HORIZON-1)); jobs=state['jobs']
    for key,rows in list(jobs.items()):
        for day,row in list(rows.items()):
            # Technical receipt retention, not user readings. Never replay any
            # unresolved request, even if a process died while it was admitted.
            if row['state']=='admitted':row['state']='uncertain'
            if day<floor:del rows[day];continue
            if row['state'] in ('pending','partial') and day not in report['jobs'].get(key,{}):
                if report['sources'].get(key,{}).get(day) in ('measured','legacy_or_combined_display','range_checked'):
                    row['state']='skipped'
                # Local unreadable/unsupported is not a successful receipt.
        if not rows:jobs.pop(key,None)
    for key,rows in report['jobs'].items():
        for day,row in rows.items():jobs.setdefault(key,{}).setdefault(day,dict(row))
    state['anchor']=str(today)
    return state


def _due(row,now):return row['state'] in ('pending','partial') and row['attempts']<MAX_ATTEMPTS and row['nextAt']<=now


def select(state,tools,today,now,*,initial_allowed=None):
    floor=str(today-timedelta(days=HORIZON-1)); due=[]; jobs=state['jobs']
    for key,rows in jobs.items():
        spec=SOURCES[key]
        if spec.tool not in tools:continue
        for day,row in rows.items():
            if not floor<=day<str(today) or not _due(row,now):continue
            if initial_allowed is not None and (row['reason'] not in INITIAL_REASONS or day not in initial_allowed.get(key,())):
                continue
            if (today-archive._day(day)).days < spec.recent:continue
            predecessor=DEPENDENCIES.get(key)
            prior=jobs.get(predecessor,{}).get(day)
            if (predecessor and prior and prior['state']=='pending' and _due(prior,now) and SOURCES[predecessor].tool in tools
                    and (initial_allowed is None or day in initial_allowed.get(predecessor,()))):
                continue
            # Recent gaps first, oldest admissions survive across restart. The
            # whole historical queue is finite and only one call per cycle.
            due.append((day, key, row['reason']))
    if not due:return None
    # Known local incompleteness and densely bracketed holes have precedence
    # over unverified coverage. Newest date breaks equal-priority ties.
    priority=lambda reason:0 if reason=='missing-required-display-field' else 1 if reason=='dense-observed-period-gap' else 2
    day,key,_=sorted(due,key=lambda x:(priority(x[2]),-archive._day(x[0]).toordinal(),x[2]=='unchecked-weight-range',x[1]))[0]
    eligible={d for d,k,_ in due if k==key}; selected=[day]
    for _ in range(SOURCES[key].max_range-1):
        prev=str(archive._day(selected[-1])-timedelta(days=1))
        if prev not in eligible:break
        selected.append(prev)
    return key,tuple(reversed(selected))


def ready(core,mcp):
    """Cheap local probe; never contacts source, changes ledger or starts work."""
    try:
        owner=mcp.current_scope(); folder=retention._plain(retention.root()); today=core.iso_today()
        if owner is None or mcp.current_producer()!=owner or mcp.guard.blocked() is not None or not mcp.tools:return False
        _bound(core,folder,owner); state=load(_state_path(folder),owner,today)
        return state['anchor']!=str(today) or select(state,mcp.tools,today,time.time()) is not None
    except (OSError,ValueError,TypeError,KeyError,AttributeError):return False


def _args(key,days):
    lo,hi=days[0],days[-1]; spec=SOURCES[key]
    if spec.max_range==1:return {'date':hi}
    args={'start_date':lo,'end_date':hi}
    if key=='running_tolerance':args['aggregation']='daily'
    if key=='vo2max':args['sport']='running'
    return args


def _empty(raw,key,args):
    if not isinstance(raw,dict) or raw.get('_studioConfirmedEmpty') is not True:return False
    exact={'_studioConfirmedEmpty':True,'emptyTool':SOURCES[key].tool}
    if 'date' in args:exact['requestedDate']=args['date']
    else:exact.update(requestedStart=args['start_date'],requestedEnd=args['end_date'])
    if raw!=exact:raise ValueError('Unverified historical empty')
    return True


def capture(core,mcp,key,days,raw,owner,marker,stamps,folder):
    """Reuse the known strict capture paths, under the same producer lease."""
    from . import mcp_health_metrics as health, daily_source_api as adapter
    from .mcp_refresh_jobs import _daily_contract
    lo,hi=days[0],days[-1]; tool=SOURCES[key].tool
    mcp._validate_explicit_owner(raw,owner)
    if key in ('daily_summary','sleep','stress_battery','heart_rate','steps'):
        path,params,data=_daily_contract(tool,hi,raw,owner,range_start=lo if key=='steps' else None)
        with mcp.producer_lease(owner):
            if mcp.current_scope()!=owner or not mcp.marker_current(marker):raise ValueError('Retired producer')
            saved=adapter.capture_mcp_observation(core,tool,hi,path,params,data,raw,owner,stamps[0],stamps[1],directory=folder)
        return saved
    if key in ('hrv_raw','pulse_ox','readiness_scores'):
        return health.capture_bound(core,mcp,tool,hi,raw,owner,marker,stamps,directory=folder)['saved']
    if key in ('running_tolerance','running_economy','endurance_score'):
        from . import mcp_running_tolerance as tolerance,mcp_running_economy as economy,mcp_endurance as endurance
        mod={'running_tolerance':tolerance,'running_economy':economy,'endurance_score':endurance}[key]
        return mod.capture_bound(core,mcp,raw,lo,hi,owner,marker,stamps,directory=folder,**({'extended':True} if key=='endurance_score' else {}))['savedFields']
    if key=='weight':
        from nutrition.local_garmin import scale_rows,capture_weight
        start,end=archive._day(lo),archive._day(hi)
        scale_rows(raw,start,end,core.LOCAL_TZ,stamps[1])
        with mcp.producer_lease(owner):
            if mcp.current_scope()!=owner or not mcp.marker_current(marker):raise ValueError('Retired producer')
            return capture_weight(core,owner,start,end,raw,stamps[0],stamps[1])
    if key=='hill_score':
        from . import hill_dated_archive as hill
        from .mcp_hill_refresh import hill_rows,_verified_archive
        rows=hill_rows(raw,lo,hi)
        with mcp.producer_lease(owner):
            with retention._lock(folder):
                target=_verified_archive(folder,core.ARCHIVE_PATH,owner)
                if mcp.current_scope()!=owner or not mcp.marker_current(marker):raise ValueError('Retired producer')
                result=retention._capture_one(hill,target,rows)
                if result['conflicts']:raise ValueError('Conflicting confirmed Hill point')
                return result['added']
    if key=='vo2max':
        from . import vo2_reported
        # Only exact dated, truly missing rows; no artificial carried-forward
        # observation can settle a historical VO2 measurement gap.
        rows={day:row for day,row in vo2_reported.rows(raw,lo,hi).items() if not row['carriedForward']}
        if not rows:return 0
        raw={**raw,'trend':[item for item in raw['trend'] if isinstance(item,dict) and item.get('date') in rows and item.get('carried_forward',False) is False]}
        with mcp.producer_lease(owner):
            def verified():return mcp.current_producer() if mcp.current_scope()==owner and mcp.marker_current(marker) else None
            return retention.retain_mcp_vo2(folder,core.ARCHIVE_PATH,raw,start=lo,end=hi,today=core.iso_today(),producer_scope=owner,current_producer=verified)
    if key in ('health_status','fitness_age_history'):
        from . import mcp_profile_extra as profile
        result=profile.capture(core,mcp,key,raw,owner,marker,stamps,_args(key,days),directory=folder)
        return {'saved':int(result.changed),'empty':result.coverage=='confirmed_empty'}
    raise ValueError('Unregistered historical recovery')


def _result(state,key=None,found=0,filled=0,saved=0):
    return {'state':state,'publishedKeys':[key] if saved else [], 'found':found,'filled':filled}


def run(core,mcp,history,deadline,*,monotonic=time.monotonic,clock=time.time,gate=recent_idle,discover=evidence,writer=capture,initial_allowed=None):
    """One optional recovery call, with durable before-dispatch admission.

    All serious guard/owner failures stop further recovery. No fallback or
    re-login. Ordinary jobs have already drained; the scheduler still owns
    admission pacing and may refuse the tail when maintenance is requested.
    An explicitly supervised one-time session may supply its sealed exact
    initial_allowed map (source -> dates). This same function consumes AT
    MOST one call, does not schedule another, and never opens a session. The
    owning caller must retain the existing cadence and protection between calls.
    """
    owner=mcp.current_scope(); today=core.iso_today(); folder=retention._plain(retention.root()); path=_state_path(folder)
    def safe():
        return bool(owner is not None and core.iso_today()==today and mcp.current_scope()==owner and mcp.current_producer()==owner
                    and mcp.tools is not None and mcp.guard.blocked() is None and deadline-monotonic()>=IDLE_MARGIN)
    try:
        if not safe():return None
        if initial_allowed is not None:
            if (not isinstance(initial_allowed,dict) or set(initial_allowed)-set(SOURCES) or
                    any(not isinstance(dates,(set,list,tuple,dict)) or len(dates)>HORIZON or
                        any(not today-timedelta(days=HORIZON-1)<=archive._day(d)<today for d in dates) for dates in initial_allowed.values())):
                raise ValueError('Invalid one-time recovery plan')
        _bound(core,folder,owner)
        with gate(core,mcp,history) as idle:
            if not idle or not safe():return None
            with _state_lock(path):
                state=load(path,owner,today)
                found=0
                if state['anchor']!=str(today):
                    report=classify(discover(core,owner,through=today,days=HORIZON,directory=folder),today,tools=mcp.tools,receipts=state['jobs'])
                    if initial_allowed is not None:
                        report=initial_only(report)
                        report['jobs']={k:{d:r for d,r in rows.items() if d in initial_allowed.get(k,())} for k,rows in report['jobs'].items()}
                    found=sum(len(v) for v in report['jobs'].values())
                    reconcile(state,report,today);_save(path,state)
                chosen=select(state,mcp.tools,today,clock(),initial_allowed=initial_allowed)
                if chosen is None:return _result('empty',found=found) if found else None
                key,dates=chosen; rows=state['jobs'][key]
                # Read only actual range to skip data already written by normal
                # jobs, a previous partial attempt or another legitimate source.
                fresh=discover(core,owner,through=archive._day(dates[-1]),days=len(dates),directory=folder)
                def unavailable(state,day):
                    return SOURCES[key].primary in state['unavailable'] or state.get('special',{}).get(key,{}).get(day)=='unavailable'
                if any(unavailable(fresh,d) for d in dates):
                    for d in dates:rows[d]['nextAt']=max(rows[d]['nextAt'],clock()+PARTIAL_RETRY)
                    _save(path,state);return _result('deferred',found=found)
                def complete(day):
                    return set(SOURCES[key].required)<=set().union(*_fields(fresh,key,day)) or fresh.get('special',{}).get(key,{}).get(day)=='confirmed_empty'
                if any(complete(d) for d in dates):
                    for d in dates:
                        if complete(d):rows[d]['state']='skipped'
                    _save(path,state)
                    return _result('empty',found=found)
                if not safe() or deadline-monotonic()<IDLE_MARGIN+len(dates)*.2:return None
                # The exact selected missing dates are durably recorded before
                # any source dispatch. Crash/unknown response cannot be replayed.
                for day in dates:rows[day].update(state='admitted',attempts=rows[day]['attempts']+1)
                _save(path,state); args=_args(key,dates)
                saved=filled=0
                try:
                    if not safe() or deadline-monotonic()<IDLE_MARGIN+len(dates)*.2 or SOURCES[key].tool not in mcp.tools:raise ValueError('Recovery admission changed')
                    _bound(core,folder,owner)
                    with mcp.refresh_permission():raw=mcp.read_bound(SOURCES[key].tool,args,owner)
                    marker,stamps=mcp.marker(),mcp.stamps()
                    if (raw is None or not mcp.marker_current(marker) or not isinstance(stamps,tuple) or len(stamps)!=2
                            or mcp.current_scope()!=owner or mcp.current_producer()!=owner or mcp.guard.blocked() is not None):
                        raise ValueError('Unverified recovery response')
                    if _empty(raw,key,args):
                        for d in dates:rows[d]['state']='confirmed_empty'
                        final='empty'
                    else:
                        receipt=writer(core,mcp,key,dates,raw,owner,marker,stamps,folder)
                        explicit_empty=isinstance(receipt,dict) and receipt.get('empty') is True
                        saved=receipt['saved'] if isinstance(receipt,dict) else receipt
                        if mcp.current_scope()!=owner or not mcp.marker_current(marker):raise ValueError('Retired recovery producer')
                        after=discover(core,owner,through=archive._day(dates[-1]),days=len(dates),directory=folder)
                        if any(unavailable(after,d) for d in dates):raise ValueError('Recovery publication unavailable')
                        for day in dates:
                            before=set().union(*_fields(fresh,key,day)); present=set().union(*_fields(after,key,day)); required=set(SOURCES[key].required)
                            special=after.get('special',{}).get(key,{}).get(day)
                            if required<=present:
                                rows[day]['state']='received';filled+=1
                            elif special=='confirmed_empty' or explicit_empty:
                                rows[day]['state']='confirmed_empty'
                            elif (present-before)&required or special=='partial':
                                rows[day].update(state='partial',nextAt=clock()+PARTIAL_RETRY)
                            else:rows[day]['state']='checked_unknown'
                        final='received' if saved else 'empty' if explicit_empty else 'deferred'
                except Exception:
                    for day in dates:rows[day]['state']='uncertain'
                    final='blocked' if mcp.guard.blocked() is not None or mcp.current_scope()!=owner else 'failed'
                _save(path,state)
                return _result(final,key,found,filled,saved)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,sqlite3.Error):return None
