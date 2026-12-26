"""Best elapsed-time window from local distance observations, never a Garmin PR."""
from math import inf

from .mcp_activity_details import FIT_CHART_PARAMS, fit_chart, num
from .mcp_activity_refresh import bound_record
from .run_conditions import MIN_COVERAGE
from .run_track import _MAX_GAP_SECONDS, _MAX_SPEED_MPS


def _fit_points(trace, activity_id, total):
    try:
        if not fit_chart(trace, activity_id, FIT_CHART_PARAMS, validate_only=True):
            return
    except (TypeError, ValueError, OverflowError):
        return  # A malformed local trace cannot validate a distance window.
    if trace['version'] == 2:
        sessions = trace['sessions']
        if len(sessions) != 1 or sessions[0]['sport'] != 'running':
            return
    if trace['fields'].count('distance') != 1:
        return
    column = 1 + trace['fields'].index('distance')
    for sample in trace['samples']:
        distance = sample[column]
        if distance is None or distance > total + max(3, total * .001):
            yield None
        else:
            yield distance, sample[0] - trace['startGmt']


def _km_points(rows, total, elapsed):
    if not isinstance(rows, list) or not rows or len(rows) > 500:
        return
    # A missing split breaks continuity. Never join two sides of a gap.
    indexes = [row.get('km') if isinstance(row, dict) else None for row in rows]
    if (any(type(i) is not int or not 1 <= i <= total / 1000 for i in indexes)
            or indexes != sorted(set(indexes))):
        return
    previous = 0
    yield 0, 0
    for row, index in zip(rows, indexes):
        if index != previous + 1:
            yield None
        previous = index
        seconds = num(row.get('elapsed'), .001, 604800)
        if seconds is None or num(row.get('coverage'), MIN_COVERAGE, 1) is None:
            yield None
        else:
            yield index * 1000, seconds
    # A recorded finish can bound the last fraction, e.g. after 21 km.
    if previous * 1000 < total < (previous + 1) * 1000 and elapsed is not None:
        yield total, elapsed


def _fastest(points, meters, *, fit):
    """For linear segments the minimum has a sampled start or a sampled end."""
    best = inf
    window = []
    left = 0
    for point in points:
        if point is None:
            window.clear()
            left = 0
            continue
        distance, seconds = point
        if not window:
            window.append(point)
            continue
        delta = distance - window[-1][0]
        dt = seconds - window[-1][1]
        if delta < 0 or dt < 0 or delta > _MAX_SPEED_MPS * dt or (fit and delta and dt > _MAX_GAP_SECONDS):
            window = [point]
            left = 0
            continue
        window.append(point)
        # Each sampled start crosses the target once. Interpolate its finish.
        while distance - window[left][0] >= meters:
            start, at = window[left]
            finish = seconds - (distance - start - meters) * dt / delta
            best = min(best, finish - at)
            left += 1
        # For this sampled finish choose the latest possible start, including
        # any pause at the boundary. All pauses inside the window count.
        if left:
            start, at = window[left - 1]
            following, after = window[left]
            begin = at + (distance - start - meters) * (after - at) / (following - start)
            best = min(best, seconds - begin)
    return best if best < inf else None


def best_effort(run, saved, scope, meters) -> tuple[float, str] | None:
    total = num(run.get('distanceMeters'))
    if total is None or num(meters, 1, total) is None or not isinstance(saved, dict):
        return None
    if 'mcpActivity' in saved:
        entry = bound_record(saved, scope) if scope else None
        if not entry:
            return None
        points = _fit_points(entry.get('fitTrace'), run['id'], total)
        best = _fastest(points, meters, fit=True)
        if best is not None:
            return best, 'fit'
    elapsed = num(saved.get('elapsed'), .001, 604800) or num(run.get('elapsedSeconds'), .001, 604800)
    best = _fastest(_km_points(saved.get('km'), total, elapsed), meters, fit=False)
    return (best, 'km') if best is not None else None
