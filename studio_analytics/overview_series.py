"""Intraday observations for Overview. No extra reads and no interpolation."""
from datetime import datetime, timezone
from math import isfinite


def order_activity_starts(rows, zone, *, newest=False):
    """Sort known starts as instants within the archive day. Do not assign a
    guessed fold, a start time to date-only records, or another calendar day."""
    def wall(row):
        return str(row.get('date') or '').replace(' ', 'T', 1)
    ordered = sorted(rows, key=wall, reverse=newest)
    groups = {}
    for i, row in enumerate(ordered):
        raw = wall(row)
        if len(raw) < 16 or raw[10] != 'T':
            continue
        try:
            start = datetime.fromisoformat(raw)
            if start.utcoffset() is None:
                start = start.replace(tzinfo=zone)
                if start.utcoffset() != start.replace(fold=1).utcoffset():
                    continue
            at = start.astimezone(timezone.utc)
        except (ValueError, TypeError, OverflowError):
            continue
        groups.setdefault(raw[:10], []).append((i, at, row))
    # Replace only the slots with a known instant. Unknown starts retain the
    # existing wall-clock/place ordering; equal instants keep the stable input tie.
    for group in groups.values():
        dated = sorted(group, key=lambda x: x[1], reverse=newest)
        for (i, _, _), (_, _, row) in zip(group, dated):
            ordered[i] = row
    return ordered


def _stamp(value):
    """Garmin supplies milliseconds. Older reports may contain seconds."""
    try:
        if isinstance(value, bool):
            return None
        number = float(value)
        if not isfinite(number) or not 1e9 <= number < 2.54e14:
            return None
        return int(number if number >= 1e11 else number * 1000)
    except (ValueError, TypeError, OverflowError):
        return None


def _local(ms, zone):
    try:
        return datetime.fromtimestamp(ms / 1000, zone)
    except (ValueError, OverflowError, OSError):
        return None


def _sleep_stamp(record, prefix, zone):
    ms = _stamp(record.get(prefix + 'GMT'))
    if ms is not None:
        return ms
    # Garmin encodes a local wall clock as if it were UTC. Accept it only
    # when there is exactly one corresponding instant on the selected clock.
    ms = _stamp(record.get(prefix + 'Local'))
    wall = _local(ms, timezone.utc) if ms is not None else None
    if not wall:
        return None
    naive = wall.replace(tzinfo=None)
    try:
        times = {round(naive.replace(tzinfo=zone, fold=fold).timestamp() * 1000)
                 for fold in (0, 1)}
    except (ValueError, OverflowError, OSError):
        return None
    valid = [t for t in times if (local := _local(t, zone)) and local.replace(tzinfo=None) == naive]
    return valid[0] if len(valid) == 1 else None


def sleep_interval(record, target, zone):
    if not isinstance(record, dict) or not target:
        return {}
    start = _sleep_stamp(record, 'sleepStartTimestamp', zone)
    end = _sleep_stamp(record, 'sleepEndTimestamp', zone)
    local_end = _local(end, zone) if end else None
    if local_end and local_end.date() == target and start and 0 < end - start <= 25 * 3600000:
        return {'startAt': start, 'endAt': end}
    return {}


def _indices(row, stem, keys):
    """Explicit descriptors take precedence over the conventional pair."""
    descriptors = next((row[name] for name in (
        stem + 'ValueDescriptorsDTOList', stem + 'ValueDescriptorDTOList',
        stem + 'ValueDescriptors', stem + 'ValueDescriptorsList',
    ) if name in row), None)
    if descriptors is None:
        return 0, 1
    if not isinstance(descriptors, list):
        return None
    columns = {}
    for info in descriptors:
        if not isinstance(info, dict):
            return None
        key = info.get(stem + 'ValueDescriptorKey', info.get('key'))
        name = str(key).casefold()
        role = 'time' if name == 'timestamp' else 'value' if name in keys else None
        if not role:
            continue
        index = info.get(stem + 'ValueDescriptorIndex', info.get('index'))
        if role in columns or type(index) is not int or index < 0 or index in columns.values():
            return None
        columns[role] = index
    return (columns['time'], columns['value']) if len(columns) == 2 else None


def intraday(record, source, target, zone, metric):
    """Keep distinct instants even if the local clock repeats an hour."""
    pulse = metric == 'hr'
    stem = 'heartRate' if pulse else 'stress'
    keys = ('heartRate', 'heartrate', 'bpm') if pulse else ('stressLevel', 'stress', 'stressValue')
    raw = record.get(stem + 'ValuesArray', record.get(stem + 'Values'))
    indices = _indices(record, stem, {key.casefold() for key in keys})
    usable = source.get('ok') is not False and source.get('freshness') != 'unavailable'
    points = {}
    if usable and indices and isinstance(raw, list):
        for item in raw:
            if isinstance(item, (list, tuple)) and len(item) > max(indices):
                stamp, value = item[indices[0]], item[indices[1]]
            elif isinstance(item, dict):
                stamp = item.get('timestamp')
                value = next((item[k] for k in (*keys, 'value') if k in item), None)
            else:
                continue
            ms = _stamp(stamp)
            local = _local(ms, zone) if ms is not None else None
            if not local or local.date().isoformat() != target:
                continue
            try:
                n = float(value) if not isinstance(value, bool) else None
            except (TypeError, ValueError, OverflowError):
                n = None
            # Non-measurement codes such as negative stress during an activity
            # break the line. A measured stress of zero is a valid observation.
            if n is None or not isfinite(n) or not (0 < n <= 300 if pulse else 0 <= n <= 100):
                n = None
            if n is not None or ms not in points:
                points[ms] = {'timestamp': ms, 'time': local.strftime('%H:%M'), 'value': n}
    samples = [points[ms] for ms in sorted(points)]
    valid = [p for p in samples if p['value'] is not None]
    values = [p['value'] for p in valid]
    return {
        'date': target, 'source': 'heartRate' if pulse else 'bodyBatteryIntraday',
        'unit': 'bpm' if pulse else '/100', 'points': samples,
        'sampleCount': len(valid), 'latestTime': valid[-1]['time'] if valid else None,
        'latestValue': values[-1] if values else None,
        'minValue': min(values, default=None), 'maxValue': max(values, default=None),
        'freshness': source.get('freshness'), 'fetchedAt': source.get('_fetchedAt'),
        'partial': bool(source.get('partial') or source.get('freshness') == 'partial'),
    }
