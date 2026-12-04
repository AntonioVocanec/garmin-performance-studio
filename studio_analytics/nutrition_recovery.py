"""Join food logs to activity performance and next-morning observations."""
from datetime import date, timedelta
from statistics import mean, median

from nutrition.service import NutritionService

from .health import finite
from .running import suggestions
from .training import daily_loads, quantile, read_activities

WEEK = timedelta(days=7)
ONE_DAY = timedelta(days=1)
BASELINE = timedelta(days=28)
METRICS = ('restingHeartRate', 'hrv', 'sleepSeconds')


def positive(value):
    value = finite(value)
    return value if value is not None and value > 0 else None


def comparable_runs(reference, candidates, *, match_pace=False):
    """Match pace for pulse comparisons, or pulse for pace comparisons."""
    pace = positive(reference['paceSecondsPerKm'])
    pulse = positive(reference['avgHeartRate'])
    gain = finite(reference['elevationGain'])
    if not reference['isRun'] or pace is None or pulse is None or gain is None:
        return []
    matches = []
    for candidate in suggestions(reference, candidates):
        candidate_pace = positive(candidate['paceSecondsPerKm'])
        candidate_pulse = positive(candidate['avgHeartRate'])
        candidate_gain = finite(candidate['elevationGain'])
        if candidate_pace is None or candidate_pulse is None or candidate_gain is None:
            continue
        if abs(candidate_gain - gain) > 20:
            continue
        if match_pace and abs(candidate_pace - pace) <= 10:
            matches.append(candidate)
        elif not match_pace and abs(candidate_pulse - pulse) <= 5:
            matches.append(candidate)
    return matches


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
            day['date']: day for day in service.trend_days(db, min(start - ONE_DAY, end - WEEK - ONE_DAY), end)
        }
        micros = service.diary(db, end - ONE_DAY)['micronutrients']
        rpe = dict(db.execute(
            'SELECT activity_id, rpe FROM activity_rpe WHERE activity_date BETWEEN ? AND ?',
            (str(start), str(end)),
        ))
        health = {
            (day, metric): positive(value) for day, metric, value in db.execute(
                """SELECT observation_date, metric, value FROM health_observations
                   WHERE observation_date BETWEEN ? AND ? AND metric IN (?, ?, ?)""",
                (str(history_start), str(min(end + ONE_DAY, today)), *METRICS),
            )
        }

    def measurement(day, metric):
        value = health.get((str(day), metric))
        if value is None:
            return None
        values = [
            reading for offset in range(1, BASELINE.days + 1)
            if (reading := health.get((str(day - timedelta(days=offset)), metric))) is not None
        ]
        baseline = median(values) if len(values) >= 7 else None
        typical = [quantile(values, 0.25), quantile(values, 0.75)] if metric == 'hrv' and baseline is not None else None
        return {'value': value, 'baseline': baseline, 'baselineDays': len(values), 'typical': typical,
                'delta': value - baseline if baseline is not None else None}

    result = []
    for key, load in loads.items():
        day = date.fromisoformat(key)
        previous = [
            activity for offset in range(1, WEEK.days + 1)
            for activity in activities.get(str(day - timedelta(days=offset)), [])
        ]
        workouts = []
        for activity in activities.get(key, []):
            matches = comparable_runs(activity, previous)
            pace = positive(activity['paceSecondsPerKm'])
            reference = median(item['paceSecondsPerKm'] for item in matches) if matches else None
            pulse = positive(activity['avgHeartRate'])
            pulse_matches = comparable_runs(activity, previous, match_pace=True) if day == end else []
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
    return {'ok': True, 'rows': result, 'micronutrientsBefore': micros}
