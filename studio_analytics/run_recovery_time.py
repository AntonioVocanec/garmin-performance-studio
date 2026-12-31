"""Attribute a post-exercise Garmin reading to exactly one recorded finish."""
from datetime import UTC, datetime, timedelta
import json
import re

from .mcp_activity_details import num
from . import daily_source_archive as archive, period_archive_retention as retention
from . import mcp_activity_refresh, run_insights_fit
from .run_archive import LocalRuns


_WINDOW = timedelta(seconds=120)


def _instant(value, zone):
    # The MCP and snapshots both identify *local* wall times. A date alone
    # or the repeated / skipped hour without its offset is not an instant.
    if not isinstance(value, str) or not re.fullmatch(
            r'\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)?', value):
        return None
    try:
        local = datetime.fromisoformat(value)
    except ValueError:
        return None
    if local.tzinfo is None:
        local = local.replace(tzinfo=zone)
        if local.utcoffset() != local.replace(fold=1).utcoffset():
            return None
    at = local.astimezone(UTC)
    if at.astimezone(zone).replace(tzinfo=None) == local.replace(tzinfo=None):
        return at


def _end(start, elapsed, day, zone):
    seconds = num(elapsed, .001, 604800)
    at = _instant(start, zone)
    if at is not None and seconds is not None and start[:10] == day:
        # Elapsed time includes any pauses and may span a timezone transition.
        return at + timedelta(seconds=seconds)


def _competes(key, day, sport, timer, raw, at, zone, lookup):
    try:
        snapshot = json.loads(raw or '{}')
    except (ValueError, TypeError):
        snapshot = None
    valid = (isinstance(snapshot, dict) and str(snapshot.get('id')) == str(key)
             and snapshot.get('type') == sport and str(snapshot.get('date'))[:10] == day)
    start = snapshot['date'] if valid else None
    if valid:
        finish = _end(start, snapshot.get('elapsedSeconds'), day, zone)
        if finish is not None:
            return at - _WINDOW <= finish <= at

    # A timer omits pauses. It can disprove a finish, never establish one.
    # For unknown elapsed times retain ambiguous candidates on the local
    # day(s) of the matching window, not every incomplete record all week.
    first_day = (at - _WINDOW).astimezone(zone).date().isoformat()
    begin = _instant(start, zone)
    if begin is not None:
        minimum = num(timer, 0, 604800) or num(snapshot.get('durationSeconds'), 0, 604800) or 0
        earliest = begin + timedelta(seconds=minimum)
        if earliest > at:
            return False
        day = earliest.astimezone(zone).date().isoformat()
    if day < first_day:
        return False
    # The recent-activity feed may have only the timer. Resolve that
    # uncertainty from the same account's verified local summary, if any.
    other = lookup(key) if lookup else None
    return other is None or at - _WINDOW <= other <= at


def finish(run, zone):
    day = run['day']
    summary = run.get('summaryDTO') or {}
    if summary.get('elapsedDuration') is not None:
        return _end(summary.get('startTimeLocal'), summary['elapsedDuration'], day, zone)
    return _end(run.get('date'), run['s'].get('elapsedSeconds'), day, zone)


def archived_hours(core, scope, run):
    """Resolve at read time, so newly imported activities can invalidate an old match."""
    zone = getattr(core, 'LOCAL_TZ', None)
    if zone is None:
        return None
    try:
        end = finish(run, zone)
        if end is None:
            return None
        days = {t.astimezone(zone).date().isoformat() for t in (end, end + _WINDOW)}
        readings = []
        for day in sorted(days):
            daily = archive.read_day(retention.root(), core.ARCHIVE_PATH, scope,
                                     day=day, source='postExerciseRecovery', zone=zone)
            readings.extend(daily.get('mcp', {}).get('readings', {}).get('value', []))
        if readings:
            with core.archive_connection() as db:
                def lookup(key):
                    row = mcp_activity_refresh._current(db, key)
                    if not row:
                        return None
                    saved = LocalRuns(core.ARCHIVE_PATH).read(row)
                    bound = mcp_activity_refresh.bound_record(saved, scope)
                    dto = run_insights_fit.summary_for(row, bound)
                    return _end(dto.get('startTimeLocal'), dto.get('elapsedDuration'), row['date'], zone)
                return matched_hours(db, run, readings, zone, lookup=lookup)
    except (OSError, ValueError, TypeError, KeyError, OverflowError):
        return None
    return None


def matched_hours(db, run, readings, zone, *, lookup=None):
    """Return the single matching archived hour count, or None on uncertainty."""
    if not isinstance(readings, list) or not readings or zone is None:
        return None
    try:
        day = run['day']
        end = finish(run, zone)
        if end is None:
            return None
        match = None
        for row in readings:
            if not isinstance(row, dict) or row.get('context') != 'AFTER_POST_EXERCISE_RESET':
                continue
            at = _instant(row.get('timestampLocal'), zone)
            if at is None or not end <= at <= end + _WINDOW:
                continue
            hours = num(row.get('recoveryHours'), 0, 168)
            if match is not None or hours is None:
                return None
            match = at, hours
        if not match:
            return None

        at, hours = match
        # The snapshot contract permits up to seven days of elapsed time.
        # Look across midnight and all sports, comparing finishes, not starts.
        first = (at - _WINDOW - timedelta(days=7)).astimezone(zone).date().isoformat()
        last = at.astimezone(zone).date().isoformat()
        selected = False
        for key, date, sport, timer, raw in db.execute("""
                SELECT a.activity_id, a.activity_date, a.sport, a.duration_seconds, s.data_json
                FROM activities a LEFT JOIN analytics_activity_snapshots s
                  ON s.activity_id=a.activity_id
                WHERE a.activity_date BETWEEN ? AND ?""", (first, last)):
            if str(key) == str(run['id']):
                if selected or date != day or sport != run['type']:
                    return None
                selected = True
                continue
            if _competes(key, date, sport, timer, raw, at, zone, lookup):
                return None
        return hours if selected else None
    except (ValueError, KeyError, TypeError, OverflowError):
        return None
