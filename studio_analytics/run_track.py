"""Time-aligned GPS intervals for a single run. Coordinates stay in memory."""
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timezone
from itertools import pairwise
from math import asin, atan2, ceil, cos, degrees, floor, radians, sin, sqrt
from statistics import median

from .activity_quality import clock_value, columns, converter
from .health import finite

# Guard against GPS teleports and long chords crossing unobserved turns.
_MAX_SPEED_MPS = 12.
_MAX_GAP_SECONDS = 30.


@dataclass(frozen=True, slots=True)
class Leg:
    km: int
    start: float
    end: float
    meters: float
    heading: float | None
    lat: float = field(repr=False)
    lon: float = field(repr=False)
    hr: float | None
    ascent: float | None
    offset: float = 0.  # Recorded start distance, not accumulated GPS chords.
    rise: float | None = None
    active: float | None = None
    hr_change: float = 0.

    @property
    def seconds(self):
        return self.end-self.start if self.active is None else self.active


@dataclass(frozen=True, slots=True, repr=False)
class _Point:
    time: float
    position: tuple[float, float] | None
    distance: float | None
    hr: float | None
    altitude: float | None
    timer: float | None = None
    stop: bool = False
    resume: bool = False


def _coordinates(lat, lon):
    try:
        a, b = finite(lat), finite(lon)
    except OverflowError:
        return None
    if a is None or b is None or not (-90 < a < 90 and -180 <= b <= 180) or (a == b == 0):
        return None
    return a, b


def location(summary_data: dict) -> tuple[float, float] | None:
    """A start location can identify the area, never the direction of travel."""
    if not isinstance(summary_data, dict):
        return None
    for row in (summary_data.get('summaryDTO'), summary_data):
        if isinstance(row, dict):
            position = _coordinates(row.get('startLatitude'), row.get('startLongitude'))
            if position:
                return position
    for key in ('geoPolylineDTO', 'polylineDTO'):
        dto = summary_data.get(key)
        point = dto.get('startPoint') if isinstance(dto, dict) else None
        if isinstance(point, dict) and point.get('valid') is not False:
            position = _coordinates(point.get('lat'), point.get('lon'))
            if position:
                return position
    return None


def bounds(activity: dict, summary_data: dict) -> tuple[float, float] | None:
    """Return real UTC start/end seconds, including any elapsed pause time."""
    if not isinstance(activity, dict) or not isinstance(summary_data, dict):
        return None
    identifier = str(activity.get('id'))
    summary = summary_data.get('summaryDTO')
    if (not identifier.isascii() or not identifier.isdigit() or not isinstance(summary, dict)
            or str(summary_data.get('activityId')) != identifier):
        return None
    try:
        raw = summary.get('startTimeGMT')
        if not isinstance(raw, str) or len(raw) < 16 or raw[10] not in 'T ':
            return None
        start = datetime.fromisoformat(raw)
        origin = (start if start.tzinfo else start.replace(tzinfo=timezone.utc)).timestamp()
        local_days = {date.fromisoformat(str(raw)[:10]) for raw in
                      (summary.get('startTimeLocal'), activity.get('date')) if raw}
        utc_day = datetime.fromtimestamp(origin, timezone.utc).date()
        if len(local_days) > 1 or any(abs((day-utc_day).days) > 1 for day in local_days):
            return None
        timer = finite(summary.get('duration'))
        elapsed = finite(summary.get('elapsedDuration', timer))
        if elapsed is None or not 0 < elapsed <= 7 * 86400:
            return None
        if 'duration' in summary and (timer is None or not 0 < timer <= elapsed + 2):
            return None
        duration = finite(activity.get('durationSeconds'))
        if duration is not None and timer is not None and abs(duration-timer) > 2:
            return None
        return origin, origin + elapsed
    except (ValueError, OverflowError, OSError):
        return None


def _column(descriptors, keys, units):
    for d in descriptors:
        if not isinstance(d, dict) or str(d.get('key')).lower() not in keys:
            continue
        unit = d.get('unit', d.get('unitKey', ''))
        if isinstance(unit, dict):
            unit = unit.get('key', unit.get('unitKey'))
        idx = finite(d.get('metricsIndex'))
        if idx is not None and idx.is_integer() and idx >= 0 and str(unit).lower() in units:
            return int(idx)
    return None


def _chart_points(chart, origin):
    descriptors, rows = chart.get('metricDescriptors'), chart.get('activityDetailMetrics')
    if not isinstance(descriptors, list) or not isinstance(rows, list):
        return []
    time, fields = columns(chart)
    if not time:
        return []
    axis = 'relative' if time[2].startswith('elapsed') or time[2] == 'sumelapsedduration' else 'absolute'
    degrees_units = ('dd', 'degrees', 'degree', 'deg', '')
    lat = _column(descriptors, ('directlatitude', 'latitude'), degrees_units)
    lon = _column(descriptors, ('directlongitude', 'longitude'), degrees_units)
    indices = {time[0], *(field[0] for field in fields.values() if field)}
    if lat == lon or lat in indices or lon in indices:
        lat = lon = None
    if not fields['timerSeconds']:
        timer = _column(descriptors, ('sumduration',), ('s','second','seconds'))
        if timer is not None:
            fields['timerSeconds'] = (timer, 's', 'sumduration')
    factors = {name: converter(name, fields[name]) for name in ('altitude','distance','heartRate','timerSeconds')}
    points = []
    for row in rows:
        values = row.get('metrics') if isinstance(row, dict) else None
        if not isinstance(values, list):
            return []

        def at(idx):
            return values[idx] if idx is not None and idx < len(values) else None

        def metric(name):
            col = fields[name]
            value = finite(at(col[0])) if col else None
            return value * factors[name] if value is not None and factors[name] else None

        clock = clock_value(at(time[0]), time)
        if not clock or clock[0] != axis:
            return []
        stamp = clock[1] + (origin if clock[0] == 'relative' else 0)
        points.append(_Point(stamp, _coordinates(at(lat), at(lon)), metric('distance'),
                             metric('heartRate'), metric('altitude'), metric('timerSeconds')))
    return points


def _polyline_points(chart, origin, samples):
    # A polyline is sampled independently. Only attach metrics at the same UTC instant.
    by_time = {p.time:p for p in samples}
    for key in ('geoPolylineDTO', 'polylineDTO'):
        dto = chart.get(key)
        rows = dto.get('polyline') if isinstance(dto, dict) else dto
        if not isinstance(rows, list) or not rows:
            continue
        points = []
        for row in rows:
            if not isinstance(row, dict):
                return []
            raw = row.get('time', row.get('timestamp'))
            clock = clock_value(raw, (0,'gmt','timestamp'))
            if clock:
                stamp = clock[1]
            elif raw is None and (offset := finite(row.get('elapsedSeconds'))) is not None:
                stamp = origin + offset
            else:
                return []
            pos = _coordinates(row.get('lat'), row.get('lon')) if row.get('valid') is not False else None
            matched = by_time.get(stamp)
            distance = finite(row.get('distanceInMeters'))
            hr, altitude = finite(row.get('heartRate')), finite(row.get('altitude'))
            points.append(_Point(stamp, pos, distance, matched.hr if matched and matched.hr is not None else hr,
                                 matched.altitude if matched and matched.altitude is not None else altitude,
                                 timer=matched.timer if matched else None,
                                 stop=row.get('timerStop') is True, resume=row.get('timerStart') is True))
        if points and all(p.distance is None for p in points) and all(p.time in by_time for p in points):
            points = [replace(p, distance=by_time[p.time].distance) for p in points]
        return points
    return []


def _geometry(a, b):
    if not a.position or not b.position:
        return None
    lat1, lat2 = radians(a.position[0]), radians(b.position[0])
    dlon = radians((b.position[1] - a.position[1] + 180) % 360 - 180)
    h = sin((lat2-lat1)/2)**2 + cos(lat1)*cos(lat2)*sin(dlon/2)**2
    meters = 2 * 6371008.8 * asin(sqrt(min(1., h)))
    bearing = atan2(sin(dlon)*cos(lat2), cos(lat1)*sin(lat2)-sin(lat1)*cos(lat2)*cos(dlon))
    return meters, degrees(bearing) % 360, degrees(dlon)


def _recover_positions(points, polyline, start, end):
    """Independent sampling permits an exact UTC join, never an index-based one."""
    if (not polyline or polyline[0].time < start-2 or polyline[-1].time > end+2
            or any(a.time >= b.time for a,b in pairwise(polyline))):
        return points
    fixes = {p.time:p for p in polyline if p.position}
    repaired = points.copy()
    for i, point in enumerate(points):
        fix = fixes.get(point.time)
        if not fix or fix.position == point.position or fix.stop or fix.resume:
            continue
        if (point.distance is not None and fix.distance is not None
                and abs(point.distance-fix.distance) > 3):
            continue
        if point.position:
            # Only replace an isolated jump that is impossible from both sides.
            if i == 0 or i == len(points)-1:
                continue
            neighbours = (points[i-1], points[i+1])
            if any(not p.position or _geometry(point,p)[0] <= _MAX_SPEED_MPS*abs(p.time-point.time)
                   for p in neighbours):
                continue
        repaired[i] = replace(point, position=fix.position)
    return repaired


def _segments(a, b, geometry, active):
    """Interpolate only inside one supported interval, never across a gap."""
    dt = b.time - a.time
    distance = b.distance - a.distance
    chord, heading, dlon = geometry
    if not (0 < distance <= _MAX_SPEED_MPS * dt and 0.5 <= chord <= _MAX_SPEED_MPS * dt):
        return
    if abs(chord-distance) > max(8, distance * .5):
        return
    rise = None
    if a.altitude is not None and b.altitude is not None and abs(b.altitude-a.altitude) <= max(4, distance):
        rise = b.altitude - a.altitude
    heart = all(v is not None and 20 <= v <= 250 for v in (a.hr,b.hr))
    left = a.distance
    while left < b.distance:
        km = floor(left/1000) + 1
        right = min(km*1000., b.distance)
        f0, f1 = (left-a.distance)/distance, (right-a.distance)/distance
        mid = (f0+f1)/2
        lat = a.position[0] + mid*(b.position[0]-a.position[0])
        lon = (a.position[1]+mid*dlon+180) % 360-180
        begin, finish = a.time+dt*f0, a.time+dt*f1
        if finish > begin:
            climb = rise*(f1-f0) if rise is not None else None
            yield Leg(km, begin, finish, right-left, heading, lat, lon,
                      a.hr + mid*(b.hr-a.hr) if heart else None,
                      max(0., climb) if climb is not None else None,
                      offset=left, rise=climb, active=active*(f1-f0),
                      hr_change=(b.hr-a.hr)*(f1-f0) if heart else 0.)
        left = right


def _track(points, start, end, total, timer, arrivals=None):
    if len(points) < 2 or points[0].time < start-2 or points[-1].time > end+2:
        return []
    steps = [b.time-a.time for a,b in pairwise(points)]
    if min(steps) <= 0:
        return []
    limit = min(_MAX_GAP_SECONDS, max(5., 3*median(steps)))
    geometry = [_geometry(a,b) for a,b in pairwise(points)]
    if all(p.distance is None for p in points):
        # GPS-only distances can anchor km boundaries only on a continuous, complete track.
        if (points[0].time > start+2 or points[-1].time < end-2 or max(steps) > limit
                or any(not g or g[0] > _MAX_SPEED_MPS*dt for g,dt in zip(geometry,steps))):
            return []
        length = sum(g[0] for g in geometry)
        if not .9*total <= length <= 1.1*total:
            return []
        cumulative = [0.]
        for g in geometry:
            cumulative.append(cumulative[-1]+g[0])
        points = [replace(p, distance=total*(d/length)) for p,d in zip(points,cumulative)]

    known = [p for p in points if p.distance is not None]
    if (not known or known[0].distance < 0 or known[-1].distance > total + max(3, total*.001)
            or any(b.distance < a.distance for a,b in pairwise(known))
            or known[0].distance > _MAX_SPEED_MPS*(known[0].time-start+2)+5
            or total-known[-1].distance > _MAX_SPEED_MPS*(end-known[-1].time+2)+5):
        return []
    # A rounded summary and a slightly larger final chart distance must not create another km.
    if known[-1].distance > total:
        points = [replace(p, distance=total) if p.distance is not None and p.distance > total else p
                  for p in points]

    legs = []
    paused = False
    stopped_seconds = 0.
    # Sparse polylines may omit timer counters entirely. Only an unpaused
    # summary can then attest to the whole time of a long stationary interval.
    uninterrupted = timer is not None and abs(end-start-timer) <= .5
    for (a,b), dt, segment in zip(pairwise(points), steps, geometry):
        if a.resume:
            paused = False
        if a.stop:
            paused = True
        if paused or b.resume:
            stopped_seconds += dt
            continue
        active = dt
        measured_timer = a.timer is not None and b.timer is not None
        if measured_timer:
            advance = b.timer-a.timer
            if advance < 0 or advance > dt+1:
                return []
            active = advance
            stopped_seconds += dt-active
            if not active:
                continue
        if a.distance is None or b.distance is None:
            continue
        if a.distance == b.distance and (dt <= limit or measured_timer or uninterrupted):
            # A stopped *runner* is not necessarily a paused *watch*. A flat
            # odometer with active timer contributes time but no wind, grade
            # or distance. At a km boundary the next interval owns the stop.
            point = a.position or b.position
            if point and (not segment or segment[0] <= 8):
                valid_hr = dt <= limit and all(v is not None and 20 <= v <= 250 for v in (a.hr,b.hr))
                hr = (a.hr+b.hr)/2 if valid_hr else None
                km = min(floor(a.distance/1000)+1, ceil(total/1000))
                legs.append(Leg(km, a.time, b.time, 0., None, *point, hr, 0.,
                                offset=a.distance, rise=0., active=active))
            continue
        if dt <= limit and segment and active >= dt-.5:
            legs.extend(_segments(a, b, segment, active))
    if timer is not None and end-start-timer > stopped_seconds+2:
        return []
    if arrivals is not None:
        # The first sample at an exact cut precedes any stop at that distance.
        for point in points:
            if point.distance is not None:
                arrivals.setdefault(point.distance, point.time)
    return legs if any(leg.meters for leg in legs) else []


def extract_track(activity: dict, summary_data: dict, chart_data: dict, *, arrivals=None) -> list[Leg]:
    """Split valid movements at recorded kilometres. Gaps retain their original distances."""
    interval = bounds(activity, summary_data)
    if (not interval or not isinstance(chart_data, dict) or chart_data.get('detailsAvailable') is False
            or str(chart_data.get('activityId')) != str(activity['id']) or activity.get('isSauna')
            or activity.get('isRun') is False or 'treadmill' in str(activity.get('type','')).lower()):
        return []
    start, end = interval
    summary = summary_data['summaryDTO']
    try:
        local = finite(activity.get('distanceMeters'))
        total = finite(summary.get('distance', local))
        if total is None or not 0 < total <= _MAX_SPEED_MPS*(end-start):
            return []
        if local is not None and abs(total-local) > max(2, total*.001):
            return []
        points = _chart_points(chart_data, start)
        if 'geoPolylineDTO' in chart_data or 'polylineDTO' in chart_data:
            polyline = _polyline_points(chart_data, start, points)
            if any(a.position and b.position for a,b in pairwise(points)):
                points = _recover_positions(points, polyline, start, end)
            else:
                points = polyline
        return _track(points, start, end, total, finite(summary.get('duration')), arrivals)
    except (ValueError, TypeError, OverflowError):
        return []
