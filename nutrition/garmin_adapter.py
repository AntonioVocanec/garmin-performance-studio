"""Read confirmed local Garmin observations; no passive provider request."""
from typing import Annotated
from fastapi import Query
from datetime import date, timedelta
from calendar import monthrange
from math import isfinite
from . import models, weight_goals, local_garmin
from .repository import DomainError


def _daily_energy_parts(summary):
    rest = summary.get('previousDayRestingCalories')
    active = summary.get('activeCalories')
    if rest is not None and (not isfinite(rest) or rest <= 0):
        rest = None
    if active is not None and (not isfinite(active) or active < 0):
        active = None
    return rest, active, rest + active if rest is not None and active is not None else None


def energy_context(payload, today):
    day=payload.get('date')
    normalized=payload.get('normalized',{})
    sources=payload.get('sources',{})
    summary=normalized.get('dailySummary',{})
    source=sources.get('dailySummaries',{})
    activity_source = sources.get('activities', {})
    workouts = []
    seen = set()
    for activity in normalized.get('activitiesOnDate', normalized.get('activities', [])):
        if str(activity.get('date', ''))[:10] != day:
            continue
        activity_id = activity.get('id')
        if activity_id is not None:
            if str(activity_id) in seen:
                continue
            seen.add(str(activity_id))
        workout = {key: activity.get(key) for key in ('name', 'type', 'activeCalories', 'calories')}
        if 'isSauna' in activity:
            workout['isSauna'] = activity['isSauna']
        workouts.append(workout)
    if activity_source.get('ok') and not activity_source.get('partial'):
        workout_status = 'available'
    elif activity_source.get('partial') or workouts:
        workout_status = 'partial'
    else:
        workout_status = 'unavailable'
    unavailable=source.get('ok') is False or payload.get('ok') is False
    active=None if unavailable else summary.get('activeCalories')
    resting=None if unavailable else summary.get('restingCalories')
    total=None if unavailable else summary.get('totalCalories')
    estimate=_daily_energy_parts(summary)[2] if day==str(today) and not unavailable else None
    # A previous day's retained summary does not establish a current energy
    # reading. Keep genuine chart history and distinguish exact zero from None.
    selected_missing = active is None and resting is None and total is None
    reason = None
    if source.get('status') == 504 or activity_source.get('status') == 504:
        reason = 'timeout'
    elif unavailable or selected_missing or workout_status == 'unavailable':
        reason = 'unavailable'
    return {'date':day,'availabilityReason':reason,'activeCalories':active,'restingCalories':resting,'totalCalories':total,'localEstimate':estimate,'status':'unavailable' if unavailable or selected_missing else 'partial' if source.get('partial') else 'available','fetchedAt':source.get('fetchedAt'),'source':'Garmin dailySummaries','provisional':day==str(today) or bool(source.get('awaitingConfirmation')),
            'awaitingConfirmation':bool(source.get('awaitingConfirmation')),'history':[] if unavailable else normalized.get('energyHistory',[]),'nextRun':normalized.get('runnaSchedule',{}).get('nextRun'),
            'workouts':workouts,'workoutStatus':workout_status}


def garmin_calorie_goal(core, day, force=False):
    return garmin_calorie_goals(core, [day], force)[day]


def garmin_calorie_goals(core, days, force=False):
    today = core.iso_today()
    remaining = sorted(set(days))
    results = {}
    while remaining:
        first = remaining[0]
        cutoff = first.toordinal() + 48
        batch = [day for day in remaining if day.toordinal() <= cutoff]
        remaining = remaining[len(batch):]
        start = date.fromordinal(max(1, min(first, today).toordinal() - 1))
        source = local_garmin.daily_summaries(core, start, min(batch[-1], today))
        results.update((day, _daily_goal(core, day, source, today)) for day in batch)
    return results


def _daily_goal(core, day, source, today):
    result = {
        'date': str(day), 'status': 'unavailable', 'restingCalories': None, 'activeCalories': None,
        'targetCalories': None, 'daysUsed': 0, 'fetchedAt': None, 'provisional': day >= today,
    }
    if not source.get('ok'):
        return result

    summary = core.normalize_daily_summary(source.get('data'), day) if day <= today else {}
    # Archived intraday data is a real observation but is not a completed
    # calorie day. Do not freeze yesterday from its last pre-midnight sample.
    if day.toordinal()==1 or not local_garmin.finalized(source, day-timedelta(days=1), 'restingCalories', core.LOCAL_TZ):
        summary['previousDayRestingCalories'] = None
    # Preserve the last genuine intraday target across midnight, but never
    # turn it into a completed target until the source confirms active energy
    # after midnight. A missing prior-day base remains genuinely unknown.
    resting, active, target = _daily_energy_parts(summary)
    awaiting_close = day < today and target is not None and (
        not local_garmin.finalized(source, day, 'activeCalories', core.LOCAL_TZ)
        or (str(day) in source.get('_pendingEnergy', ()) and summary.get('restingCalories') is not None))
    return {**result, 'restingCalories':resting, 'activeCalories':active, 'targetCalories':target,
            'provisional':result['provisional'] or awaiting_close,
            'daysUsed':int(resting is not None), 'fetchedAt':source.get('_dailyFetchedAt',{}).get(str(day),source.get('_fetchedAt')),
            'status':'missingBase' if resting is None else 'missingActivity' if active is None else 'available'}


def attach_energy_routes(router,core,service,run):
    @router.get('/profile/calorie-goal')
    def calorie_goal(date:date, force:bool=False):
        return run(lambda: garmin_calorie_goal(core, date, force))

    def year_start(day):
        length = monthrange(day.year-1, day.month)[1]
        return day.replace(year=day.year-1, day=min(day.day, length)) + timedelta(days=1)

    def weight_history(start, end):
        result = local_garmin.weight_history(core, start, end)
        if not result.get('ok'):
            raise DomainError('Garminova vaganja trenutačno nisu dostupna.', 503)
        return result

    @router.get('/trends/weight-goals')
    def list_weight_goals():
        def work():
            with service.connection() as db:
                return weight_goals.history(db)
        return run(work)

    @router.post('/trends/weight-goals')
    def start_weight_goal(body: models.WeightGoal):
        def work():
            today = core.iso_today()
            history = weight_history(year_start(today), today)['data']
            if not history:
                raise DomainError('Za početak cilja potrebno je spremljeno Garminovo vaganje.', 422)
            with service.connection() as db:
                db.execute('BEGIN IMMEDIATE')
                return weight_goals.start(db, today, body.targetKg, history[-1])
        return run(work)

    @router.post('/trends/weight-goals/sync')
    def sync_weight_goals():
        def work():
            today = core.iso_today()
            with service.connection() as db:
                goal = weight_goals.active(db)
                if goal is None:
                    return weight_goals.history(db)
            start = date.fromisoformat(goal['started_on'])
            covered_before, match = True, None
            while start <= today:
                through = start + timedelta(days=min(365, (today-start).days))
                result = weight_history(start, through)
                candidate = weight_goals.completion(goal, result['data'])
                last_needed = date.fromisoformat(candidate[0]) if candidate else through
                coverage = set(result.get('coveredDays', []))
                covered_before = covered_before and all(str(start+timedelta(days=i)) in coverage
                    for i in range((last_needed-start).days+1))
                if candidate:
                    if not covered_before:
                        # A gap could hide an earlier crossing; keep the goal
                        # open until the normal scheduler establishes coverage.
                        raise DomainError('Povijest vaganja za provjeru cilja nije potpuna.', 503)
                    match = candidate
                    break
                start = through + timedelta(days=1)
            with service.connection() as db:
                if match:
                    db.execute('BEGIN IMMEDIATE')
                    weight_goals.complete(db, goal['id'], match)
                return weight_goals.history(db)
        return run(work)

    @router.post('/trends/weight-goals/{goal_id}/cancel')
    def cancel_weight_goal(goal_id: str):
        def work():
            with service.connection() as db:
                db.execute('BEGIN IMMEDIATE')
                return weight_goals.cancel(db, goal_id, core.iso_today())
        return run(work)

    def trend_bounds(start, end):
        if end < start or (end - start).days >= 366:
            raise DomainError('Odaberi raspon do 366 dana.', 422)
        return min(end, core.iso_today())

    def stale(source):
        return source.get('freshness') == 'stale' or bool(source.get('partial'))

    @router.get('/trends/weight')
    def trend_weight(start: date, end: date, force: bool = False):
        def work():
            through = trend_bounds(start, end)
            result = local_garmin.weight_history(core, start, through) if through >= start else {'ok': True, 'data': []}
            history = result.get('data', []) if result.get('ok') else []
            from studio_analytics.user_profile import load as load_user_profile, manual_rows, merge_weight
            profile=load_user_profile(core)
            if manual_rows(core,start,through,profile):
                history=merge_weight(core,start,through,result,profile)
            if history:
                return {'status': 'partial' if result.get('partial') or not result.get('ok') else 'available', 'history': history, **({'stale': True} if stale(result) else {})}
            fallback = local_garmin.latest_weight(core, through)
            latest = fallback.get('data') if fallback.get('ok') else None
            year_first=through-timedelta(days=min(365,through.toordinal()-1))
            if manual_rows(core,year_first,through,profile):
                merged=merge_weight(core,year_first,through,{'ok':bool(latest),'data':[latest] if latest else []},profile)
                latest=merged[-1] if merged else latest
            if result.get('ok') and not result.get('partial') and fallback.get('ok') and not fallback.get('partial'):
                status = 'available'
            elif result.get('coveredDays') or latest:
                status = 'partial'
            else:
                status = 'unavailable'
            return {'status': status, 'history': [], 'latest': latest, 'historyAvailable': bool(result.get('ok') and not result.get('partial')),
                    **({'stale': True} if stale(result) or stale(fallback) else {})}
        return run(work)

    @router.get('/trends/expenditure')
    def trend_expenditure(start: date, end: date, force: bool = False, sumComponents: bool = False):
        def work():
            through = trend_bounds(start, end)
            today = str(core.iso_today())
            history = {}
            failures = 0
            partial = False
            chunks = 0
            for offset in range(0, (through - start).days + 1, 56):
                chunk_start = start + timedelta(days=offset)
                chunk_end = chunk_start + timedelta(days=min(55, (through - chunk_start).days))
                chunks += 1
                result = local_garmin.daily_summaries(core, chunk_start, chunk_end)
                if not result.get('ok'):
                    failures += 1
                    continue
                partial = partial or bool(result.get('partial'))
                for row in core.records(result.get('data', {})):
                    if not isinstance(row, dict):
                        continue
                    day = str(row.get('calendarDate', ''))[:10]
                    calories = row.get('calories')
                    if str(chunk_start) <= day <= str(chunk_end) and isinstance(calories, dict):
                        active = core.as_number(calories.get('burnedActive'))
                        resting = core.as_number(calories.get('burnedResting'))
                        total = core.as_number(calories.get('burnedTotal'))
                        components = active is not None and resting is not None and min(active, resting) >= 0
                        if sumComponents and components:
                            total = active + resting
                        if day in history:
                            # Never choose between duplicate daily summaries by arrival order.
                            history[day] = {'totalCalories': None, 'stale': True}
                            continue
                        history[day] = {'totalCalories': total,
                                        'provisional': day == today or local_garmin.provisional_expenditure(result, day, core.LOCAL_TZ),
                                        **({'stale': True} if stale(result) else {})}
                        field_sources = result.get('_fieldSources',{}).get(day,{})
                        origin = (field_sources.get('activeCalories') if sumComponents and components
                                  else field_sources.get('totalCalories'))
                        if origin:
                            history[day]['source'] = origin
                        if sumComponents and components:
                            history[day].update(activeCalories=active, restingCalories=resting)
            status = ('unavailable' if failures == chunks or not history else 'partial'
                      if partial or failures or len(history)<(through-start).days+1 else 'available')
            return {'status': status, 'history': [{'date': day, **value}
                                                  for day, value in sorted(history.items())]}
        return run(work)

    @router.get('/energy')
    def energy(date:date,force:bool=False,daily:bool=False,continuation:Annotated[str|None, Query(pattern=r"^[0-9a-f]{32}$")]=None):
        def work():
            # Both daily and expanded views use the exact same local evidence.
            # A GET (including force or a leftover continuation) cannot resume
            # an external request. The explicit shared POST owns source refresh.
            first = date.fromordinal(max(1, date.toordinal() - (1 if daily else 55)))
            summary = local_garmin.daily_summaries(core, first, min(date, core.iso_today()))
            activity = local_garmin.activities(core, date)
            normalized = core.normalize_daily_summary(summary.get('data'), date)
            if date.toordinal()==1 or not local_garmin.finalized(summary, date-timedelta(days=1), 'restingCalories', core.LOCAL_TZ):
                normalized['previousDayRestingCalories'] = None
            history = []
            if not daily:
                for row in summary.get('data', []):
                    calories = row.get('calories', {})
                    history.append({'date': row['calendarDate'], 'totalCalories': calories.get('burnedTotal'),
                                    'provisional': local_garmin.provisional_expenditure(summary, row['calendarDate'], core.LOCAL_TZ),
                                    'activeCalories': calories.get('burnedActive'),
                                    **({'restingCalories': calories['burnedResting']} if 'burnedResting' in calories else {}),
                                    'fieldSources': summary.get('_fieldSources',{}).get(row['calendarDate'],{})})
            return energy_context({
                'date': str(date),
                'sources': {'activities': activity, 'dailySummaries': {**summary,
                    'fetchedAt':summary.get('_dailyFetchedAt',{}).get(str(date)),
                    'awaitingConfirmation':date<core.iso_today() and local_garmin.provisional_expenditure(summary, str(date), core.LOCAL_TZ)}},
                'normalized': {'dailySummary': normalized, 'activitiesOnDate': activity.get('data', []),
                               'energyHistory': history, 'runnaSchedule': {'nextRun': None if daily else local_garmin.next_run(core)}},
            }, core.iso_today()) | {'continuation':None,'continuationDeferred':False,
                                     'fieldSources':summary.get('_fieldSources',{}).get(str(date),{})}
        return run(work)
