"""Join verified Studio measurements in memory. Never send a track to a weather provider."""
from time import time

from . import mcp_rich_passive, run_conditions, run_gps_view, run_insights_fit, run_track
from .mcp_activity_details import RICH_FIT_MAX_SECONDS
from .mcp_activity_refresh import bound_record
from .run_section_sources import OUTDOOR
from .run_wind_cache import WindHistory


def _uses_mcp(run, data):
    return (run.get('type') in OUTDOOR and not run.get('isSauna')
            and 'mcpActivity' in data and not (data.get('multisport') or {}).get('track'))


def _source(core, run, scope, data):
    """Only matching archive, profile, day, sport, measured duration and distance."""
    if not scope or not run.get('distanceMeters') or not run.get('durationSeconds'):
        return None
    mcp = bound_record(data, scope)
    dto = run_insights_fit.summary_for(run, mcp)
    if not dto:
        return None
    summary = dict(activityId=run['id'], summaryDTO=dto)
    interval = run_track.bounds(run, summary)
    if not interval or interval[1] > time():
        return None
    gps = run_gps_view.record(core.ARCHIVE_PATH, scope, dict(id=run['id'], day=run['date'][:10]))
    return mcp, summary, interval, gps


def _gps_only(run, mcp):
    state = (mcp['attempts'].get('fit') or {}).get('state')
    return state in ('confirmed-absent', 'bounded') or run['durationSeconds'] > RICH_FIT_MAX_SECONDS


def ready(core, run, data):
    """Tri-state for the existing weather queue. None keeps the legacy path."""
    if not _uses_mcp(run, data):
        return None
    _, scope = mcp_rich_passive.context(core)
    source = _source(core, run, scope, data)
    if not source or run_gps_view.status(source[3]) != 'recorded':
        return False
    mcp = source[0]
    state = (mcp['attempts'].get('fit') or {}).get('state')
    return (state == 'verified' and bool(mcp.get('fitTrace'))) or _gps_only(run, mcp)


def _join(run, mcp, gps):
    """Use UTC instants, never relative chart indices or the projected map shape."""
    chart = run_insights_fit.verified_chart(run, mcp)
    if not chart:
        if not _gps_only(run, mcp):
            return None
        # The existing track validator requires a full uninterrupted trace and
        # checks duration, distance and speed before accepting GPS-only distances.
        return dict(activityId=run['id'], geoPolylineDTO=[
            dict(time=stamp, lat=lat, lon=lon) for stamp, lat, lon in gps['points']])
    positions = {stamp: (lat, lon) for stamp, lat, lon in gps['points']}
    descriptors = chart['metricDescriptors']
    for key in ('latitude', 'longitude'):
        descriptors.append(dict(key=key, unit='deg', metricsIndex=len(descriptors)))
    for row in chart['activityDetailMetrics']:
        values = row['metrics']
        values.extend(positions.get(values[0]*1000, (None, None)))
    return chart


def _save_wind(run, store, mcp, chart, report):
    # Keep every existing measurement. A second derivation of pace from GPS
    # legs would shift the FIT start and change pulse, time and ascent.
    heads = {s['km']: s for s in report['segments'] if s['expected'] >= 1000
             and s['coverage'] >= run_conditions.MIN_COVERAGE and s['head'] is not None}
    existing = {s['km'] for s in store.read(run).get('km', [])}
    missing = heads.keys() - existing
    measured = {}
    if missing and chart.get('metricDescriptors'):
        trace = mcp['fitTrace']
        start, end = trace['startGmt'], trace['endGmt']
        if abs(end-start-run['durationSeconds']) < 1:
            points = run_insights_fit._points(chart, start, end, run['distanceMeters'])
            if points:
                measured = {k['km']: k for k in run_insights_fit._kilometers(points, run['distanceMeters'])}
    rows = []
    for km, segment in heads.items():
        row = dict(km=km, head=segment['head'])
        if km in missing:
            row.update(measured.get(km, dict(coverage=segment['motionCoverage'])))
        rows.append(row)
    if rows:
        store.update(run, km=rows)
    store.weather(run, report['weather'])
    report['insight']['metricsUpdated'] = store.read(run).get('updated')


def for_run(core, run, store, *, retry=False, allowed=None):
    """Process a single bound outdoor run for both the detail view and the weather queue."""
    if run.get('type') not in OUTDOOR or run.get('isSauna'):
        return None
    data = store.read(run)
    if not _uses_mcp(run, data):
        return None
    client, scope = mcp_rich_passive.context(core)
    source = _source(core, run, scope, data)
    if not source:
        return run_conditions._report(run, 'Za ovo trčanje još nema potvrđenog sažetka.')
    if data.get('windForgotten') and (not retry or allowed):
        return run_conditions._report(run, 'Lokalna kopija vremena je obrisana. Možeš je ponovno dohvatiti.')
    mcp, summary, interval, gps = source
    status = run_gps_view.status(gps)
    if status != 'recorded':
        reason = ('Ovo trčanje nema GPS zapis.' if status == 'no_gps'
                  else 'GPS zapis za ovo trčanje još nije dostupan.')
        return run_conditions._report(run, reason)
    chart = _join(run, mcp, gps)
    if chart is None:
        return run_conditions._report(run, 'Čekam potvrđene podatke sa sata za izračun vjetra.')
    legs = run_track.extract_track(run, summary, chart)
    if not legs:
        return run_conditions._report(run, 'Nema dovoljno usklađenih podataka o položaju i vremenu kretanja.')

    def current():
        return ((allowed is None or allowed())
                and mcp_rich_passive.verified_scope(core, client) == scope)

    cache = WindHistory(store, run)
    report = run_conditions.from_track(run, summary, chart, legs, interval, run['distanceMeters'],
                                       None, cache, retry, current=current)
    if report['segments'] and current():
        _save_wind(run, store, mcp, chart, report)
    if data.get('windForgotten') and cache.saved and current():
        store.update(run, windForgotten=False)
    return report
