"""Calendar intake and activity windows, separate from elapsed time since long runs."""
from datetime import date, timedelta
from itertools import combinations
from statistics import median

from .health import finite
from .run_comparison import quality
from .run_context_window import WINDOWS, since_long
from .run_pairing import choose_pairs

DAY = timedelta(days=1)
PERIODS = (1, 2, 3, 4, 7)
MIN_GAP_PER_DAY = {'carbs': 30, 'kcal': 200}


def _nonnegative(value):
    number = finite(value)
    return number if number is not None and number >= 0 else None


def _prior(day, food, loads):
    """Newest first. Missing energy, carbohydrates and activity load are independent."""
    end = date.fromisoformat(day)
    result = []
    for offset in range(1, max(PERIODS) + 1):
        key = str(end - offset * DAY)
        diary = food.get(key, {})
        if not diary.get('complete') or not diary.get('entries') or diary.get('estimated'):
            diary = {}
        activity = loads.get(key, {})
        if not activity.get('activityCoverage'):
            activity = {}
        count = _nonnegative(activity.get('activityCount'))
        result.append(dict(day=key, carbs=_nonnegative(diary.get('carbs')),
                           kcal=_nonnegative(diary.get('kcal')), load=_nonnegative(activity.get('load')),
                           rest=None if count is None else int(count == 0)))
    return result


def _total(days, key):
    values = [d[key] for d in days]
    return None if None in values else sum(values)


def _rest(days):
    # Once an activity breaks the streak, coverage of earlier days is irrelevant.
    for i, day in enumerate(days[:3]):
        if day['rest'] is None:
            return None
        if not day['rest']:
            return i
    return 3


def _pairs(samples, key, size):
    """Compare earlier intakes with similar pace and cumulative prior load."""
    minimum = MIN_GAP_PER_DAY[key] * size
    candidates = []
    known = [r for r in samples if r[key] is not None and r['load'] is not None]
    for a, b in combinations(known, 2):
        low, high = (a, b) if a[key] < b[key] else (b, a)
        pace = abs(a['pace'] - b['pace'])
        load = abs(a['load'] - b['load'])
        if pace > 6 or load > 30 or high[key] - low[key] < max(minimum, .15 * high[key]):
            continue
        if not a['dates'].isdisjoint(b['dates']):
            continue
        pair = dict(low=low['day'], high=high['day'], lowIntake=low[key], highIntake=high[key],
                    lowPulse=low['pulse'], highPulse=high['pulse'], delta=high['pulse'] - low['pulse'])
        candidates.append((pace / 6 + load / 30, low['dates'], high['dates'], pair))
    pairs, exact = choose_pairs(candidates)
    pairs.sort(key=lambda p: max(p['low'], p['high']), reverse=True)
    values = [p['delta'] for p in pairs]
    return dict(n=len(pairs), pairs=pairs, limited=not exact,
                delta=median(values) if len(values) >= 3 else None,
                lower=sum(v < 0 for v in values), higher=sum(v > 0 for v in values))


def _window(current, history, size):
    days = current[:size]
    reserved = {d['day'] for d in days}
    samples = []
    for row, prior in history:
        previous = prior[:size]
        dates = {d['day'] for d in previous}
        if dates.isdisjoint(reserved):
            samples.append(dict(day=row['day'], pulse=row['pulse'], pace=row['pace'], dates=dates,
                                load=_total(previous, 'load'), carbs=_total(previous, 'carbs'),
                                kcal=_total(previous, 'kcal')))
    return dict(days=size, start=days[-1]['day'], end=days[0]['day'],
                diaryDays=sum(d['carbs'] is not None and d['kcal'] is not None for d in days),
                loadDays=sum(d['load'] is not None for d in days), restDays=_total(days, 'rest'),
                carbs=_total(days, 'carbs'), kcal=_total(days, 'kcal'), load=_total(days, 'load'),
                carbsPairs=_pairs(samples, 'carbs', size), kcalPairs=_pairs(samples, 'kcal', size))


def _groups(buckets, key):
    centers = {k: median(v) if len(v) >= 3 else None for k, v in buckets.items()}
    reference = centers[0]
    return [{key: k, 'n': len(buckets[k]), 'pulse': center,
             'delta': center - reference if None not in (center, reference) else None}
            for k, center in centers.items()]


def lag(run, rows, food, loads, runs, coverage):
    """Rows are the earlier same-task observations selected by run_diagnostics.report."""
    current = _prior(run['date'], food, loads)
    by_id = {str(r['id']): r for r in runs}
    rest = {n: [] for n in range(4)}
    after_long = {h: [] for h in (*WINDOWS, 0)}
    interval = run['plan']['intent'] == 'intervals'
    pace = finite(run.get('workPace' if interval else 'paceSecondsPerKm'))
    seen = set()
    history = []
    similar = 0
    for row in rows:
        day = row['day']
        if (day >= run['date'] or day in seen or str(row.get('activityId')) == str(run['id'])
                or quality(row) != 'ok'):
            continue
        seen.add(day)
        previous = _prior(day, food, loads)
        history.append((row, previous))
        if pace is None or abs(row['pace'] - pace) > 6:
            continue
        similar += 1
        streak = _rest(previous)
        if streak is not None:
            rest[streak].append(row['pulse'])
        old = by_id.get(str(row.get('activityId')))
        if old and old['date'] == day:
            long = since_long(old, runs, coverage)
            if long is not None:
                after_long[long['bucket']].append(row['pulse'])
    latest = since_long(run, runs, coverage) or {}
    return dict(windows=[_window(current, history, size) for size in PERIODS],
                similar=similar, restDays=_rest(current), rest=_groups(rest, 'days'),
                longHours=latest.get('hours'), longBucket=latest.get('bucket'),
                afterLong=_groups(after_long, 'hours'))
