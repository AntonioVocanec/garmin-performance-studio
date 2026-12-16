"""Read the existing dashboard source; no independent Garmin credentials."""
from functools import partial
from typing import Annotated
from fastapi import HTTPException, Query
import json
from garmin_reads import dashboard_reads
from datetime import date, timedelta
from calendar import monthrange
from math import isfinite
from statistics import median
from . import models, weight_goals
from .repository import DomainError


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
    previous=summary.get('previousDayRestingCalories')
    estimate=active+previous if day==str(today) and active is not None and previous is not None and not unavailable else None
    reason = None
    if source.get('status') == 504 or activity_source.get('status') == 504:
        reason = 'timeout'
    elif unavailable or workout_status == 'unavailable':
        reason = 'unavailable'
    return {'date':day,'availabilityReason':reason,'activeCalories':active,'restingCalories':resting,'totalCalories':total,'localEstimate':estimate,'status':'unavailable' if unavailable else 'partial' if source.get('partial') else 'available','fetchedAt':source.get('fetchedAt'),'source':'Garmin dailySummaries','provisional':day==str(today),'history':[] if unavailable else normalized.get('energyHistory',[]),'nextRun':normalized.get('runnaSchedule',{}).get('nextRun'),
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
        start = date.fromordinal(max(1, min(first, today).toordinal() - 7))
        source = core.safe_call('usersummary-service/v2/dailysummaries',
                                {'startDate': str(start), 'endDate': str(min(batch[-1], today))}, force)
        daily = core.records(source.get('data', {})) if source.get('ok') else []
        results.update((day, _daily_goal(core, day, source, daily)) for day in batch)
    return results


def _daily_goal(core, day, source, daily):
    today = core.iso_today()
    # Resting calories on a day in progress may be incomplete.
    base_through = date.fromordinal(max(1, min(day, today).toordinal() - 1))
    start = date.fromordinal(max(1, base_through.toordinal() - 6))
    result = {
        'date': str(day), 'status': 'unavailable', 'restingCalories': None, 'activeCalories': None,
        'targetCalories': None, 'daysUsed': 0, 'fetchedAt': None, 'provisional': day >= today,
    }
    if not source.get('ok'):
        return result

    base_days = {}
    active = None
    for row in daily:
        if not isinstance(row, dict) or not isinstance(row.get('calories'), dict):
            continue
        key = str(row.get('calendarDate') or '')[:10]
        calories = row['calories']
        if str(start) <= key <= str(base_through) and key < str(day):
            resting = core.as_number(calories.get('burnedResting'))
            if resting is not None and isfinite(resting) and resting > 0:
                base_days[key] = resting
        if key == str(day) and day <= today:
            value = core.as_number(calories.get('burnedActive'))
            if value is not None and isfinite(value) and value >= 0:
                active = value
    resting = median(base_days.values()) if base_days else None
    target = resting + active if resting is not None and active is not None else None
    return {**result, 'restingCalories':resting, 'activeCalories':active, 'targetCalories':target,
            'daysUsed':len(base_days), 'fetchedAt':source.get('_fetchedAt'),
            'status':'missingBase' if resting is None else 'missingActivity' if active is None else 'available'}


def attach_energy_routes(router,core,service,run):
    @router.get('/profile/calorie-goal')
    def calorie_goal(date:date, force:bool=False):
        return run(lambda: garmin_calorie_goal(core, date, force))

    def year_start(day):
        length = monthrange(day.year-1, day.month)[1]
        return day.replace(year=day.year-1, day=min(day.day, length)) + timedelta(days=1)

    def weight_history(start, end):
        result = core.garmin_weight_history(start, end)
        if not result.get('ok'):
            raise DomainError('Garminova vaganja trenutačno nisu dostupna.', 503)
        return result['data']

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
            history = weight_history(year_start(today), today)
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
            annual_start = year_start(today)
            while start < annual_start:
                through = start + timedelta(days=min(365, (annual_start-start).days-1))
                if match := weight_goals.completion(goal, weight_history(start, through)):
                    break
                start = through + timedelta(days=1)
            else:
                match = weight_goals.completion(goal, weight_history(annual_start, today))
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
            result = core.garmin_weight_history(start, through, force) if through >= start else {'ok': True}
            history = result.get('data', []) if result.get('ok') else []
            if history:
                return {'status': 'available', 'history': history, **({'stale': True} if stale(result) else {})}
            fallback = core.garmin_latest_weight(through, force)
            latest = fallback.get('data') if fallback.get('ok') else None
            if result.get('ok') and fallback.get('ok'):
                status = 'available'
            elif result.get('ok') or latest:
                status = 'partial'
            else:
                status = 'unavailable'
            return {'status': status, 'history': [], 'latest': latest, 'historyAvailable': bool(result.get('ok')),
                    **({'stale': True} if stale(result) or stale(fallback) else {})}
        return run(work)

    @router.get('/trends/expenditure')
    def trend_expenditure(start: date, end: date, force: bool = False, sumComponents: bool = False):
        def work():
            through = trend_bounds(start, end)
            today = str(core.iso_today())
            history = {}
            failures = 0
            chunks = 0
            for offset in range(0, (through - start).days + 1, 56):
                chunk_start = start + timedelta(days=offset)
                chunk_end = chunk_start + timedelta(days=min(55, (through - chunk_start).days))
                chunks += 1
                result = core.safe_call('usersummary-service/v2/dailysummaries',
                                        {'startDate': str(chunk_start), 'endDate': str(chunk_end)}, force)
                if not result.get('ok'):
                    failures += 1
                    continue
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
                        history[day] = {'totalCalories': total, **({'stale': True} if stale(result) else {})}
                        if sumComponents and components:
                            history[day].update(activeCalories=active, restingCalories=resting)
            status = 'available' if not failures else 'unavailable' if failures == chunks else 'partial'
            return {'status': status, 'history': [{'date': day, **value, 'provisional': day == today}
                                                  for day, value in sorted(history.items())]}
        return run(work)

    @router.get('/energy')
    def energy(date:date,force:bool=False,daily:bool=False,continuation:Annotated[str|None, Query(pattern=r"^[0-9a-f]{32}$")]=None):
        def work():
            try:
                if daily:
                    params = {'startDate': str(date - timedelta(days=1)), 'endDate': str(date)}
                    source = 'usersummary-service/v2/dailysummaries'
                    if continuation:
                        batch = dashboard_reads.resume(('energy', date), continuation)
                        if batch is None:
                            raise HTTPException(410, "Isteklo je čekanje na prethodno osvježavanje.")
                        jobs = dashboard_reads.deferred_jobs(batch['jobs'], batch['reads'])
                    else:
                        reads = {
                            'activities': (('day-activities', date),partial(core.fetch_activity_history, date, force, since=date)),
                            'summary': ((source, json.dumps(params, sort_keys=True)),partial(core.safe_call, source, params, force)),
                        }
                        jobs = {name: dashboard_reads.submit(*arguments) for name, arguments in reads.items()}
                        batch = {'jobs': jobs, 'reads': reads, 'force': force}
                    values = dashboard_reads.collect(jobs, 18 if continuation else 0.9)
                    pending = any(result.get('_pending') for result in values.values())
                    token = (continuation or dashboard_reads.retain(('energy', date), batch, jobs=batch['jobs'])) if pending else None
                    if continuation and not pending:
                        dashboard_reads.finish(('energy', date), continuation)
                    activity, summary = values['activities'], values['summary']
                    if not activity.get('ok') and (activity.get('_pending') or activity.get('status') == 504):
                        activity = core.cached_activity_history(date, activity, since=date)
                    if not summary.get('ok') and (summary.get('_pending') or summary.get('status') == 504):
                        summary = core._cached_snapshot(core.source_cache_key(source, params), summary)
                    return energy_context({
                        'date': str(date),
                        'sources': {'activities': activity, 'dailySummaries': {**summary, 'fetchedAt': summary.get('_fetchedAt')}},
                        'normalized': {'dailySummary': core.normalize_daily_summary(summary.get('data'), date),
                                       'activitiesOnDate': core.normalize_activities(activity.get('data'), date)},
                    }, core.iso_today()) | {'continuation':token,'continuationDeferred':pending and token is None}
                payload = core.build_dashboard(date, continuation=continuation) if continuation else core.build_dashboard(date,force_refresh=force)
                return energy_context(payload,core.iso_today()) | {'continuation':payload.get('continuation'),'continuationDeferred':bool(payload.get('continuationDeferred'))}
            except core.GarminError as error:
                if continuation:
                    raise HTTPException(error.status or 400, str(error)) from error
                return {'date':str(date),'status':'unavailable','totalCalories':None,'activeCalories':None,'restingCalories':None,'localEstimate':None,'source':'Garmin dailySummaries','fetchedAt':None,'provisional':date==core.iso_today(),'workouts':[],'workoutStatus':'unavailable'}
        return run(work)
