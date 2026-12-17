"""Compare the same recorded distance interval, never the best part of a run.

The caller supplies snapshots for its selected activities. No fetches, database
writes or coordinate-bearing fields in the response. A prepared source is
private, in-memory input and can be reused for another window.
"""
from bisect import bisect_left, bisect_right
from math import asin, ceil, cos, radians, sin, sqrt
from operator import attrgetter

from . import run_track
from .health import finite
from .run_conditions import MIN_COVERAGE, _Section
from .running import ASCENT_METERS, measured

MIN_LENGTH = 1000
ROUTE_RADIUS = 75
ROUTE_FRACTION = .90
_OUTDOOR = ('running', 'trail_running', 'track_running')
_ROLES = frozenset(('warmup','easy','steady','fast','recovery','cooldown','progression','long'))
_OFFSET = attrgetter('offset')


def plan_blocks(run):
    """Ordered nonoverlapping planned roles only, without plan text or guesses."""
    blocks = run.get('blocks')
    if not isinstance(blocks, list) or len(blocks) > 500:
        return []
    result = []
    for block in blocks:
        if not isinstance(block, dict):
            return []
        left, right = finite(block.get('startMeters')), finite(block.get('endMeters'))
        kind = block.get('kind')
        if (left is None or right is None or not 0 <= left < right
                or not isinstance(kind, str) or kind not in _ROLES
                or (result and left < result[-1][1]-1e-8)):
            return []
        result.append((left, right, kind))
    return result


def role_confirmed(anchor, candidate, start, end):
    """True for full agreement, False for a known conflict, None for missing roles."""
    first, second = plan_blocks(anchor), plan_blocks(candidate)
    if not first or not second:
        return None
    i = j = 0
    covered = 0.
    while i < len(first) and j < len(second):
        a, b, x = first[i]
        c, d, y = second[j]
        overlap = min(b,d,end)-max(a,c,start)
        if overlap > 1e-8:
            if x != y:
                return False
            covered += overlap
        if b <= d:
            i += 1
        if d <= b:
            j += 1
    return True if covered+1e-8 >= end-start else None


def section_window(report, offset_m, length_m=None, *, _minimum=MIN_LENGTH):
    """Validate limits before requesting any historical detail."""
    total = measured(report['anchor'], 'distanceMeters')
    offset = finite(offset_m)
    if total is None or offset is None or offset < 0:
        raise ValueError('sectionRange')
    length = total-offset if length_m is None else finite(length_m)
    if length is None or length < _minimum or offset+length > total+1e-8:
        raise ValueError('sectionRange')
    return offset, length


def _identity(run):
    return (str(run['id']), run['date'], run['type'], measured(run, 'distanceMeters'),
            finite(run.get('durationSeconds')))


def prepare_source(run, summary, chart, geo=None):
    """Validate raw Garmin responses and retain only supported, timed intervals."""
    interval = run_track.bounds(run, summary)
    arrivals = {}
    legs = run_track.extract_track(run, summary, chart, arrivals=arrivals)
    if (geo and isinstance(chart, dict) and chart.get('detailsAvailable') is not False
            and str(chart.get('activityId')) == str(run['id'])):
        alternative_arrivals = {}
        alternative = run_track.extract_track(run, summary, geo, arrivals=alternative_arrivals)
        if sum(x.meters for x in alternative) > sum(x.meters for x in legs):
            legs = alternative
            arrivals = alternative_arrivals
    timer = finite(summary['summaryDTO'].get('duration')) if interval else None
    return dict(legs=tuple(legs), arrivals=arrivals, timer=timer, recordedSeconds=sum(leg.seconds for leg in legs),
                identity=_identity(run),
                start=interval[0] if interval else None, end=interval[1] if interval else None,
                duration=interval[1]-interval[0] if interval else None)


def _sample(leg, distance):
    """Local position along one short validated chord, in radians."""
    lat, lon = radians(leg.lat), radians(leg.lon)
    if leg.heading is None:
        return lat, lon
    direction = radians(leg.heading)
    shift = (distance-leg.offset-leg.meters/2)/6371008.8
    return lat+shift*cos(direction), lon+shift*sin(direction)/max(1e-7, cos(lat))


def _same_route(first, second):
    # Compare positions at corresponding distances in order. Opposite directions
    # and shared starts must not count as a matching course.
    valid = near = 0
    for a, b in zip(first, second):
        if a is None or b is None:
            continue
        valid += 1
        diff = sin((a[0]-b[0])/2)**2 + cos(a[0])*cos(b[0])*sin((a[1]-b[1])/2)**2
        near += 2*6371008.8*asin(sqrt(min(1., diff))) <= ROUTE_RADIUS
    if valid < ROUTE_FRACTION*len(first):
        return None, None
    coverage = near/len(first)
    return coverage >= ROUTE_FRACTION, round(coverage, 5)


def _empty(run, length):
    # Whole-run averages have no place in a partial-window comparison.
    section = dict(totalMeters=measured(run, 'distanceMeters'), coverage=None, pulseCoverage=None,
                   movingPace=None, stoppedSeconds=None, profile=None, sameRoute=None,
                   routeCoverage=None, similarProfile=None, roleConfirmed=None)
    return dict(run, distanceMeters=length, avgHeartRate=None, paceSecondsPerKm=None,
                elevationGain=None, reason=None, section=section)


def leg_range(legs, start, end):
    """Include one neighbour on each side so gaps and stop boundaries stay observable."""
    left = max(0, bisect_left(legs, start, key=_OFFSET)-1)
    right = min(len(legs), bisect_right(legs, end, key=_OFFSET)+1)
    return left, right


def _measure(row, source, offset, length):
    section = row['section']
    finish = offset+length
    total = section['totalMeters']
    if not source or not source.get('legs'):
        return 'sectionMissing', None
    legs = source['legs']
    sample_count = min(100, max(20, ceil(length/50)))
    samples = [None]*sample_count
    sample_index = 0
    step = length/sample_count
    quarter = length/4
    climbs, observed = [0.]*4, [0.]*4
    metrics = _Section()
    before, after = source.get('start'), source.get('end')
    left_index, right_index = leg_range(legs, offset, finish)
    for leg in legs[left_index:right_index]:
        start, end = leg.offset, leg.offset+leg.meters
        if not leg.meters:
            # Stops belong to the following interval, except at the actual finish.
            if offset <= start < finish or (abs(start-finish)<1e-8 and abs(total-finish)<1e-8):
                metrics.add(leg, None)
            elif start < offset:
                before = leg.end
            else:
                after = min(after, leg.start) if after is not None else leg.start
            continue
        if end <= offset:
            before = leg.end
            continue
        if start >= finish:
            after = min(after, leg.start) if after is not None else leg.start
            continue

        left, right = max(offset, start), min(finish, end)
        f0, f1 = (left-start)/leg.meters, (right-start)/leg.meters
        metrics.add(leg, None, f0, f1)
        if left > start:
            before = leg.start+(leg.end-leg.start)*f0
        if right < end:
            after = leg.start+(leg.end-leg.start)*f1
        if leg.rise is not None:
            for i in range(4):
                span = min(right, offset+(i+1)*quarter)-max(left, offset+i*quarter)
                if span > 0:
                    climbs[i] += leg.rise*span/leg.meters
                    observed[i] += span
        while sample_index < sample_count:
            at = offset+(sample_index+.5)*step
            if at >= right:
                break
            if at >= left:
                samples[sample_index] = _sample(leg, at)
            sample_index += 1

    values = metrics.metrics(length)
    section.update(coverage=values['motionCoverage'], pulseCoverage=values['pulseCoverage'],
                   stoppedSeconds=values['stoppedSeconds'])
    if metrics.meters+1e-8 < length*MIN_COVERAGE or metrics.seconds <= metrics.stopped:
        return 'sectionCoverage', None

    # A long unobserved stop can distort pace even when distance is complete.
    # Bound missing active time by both the section's elapsed gaps and the
    # unaccounted timer time of the whole trace. Paused watch time is excluded.
    # A gap outside a measured boundary does not belong to this window.
    # Keep whole-activity bounds at the start and finish, including stops.
    arrivals = source.get('arrivals', {})
    if offset > 0:
        before = arrivals.get(offset, before)
    if finish < total-1e-8:
        after = arrivals.get(finish, after)
    missing = max(0., after-before-metrics.seconds) if before is not None and after is not None else None
    timer = finite(source.get('timer'))
    if timer is not None:
        recorded_time = source.get('recordedSeconds')
        if recorded_time is None:
            recorded_time = sum(leg.seconds for leg in legs)
        residual = max(0., timer-recorded_time)
        missing = min(missing, residual) if missing is not None else residual
    if missing and metrics.seconds+1e-8 < MIN_COVERAGE*(metrics.seconds+missing):
        return 'sectionCoverage', None

    # Suppress binary accumulation noise at exact client-side thresholds.
    section['movingPace'] = round(1000*(metrics.seconds-metrics.stopped)/metrics.meters, 9)
    row['paceSecondsPerKm'] = round(1000*metrics.seconds/metrics.meters, 9)
    if all(d+1e-8 >= MIN_COVERAGE*quarter for d in observed):
        section['profile'] = [round(100*h/d, 9) for h,d in zip(climbs,observed)]
    if metrics.altitude_meters+1e-8 >= MIN_COVERAGE*length:
        row['elevationGain'] = round(metrics.ascent, 9)
    if metrics.hr_seconds+1e-8 < MIN_COVERAGE*metrics.seconds:
        return 'sectionPulse', None
    row['avgHeartRate'] = round(metrics.hr_sum/metrics.hr_seconds, 9)
    if row['elevationGain'] is None:
        return 'sectionAltitude', None
    return None, samples


def compare_sections(db, report, offset_m, length_m=None, *, sources=None, future=False,
                     match_roles=True, _minimum=MIN_LENGTH):
    """Rebuild the evidence report for a fixed distance, preserving diary context.

    The SQLite catalog has activity summaries, not GPS samples. Only supplied
    detail sources can support a section. A missing source stays explicit.
    """
    offset, length = section_window(report, offset_m, length_m, _minimum=_minimum)
    sources = sources or {}
    anchor_run = report['anchor']

    def measure(run):
        row = _empty(run, length)
        samples = None
        total = row['section']['totalMeters']
        if run['type'] not in _OUTDOOR:
            row['reason'] = 'sectionIndoor'
        elif run['type'] != anchor_run['type']:
            row['reason'] = 'subtype'
        elif total is None or total+1e-8 < offset+length:
            row['reason'] = 'sectionShort'
        else:
            source = sources.get(str(run['id']))
            if source and 'legs' not in source:
                source = prepare_source(run, source.get('summary'), source.get('chart'), source.get('geo'))
            if source and 'identity' in source and source['identity'] != _identity(run):
                source = None
            row['reason'], samples = _measure(row, source, offset, length)
        return row, samples

    anchor, reference = measure(anchor_run)
    summary = dict(offsetMeters=offset, lengthMeters=length, endMeters=offset+length,
                   measuredRuns=0, sameRouteRuns=0, similarProfileRuns=0)
    candidates = []
    for run in report['candidates']:
        relevant = run['date'] > report['day'] if future else run['date'] < report['day']
        if not relevant or run['id'] == anchor['id']:
            continue
        if anchor['reason']:
            row = _empty(run, length)
            row['reason'] = 'sectionAnchor'
        else:
            row, samples = measure(run)
            if samples is not None:
                summary['measuredRuns'] += 1
                section = row['section']
                section['sameRoute'], section['routeCoverage'] = _same_route(reference, samples)
                summary['sameRouteRuns'] += int(section['sameRoute'] is True)
                p, q = anchor['section']['profile'], section['profile']
                if p and q:
                    section['similarProfile'] = all(abs(x-y) <= 1+1e-8 for x,y in zip(p,q))
                    summary['similarProfileRuns'] += int(section['similarProfile'])
                section['roleConfirmed'] = role_confirmed(anchor, row, offset, offset+length)
                if match_roles and section['roleConfirmed'] is False:
                    row['reason'] = 'sectionRole'
                elif abs(anchor['elevationGain']-row['elevationGain']) > ASCENT_METERS+1e-8:
                    row['reason'] = 'ascent'
                elif 'undecided' in (anchor.get('intent') or 'undecided', row.get('intent') or 'undecided'):
                    row['reason'] = 'unknownPurpose'
                elif anchor['intent'] != row['intent']:
                    row['reason'] = 'purpose'
        candidates.append(row)
    return dict(report, anchor=anchor, candidates=candidates, section=summary)
