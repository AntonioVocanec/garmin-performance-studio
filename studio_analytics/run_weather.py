"""Hourly Open-Meteo estimates for completed runs. Only coarse UTC day queries leave the process."""
from collections import OrderedDict
from concurrent.futures import Future
from dataclasses import dataclass
from datetime import UTC, datetime
from http.client import HTTPException
import json
from math import ceil
from threading import Lock
from time import monotonic, time
from urllib.parse import urlencode
from urllib.request import urlopen


@dataclass(frozen=True, slots=True)
class Hour:
    """Air at 2 m (°C, %), preceding hour's liquid rain (mm), 10 m wind (km/h, ° from, km/h)."""
    temp: float | None
    humidity: float | None
    rain: float | None
    wind: float | None
    direction: float | None
    gust: float | None
    source: str = "Open-Meteo"


_HOUR = 3600
_DAY = 24 * _HOUR
_TIMEOUT = 3
_MAX_DAYS = 128
_FORECAST = "https://api.open-meteo.com/v1/forecast"
_ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"
_FIELDS = ("temperature_2m", "relative_humidity_2m", "rain", "wind_speed_10m",
           "wind_direction_10m", "wind_gusts_10m")


def _within(value, low, high):
    return type(value) in (float, int) and low <= value <= high


def _parse(payload, midnight, recent):
    if not isinstance(payload, dict) or payload.get("error") or payload.get("utc_offset_seconds") != 0:
        return {}
    series, units = payload.get("hourly"), payload.get("hourly_units")
    if not isinstance(series, dict) or not isinstance(units, dict) or units.get("time") != "unixtime":
        return {}
    times = series.get("time")
    if times != list(range(midnight, midnight + _DAY, _HOUR)) or any(type(t) is not int for t in times):
        return {}

    def read(field, unit, low, high, index):
        values = series.get(field)
        if units.get(field) != unit or not isinstance(values, list) or len(values) != 24:
            return None
        value = values[index]
        return float(value) if _within(value, low, high) else None

    result = {}
    source = "Open-Meteo Forecast" if recent else "Open-Meteo Archive"
    for i, stamp in enumerate(times):
        rain = read("rain", "mm", 0, 500, i)
        # Forecast reports showers separately. Archive already includes them in rain.
        if recent:
            showers = read("showers", "mm", 0, 500, i)
            rain = rain + showers if rain is not None and showers is not None else None
        values = (read("temperature_2m", "°C", -100, 70, i),
                  read("relative_humidity_2m", "%", 0, 100, i),
                  rain if rain is not None and rain <= 500 else None,
                  read("wind_speed_10m", "km/h", 0, 500, i),
                  read("wind_direction_10m", "°", 0, 360, i),
                  read("wind_gusts_10m", "km/h", 0, 600, i))
        if any(value is not None for value in values):
            result[stamp] = Hour(*values, source=source)
    return result


def _fetch(lat, lon, midnight, recent):
    day = datetime.fromtimestamp(midnight, UTC).date().isoformat()
    fields = (*_FIELDS, "showers") if recent else _FIELDS
    query = urlencode({
        "latitude": f"{lat:.1f}", "longitude": f"{lon:.1f}",
        "start_date": day, "end_date": day, "timezone": "GMT", "timeformat": "unixtime",
        "hourly": ",".join(fields), "wind_speed_unit": "kmh", "temperature_unit": "celsius",
        "precipitation_unit": "mm",
    })
    url = (_FORECAST if recent else _ARCHIVE) + "?" + query
    with urlopen(url, timeout=_TIMEOUT) as response:
        data = response.read(65537)
    if len(data) > 65536:
        return {}
    return _parse(json.loads(data), midnight, recent)


_lock = Lock()
_cache: OrderedDict[tuple, tuple[float, dict[int, Hour]]] = OrderedDict()
_pending: dict[tuple, Future] = {}


def _day(lat, lon, midnight, recent, retry_hours=()):
    key = lat, lon, midnight, recent
    with _lock:
        saved = _cache.get(key)
        # A manual retry should not replay a failed request or incomplete hours.
        if saved and saved[0] > monotonic() and all(
                t in saved[1] and _complete(saved[1][t]) for t in retry_hours):
            _cache.move_to_end(key)
            return saved[1]
        job = _pending.get(key)
        owner = job is None
        if owner:
            job = _pending[key] = Future()
    if not owner:
        try:
            return job.result(timeout=_TIMEOUT + 1)
        except TimeoutError:
            return {}

    rows = {}
    try:
        rows = _fetch(*key)
    except (OSError, HTTPException, ValueError, OverflowError, RecursionError):
        # Do not log request URLs or serve an expired forecast after a failure.
        pass
    finally:
        ttl = (600 if recent else _DAY) if rows else 30
        with _lock:
            _cache[key] = monotonic() + ttl, rows
            _cache.move_to_end(key)
            while len(_cache) > _MAX_DAYS:
                _cache.popitem(last=False)
            del _pending[key]
        job.set_result(rows)
    return rows


def _complete(hour):
    return (None not in (hour.temp,hour.humidity,hour.wind,hour.rain,hour.gust)
            and (hour.wind == 0 or hour.direction is not None))


def history(lat: float, lon: float, start: float, end: float, *, retry=False) -> dict[int, Hour]:
    """Return the UTC hour boundaries enclosing the activity, or no series."""
    now = time()
    if not (_within(lat, -90, 90) and _within(lon, -180, 180)
            and _within(start, 0, now) and _within(end, 0, now) and 0 < end - start <= 2 * _DAY):
        return {}
    lat, lon = round(lat, 1), round(lon, 1)
    first = int(start) // _HOUR * _HOUR
    last = ceil(end / _HOUR) * _HOUR
    today = int(now) // _DAY * _DAY
    result = {}
    for midnight in range(first // _DAY * _DAY, last + 1, _DAY):
        # Leave a margin for the archive's five-day ERA5 publication delay.
        stamps = range(max(first, midnight), min(last + 1, midnight + _DAY), _HOUR)
        rows = _day(lat, lon, midnight, midnight > today - 7 * _DAY, stamps if retry else ())
        for stamp in stamps:
            if stamp not in rows:
                return {}
            result[stamp] = rows[stamp]
    return result
