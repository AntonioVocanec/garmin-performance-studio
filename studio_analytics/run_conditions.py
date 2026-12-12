"""Reconstruct modelled conditions for one recorded run without exporting its track."""
from collections import defaultdict
from math import atan2, ceil, cos, degrees, floor, hypot, radians, sin
from time import time

from . import run_track, run_weather
from .health import finite

HOUR = 3600
# GPS can start/stop a few metres outside the first/last recorded sample.
MIN_COVERAGE = .95
CALM_KMH = .05


def _rounded(value, places=1):
    return None if value is None else round(value, places) or 0


def _report(activity, reason=None, status='unavailable'):
    return dict(ok=True, activityId=str(activity['id']), reason=reason,
                weather=dict(status=status, source=None, temp=None, humidity=None, rain=None,
                             wind=None, direction=None, gust=None),
                wind=dict(status=status, coverage=0, headMeters=0, crossMeters=0, tailMeters=0, calmMeters=0),
                segments=[])


def _vector(hour):
    """East, north components pointing *towards the source* of the wind, in km/h."""
    if hour.wind == 0:
        return 0., 0.
    if hour.wind is None or hour.direction is None:
        return None
    angle = radians(hour.direction)
    return hour.wind * sin(angle), hour.wind * cos(angle)


def _blend(a, b, fraction):
    if a is None or b is None:
        return None
    return a + (b-a)*fraction


def _wind_at(hours, stamp):
    t = floor(stamp/HOUR)*HOUR
    a, b = hours.get(t), hours.get(t+HOUR)
    if not a or not b:
        return None
    left, right = _vector(a), _vector(b)
    if left is None or right is None:
        return None
    # Interpolate components, never numeric bearings (e.g. 359° and 1°).
    fraction = (stamp-t)/HOUR
    vector = tuple(_blend(x, y, fraction) for x, y in zip(left, right))
    speed = _blend(a.wind, b.wind, fraction)
    # Opposite hourly winds can cancel at the midpoint. With less than a tenth
    # of the scalar speed left, neither the bearing nor calm is supported.
    if speed >= CALM_KMH and hypot(*vector) < max(CALM_KMH, .1 * speed):
        return None
    return vector


def _weather(hours, start, end):
    """Time-weighted instantaneous fields. Rain and gusts belong to the preceding hour."""
    samples = []
    for t in range(floor(start/HOUR)*HOUR, int(end)+1, HOUR):
        lo, hi = max(start, t), min(end, t+HOUR)
        if hi <= lo:
            continue
        left, right = hours.get(t), hours.get(t+HOUR)
        if not left or not right:
            return None
        mid = (lo+hi)/2
        fraction = (mid-t)/HOUR
        wind = _wind_at(hours, mid)
        samples.append(dict(weight=(hi-lo)/(end-start), rain=right.rain, gust=right.gust,
                            temp=_blend(left.temp, right.temp, fraction),
                            humidity=_blend(left.humidity, right.humidity, fraction),
                            wind=_blend(left.wind, right.wind, fraction),
                            east=wind[0] if wind else None, north=wind[1] if wind else None))
    if not samples:
        return None

    def average(key):
        if all(s[key] is not None for s in samples):
            return sum(s['weight'] * s[key] for s in samples)
        return None

    east, north = average('east'), average('north')
    direction = None
    if east is not None and hypot(east, north) >= CALM_KMH:
        direction = round(degrees(atan2(east, north))) % 360
    rain = sum(s['rain'] for s in samples) if all(s['rain'] is not None for s in samples) else None
    gust = max(s['gust'] for s in samples) if all(s['gust'] is not None for s in samples) else None
    fields = dict(temp=average('temp'), humidity=average('humidity'), wind=average('wind'),
                  rain=rain, gust=gust)
    if all(v is None for v in fields.values()):
        return None
    complete = (east is not None and all(v is not None for v in fields.values())
                and (direction is not None or fields['wind'] < CALM_KMH))
    return dict(status='available' if complete else 'partial', direction=direction,
                source=' / '.join(dict.fromkeys(hour.source for hour in hours.values())),
                **{k: _rounded(v) for k, v in fields.items()})


def _segments(report, legs, hours, total):
    by_km = defaultdict(list)
    for leg in legs:
        by_km[leg.km].append(leg)
    lengths = dict(headMeters=0., tailMeters=0., crossMeters=0., calmMeters=0.)
    all_km_covered = len(by_km) == ceil(total/1000)
    for km, parts in sorted(by_km.items()):
        expected = min(1000., total-1000*(km-1))
        if expected <= 0:
            continue
        meters = sum(p.meters for p in parts)
        seconds = sum(p.end-p.start for p in parts)
        head = cross = covered = 0.
        for leg in parts:
            vector = _wind_at(hours, (leg.start+leg.end)/2)
            if vector is None:
                continue
            east, north = vector
            bearing = radians(leg.heading)
            along = east*sin(bearing) + north*cos(bearing)
            side = abs(east*cos(bearing) - north*sin(bearing))
            speed = hypot(east, north)
            if speed < CALM_KMH:
                kind = 'calmMeters'
            elif abs(along) < .5*speed:
                kind = 'crossMeters'
            else:
                kind = 'headMeters' if along > 0 else 'tailMeters'
            lengths[kind] += leg.meters
            head += along * leg.meters
            cross += side * leg.meters
            covered += leg.meters
        if covered < MIN_COVERAGE * expected:
            all_km_covered = False
        hr_seconds = sum(p.end-p.start for p in parts if p.hr is not None)
        hr = (sum((p.end-p.start)*p.hr for p in parts if p.hr is not None)/hr_seconds
              if hr_seconds >= MIN_COVERAGE*seconds else None)
        ascent = (sum(p.ascent for p in parts) if all(p.ascent is not None for p in parts) else None)
        report['segments'].append(dict(
            km=km, meters=round(meters, 1), coverage=min(1., round(covered/expected, 5)),
            head=_rounded(head/covered) if covered else None,
            cross=_rounded(cross/covered) if covered else None,
            pace=round(1000*seconds/meters), hr=_rounded(hr, 0), ascent=_rounded(ascent)))
    fraction = min(1., sum(lengths.values()) / total)
    complete = fraction >= MIN_COVERAGE and all_km_covered
    report['wind'].update(status='available' if complete else 'partial' if fraction else 'unavailable',
                          coverage=round(fraction, 5), **{k: round(v, 1) for k,v in lengths.items()})


def _valid_source(response):
    if (response.get('ok') and response.get('freshness') != 'stale'
            and not response.get('partial') and isinstance(response.get('data'), dict)
            and not response['data'].get('pendingData')):
        return response['data']
    return {}


def conditions(activity, paths, read):
    """Read only the selected activity. Reuse the normal Garmin detail cache when possible."""
    if activity.get('type') not in ('running', 'trail_running', 'track_running') or activity.get('isSauna'):
        return _report(activity, 'Vanjski uvjeti prikazuju se za trčanja na otvorenom.', 'not_applicable')
    summary = _valid_source(read(*paths['summary']))
    interval = run_track.bounds(activity, summary)
    if not interval or interval[1] > time():
        return _report(activity, 'Nema potvrđenog vremena početka i završetka ovog trčanja.')
    start, end = interval
    total = finite(summary['summaryDTO'].get('distance')) or finite(activity.get('distanceMeters'))
    chart = _valid_source(read(*paths['chart']))
    legs = run_track.extract_track(activity, summary, chart)
    traced = sum(leg.meters for leg in legs)
    if (total and traced < MIN_COVERAGE*total and chart
            and chart.get('detailsAvailable') is not False and str(chart.get('activityId')) == str(activity['id'])):
        # Some devices supply GPS only as a separate polyline. Do not change the
        # original chart cache key used for the pace / pulse snapshot.
        path, params = paths['chart']
        geo = _valid_source(read(path, {**params, 'maxPolylineSize': 1200}))
        alternative = run_track.extract_track(activity, summary, geo)
        if sum(leg.meters for leg in alternative) > traced:
            legs = alternative
    mid = legs[len(legs)//2] if legs else None
    location = (mid.lat, mid.lon) if mid else run_track.location(summary)
    if not location:
        return _report(activity, 'Lokacija trčanja nije dostupna. Vrijeme i smjer vjetra nisu procijenjeni.')
    # One coarse area for the entire workout. No activity ID, route, or exact time in the query.
    hours = run_weather.history(round(location[0], 1), round(location[1], 1), start, end)
    report = _report(activity)
    weather = _weather(hours, start, end)
    if weather:
        report['weather'] = weather
    if legs and total and total > 0:
        _segments(report, legs, hours, total)
    notes = []
    if not weather:
        notes.append('Za vrijeme ovog trčanja nedostaje satni vremenski zapis.')
    elif weather['status'] == 'partial':
        notes.append('Dio vremenskih podataka nije dostupan.')
    if not legs:
        notes.append('Nema pouzdanog GPS traga sa smjerom i vremenom kretanja.')
    elif report['wind']['status'] == 'partial':
        notes.append('Vjetar je procijenjen samo na dijelu rute s usklađenim podacima.')
    elif weather and report['wind']['status'] == 'unavailable':
        notes.append('Nedostaje brzina ili smjer vjetra za rutu.')
    report['reason'] = ' '.join(notes) or None
    return report
