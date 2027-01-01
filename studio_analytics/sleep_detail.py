"""Confirmed detail from the existing, dated MCP sleep observation.

No request is made here. Keep the legacy daily summary independently readable.
GMT samples retain their absolute time even when a night crosses a DST fold.
"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import re

from . import daily_source_archive as archive, period_archive_retention as retention
from .overview_series import sleep_interval, _stamp

_ENUM = re.compile(r'[A-Z][A-Z_0-9]{0,62}')
_QUALITY = ('overall', 'totalDuration', 'stress', 'awakeCount', 'restlessness',
            'deepPercentage', 'lightPercentage', 'remPercentage')
_CODES = ('sleepScoreFeedback', 'sleepScoreInsight', 'hrvStatus', 'breathingDisruptionSeverity')
_METRICS = {
    'avgSleepStress': archive.PCT, 'awakeCount': archive.COUNT,
    'restlessMomentsCount': archive.COUNT, 'restingHeartRate': archive.RATE,
    'bodyBatteryChange': (-100, 100), 'avgOvernightHrv': (1, 1000),
    'lowestSpO2Value': (1, 100), 'lowestRespirationValue': (1, 180),
    'avgSkinTempDeviationC': (-20, 20),
}
_FEEDBACK = ('feedback', 'trainingFeedback', 'sleepHistoryAdjustment', 'hrvAdjustment', 'napAdjustment')
_NEED = {'actual': (1, 1440), 'baseline': (1, 1440)}
_ALIGNMENT = {
    'optimalSleepWindowStartMins': (-1440, 2880),
    'optimalSleepWindowEndMins': (-1440, 2880),
    'optimalSleepWindowMidpointMins': (-1440, 2880),
    'lastSleepMidpointMins': (-1440, 2880),
    'sleepNeedBaselineMins': (1, 1440),
}
# Wire name, UTC key, value key, measured domain. Nulls and Garmin sentinel
# values are gaps. Never extend the nearest measurement across a gap in time.
_SIGNALS = {
    'heartRate': ('sleepHeartRate', 'startGMT', 'value', archive.RATE),
    'battery': ('sleepBodyBattery', 'startGMT', 'value', archive.PCT),
    'stress': ('sleepStress', 'startGMT', 'value', archive.PCT),
    'hrv': ('hrvData', 'startGMT', 'value', (1, 1000)),
    'respiration': ('wellnessEpochRespirationDataDTOList', 'startTimeGMT', 'respirationValue', (1, 180)),
    'oxygen': ('wellnessEpochSPO2DataDTOList', 'epochTimestamp', 'spo2Reading', (1, 100)),
    'restless': ('sleepRestlessMoments', 'startGMT', 'value', (0, 1000)),
    'breathing': ('breathingDisruptionData', 'startGMT', 'value', (0, 100)),
    'levels': ('sleepLevels', 'startGMT', 'activityLevel', (0, 3)),
}
_INTERVALS = ('levels', 'breathing')


def _dict(value):
    return value if isinstance(value, dict) else {}


def _code(value):
    return isinstance(value, str) and _ENUM.fullmatch(value) is not None


def _owned(item, scope):
    return all(not isinstance(v, bool) and isinstance(v, (int, str)) and
               sha256(str(v).encode()).hexdigest() == scope[1]
               for key in ('userProfilePK', 'userProfilePk', 'userProfileId', 'ownerId', 'profileId')
               if (v := item.get(key)) is not None)


def _millis(value):
    ms = _stamp(value)
    if ms is not None or not isinstance(value, str) or 'T' not in value:
        return ms
    try:
        # Unzoned provider strings here come from *GMT fields only*.
        stamp = datetime.fromisoformat(value)
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        return round(stamp.timestamp() * 1000)
    except (ValueError, OverflowError, OSError):
        return None


def _pick(data, numbers, labels):
    return ({k: data[k] for k, bounds in numbers.items() if archive._number(data.get(k), bounds)}
            | {k: data[k] for k in labels if _code(data.get(k))})


def _window(row, day, zone, fetched):
    interval = sleep_interval(row, day, zone)
    if interval and interval['endAt'] <= fetched.timestamp() * 1000:
        return interval
    return {}


def _trace(raw, scope, window):
    lo, hi = window['startAt'], window['endAt']
    timeline = {}
    for key, (name, time_key, value_key, bounds) in _SIGNALS.items():
        rows = raw.get(name)
        if not isinstance(rows, list) or not 0 < len(rows) <= archive.MAX_POINTS:
            continue
        points = {}
        for row in rows:
            if not isinstance(row, dict) or not _owned(row, scope):
                break
            value = row.get(value_key)
            start = _millis(row.get(time_key))
            if start is None or not archive._number(value, bounds):
                continue
            if key in _INTERVALS:
                end = _millis(row.get('endGMT'))
                if end is None or end <= start or end <= lo or start >= hi:
                    continue
                if key == 'levels' and value != int(value):
                    continue
                start = max(start, lo)
                point = [start, min(end, hi), value]
            else:
                if not lo <= start <= hi:
                    continue
                point = [start, value]
            if start in points and point != points[start]:
                break  # ambiguous stream, never guess which sample to prefer
            points[start] = point
        else:
            series = [points[t] for t in sorted(points)]
            if series and (key not in _INTERVALS or
                           all(a[1] <= b[0] for a, b in zip(series, series[1:]))):
                timeline[key] = series
    return dict(window, **timeline) if timeline else None


def _naps(raw, dto, day, scope, zone, fetched):
    for envelope in (dto, raw):
        for key in ('dailyNapDTOS', 'dailyNapDTOs', 'naps'):
            rows = envelope.get(key)
            if not isinstance(rows, list) or len(rows) > 48:
                continue
            values = []
            for row in rows:
                if (not isinstance(row, dict) or not _owned(row, scope)
                        or row.get('calendarDate', str(day)) != str(day)):
                    continue
                duration = next((row[k] for k in ('napTimeSec', 'napTimeSeconds', 'napSeconds', 'durationSeconds')
                                if archive._number(row.get(k), (1, 86400))), None)
                if duration is None:
                    continue
                start = _millis(row.get('napStartTimestampGMT'))
                item = {'seconds': duration}
                if start and 1e11 <= start <= fetched.timestamp() * 1000 and archive._local_time(start, zone).date() == day:
                    item['startAt'] = start
                values.append(item)
            if values:
                return values
    return None


def _details(raw, dto, day, scope, zone, fetched, window):
    fields = {}
    if window:
        fields['timeline'] = _trace(raw, scope, window)
    scores = _dict(dto.get('sleepScores'))
    factors = {key: _dict(scores.get(key)).get('qualifierKey') for key in _QUALITY}
    fields['factors'] = _pick(factors, {}, _QUALITY)
    metrics = _pick(dto, _METRICS, _CODES) | _pick(raw, _METRICS, _CODES)
    if raw.get('skinTempDataExists') is False:
        metrics.pop('avgSkinTempDeviationC', None)
    if window or archive._number(dto.get('sleepTimeSeconds'), (1, 90000)):
        fields['metrics'] = metrics
    for name, key in (('sleepNeed', 'need'), ('nextSleepNeed', 'nextNeed')):
        item = _dict(dto.get(name))
        if (not _owned(item, scope) or item.get('calendarDate') not in
                {str(day + timedelta(days=n)) for n in (-1, 0, 1)}):
            continue
        need = _pick(item, _NEED, _FEEDBACK)
        if 'actual' in need:
            fields[key] = dict(need, date=item['calendarDate'])
    item = _dict(dto.get('sleepAlignment'))
    if item.get('calendarDate') == str(day) and _owned(item, scope):
        fields['alignment'] = _pick(item, _ALIGNMENT, ('status',))
    fields['naps'] = _naps(raw, dto, day, scope, zone, fetched)
    return {k: v for k, v in fields.items() if v}


def _valid_trace(value, day, zone, fetched):
    window = {k: value.get(k) for k in ('startAt', 'endAt')}
    archive._field(window, 'sleepInterval', day, zone, fetched)
    start, end = window['startAt'], window['endAt']
    series = set(value) - window.keys()
    if not series or series - _SIGNALS.keys():
        return False
    for key in series:
        items = value[key]
        if not isinstance(items, list) or not 1 <= len(items) <= archive.MAX_POINTS:
            return False
        previous = start - 1
        for row in items:
            timed = key in _INTERVALS
            if (not isinstance(row, list) or len(row) != (3 if timed else 2) or type(row[0]) is not int
                    or not previous < row[0] <= end or not archive._number(row[-1], _SIGNALS[key][-1])):
                return False
            if timed:
                if type(row[1]) is not int or not row[0] < row[1] <= end:
                    return False
                if key == 'levels' and row[-1] != int(row[-1]):
                    return False
            previous = row[1] - 1 if timed else row[0]
    return True


def validate_field(value, spec, day, zone, fetched):
    valid = False
    if spec == 'sleepNaps':
        valid = isinstance(value, list) and 1 <= len(value) <= 48 and all(
            isinstance(item, dict) and not set(item) - {'seconds', 'startAt'}
            and archive._number(item.get('seconds'), (1, 86400))
            and ('startAt' not in item or (archive._local_time(item['startAt'], zone).date() == day
                 and item['startAt'] <= fetched.timestamp() * 1000)) for item in value)
    elif isinstance(value, dict) and value:
        if spec == 'sleepTimeline':
            valid = _valid_trace(value, day, zone, fetched)
        elif spec == 'sleepMetrics':
            valid = _pick(value, _METRICS, _CODES) == value
        elif spec == 'sleepFactors':
            valid = _pick(value, {}, _QUALITY) == value
        elif spec == 'sleepAlignment':
            valid = _pick(value, _ALIGNMENT, ('status',)) == value
        elif spec == 'sleepNeed':
            valid = ('actual' in value and abs((archive._day(value.get('date')) - day).days) <= 1
                     and dict(_pick(value, _NEED, _FEEDBACK), date=value['date']) == value)
    if not valid:
        raise ValueError('Invalid dated sleep detail')
    return value


def _missing_summary(dto, details, window, previous):
    """Backfill only absent fields. Never replace an existing observation."""
    score = _dict(_dict(dto.get('sleepScores')).get('overall')).get('value')
    vals = {
        'score': score, 'sleepTargetMinutes': details.get('need', {}).get('actual'),
        'totalSeconds': dto.get('sleepTimeSeconds'), 'napSeconds': dto.get('napTimeSeconds'),
        'deepSeconds': dto.get('deepSleepSeconds'), 'lightSeconds': dto.get('lightSleepSeconds'),
        'remSeconds': dto.get('remSleepSeconds'), 'awakeSeconds': dto.get('awakeSleepSeconds'),
        'averageHeartRate': dto.get('avgHeartRate'), 'averageRespiration': dto.get('averageRespirationValue'),
        'averageSpO2': dto.get('averageSpO2Value'),
    }
    if vals['napSeconds'] is None and details.get('naps'):
        vals['napSeconds'] = sum(v['seconds'] for v in details['naps'])
    if not window and not archive._number(vals['totalSeconds'], (1, 90000)):
        vals = {k: v for k, v in vals.items() if k == 'sleepTargetMinutes' or
                (k == 'napSeconds' and archive._number(v, (1, 86400)))}
    result = {k: v for k, v in vals.items() if archive._number(v, archive.FIELDS['sleep'][k])}
    if window:
        result['interval'] = window
    return {k: v for k, v in result.items() if k not in previous}


def ingest(core, scope, day, raw, requested, fetched, *, backfill=False, directory=None):
    """Project a single observation while the caller owns the verified producer."""
    from .mcp_refresh_jobs import _daily_contract
    _daily_contract('get_sleep_data', day, raw, scope)
    directory = retention.root() if directory is None else directory
    target, stamp = archive._day(day), archive._instant(fetched)
    dto = raw['dailySleepDTO']
    window = _window(dto, target, core.LOCAL_TZ, stamp)
    values = _details(raw, dto, target, scope, core.LOCAL_TZ, stamp, window)
    args = (directory, core.ARCHIVE_PATH, scope)
    kwargs = dict(day=day, zone=core.LOCAL_TZ)
    stamps = dict(source_date=day, producer='mcp', requested_at=requested, fetched_at=fetched)
    changed = 0
    if backfill:
        existing = archive.read_day(*args, source='sleep', **kwargs).get('mcp', {})
        missing = _missing_summary(dto, values, window, existing)
        if missing:
            changed += archive.save_day(*args, source='sleep', values=missing, **kwargs, **stamps)
        present = archive.read_day(*args, source='sleepDetail', **kwargs).get('mcp', {})
        values = {k: v for k, v in values.items() if k not in present}
    if values:
        changed += archive.save_day(*args, source='sleepDetail', values=values, **kwargs, **stamps)
    return changed
