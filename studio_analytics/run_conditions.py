"""Reconstruct modelled conditions for one recorded run without exporting its track."""
from collections import defaultdict
from dataclasses import dataclass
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
                segments=[], halves=[], timerCoverage=None,
                insight=dict(activityId=str(activity['id']), temp=None, humidity=None, wind=None,
                             head=None, cross=None, coverage=0, pulseDelta=None, paceDelta=None,
                             similarPace=False, ascent=None, profile=None))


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


@dataclass(slots=True)
class _Section:
    """One aggregate for both measured kilometres and equal distance halves."""
    meters: float = 0.
    seconds: float = 0.
    stopped: float = 0.
    hr_seconds: float = 0.
    hr_sum: float = 0.
    ascent: float = 0.
    altitude_meters: float = 0.
    covered: float = 0.
    head: float = 0.
    cross: float = 0.

    def add(self, leg, wind, left=0., right=1.):
        fraction = right-left
        dt, meters = leg.seconds*fraction, leg.meters*fraction
        self.meters += meters
        self.seconds += dt
        if leg.hr is not None:
            self.hr_seconds += dt
            self.hr_sum += dt*(leg.hr + ((left+right)/2-.5)*leg.hr_change)
        if meters == 0:
            self.stopped += dt
            return
        if leg.ascent is not None:
            self.ascent += leg.ascent*fraction
            self.altitude_meters += meters
        if wind:
            self.covered += meters
            self.head += wind[0]*meters
            self.cross += wind[1]*meters

    def metrics(self, expected):
        motion = self.meters >= MIN_COVERAGE*expected and self.seconds > self.stopped
        pulse = self.hr_seconds/self.seconds if self.seconds else 0
        return dict(meters=round(self.meters, 1), expected=round(expected, 1),
                    motionCoverage=round(min(1., self.meters/expected), 5),
                    pulseCoverage=round(pulse, 5), stoppedSeconds=round(self.stopped, 1),
                    coverage=round(min(1., self.covered/expected), 5),
                    head=_rounded(self.head/self.covered) if self.covered else None,
                    cross=_rounded(self.cross/self.covered) if self.covered else None,
                    pace=round(1000*self.seconds/self.meters) if motion else None,
                    movingPace=round(1000*(self.seconds-self.stopped)/self.meters) if motion else None,
                    hr=_rounded(self.hr_sum/self.hr_seconds, 0) if motion and pulse >= MIN_COVERAGE else None,
                    ascent=_rounded(self.ascent) if self.altitude_meters >= MIN_COVERAGE*expected else None)


def _project(leg, hours, lengths):
    if not leg.meters or leg.heading is None:
        return None
    vector = _wind_at(hours, (leg.start+leg.end)/2)
    if vector is None:
        return None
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
    return along, side


def _segments(report, legs, hours, total, timer=None):
    """Split by recorded distance, including stops on the timer, never by list index."""
    by_km = defaultdict(_Section)
    halves = [_Section(), _Section()]
    climbs, observed = [0.]*4, [0.]*4
    route = _Section()
    lengths = dict(headMeters=0., tailMeters=0., crossMeters=0., calmMeters=0.)
    quarter = total/4
    for leg in legs:
        wind = _project(leg, hours, lengths)
        by_km[leg.km].add(leg, wind)
        route.add(leg, wind)
        # Interpolate time, pulse and altitude only within a validated interval.
        if not leg.meters:
            halves[int(leg.offset >= total/2)].add(leg, None)
            continue
        for i in range(4):
            left = max(0., (i*quarter-leg.offset)/leg.meters)
            right = min(1., ((i+1)*quarter-leg.offset)/leg.meters)
            if right <= left:
                continue
            halves[i//2].add(leg, wind, left, right)
            if leg.rise is not None:
                climbs[i] += leg.rise*(right-left)
                observed[i] += leg.meters*(right-left)

    all_km_covered = len(by_km) == ceil(total/1000)
    for km, section in sorted(by_km.items()):
        expected = min(1000., total-1000*(km-1))
        if expected <= 0 or not section.meters:
            all_km_covered = False
            continue
        if section.covered < MIN_COVERAGE*expected:
            all_km_covered = False
        report['segments'].append(dict(km=km, **section.metrics(expected)))
    fraction = min(1., route.covered/total)
    complete = fraction >= MIN_COVERAGE and all_km_covered
    report['wind'].update(status='available' if complete else 'partial' if fraction else 'unavailable',
                          coverage=round(fraction, 5), **{k: round(v, 1) for k,v in lengths.items()})

    insight = report['insight']
    insight.update(coverage=report['wind']['coverage'], ascent=route.metrics(total)['ascent'])
    if complete:
        insight.update(head=_rounded(route.head/route.covered), cross=_rounded(route.cross/route.covered))
    if all(length >= MIN_COVERAGE*quarter for length in observed):
        insight['profile'] = [_rounded(100*rise/length, 2) for rise,length in zip(climbs,observed)]

    timer_coverage = min(1., route.seconds/timer) if timer else None
    report['timerCoverage'] = _rounded(timer_coverage, 5)
    if total < 1000:
        return
    first, second = report['halves'] = [h.metrics(total/2) for h in halves]
    if complete and all(h.covered >= MIN_COVERAGE*total/2 for h in halves):
        insight['halfWind'] = [_rounded(v/h.covered) for h in halves for v in (h.head, h.cross)]
    if timer_coverage is not None and timer_coverage < MIN_COVERAGE:
        return
    if first['pace'] is not None and second['pace'] is not None:
        delta = second['pace']-first['pace']
        # Check both clocks before rounding the two displayed paces.
        elapsed = [1000*h.seconds/h.meters for h in halves]
        moving = [1000*(h.seconds-h.stopped)/h.meters for h in halves]
        similar = all(abs(b-a) <= 10+1e-8 for a,b in (elapsed,moving))
        insight.update(paceDelta=delta, similarPace=similar)
    if first['hr'] is not None and second['hr'] is not None:
        insight['pulseDelta'] = second['hr']-first['hr']


def _valid_source(response):
    if (response.get('ok') and response.get('freshness') != 'stale'
            and not response.get('partial') and isinstance(response.get('data'), dict)
            and not response['data'].get('pendingData')):
        return response['data']
    return {}


def conditions(activity, paths, read, local=None, *, retry=False, connect=None):
    """Read only the selected activity. Reuse the normal Garmin detail cache when possible."""
    if activity.get('type') not in ('running', 'trail_running', 'track_running') or activity.get('isSauna'):
        return _report(activity, 'Vanjski uvjeti prikazuju se za trčanja na otvorenom.', 'not_applicable')
    from .run_wind_cache import WindHistory
    cache = WindHistory(local, activity) if getattr(local,'folder',None) else None

    def request(path, params):
        try:
            reply = read(path,params,True) if retry else read(path,params)
            if (connect and path == paths['chart'][0] and not reply.get('ok')
                    and reply.get('status') == 404):
                reply = connect(str(activity['id']), params)
        except (TimeoutError,OSError):
            reply = {'ok':False,'status':503}
        # Garmin may retain ok=True on a stale snapshot during a quota cooldown.
        data = reply.get('data')
        stale = (reply.get('freshness') == 'stale' and isinstance(data,dict)
                 and str(data.get('activityId')) == str(activity['id']))
        temporary = (not reply.get('ok') or stale) and reply.get('status') in (408,429,500,502,503,504)
        return _valid_source(reply),temporary

    summary, offline = request(*paths['summary'])
    if offline and cache:
        saved = cache.offline(_report(activity))
        if saved:
            return saved
    interval = run_track.bounds(activity, summary)
    if not interval or interval[1] > time():
        return _report(activity, 'Nema potvrđenog vremena početka i završetka ovog trčanja.')
    start, end = interval
    total = finite(summary['summaryDTO'].get('distance')) or finite(activity.get('distanceMeters'))
    chart, offline = request(*paths['chart'])
    if offline and cache:
        saved = cache.offline(_report(activity))
        if saved:
            return saved
    legs = run_track.extract_track(activity, summary, chart)
    traced = sum(leg.meters for leg in legs)
    if (total and traced < MIN_COVERAGE*total and chart
            and chart.get('detailsAvailable') is not False and str(chart.get('activityId')) == str(activity['id'])):
        # Some devices supply GPS only as a separate polyline. Do not change the
        # original chart cache key used for the pace / pulse snapshot.
        path, params = paths['chart']
        geo, _ = request(path, {**params, 'maxPolylineSize': 1200})
        alternative = run_track.extract_track(activity, summary, geo)
        if sum(leg.meters for leg in alternative) > traced:
            legs = alternative
    return from_track(activity, summary, chart, legs, interval, total, local, cache, retry)


def from_track(activity, summary, chart, legs, interval, total, local, cache, retry, *, current=None):
    """Shared regional and per-segment weather after validating the source clock and track."""
    start, end = interval
    mid = legs[len(legs)//2] if legs else None
    location = (mid.lat, mid.lon) if mid else run_track.location(summary)
    if not location:
        return _report(activity, 'Lokacija trčanja nije dostupna. Vrijeme i smjer vjetra nisu procijenjeni.')
    # One coarse area for the entire workout. No activity ID, route, or exact time in the query.
    area = round(location[0],1),round(location[1],1)
    if cache and legs:
        hours = cache.history(area,start,end,legs,retry,current=current)
    else:
        hours = run_weather.history(*area,start,end,**({'retry':True} if retry else {}))
    if current and not current():
        return _report(activity, 'Podaci su se promijenili. Ponovno otvori trčanje.')
    report = _report(activity)
    weather = _weather(hours, start, end)
    if weather:
        report['weather'] = weather
        report['insight'].update({key: weather[key] for key in ('temp', 'humidity', 'wind')})
    if legs and total and total > 0:
        _segments(report, legs, hours, total, finite(summary['summaryDTO'].get('duration')))
    if local and legs:
        source = dict(legs=legs, timer=finite(summary['summaryDTO'].get('duration')),
                      recordedSeconds=sum(leg.seconds for leg in legs), start=start, end=end, duration=end-start)
        local.track(activity, source, chart, report['segments'])
        if hasattr(local,'weather'):
            local.weather(activity,weather)
        if hasattr(local,'read'):
            report['insight']['metricsUpdated']=local.read(activity).get('updated')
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
    if cache and cache.saved:
        cache.remember(report)
        report['windCache'] = 'local' if cache.hit else 'saved'
    report['reason'] = ' '.join(notes) or None
    return report
