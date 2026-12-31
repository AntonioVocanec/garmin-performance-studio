"""Read-only, non-location projections of the selected run's bound FIT record."""
from bisect import bisect_right
from itertools import groupby, pairwise
from math import ceil
from statistics import median

from . import hill_data
from .mcp_activity_details import FIT_CHART_PARAMS, _near, fit_chart, num, utc
from .run_conditions import MIN_COVERAGE, _Section
from .run_track import _MAX_SPEED_MPS


PERIOD = 15


def _verified(mcp, stage):
    attempts = mcp.get('attempts')
    attempt = attempts.get(stage) if isinstance(attempts, dict) else None
    return isinstance(attempt, dict) and attempt.get('state') == 'verified'


def summary_for(run, mcp):
    dto = mcp.get('summaryDTO')
    if (not _verified(mcp, 'summary') or not isinstance(dto, dict)
            or str(dto.get('startTimeLocal'))[:10] != run['date'][:10]
            or utc(dto.get('startTimeGMT')) is None
            or not _near(dto.get('distance'), run['distanceMeters'])
            or not _near(dto.get('duration'), run['durationSeconds'], 1)):
        return {}
    return dto


# The chart adapter resolves enhanced vs ordinary FIT fields per observation.
# The summary has different units (stride in cm, oscillation in cm).
_COLUMNS = (
    ('distance', 'm'), ('heartRate', 'bpm'), ('speed', 'm/s'), ('power', 'W'),
    ('altitude', 'm'), ('cadence', 'rpm'), ('fractionalCadence', 'rpm'),
    ('strideLength', 'mm'), ('groundContactTime', 'ms'), ('verticalOscillation', 'mm'),
    ('verticalRatio', '%'),
)


def _points(chart, start, end, total):
    indices = {(d['key'], d['unit']): d['metricsIndex'] for d in chart['metricDescriptors']}
    columns = [indices.get(key) for key in _COLUMNS]
    if columns[0] is None:
        return []
    out = []
    last = 0
    for row in chart['activityDetailMetrics']:
        values = row['metrics']
        if not start <= values[0] <= end:
            continue
        d, hr, speed, power, alt, rpm, frac, stride, contact, oscillation, ratio = [
            values[i] if i is not None else None for i in columns]
        if d is not None:
            if d < last or d > total + max(3, total*.001):
                return []
            last = d
        cadence = num(rpm + (frac or 0), 0, 150) if rpm is not None else None
        out.append((values[0]-start, d, num(hr, 25, 240), num(speed, 0, _MAX_SPEED_MPS),
                    num(power, 0, 2000), alt, cadence,
                    stride/1000 if num(stride, 200, 4000) is not None else None,
                    num(contact, 40, 800),
                    oscillation/10 if num(oscillation, 1, 1000) is not None else None,
                    num(ratio, .01, 100)))
    return out


def _bins(points, elapsed):
    # End timestamps on a boundary belong to the preceding window, including
    # the last sample. Never make an extra bin at exactly the activity end.
    result = []
    for index, chunk in groupby(points, lambda p: max(0, ceil(p[0]/PERIOD)-1)):
        start = index*PERIOD
        stop = min(elapsed, start+PERIOD)
        rows = list(chunk)
        if (rows[-1][1] is None or rows[0][0]-start > 5 or stop-rows[-1][0] > 5
                or any(not 0 < b[0]-a[0] <= 10 for a,b in pairwise(rows))):
            continue
        values = []
        for i in range(2, 7):
            series = [r[i] for r in rows if r[i] is not None]
            values.append(round(sum(series)/len(series), 4) if len(series) >= .8*len(rows) else None)
        if any(v is not None for v in values):
            result.append([start, rows[-1][1], *values])
    return result


def _kilometers(points, total):
    """Split measured distance at kilometre crossings. No GPS chords or pause estimates."""
    count = min(500, int(total//1000))
    if not count:
        return []
    # Time-weight pulse within each pair, as for indoor device kilometres.
    slots = [_Section() for _ in range(count)]
    samples = [[] for _ in slots]
    broken = set()
    for p in points:
        if p[1] is not None and 0 < p[1] <= count*1000:
            samples[ceil(p[1]/1000)-1].append(p)
    if points[0][0] > 0:
        # A session begins at zero metres even when its first FIT record is
        # at +1 s. This anchors time and distance only, never sensor values.
        points = [(0., 0., None, None, None, None), *points]
    # FIT clocks are whole seconds. A small positive distance can already
    # be present at t=0. The start and first crossing still bound the pace.
    # Keep the actual sensor coverage, never invent a distance sample.
    initial = num(points[0][1], 0, _MAX_SPEED_MPS) or 0
    for a, b in pairwise(points):
        if a[1] is None or b[1] is None:
            for value in (a[1], b[1]):
                if value is not None:
                    broken.add(int(value//1000))
            continue
        dt, dx = b[0]-a[0], b[1]-a[1]
        if not 0 < dt <= 10 or not 0 <= dx <= dt*_MAX_SPEED_MPS:
            # A stationary gap has no missing distance but still invalidates pace.
            broken.add(int(a[1]//1000))
            continue
        for k in range(int(a[1]//1000), min(count, int(b[1]//1000)+1)):
            left, right = max(a[1], k*1000), min(b[1], (k+1)*1000)
            lo, hi = ((left-a[1])/dx, (right-a[1])/dx) if dx else (0., 1.)
            seconds = dt*(hi-lo)
            bucket = slots[k]
            bucket.meters += right-left
            bucket.seconds += seconds
            if dx == 0:
                bucket.stopped += seconds
            elif a[5] is not None and b[5] is not None and abs(b[5]-a[5]) <= max(4, dx):
                bucket.altitude_meters += right-left
                bucket.ascent += max(0., b[5]-a[5])*(hi-lo)
            if a[2] is not None and b[2] is not None:
                bucket.hr_seconds += seconds
                bucket.hr_sum += seconds*(a[2]+(b[2]-a[2])*(lo+hi)/2)
    result = []
    for i, bucket in enumerate(slots):
        meters, seconds = bucket.meters, bucket.seconds
        if i in broken or meters + (initial if i==0 else 0) < 999.99 or not 90 <= seconds <= 900:
            continue
        item = dict(km=i+1, coverage=min(1., meters/1000), pace=round(seconds, 4),
                    pulseCoverage=min(1., bucket.hr_seconds/seconds), cadenceSpm=None,
                    stopped=round(bucket.stopped, 1), moving=round(seconds-bucket.stopped, 4))
        if bucket.hr_seconds >= MIN_COVERAGE*seconds:
            item['pulse'] = round(bucket.hr_sum/bucket.hr_seconds, 3)
        if bucket.altitude_meters >= MIN_COVERAGE*1000:
            item['ascent'] = round(bucket.ascent, 3)
        rows = samples[i]
        for j,key in ((4,'power'), (6,'cadenceSpm'), (7,'strideLength'), (8,'groundContactTime'),
                      (9,'verticalOscillation'), (10,'verticalRatio')):
            data = [p[j] for p in rows if p[j] is not None]
            if len(data) >= max(5, .8*len(rows)):
                item[key] = round(median(data)*(2 if j==6 else 1), 4)
        result.append(item)
    return result


def verified_chart(run, mcp):
    """Return a fresh sensor chart only for a matching, verified running session."""
    trace = mcp.get('fitTrace')
    if not _verified(mcp, 'fit') or not isinstance(trace, dict):
        return None
    summary = summary_for(run, mcp)
    if not summary:
        return None
    try:
        chart = fit_chart(trace, run['id'], FIT_CHART_PARAMS)
    except (TypeError, ValueError, OverflowError):
        return None
    if not chart:
        return None
    start, end = trace['startGmt'], trace['endGmt']
    elapsed = end-start
    total, timer = run['distanceMeters'], run['durationSeconds']
    if (abs(start-utc(summary['startTimeGMT'])) > 1 or not 0 < elapsed <= 86400
            or timer > elapsed+2 or (summary.get('elapsedDuration') is not None
                                     and not _near(elapsed, summary['elapsedDuration'], 1))):
        return None
    if trace['version'] == 2:
        sessions = trace['sessions']
        if (len(sessions) != 1 or sessions[0]['sport'] != 'running'
                or not _near(sessions[0]['distanceMeters'], total)
                or not _near(sessions[0]['timerSeconds'], timer, 1)):
            return None
    return chart


def pulse_zones(run, mcp, floors):
    """Derive a fallback only from verified samples on a continuous timer.

    Unmeasured gaps and readings below the first threshold remain uncovered.
    No scaling to the full duration, interpolation over pauses or lap averages.
    """
    if (not isinstance(floors, list) or len(floors) != 5
            or any(num(x, 25, 240) is None for x in floors)
            or any(a >= b for a, b in pairwise(floors))):
        return []
    chart = verified_chart(run, mcp)
    if not chart:
        return []
    trace = mcp['fitTrace']
    start, end = trace['startGmt'], trace['endGmt']
    duration = run['durationSeconds']
    if abs(end - start - duration) >= 1:
        return []
    points = _points(chart, start, end, run['distanceMeters'])
    seconds = [0.] * 5
    coverage = 0.
    for left, right in pairwise(points):
        dt = min(right[0], duration) - left[0]
        if not 0 < dt <= 5 or left[2] is None or right[2] is None:
            continue
        coverage += dt
        zone = bisect_right(floors, right[2]) - 1
        if zone >= 0:
            seconds[zone] += dt
    return seconds if coverage >= MIN_COVERAGE * duration and sum(seconds) else []


def projection(run, mcp, *, need_bins, need_km, need_hill):
    """Only called with a profile-bound record. Recheck the session before using its clock."""
    empty = ([], [], {}, {})
    chart = verified_chart(run, mcp)
    if not chart:
        return empty
    trace = mcp['fitTrace']
    start, end = trace['startGmt'], trace['endGmt']
    elapsed = end-start
    total, timer = run['distanceMeters'], run['durationSeconds']
    points = _points(chart, start, end, total)
    if not points:
        return empty
    bins = _bins(points, elapsed) if need_bins else []
    km = _kilometers(points, total) if need_km and abs(elapsed-timer) < 1 else []
    hill = {}
    if need_hill and run['type'] in hill_data.KINDS and any(p[5] is not None for p in points):
        session = dict(distance=total, date=run['date'][:10], kind='run', gain=None)
        profile = hill_data.analyze(session, ((p[1], p[0], p[5], p[2]) for p in points))
        if profile['covered']:
            hill = dict(points=profile['profile'], gaps=profile['breaks'])
    # Garmin's activity summary does not always include the vertical ratio.
    # Average the observed ratios, not the ratio of two summary averages.
    dynamics = {}
    ratios = [p[10] for p in points if p[10] is not None]
    if len(ratios) >= MIN_COVERAGE*len(points):
        dynamics['verticalRatio'] = round(sum(ratios)/len(ratios), 4)
    return bins, km, hill, dynamics
