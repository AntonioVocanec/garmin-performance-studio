"""Process-local bounded telemetry. Only program-defined labels enter the report."""
from collections import deque
from contextvars import ContextVar
from contextlib import closing
import os
import sqlite3
from datetime import date, datetime, timedelta, timezone
from threading import Lock
from time import monotonic
from uuid import uuid4

from studio_history import HourlyHistory

history = HourlyHistory()
request_id = ContextVar('studio_request_id', default=None)
_started = monotonic()
_lock = Lock()
_metrics = {}
_recent = deque(maxlen=64)


def observe(label, elapsed=0., *, error=False, threshold=.25):
    ms = round(1000 * elapsed, 2)
    history.observe(label, ms, error, elapsed >= threshold)
    with _lock:
        item = _metrics.setdefault(label, [0, 0., 0.])
        item[0] += 1
        item[1] += ms
        item[2] = max(item[2], ms)
        if error or elapsed >= threshold:
            _recent.append(dict(at=datetime.now(timezone.utc).isoformat(timespec='seconds'),
                                operation=label, ms=ms, requestId=request_id.get(), error=error))


def snapshot():
    with _lock:
        return {'uptimeSeconds': int(monotonic()-_started),
                'operations': {k:dict(count=n, meanMs=round(total/n,2), maxMs=peak)
                               for k,(n,total,peak) in _metrics.items()}, 'recent':list(_recent)}


class RequestTiming:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or not scope['path'].startswith('/api/'):
            return await self.app(scope, receive, send)
        ident = uuid4().hex
        token = request_id.set(ident)
        started = monotonic()
        status = 500

        async def send_with_id(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
                route = getattr(scope.get('route'), 'path', 'unmatched')
                observe('headers '+route, monotonic()-started, threshold=1.)
                headers = message.setdefault('headers', [])
                headers.append((b'x-request-id', ident.encode()))
                if not any(key.lower() == b'cache-control' for key, _ in headers):
                    headers.append((b'cache-control', b'private, no-store'))
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        finally:
            # Starlette's registered route template has no actual IDs or query values.
            route = getattr(scope.get('route'), 'path', 'unmatched')
            observe('api '+route, monotonic()-started, error=status>=500, threshold=1.)
            request_id.reset(token)

# Only bounded, anonymous source metadata goes into the local diagnostics snapshot.
DASHBOARD = set("""profile dailySummaries sleep bodyBatteryIntraday heartRate hrv hydration spo2
fitnessAge heartRateZones wellnessActivity sleepHistory bodyBattery stress steps activities
garminTraining activityDetail activityWorkout runnaCalendar runnaArchive""".split())
_sources = {}
_source_lock = Lock()


def _stamp(value):
    try:
        stamp = datetime.fromisoformat(value)
        if stamp.tzinfo:
            return stamp.astimezone(timezone.utc).isoformat(timespec='seconds')
    except (ValueError, TypeError, OverflowError):
        pass


TREND_SOURCES = {'hrv', 'bodyBattery', 'stress', 'steps', 'sleepHistory', 'dailySummaries'}


def observe_sources(sources, started, readings=None, today=None):
    """Only receive dates attributed before the dashboard merges its trends."""
    if not isinstance(sources, dict):
        return
    now = datetime.now(timezone.utc)
    readings = readings or {}
    for name in DASHBOARD.intersection(sources):
        item = sources[name]
        if not isinstance(item, dict):
            continue
        retry = item.get('retryAfter')
        timed = type(retry) in (float, int) and retry > 0
        status = item.get('status')
        # A local recovery wait may carry a real 503/504 rather than a rate refusal.
        limited = status == 429 or (status is None and timed)
        deadline = None
        if timed:
            try:
                deadline = (now + timedelta(seconds=retry)).isoformat(timespec='seconds')
            except OverflowError:
                pass
        state = ('disabled' if item.get('configured') is False else
                 'pending' if item.get('pending') else 'limited' if limited else
                 'error' if not item.get('ok') else 'stale' if item.get('freshness') == 'stale' else
                 'partial' if item.get('partial') else 'empty' if item.get('count') == 0 else 'ok')
        detail = {}
        if name == 'runnaArchive':
            detail['lastChecked'] = now.isoformat(timespec='seconds')
        if name in TREND_SOURCES and today:
            try:
                detail = _series(today, readings.get(name, []), success=item.get('fetchedAt') if state in ('ok', 'empty') else None)
                detail['coverage'] = detail.pop('state')
                detail.pop('lastSuccess')
                detail.pop('retryAfterUtc')
            except (ValueError, TypeError):
                detail = {'coverage': 'unavailable'}
        with _source_lock:
            previous, old = _sources.get(name, (-1, {}))
            if started < previous:
                continue
            if not detail.get('lastReading') and old.get('lastReading') and state != 'disabled':
                for key in ('lastReading', 'coverage', 'gaps'):
                    detail[key] = old.get(key)
            success = old.get('lastSuccess') if state != 'disabled' else None
            if state in ('ok', 'empty'):
                success = max(success or '', _stamp(item.get('fetchedAt')) or '') or None
            _sources[name] = started, dict(**detail, state=state, lastSuccess=success,
                retryAfterUtc=deadline)


def _series(today, dates, *, daily=True, success=None, state=None, retry=None):
    days = {date.fromisoformat(d) for d in dates if d and d <= str(today)}
    last = max(days, default=None)
    gaps = []
    if daily and last:
        low = max(min(days), today - timedelta(days=7))
        gaps = [str(d) for i in range((last-low).days) if (d := low + timedelta(days=i)) not in days]
    return dict(state=state or ('current' if last == today else 'no_reading' if not daily
                                 else 'late' if last else 'no_reading' if _stamp(success) else 'unknown'),
                lastReading=str(last) if last else None, gaps=gaps,
                lastSuccess=_stamp(success), retryAfterUtc=retry)


def freshness(core, state):
    """Worker thread only. No sync.read(), network calls, backfill or schema setup."""
    from studio_analytics import chronic_snapshot, status_history, period_archive_retention as retention
    from studio_analytics import native_performance_history as native, vo2_dated_archive as vo2
    from studio_analytics.native_performance_observations import with_observations
    from studio_analytics.training_log import _measured_load
    today = core.iso_today()
    now = datetime.now(timezone.utc)
    with _source_lock:
        starts = {k: value[0] for k, value in _sources.items()}
        rows = {k: dict(_sources.get(k, (None, {'state': 'unknown'}))[1]) for k in DASHBOARD}
    for name, row in rows.items():
        started = starts.get(name, 0)
        stamp = row.get('lastChecked') if name == 'runnaArchive' else row.get('lastSuccess')
        if stamp and row['state'] in ('ok', 'empty'):
            last = datetime.fromisoformat(stamp)
            # Profile HR zones have no calendar day. Use the same freshness window
            # as their source; a midnight two seconds after a read is not a failure.
            stale = ((now-last).total_seconds() >= core._source_ttl(name) if name == 'heartRateZones'
                     else last.astimezone(core.LOCAL_TZ).date() < today)
            if stale:
                row['state'] = 'stale'
        if row.get('state') == 'pending' and monotonic() - started > 300:
            row['state'] = 'stale'
        if row.get('coverage') == 'current' and row.get('lastReading') != str(today):
            row['coverage'] = 'late'

    def probe(name, read):
        try:
            rows[name] = read()
        except Exception:
            rows[name] = {'state': 'unavailable'}

    def synced(sync, dates, stamp, daily=True):
        scope = 'garmin-connect-readiness' if sync is state.readiness else 'garmin-connect-hill'
        retry = max(sync.retry - monotonic(), core._cooldown(scope))
        status = 'running' if sync.running else 'error' if sync.error else None
        if not status and stamp and (now - datetime.fromisoformat(stamp)).total_seconds() > 3600:
            status = 'stale'
        return _series(today, dates, success=stamp, daily=daily, state=status,
                       retry=(now + timedelta(seconds=retry)).isoformat(timespec='seconds') if retry > 0 else None)

    ready = state.readiness.data or {}
    hill = state.hill.data or {}
    probe('acute', lambda: synced(state.readiness, (r['date'] for r in _measured_load(ready, today)), ready.get('syncedAt')))
    probe('readiness', lambda: synced(state.readiness, (r['date'] for r in ready.get('days', [])
          if any(v.get('primary') and v.get('score') is not None and not v.get('conflict') for v in r['readings'])), ready.get('syncedAt')))

    def hill_metric(key):
        if not retention.account_ok(retention.root(), core.ARCHIVE_PATH, hill):
            return {'state': 'unavailable'}
        if key == 'vo2':
            history = vo2.read_window(vo2.private_destination(), str(today), 365, today=str(today))['history']
            dates = [d['date'] for d in history if d['value'] is not None]
        else:
            dates = [d['date'] for d in hill['days'] if d.get('score') is not None]
        def utc_epoch(value):
            if type(value) not in (int, float) or not value > 0:
                return None
            try:
                return datetime.fromtimestamp(value, timezone.utc).isoformat(timespec='seconds')
            except (OSError, OverflowError, ValueError):
                return None

        stamp = hill.get('updated')
        if key == 'vo2':
            # A successful Hill read does not prove that the separate VO2 request succeeded.
            stamp = utc_epoch(hill.get('vo2LastSuccess', hill.get('vo2Checked')))
        result = synced(state.hill, dates, stamp, daily=False)
        if key == 'vo2':
            result['lastChecked'] = utc_epoch(hill.get('vo2LastAttempt', hill.get('vo2Checked')))
            if hill.get('vo2Outcome') in ('ok', 'empty', 'unavailable'):
                result['sourceOutcome'] = hill['vo2Outcome']
        if key == 'vo2' and (sync := getattr(state, 'activity_sync', None)):
            with sync.lock:
                job = sync.state.get('vo2Checks', {}).get(str(today), {}).copy()
            if job.get('status') in ('pending', 'empty', 'error', 'limited', 'confirmed'):
                result['runCheck'] = job['status']
                if job.get('checked'):
                    result['runCheckedAt'] = datetime.fromtimestamp(job['checked'], timezone.utc).isoformat(timespec='seconds')
        issues = hill.get('issues') or []
        if ((vo2.has_source_issue(issues) and hill.get('vo2Outcome') != 'empty' if key == 'vo2' else issues)
                and result['state'] not in ('running', 'error')):
            result['state'] = 'partial'
        return result

    for key in ('hill', 'vo2'):
        probe(key, lambda: hill_metric(key))

    def load(key):
        job = state.load_ratio_history
        archive = job.archive
        data, checked = archive.read_with_check()
        last_check = _stamp(checked) or max((_stamp(v['checkedAt']) for v in data.values()), default=None)
        if key == 'ratio':
            dates = [d for d, v in data.items() if v['ratio'] is not None]
            stamp = max((_stamp(data[d]['checkedAt']) for d in dates), default=None)
        else:
            # A sealed historical point has no fetch timestamp. Only the private
            # companion records receipt of a dated Chronic value, independently of Ratio.
            daily, stamp = archive.read_chronic(today)
            dates = [v['date'] for v in chronic_snapshot.view(today, today)['chronicObservations']]
            dates.extend(str(d) for d in daily)
        wait = max(job.retry_at, job.request_after, job.recheck.get(today, 0))
        if str(today) in data:
            wait = max(wait, datetime.fromisoformat(data[str(today)]['checkedAt']).timestamp() + job.recheck_after(today))
        status = ('disabled' if not job.enabled else 'running' if job.running() else
                  job.state if job.state in ('contract_missing', 'archive_error', 'rate_limited', 'backoff') else
                  'offline' if not job.available() else 'contract_missing' if not job.contract_available() else
                  'no_reading' if str(today) in data and str(today) not in dates else None)
        result = _series(today, dates, state=status, success=stamp,
            retry=datetime.fromtimestamp(wait, timezone.utc).isoformat(timespec='seconds') if wait > job.clock() else None)
        result['lastChecked'] = last_check
        return result

    for key in ('ratio', 'chronic'):
        probe(key, lambda: load(key))
    probe('status', lambda: _series(today, (v['date'] for v in status_history.window(core.ARCHIVE_PATH, today, today)
        if v['code'] not in ('UNKNOWN', 'NO_STATUS'))))

    def performance(metric):
        key = 'GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH'
        snap, stamp = native.read_snapshot(os.environ.get(key) or core.ENV.get(key), checkout=core.ROOT)
        if not snap or snap['through'] > str(today):
            return {'state': 'unavailable'}
        journal_error = False
        try:
            merged = with_observations(core, snap, stamp, metric)
        except (OSError, ValueError, UnicodeError, RuntimeError):
            journal_error = True
            merged = snap
        result = _series(today, (v['date'] for v in native.window(merged, metric, today)['rows']))
        if journal_error:
            result['journal'] = 'unavailable'
        return result

    for key in ('endurance', 'tolerance'):
        probe(key, lambda: performance(key))

    # Single, read-only connection. No archive setup, diary content or patient identifiers.
    manual = {
        'food': 'SELECT MAX(entry_date) FROM nutrition_food_log_entries WHERE voided=0 AND entry_date<=?',
        'lab': 'SELECT MAX(report_date) FROM blood_lab_reports WHERE report_date<=?',
        'recipes': 'SELECT 1 FROM nutrition_recipes LIMIT 1',
        'catalog': 'SELECT 1 FROM nutrition_foods LIMIT 1',
        'stock': 'SELECT 1 FROM nutrition_inventory_lots LIMIT 1',
        'inventory': 'SELECT 1 FROM nutrition_inventory_transactions LIMIT 1',
    }
    try:
        with closing(sqlite3.connect(core.ARCHIVE_PATH.as_uri() + '?mode=ro', uri=True, timeout=.1)) as db:
            def local(query):
                if '?' not in query:
                    db.execute(query).fetchone()
                    return {'state': 'manual'}
                day = db.execute(query, (str(today),)).fetchone()[0]
                return _series(today, [day], daily=False, state='manual')

            for name, query in manual.items():
                probe(name, lambda: local(query))
    except sqlite3.Error:
        rows.update({name: {'state': 'unavailable'} for name in manual})
    return rows
