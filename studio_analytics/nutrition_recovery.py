"""Join food logs to activity performance and next-morning observations."""
from datetime import date, timedelta
from statistics import mean, median

from nutrition.service import NutritionService

from .baseline import reference as personal_reference
from .health import finite
from .running import matched_groups
from .training import daily_loads, quantile, read_activities

WEEK = timedelta(days=7)
ONE_DAY = timedelta(days=1)
BASELINE = timedelta(days=28)
METRICS = ('restingHeartRate', 'hrv', 'sleepSeconds')


def positive(value):
    value = finite(value)
    return value if value is not None and value > 0 else None


def nutrition_recovery(core, start, end):
    today = core.iso_today()
    service = NutritionService(core.archive_connection, core.iso_today)
    history_start = start - BASELINE
    with core.archive_connection() as db:
        activities = {}
        for activity in read_activities(db, start - WEEK, end):
            if not activity['isSauna']:
                activities.setdefault(activity['date'], []).append(activity)
        loads = daily_loads(db, start, end)
        diaries = {
            day['date']: day for day in service.trend_days(db, min(start - ONE_DAY, end - WEEK - ONE_DAY), end, garmin={}, recorded_only=True)
        }
        micros = service.diary(db, end - ONE_DAY, garmin={}, include_plans=False)['micronutrients']
        rpe = dict(db.execute(
            'SELECT activity_id, rpe FROM activity_rpe WHERE activity_date BETWEEN ? AND ?',
            (str(start), str(end)),
        ))
        health = {
            (day, metric): finite(value) for day, metric, value in db.execute(
                """SELECT observation_date, metric, value FROM health_observations
                   WHERE observation_date BETWEEN ? AND ? AND metric IN (?, ?, ?)""",
                (str(history_start), str(min(end + ONE_DAY, today)), *METRICS),
            )
        }

    def measurement(day, metric):
        value = health.get((str(day), metric))
        if value is None:
            return None
        dates = (str(day-timedelta(days=offset)) for offset in range(1, BASELINE.days+1))
        readings = ((key, health.get((key, metric))) for key in dates)
        ref = personal_reference(metric, day, value, readings)
        return {**ref, 'value': ref['current'], 'baseline': ref['median28d'], 'baselineDays': ref['sampleDays']}

    result = []
    for key, load in loads.items():
        day = date.fromisoformat(key)
        previous = [
            activity for offset in range(1, WEEK.days + 1)
            for activity in activities.get(str(day - timedelta(days=offset)), [])
        ]
        workouts = []
        for activity in activities.get(key, []):
            matches, pulse_matches = matched_groups(activity, previous)
            pace = positive(activity['paceSecondsPerKm'])
            reference = median(item['paceSecondsPerKm'] for item in matches) if matches else None
            pulse = positive(activity['avgHeartRate'])
            if day != end:
                pulse_matches = []
            pulse_reference = mean(item['avgHeartRate'] for item in pulse_matches) if pulse_matches else None
            workouts.append({
                'id': str(activity['id']), 'name': activity['name'], 'type': activity['type'],
                'isRun': activity['isRun'], 'pace': pace, 'pulse': pulse, 'load': finite(activity['trainingLoad']),
                'distance': positive(activity['distanceMeters']), 'elevation': finite(activity['elevationGain']),
                'rpe': rpe.get(activity['id']), 'referencePace': reference, 'referenceCount': len(matches),
                'paceDelta': pace - reference if reference is not None else None,
                'pulseReference': pulse_reference,
                'pulseDelta': pulse - pulse_reference if pulse_reference is not None else None,
                'pulseMatches': [
                    {'id': str(item['id']), 'date': item['date'],
                     'pace': item['paceSecondsPerKm'], 'pulse': item['avgHeartRate'],
                     'before': diaries[str(date.fromisoformat(item['date']) - ONE_DAY)]}
                    for item in sorted(pulse_matches, key=lambda match: match['date'], reverse=True)
                ],
            })
        result.append({
            'date': key, 'before': diaries[str(day - ONE_DAY)], 'diary': diaries[key],
            'nextDate': str(day + ONE_DAY), 'nextPending': day >= today,
            'sleepBefore': health.get((key, 'sleepSeconds')), **load, 'workouts': workouts,
            'next': {metric: measurement(day + ONE_DAY, metric) for metric in METRICS},
        })
    return {'ok': True, 'intakeMethod':'recorded-intake-v1', 'rows': result, 'micronutrientsBefore': micros}
