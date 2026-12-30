"""Descriptive sauna exposure before a run, from the caller's local archive only."""
from collections import defaultdict
from datetime import timedelta
from zoneinfo import ZoneInfo

from .health import finite


DAY = timedelta(hours=24)


def _sessions(activities, activity_start):
    # One activity ID is one recording. Conflicting copies cannot establish a time.
    by_id = defaultdict(set)
    for index, row in enumerate(activities):
        if not row.get('isSauna'):
            continue
        key = str(row['id']) if row.get('id') is not None else index
        timer = finite(row.get('durationSeconds'))
        elapsed = finite(row.get('elapsedSeconds')) if row.get('elapsedSeconds') is not None else timer
        if timer is not None and timer <= 0:
            timer = None
        if elapsed is None or elapsed <= 0 or (timer is not None and elapsed < timer):
            elapsed = None
        by_id[key].add((row['date'], activity_start(row), timer, elapsed))
    for copies in by_id.values():
        if len(copies) == 1:
            yield next(iter(copies))
        else:
            for day, start, _, _ in copies:
                yield day, start, None, None


def _window(end, sessions, coverage):
    result = dict(status='unknownRunTime', count=None, observedCount=0, minutes=None,
                  hoursSinceLast=None, bins=[None]*7)
    if end is None:
        return result
    local = ZoneInfo('Europe/Zagreb')
    begin = end - 7*DAY
    # Work in UTC. A 24-hour interval can touch three local dates in spring.
    dates = defaultdict(list)
    for i in range(7):
        left = begin + i*DAY
        first = left.astimezone(local).date()
        last = (left + DAY - timedelta(microseconds=1)).astimezone(local).date()
        for n in range((last-first).days+1):
            dates[str(first+n*DAY)].append(i)
    unknown = {i for day, indexes in dates.items() if coverage.get(day) != 1 for i in indexes}
    uncertain = set()
    bins = [0]*7
    durations = []
    latest = None
    for day, start, timer, elapsed in sessions:
        if start is None:
            uncertain.update(dates.get(day, ()))
            continue
        if not begin <= start < end:
            continue
        index = (start-begin)//DAY
        if elapsed is None:
            uncertain.add(index)
            continue
        if elapsed > (end-start).total_seconds():
            continue  # Still in progress when the run started.
        finish = start + timedelta(seconds=elapsed)
        if latest is None or finish > latest:
            latest = finish
        bins[index] += 1
        durations.append(timer)
    result['observedCount'] = len(durations)
    result['bins'] = [None if i in unknown or i in uncertain else n for i,n in enumerate(bins)]
    if uncertain or unknown:
        result['status'] = 'unknownSaunaTime' if uncertain else 'incomplete'
        return result
    result.update(status='complete', count=len(durations),
                  minutes=sum(durations)/60 if None not in durations else None,
                  hoursSinceLast=(end-latest).total_seconds()/3600 if latest else None)
    return result


def sauna_context(anchor, activities, coverage, references):
    """Compare only complete earlier dates already accepted for similar pace."""
    from .training_nutrition import activity_start

    sessions = list(_sessions(activities, activity_start))
    result = _window(activity_start(anchor), sessions, coverage)
    from .training_nutrition import pulse_by_exposure
    result['groups'] = pulse_by_exposure(anchor, references, result['count'],
        lambda run: _window(activity_start(run), sessions, coverage)['count'])
    return result
