"""Calendar intake and activity windows, separate from elapsed time since long runs."""
from datetime import date, timedelta
from itertools import combinations
from math import isclose
from statistics import median
from zoneinfo import ZoneInfo

from .health import finite
from .run_comparison import quality
from .run_context_window import WINDOWS, since_long
from .run_pairing import choose_pairs
from .training import quantile
from .training_nutrition import activity_start

DAY = timedelta(days=1)
PERIODS = (1, 2, 3, 4, 7)
MIN_GAP_PER_DAY = {'carbs': 30, 'kcal': 200}


def _above(value, limit):
    # Decimal inputs can differ by a few binary ulps at an inclusive boundary.
    return value > limit and not isclose(value, limit, rel_tol=0, abs_tol=1e-9)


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
        if (_above(pace, 6) or _above(load, 30)
                or _above(max(minimum, .15 * high[key]), high[key] - low[key])):
            continue
        # For a single D-k match, hold each intervening intake close. Never
        # substitute a zero for missing control days or reuse them in other pairs.
        controls = zip(a.get('controls', ()), b.get('controls', ()), strict=True)
        if any(x[key] is None or y[key] is None or _above(abs(x[key] - y[key]), MIN_GAP_PER_DAY[key])
               for x, y in controls):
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


def _individual(current, history, first):
    # Reuse D-1 exactly. D-2 through D-4 measure a single diary, not a sum.
    result = [dict(offset=1, **current[0], carbsPairs=first['carbsPairs'], kcalPairs=first['kcalPairs'])]
    for offset in range(2, 5):
        reserved = {d['day'] for d in current[:offset]}
        samples = []
        for row, prior in history:
            days = prior[:offset]
            dates = {d['day'] for d in days}
            if dates.isdisjoint(reserved):
                samples.append(dict(day=row['day'], pulse=row['pulse'], pace=row['pace'], dates=dates,
                                    load=_total(days, 'load'), carbs=days[-1]['carbs'],
                                    kcal=days[-1]['kcal'], controls=days[:-1]))
        result.append(dict(offset=offset, **current[offset-1], carbsPairs=_pairs(samples, 'carbs', 1),
                           kcalPairs=_pairs(samples, 'kcal', 1)))
    return result


def _observed(values):
    if True in values:
        return True
    return None if None in values else False


def _followed_by_rest(flag, rest):
    if flag is False or rest == 0:
        return False
    return None if flag is None or rest is None else True


def _intent_on(day, intent, runs, coverage):
    intents = [r['plan']['intent'] for r in runs if r['date'] == day]
    if intent in intents:
        return True
    if not coverage.get(day) or any(t in (None, 'undecided') for t in intents):
        return None
    return False


def _sequences(run, current, food, runs, coverage):
    end = date.fromisoformat(run['date'])
    baseline = []
    for i in range(5, 33):
        diary = food.get(str(end - i * DAY), {})
        if diary.get('complete') and diary.get('entries') and not diary.get('estimated'):
            value = _nonnegative(diary.get('carbs'))
            if value is not None:
                baseline.append(value)
    center = median(baseline) if len(baseline) >= 7 else None
    threshold = center + max(30, .15 * center) if center is not None else None
    high_days, high_rest, long_rest = [], [], []
    for i in range(1, 4):
        day, following = current[i], current[i-1]
        high = not _above(threshold, day['carbs']) if None not in (threshold, day['carbs']) else None
        if high:
            high_days.append(dict(day=day['day'], nextDay=following['day'], nextKcal=following['kcal']))
        long = _intent_on(day['day'], 'long', runs, coverage)
        high_rest.append(_followed_by_rest(high, following['rest']))
        long_rest.append(_followed_by_rest(long, following['rest']))
    yesterday = current[0]['day']
    intent = run['plan']['intent']
    easy_pair = intent == 'easy' and _intent_on(yesterday, 'easy', runs, coverage)
    if intent in (None, 'undecided'):
        easy_pair = None
    return dict(reference=dict(n=len(baseline), center=center, threshold=threshold), highDays=high_days,
                highRest=_observed(high_rest), longRest=_observed(long_rest), easyPair=easy_pair)


def _high_load(run, activities, coverage):
    # The baseline ends where the 96 h observation starts. Evaluate a new
    # threshold for each historical run; never train from a later session.
    result = dict(n=0, threshold=None, hours=None, bucket=None)
    end = activity_start(run)
    if end is None:
        return result
    begin = end - timedelta(hours=96)
    zone = ZoneInfo('Europe/Zagreb')
    first = begin.astimezone(zone).date()
    last = end.astimezone(zone).date()
    baseline, recent = [], []
    complete = all(coverage.get(str(first + i * DAY)) for i in range((last-first).days+1))
    for day, aid, stamp, load in activities:
        if str(run['id']) == aid:
            continue
        if stamp is None:
            if str(first) <= day <= str(last):
                complete = False
        elif begin - 28*DAY <= stamp < begin and coverage.get(day) and load:
            baseline.append(load)
        elif begin <= stamp < end:
            if load is None:
                complete = False
            else:
                recent.append((stamp, load))
    result['n'] = len(baseline)
    if len(baseline) < 7 or not _above(threshold := quantile(baseline, .75), median(baseline)):
        return result
    result['threshold'] = threshold
    if not complete:
        return result
    latest = max((stamp for stamp, value in recent if not _above(threshold, value)), default=None)
    if latest is None:
        return dict(result, bucket=0)
    hours = (end - latest).total_seconds() / 3600
    return dict(result, hours=hours, bucket=next(t for t in WINDOWS if hours <= t))


def _groups(buckets, key):
    centers = {k: median(v) if len(v) >= 3 else None for k, v in buckets.items()}
    reference = centers[0]
    return [{key: k, 'n': len(buckets[k]), 'pulse': center,
             'delta': center - reference if None not in (center, reference) else None}
            for k, center in centers.items()]


def lag(run, rows, food, loads, runs, coverage, *, activities=()):
    """Rows are the earlier same-task observations selected by run_diagnostics.report."""
    current = _prior(run['date'], food, loads)
    by_id = {str(r['id']): r for r in runs}
    rest = {n: [] for n in range(4)}
    after_long = {h: [] for h in (*WINDOWS, 0)}
    after_high = {h: [] for h in (*WINDOWS, 0)}
    activity_starts = [(a['date'], str(a['id']), activity_start(a), _nonnegative(a.get('trainingLoad')))
                       for a in activities if not a.get('isSauna')]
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
        if pace is None or _above(abs(row['pace'] - pace), 6):
            continue
        similar += 1
        streak = _rest(previous)
        if streak is not None:
            rest[streak].append(row['pulse'])
        old = by_id.get(str(row.get('activityId')))
        if old and old['date'] == day:
            high = _high_load(old, activity_starts, coverage)
            if high['bucket'] is not None:
                after_high[high['bucket']].append(row['pulse'])
            long = since_long(old, runs, coverage)
            if long is not None:
                after_long[long['bucket']].append(row['pulse'])
    latest = since_long(run, runs, coverage) or {}
    windows = [_window(current, history, size) for size in PERIODS]
    sequences = _sequences(run, current, food, runs, coverage)
    sequences['highLoad'] = dict(_high_load(run, activity_starts, coverage), groups=_groups(after_high, 'hours'))
    return dict(windows=windows, individual=_individual(current, history, windows[0]), sequences=sequences,
                similar=similar, restDays=_rest(current), rest=_groups(rest, 'days'),
                longHours=latest.get('hours'), longBucket=latest.get('bucket'),
                afterLong=_groups(after_long, 'hours'))
