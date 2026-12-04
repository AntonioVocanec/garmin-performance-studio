"""Read the existing dashboard source; no independent Garmin credentials."""
from datetime import date, timedelta
from calendar import monthrange
from . import models, weight_goals
from .repository import DomainError


def energy_context(payload, today):
    day=payload.get('date')
    summary=payload.get('normalized',{}).get('dailySummary',{})
    source=payload.get('sources',{}).get('dailySummaries',{})
    unavailable=source.get('ok') is False
    active=None if unavailable else summary.get('activeCalories')
    resting=None if unavailable else summary.get('restingCalories')
    total=None if unavailable else summary.get('totalCalories')
    previous=summary.get('previousDayRestingCalories')
    estimate=active+previous if day==str(today) and active is not None and previous is not None and not unavailable else None
    return {'date':day,'activeCalories':active,'restingCalories':resting,'totalCalories':total,'localEstimate':estimate,'status':'unavailable' if unavailable else 'partial' if source.get('partial') else 'available','fetchedAt':source.get('fetchedAt'),'source':'Garmin dailySummaries','provisional':day==str(today),'history':[] if unavailable else payload.get('normalized',{}).get('energyHistory',[]),'nextRun':payload.get('normalized',{}).get('runnaSchedule',{}).get('nextRun')}


def attach_energy_routes(router,core,service,run):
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

    @router.get('/trends/weight')
    def trend_weight(start: date, end: date, force: bool = False):
        def work():
            through = trend_bounds(start, end)
            if through < start:
                return {'status': 'available', 'history': []}
            result = core.garmin_weight_history(start, through, force)
            return {'status': 'available' if result.get('ok') else 'unavailable',
                    'history': result.get('data', []) if result.get('ok') else []}
        return run(work)

    @router.get('/trends/expenditure')
    def trend_expenditure(start: date, end: date, force: bool = False):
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
                        history[day] = core.as_number(calories.get('burnedTotal'))
            status = 'available' if not failures else 'unavailable' if failures == chunks else 'partial'
            return {'status': status, 'history': [{'date': day, 'totalCalories': value, 'provisional': day == today}
                                                  for day, value in sorted(history.items())]}
        return run(work)

    @router.get('/energy')
    def energy(date:date,force:bool=False):
        def work():
            try:
                return energy_context(core.build_dashboard(date,force_refresh=force),core.iso_today())
            except core.GarminError:
                return {'date':str(date),'status':'unavailable','totalCalories':None,'activeCalories':None,'restingCalories':None,'localEstimate':None,'source':'Garmin dailySummaries','fetchedAt':None,'provisional':date==core.iso_today()}
        return run(work)
