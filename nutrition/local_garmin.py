"""Nutrition's Garmin-facing consumers are local reads, including force=GET.

The existing common MCP scheduler is the only owner of the weight refresh job.
No independent credential, SDK session, provider read, or legacy cache fallback
is initiated from a Nutrition route.
"""
from datetime import datetime, timedelta, timezone
from math import isfinite
import json
import sqlite3

from studio_analytics import daily_source_archive as archive, daily_source_api as dto
from studio_analytics import period_archive_retention as retention
from studio_analytics.health import instant
from studio_analytics.training import read_activities
from studio_analytics.overview_runna import visible_plan
from studio_analytics.local_mcp_refresh import RefreshJob, Outcome, Observation
from .mcp_daily_energy import awaiting_confirmation, energy_sum_matches, prior_rest_unreliable

INCOMPLETE = {'ok': False, 'freshness': 'unavailable', '_noSourceRead': True}
_ENERGY = frozenset({'activeCalories', 'restingCalories', 'totalCalories'})


def _local(core, read):
    # Stored immutable DB/account binding is sufficient for previously
    # verified local data even when the session is disconnected on restart.
    try:
        mcp = core.garmin_mcp_source.client
        scope = mcp.current_scope()
        if scope is None:
            return None
        directory = retention.root()
        if retention.checked_bound_scope(directory, core.ARCHIVE_PATH, {'account':scope[1]}) != scope:
            return None
        result = read(directory, scope)
        if (mcp.current_scope() != scope or
                retention.checked_bound_scope(directory, core.ARCHIVE_PATH, {'account':scope[1]}) != scope):
            return None
        return result
    except (OSError, ValueError, TypeError, AttributeError, KeyError, OverflowError, sqlite3.Error):
        return None


def daily_summaries(core, first, last):
    """Only calorie evidence, no generic dashboard DTO replacement.

    MCP is first for a coherent same-day energy group, Personal only if no
    MCP energy field exists. The original observation times allow callers to
    distinguish a completed day from its last provisional intraday reading.
    """
    if last < first or (last-first).days >= 366:
        return dict(INCOMPLETE)
    def read(directory, scope):
        # Use the same seven preceding dates for single-day reads and trend chunks.
        start = first - timedelta(days=min(7, first.toordinal()-1))
        candidates = {}
        while start <= last:
            end = start + timedelta(days=min((last-start).days, 365))
            candidates.update(archive.read_range(directory, core.ARCHIVE_PATH, scope,
                                                 first=str(start), last=str(end),
                                                 source='dailySummaries', zone=core.LOCAL_TZ))
            if end == last:
                break
            start = end + timedelta(days=1)
        grouped, evidence, sources, stamps, fetched = {}, {}, {}, [], {}
        unconfirmed, pending = [], []
        today = str(core.iso_today())
        for day, by_producer in candidates.items():
            if day < str(first):
                continue
            for producer in archive.PRODUCERS:
                fields = by_producer.get(producer, {})
                energy = {key: entry for key, entry in fields.items() if key in _ENERGY}
                if not energy:
                    continue
                grouped[day] = {key: entry['value'] for key, entry in energy.items()}
                sources[day] = {key: producer for key in energy}
                evidence[day] = {key: entry['requestedAt'] for key, entry in energy.items()}
                fetched[day] = archive._iso(min(archive._instant(v['fetchedAt']) for v in energy.values()))
                if producer == 'mcp' and day < today:
                    # Preserve the independently observed resting base for a
                    # provisional goal, even if yesterday's total is pending.
                    if 'restingCalories' in energy:
                        rest = grouped[day]['restingCalories']
                        inconsistent = _ENERGY <= energy.keys() and (
                            len({(v['requestedAt'], v['fetchedAt']) for v in energy.values()}) != 1
                            or not energy_sum_matches(rest, grouped[day]['activeCalories'], grouped[day]['totalCalories']))
                        if inconsistent or prior_rest_unreliable(rest, archive._day(day), candidates, core.LOCAL_TZ):
                            unconfirmed.append(day)
                    if awaiting_confirmation(core,scope,day,energy,candidates,directory=directory):
                        pending.append(day)
                stamps.extend(archive._instant(entry['fetchedAt']) for entry in energy.values())
                break
        # The existing single-profile SQLite archive has the same immutable
        # project DB/account pin. Legacy completed daily totals are actual
        # observations, not active/resting components or frozen calorie goals.
        # Never backdate a new owner-bound field or use a legacy total to form a target.
        try:
            with core.archive_connection() as db:
                legacy=db.execute("""SELECT observation_date,value,fetched_at FROM health_observations
                    WHERE metric='burnedTotal' AND source='dailySummaries' AND observation_date BETWEEN ? AND ?""",
                    (str(first),str(min(last,core.iso_today()-timedelta(days=1))))).fetchall()
        except sqlite3.Error:
            legacy=[]
        now=datetime.now(timezone.utc)
        for day,value,when in legacy:
            stamp=instant(when)
            try:
                observed=archive._day(day)
            except (ValueError,TypeError):
                continue
            if (not archive._number(value,(0,100000)) or value<=0 or stamp is None or stamp>now
                    or stamp.astimezone(core.LOCAL_TZ).date()<=observed or observed>=core.iso_today()):
                continue
            entry=grouped.setdefault(day,{})
            if 'totalCalories' in entry:
                continue
            entry['totalCalories']=value
            fetched.setdefault(day, archive._iso(stamp))
            sources.setdefault(day,{})['totalCalories']='legacy:dailySummaries'
            stamps.append(stamp)
        if not grouped:
            return None
        rows=[dto._dto('dailySummaries',day,fields) for day,fields in sorted(grouped.items())]
        return {'ok': True, 'data': rows, '_fetchedAt':archive._iso(min(stamps)),
                'freshness':'stale', 'partial':True, '_noSourceRead':True,
                '_dailyEvidence':evidence,'_dailyFetchedAt':fetched,'_fieldSources':sources,
                '_unconfirmedEnergy':unconfirmed,'_pendingEnergy':pending}
    return _local(core, read) or dict(INCOMPLETE)


def finalized(source, day, field, zone):
    """Positive evidence of a post-midnight check, never a request date guess."""
    if str(day) in source.get('_unconfirmedEnergy', ()):
        return False
    stamp = instant(source.get('_dailyEvidence',{}).get(str(day),{}).get(field))
    return stamp is not None and stamp.astimezone(zone).date() > day


def provisional_expenditure(source, day, zone):
    """Keep intraday observations visible without treating them as a final balance."""
    fields = source.get('_dailyEvidence', {}).get(day, {})
    return day in source.get('_pendingEnergy', ()) or any(
        not finalized(source, archive._day(day), field, zone) for field in fields)


def activities(core, day):
    if day > core.iso_today():
        return dict(INCOMPLETE, data=[])
    def read(directory, scope):
        with core.archive_connection() as db:
            coverage = db.execute('SELECT complete,fetched_at FROM analytics_activity_coverage WHERE activity_date=?',
                                  (str(day),)).fetchone()
            rows = read_activities(db, day, day)
        complete = bool(coverage and coverage[0] == 1)
        stamp = instant(coverage[1]) if coverage else None
        now = datetime.now(timezone.utc)
        valid = bool(stamp and stamp <= now)
        if complete and valid:
            # Follow the existing complete-list ownership rule. A retained
            # old snapshot omitted from the newer full list is not a workout.
            rows = [item for item in rows if not item.get('archivedAt') or
                    (snapshot := instant(item['archivedAt'])) is None or snapshot >= stamp]
        closed = bool(valid and stamp.astimezone(core.LOCAL_TZ).date() > day)
        recent = bool(valid and day == core.iso_today() and now-stamp <= timedelta(minutes=10))
        available = bool(complete and (closed or recent))
        # No local activity or coverage evidence is unavailable, rather than
        # a partial activity list. A known incomplete day's coverage remains
        # partial even if conflict filtering leaves no displayable activities.
        partial = not available and (bool(rows) or valid)
        return {'ok': available or bool(rows), 'partial': partial,
                'data':rows,'_fetchedAt':coverage[1] if valid else None,
                'freshness':'stale','_noSourceRead':True}
    return _local(core, read) or dict(INCOMPLETE, data=[])


def next_run(core):
    """Retained Runna calendar only, no refresh or third-party request."""
    def read(directory, scope):
        with core.archive_connection() as db:
            rows = db.execute('''SELECT payload FROM overview_plan_history
                WHERE current=1 AND removed=0 AND day>=? ORDER BY day,plan_id LIMIT 32''',
                (str(core.iso_today()),)).fetchall()
        for row in rows:
            data=json.loads(row[0])
            if not isinstance(data,dict):
                continue
            plan=visible_plan(data)
            if plan and plan.get('planSource')!='completedInstructions':
                return plan
        return None
    return _local(core, read)


def _scale_timestamp(value):
    # Installed MCP passes timestampGMT unchanged. Only a supplied finite
    # epoch integer may identify an instant, never a locally generated time.
    if value is None:
        return None
    if type(value) not in (int,float) or not isfinite(value) or int(value)!=value or not 1e9<=value<2.54e14:
        raise ValueError('Invalid source weigh-in timestamp')
    return int(value if value >= 1e11 else value * 1000)


def scale_rows(payload, start, end, zone, fetched_at):
    """Validate the installed get_weigh_ins range DTO and exact grams."""
    if (not isinstance(payload,dict) or payload.get('date_range')!={'start':str(start),'end':str(end)}
            or not isinstance(payload.get('measurements'),list)
            or type(payload.get('measurement_count')) is not int
            or payload['measurement_count'] != len(payload['measurements'])
            or type(payload.get('days_with_data')) is not int
            or not 0 <= payload['days_with_data'] <= (end-start).days+1
            or len(payload['measurements']) > 256*((end-start).days+1)):
        raise ValueError('Unverified scale range')
    by_day = {}
    fetched=archive._instant(fetched_at)
    for row in payload['measurements']:
        if not isinstance(row,dict):
            raise ValueError('Malformed scale row')
        day=archive._day(row.get('date'))
        if not start<=day<=end:
            raise ValueError('Scale date outside source range')
        by_day.setdefault(day,[]).append({'grams':row.get('weight_grams'),
                                          'measuredAtMs':_scale_timestamp(row.get('timestamp_gmt'))})
    if len(by_day)>payload['days_with_data']:
        raise ValueError('Conflicting scale coverage')
    return {day:archive._field(items,'weightSamples',day,zone,fetched)
            for day,items in by_day.items()}


def capture_weight(core, scope, start, end, payload, requested_at, fetched_at):
    if not 0 <= (end-start).days < 14:
        raise ValueError('Weight refresh exceeds bounded 14 days')
    rows=scale_rows(payload,start,end,core.LOCAL_TZ,fetched_at)
    count=0
    directory=retention.root()
    for offset in range((end-start).days+1):
        day=start+timedelta(days=offset)
        # No sample is invented for any absent date. The marker is evidence
        # only of successful exact-range coverage; consumers never chart it.
        values={'rangeChecked':1}
        if rows.get(day):
            values['samples']=rows[day]
        count+=archive.save_day(directory,core.ARCHIVE_PATH,scope,day=str(day),source_date=str(day),
                                source='weight',producer='mcp',values=values,
                                requested_at=requested_at,fetched_at=fetched_at,zone=core.LOCAL_TZ)
    return count


def _weight_snapshot(core,owner,days):
    # Compare retained samples only, not the rangeChecked receipt's new stamp.
    # Keep weights and exact identifiers out of diagnostics.
    try:
        return {day:archive.read_day(retention.root(),core.ARCHIVE_PATH,owner,day=str(day),
              source='weight',zone=core.LOCAL_TZ).get('mcp',{}).get('samples',{}).get('value',[])
                for day in days}
    except (OSError,ValueError,TypeError,KeyError,AttributeError,ArithmeticError):return None


def weight_job(core,mcp,scope):
    """One bounded stock MCP call in the same periodic/manual server package."""
    def run():
        if mcp.tools is None or 'get_weigh_ins' not in mcp.tools:
            return Outcome('deferred',evidence=Observation(coverage='unsupported' if mcp.tools is not None else 'unknown'))
        with mcp.refresh_permission():
            owner=scope()
            if owner is None:
                return Outcome('blocked')
            if mcp.current_producer()!=owner and mcp.probe_binding(day=str(core.iso_today())).get('state')!='verified':
                return Outcome('blocked')
            end=core.iso_today()
            start=end-timedelta(days=13)
            raw=mcp.read_bound('get_weigh_ins',{'start_date':str(start),'end_date':str(end)},owner)
            if raw is None:
                return Outcome('deferred')
            marker, stamps=mcp.marker(),mcp.stamps()
            if (not mcp.marker_current(marker) or not isinstance(stamps,tuple) or len(stamps)!=2):
                return Outcome('blocked')
            # Central transport emits this reserved sentinel only for the
            # installed tool's exact successful no-reading literal. It is not
            # a dated measurement or proof of complete historical coverage.
            if isinstance(raw,dict) and '_studioConfirmedEmpty' in raw:
                expected={'_studioConfirmedEmpty':True,'emptyTool':'get_weigh_ins',
                          'requestedStart':str(start),'requestedEnd':str(end)}
                if raw!=expected or raw['_studioConfirmedEmpty'] is not True:
                    return Outcome('deferred')
                with mcp.producer_lease(owner):
                    if scope()!=owner or not mcp.marker_current(marker):
                        return Outcome('blocked')
                    return Outcome('empty',evidence=Observation(changed=False,coverage='confirmed_empty',
                                                               fetched_at=stamps[1],records=0))
            try:
                # Reject conflicting entire range before any archival write.
                rows=scale_rows(raw,start,end,core.LOCAL_TZ,stamps[1])
                with mcp.producer_lease(owner):
                    if scope()!=owner or not mcp.marker_current(marker):
                        return Outcome('blocked')
                    before=_weight_snapshot(core,owner,rows)
                    saved=capture_weight(core,owner,start,end,raw,stamps[0],stamps[1])
                    after=_weight_snapshot(core,owner,rows)
                    if scope()!=owner or not mcp.marker_current(marker):
                        return Outcome('blocked')
            except (ValueError,TypeError,ArithmeticError):
                return Outcome('deferred')
            changed=(before!=after) if before is not None and after is not None else None
            current_changed=bool(changed and before.get(end)!=after.get(end))
            points=[point['measuredAtMs'] for values in rows.values() for point in values if point['measuredAtMs'] is not None]
            stamp=datetime.fromtimestamp(max(points)/1000,timezone.utc).isoformat() if points else None
            return Outcome('received' if saved else 'empty',evidence=Observation(changed=changed,
                coverage='current' if rows else 'confirmed_empty',source_day=str(max(rows)) if rows else None,
                measurement_at=stamp,fetched_at=stamps[1],records=sum(len(v) for v in rows.values()),
                event='weight' if current_changed else None))
    return RefreshJob('weight',600,run,retry=1800)


def weight_history(core, first, last):
    if last<first or (last-first).days>=366:
        return dict(INCOMPLETE, data=[], coveredDays=[])
    def read(directory,scope):
        rows=archive.read_range(directory,core.ARCHIVE_PATH,scope, first=str(first),last=str(last),
                                source='weight',zone=core.LOCAL_TZ)
        history, covered=[],[]
        now=datetime.now(timezone.utc)
        for day,candidates in rows.items():
            selected=archive.choose_producer(candidates,required=('samples',))
            if selected:
                history.extend({'date':day,'weightKg':item['grams']/1000,
                                'measuredAtMs':item['measuredAtMs']} for item in selected['fields']['samples'])
            checked=archive.choose_producer(candidates,required=('rangeChecked',))
            if checked:
                stamp=instant(checked['stamps']['rangeChecked']['requestedAt'])
                local_day=archive._day(day)
                # Full completed-date coverage, or the latest periodic check
                # for today. This is a coverage marker only, not a reading.
                if stamp and stamp<=now and (stamp.astimezone(core.LOCAL_TZ).date()>local_day or
                      local_day==core.iso_today() and now-stamp<=timedelta(minutes=10)):
                    covered.append(day)
        # Historical target snapshots contain the original verified start or
        # completion weight and source calendar date, but not a full scale log.
        # Retain them only as source-labelled fallback on days with no actual
        # local MCP sample, never invent a timestamp or coverage from them.
        try:
            with core.archive_connection() as db:
                legacy=db.execute("""SELECT start_measurement_on,start_weight FROM nutrition_weight_goals
                    WHERE start_measurement_on BETWEEN ? AND ? UNION ALL
                    SELECT completed_on,completed_weight FROM nutrition_weight_goals
                    WHERE completed_on BETWEEN ? AND ?""",(str(first),str(last),str(first),str(last))).fetchall()
        except sqlite3.Error:
            legacy=[]
        actual={item['date'] for item in history}
        known={}
        for day,value in legacy:
            try:
                observed=archive._day(day)
            except (ValueError,TypeError):
                continue
            if day in actual or observed>core.iso_today():
                continue
            try:
                kg=float(value)
            except (ValueError,TypeError,OverflowError):
                continue
            if archive._number(kg,(1,1000)):
                known.setdefault(day,set()).add(kg)
        history.extend({'date':day,'weightKg':next(iter(values)),'measuredAtMs':None,
                        'source':'legacy:weight_goal_measurement'} for day,values in known.items() if len(values)==1)
        history.sort(key=lambda item:(item['date'],item.get('measuredAtMs') or 0))
        complete=len(covered)==(last-first).days+1
        return {'ok':True,'data':history,'coveredDays':covered,'partial':not complete,
                'freshness':'stale','_noSourceRead':True}
    return _local(core,read) or dict(INCOMPLETE,data=[],coveredDays=[])


def latest_weight(core,through):
    # Search a bounded, already local year; no source query to locate an older
    # reading. Historical days are still readable by their selected date.
    first=through-timedelta(days=min(365,through.toordinal()-1))
    result=weight_history(core,first,through)
    return {**result,'data':result['data'][-1] if result.get('data') else None}
