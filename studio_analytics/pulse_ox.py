"""Normalize Garmin Pulse Ox without exporting sleep, account or location metadata."""
from datetime import date, datetime, time, timedelta, timezone
from math import isfinite
from statistics import fmean
from zoneinfo import ZoneInfo

UTC = timezone.utc


def _number(value):
    return type(value) in (float, int) and -1e12 < value < 1e12 and isfinite(value)


def _oxygen(value):
    return value if _number(value) and 0 < value <= 100 else None


def _altitude(value):
    return value if _number(value) and -1000 <= value <= 20000 else None


def _instant(value):
    if not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value)
        return dt.astimezone(UTC) if dt.tzinfo else dt.replace(tzinfo=UTC)
    except (ValueError, OverflowError):
        return None


def _columns(data, descriptors, prefix):
    fields = data.get(descriptors)
    result = {}
    for entry in fields if isinstance(fields, list) else []:
        if not isinstance(entry, dict):
            continue
        key, index = entry.get(prefix + 'Key'), entry.get(prefix + 'Index')
        if not isinstance(key, str) or type(index) is not int or index < 0:
            continue
        if key in result or index in result.values():
            return {}
        result[key] = index
    return result


def _rows(data, values, fields, prefix, key, validate):
    columns = _columns(data, fields, prefix)
    if 'timestamp' not in columns or key not in columns:
        return {}
    ti, vi = columns['timestamp'], columns[key]
    result = {}
    rows = data.get(values)
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, list) or len(row) <= max(ti, vi):
            continue
        stamp, value = row[ti], validate(row[vi])
        if type(stamp) is not int or not 0 < stamp < 4102444800000 or value is None:
            continue
        if stamp in result and result[stamp] != value:
            result[stamp] = None
        else:
            result[stamp] = value
    return {t: v for t, v in result.items() if v is not None}


def _daily_streams(data):
    args = (data, 'spO2HourlyAverages', 'spO2HourlyAveragesDescriptorList', 'spo2ValueDesc')
    return (_rows(*args, 'spo2Level', _oxygen),
            _rows(*args, 'monitoringEnvironmentLevel', _altitude),
            _rows(data, 'monitoringEnvironmentValues', 'monitoringEnvironmentValuesDescriptorList',
                  'monEnvValueDesc', 'monitoringEnvironmentLevel', _altitude))


def _range_streams(data):
    return (_rows(data, 'spo2HourlyAverageArray', 'spo2AccValueDescriptorList',
                  'spo2ValueDesc', 'spo2Reading', _oxygen), {},
            _rows(data, 'monitoringEnvironmentValuesArray', 'monitoringEnvironmentValueDescriptorList',
                  'monEnvValueDesc', 'monitoringEnvironmentLevel', _altitude))


def _profile(day, tz, data, streams):
    oxygen, elevation, samples = streams
    start = datetime.combine(day, time.min, tz).astimezone(UTC)
    stop = datetime.combine(day + timedelta(days=1), time.min, tz).astimezone(UTC)
    until = _instant(data.get('endTimestampGMT'))
    if until is not None and not start < until <= stop:
        return None
    limit = int((until or stop).timestamp() * 1000)
    first = int(start.timestamp() * 1000)
    groups = {}
    for stamp, value in sorted(samples.items()):
        if first <= stamp < limit:
            hour, remainder = divmod(stamp - first, 3600000)
            groups.setdefault(hour, []).append([remainder // 60000, value])
    slots = []
    for index in range((stop - start) // timedelta(hours=1)):
        local = (start + timedelta(hours=index)).astimezone(tz)
        key = first + index * 3600000
        bucket = groups.get(index, [])
        height = elevation.get(key) if key < limit else None
        slot = {'date': day.isoformat(), 'hour': local.hour,
                'spo2': oxygen.get(key) if key < limit else None,
                'elevation': height, 'samples': bucket}
        if height is None and bucket:
            slot.update(elevation=round(fmean(v for _, v in bucket), 2), calculated=True)
        if (stop - start) > timedelta(days=1):
            slot['zone'] = local.tzname()
        slots.append(slot)
    if not any(h['spo2'] is not None or h['elevation'] is not None for h in slots):
        return None
    result = {'date': day.isoformat(), 'hours': slots, 'average': _oxygen(data.get('averageSpO2'))}
    if until and until < stop:
        result['through'] = until.astimezone(tz).strftime('%H:%M')
    latest = _instant(data.get('latestSpO2TimestampGMT'))
    value = _oxygen(data.get('latestSpO2'))
    if latest and start <= latest < stop and (until is None or latest <= until) and value is not None:
        result['latest'] = {'time': latest.astimezone(tz).strftime('%H:%M'), 'value': value}
    return result


def daily_profile(data, day, tz):
    if not isinstance(data, dict) or data.get('calendarDate') != day.isoformat():
        return None
    return _profile(day, tz, data, _daily_streams(data))


def offline_profiles(daily, history, end, size=28):
    """Use native daily values when available. Never join contradictory measurements."""
    tz = ZoneInfo('Europe/Zagreb')
    ranged = _range_streams(history)
    profiles = []
    for offset in reversed(range(size)):
        day = end - timedelta(days=offset)
        source = daily.get(day.isoformat(), {})
        if source and source.get('calendarDate') != day.isoformat():
            raise ValueError('Datum odgovora ne odgovara zahtjevu.')
        merged = []
        for primary, other in zip(_daily_streams(source), ranged):
            if any(primary[k] != other[k] for k in primary.keys() & other.keys()):
                raise ValueError('Garminovi izvori se razlikuju. Ponovi dohvat.')
            merged.append(other | primary)
        profile = _profile(day, tz, source, merged)
        if profile:
            profiles.append(profile)
    return profiles


def analysis_payload(older, status, end):
    """Keep earlier nights only. The last 28 days already have full profiles."""
    earlier = []
    for day in sorted(older, key=lambda x: x['date']):
        if day['date'] > str(end - timedelta(days=28)):
            raise ValueError('Preklapanje podataka u arhivi.')
        hours = []
        for h in day['hours']:
            if 5 <= h['hour'] < 21:
                continue
            hours.append(dict(hour=h['hour'], date=day['date'], spo2=h['spo2'], elevation=h['elevation'],
                              sampleCount=h.get('sampleCount', len(h.get('samples', []))),
                              zone=h.get('zone') or ''))
        earlier.append(dict(date=day['date'], hours=hours, average=None))
    native = None
    if isinstance(status, dict) and status.get('calendarDate') == str(end) and status.get('altitudeAcclimationDate') == str(end):
        value = status.get('altitudeAcclimation')
        if type(value) in (int, float) and 0 <= value <= 10000:
            native = dict(date=str(end), meters=value)
    return dict(end=str(end), earlier=earlier, native=native)
