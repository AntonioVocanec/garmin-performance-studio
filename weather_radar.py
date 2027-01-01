"""RainViewer observations and Open-Meteo forecasts for a fixed Bjelovar viewport."""
from contextlib import closing
from functools import lru_cache
from http.client import HTTPException
import json
from math import asinh, atan, degrees, pi, radians, sinh, tan
import re
import sqlite3
from struct import error as StructError, unpack_from
from threading import Lock
from time import time
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPRedirectHandler, Request

_MANIFEST = 'https://api.rainviewer.com/public/weather-maps.json'
_TILES = 'https://tilecache.rainviewer.com'
_CENTER = '512/7/45.90/16.84'
_ZOOM = 7
_MAX_AGE = 3 * 3600


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _read(url, content_type, limit):
    request = Request(url, headers={'User-Agent': 'GarminPerformanceStudio/1.0 (local weather)'})
    with build_opener(_NoRedirect).open(request, timeout=6) as response:
        if response.status != 200 or response.headers.get_content_type() != content_type:
            raise ValueError('type')
        data = response.read(limit + 1)
        if not data or len(data) > limit:
            raise ValueError('size')
        return data


def _frames(now):
    doc = json.loads(_read(_MANIFEST, 'application/json', 80000))
    if not isinstance(doc, dict) or doc.get('host') != _TILES:
        raise ValueError('host')
    radar = doc.get('radar')
    rows = radar.get('past') if isinstance(radar, dict) else None
    if not isinstance(rows, list) or len(rows) > 100:
        raise ValueError('manifest')
    paths = {}
    for entry in rows:
        if not isinstance(entry, dict):
            continue
        stamp, path = entry.get('time'), entry.get('path')
        if (type(stamp) is int and now - _MAX_AGE <= stamp <= now and isinstance(path, str)
                and re.fullmatch(r'/v2/radar/[a-f0-9]{10,64}', path)):
            paths[stamp] = path
    if not paths:
        raise ValueError('empty')
    return {key: paths[key] for key in sorted(paths)[-13:]}


# Match the visible Web Mercator rectangle of the public, fixed radar tile.
# The same 77 forecast locations are requested for all clients, never a user's route.
_COLS, _ROWS = 11, 7
_STEP = 900
_WORLD = 512 * 2 ** _ZOOM


def _grid():
    center = asinh(tan(radians(45.90)))
    for row in range(_ROWS):
        y = 92 + 328 * row / (_ROWS-1)
        latitude = degrees(atan(sinh(center + (256-y) * 2*pi / _WORLD)))
        for col in range(_COLS):
            x = 512 * col / (_COLS-1)
            yield latitude, 16.84 + (x-256) * 360 / _WORLD


_POINTS = tuple(_grid())
_PREDICTION_URL = 'https://api.open-meteo.com/v1/forecast?' + urlencode({
    'latitude': ','.join(f'{a:.4f}' for a, _ in _POINTS),
    'longitude': ','.join(f'{b:.4f}' for _, b in _POINTS),
    'minutely_15': 'precipitation', 'forecast_minutely_15': 13,
    'timezone': 'GMT', 'timeformat': 'unixtime', 'cell_selection': 'nearest',
}, safe=',')


def _rain_grid(now):
    rows = json.loads(_read(_PREDICTION_URL, 'application/json', 250_000))
    if not isinstance(rows, list) or len(rows) != len(_POINTS):
        raise ValueError('grid')
    frames = {}
    for i, (row, point) in enumerate(zip(rows, _POINTS)):
        if (not isinstance(row, dict) or row.get('utc_offset_seconds') != 0
                or row.get('location_id', i) != i
                or row.get('minutely_15_units') != {'time': 'unixtime', 'precipitation': 'mm'}):
            raise ValueError('units')
        for field, expected in zip(('latitude', 'longitude'), point):
            value = row.get(field)
            if type(value) not in (int, float) or not abs(value - expected) < 0.13:
                raise ValueError('location')
        series = row.get('minutely_15')
        if not isinstance(series, dict):
            raise ValueError('series')
        times, amounts = series.get('time'), series.get('precipitation')
        if (not isinstance(times, list) or not isinstance(amounts, list)
                or len(times) != 13 or len(amounts) != len(times)
                or any(type(t) is not int or t % _STEP for t in times)):
            raise ValueError('samples')
        if not frames:
            if not now - _STEP <= times[0] <= now + _STEP:
                raise ValueError('expired')
            frames = {times[0]+j*_STEP: [] for j in range(len(times))}
        if times != list(frames):
            raise ValueError('timestamps')
        for stamp, value in zip(times, amounts):
            if stamp <= now:
                continue
            if type(value) not in (float, int) or not 0 <= value <= 500:
                raise ValueError('precipitation')
            frames[stamp].append(value)
    return {t: mm for t, mm in frames.items() if t > now}


class Radar:
    """One local cache, including a short failure backoff. No polling in the worker."""

    def __init__(self):
        self._catalog = Lock()
        self._download = Lock()
        self._paths = {}
        self._retry = 0
        self._stale = False
        self._images = {}
        self._failed = {}
        self._forecast_lock = Lock()
        self._forecast_at = self._forecast_retry = 0
        self._forecast_stale = False
        self._predictions = {}

    def forecast(self):
        # Keep model failures and downloads independent of RainViewer observations.
        with self._forecast_lock:
            now = int(time())
            if now >= self._forecast_retry:
                try:
                    self._predictions = _rain_grid(now)
                    self._forecast_at = now
                    self._forecast_stale = False
                except (ValueError, RecursionError, OverflowError, OSError, HTTPException):
                    self._forecast_stale = True
                self._forecast_retry = now + _STEP
            # A value is the accumulation for the quarter hour ending at t.
            # Include the partial last interval so the end covers the full two hours.
            end = ((now + 7200 + _STEP - 1) // _STEP) * _STEP
            frames = [{'time': t, 'mm': mm} for t, mm in self._predictions.items()
                      if now < t <= end and now - self._forecast_at <= 2 * _STEP]
            return {'ok': True, 'frames': frames, 'cols': _COLS, 'rows': _ROWS,
                    'now': now, 'fetchedAt': self._forecast_at or None,
                    'stale': self._forecast_stale or not frames or frames[-1]['time'] != end}

    def overview(self):
        with self._catalog:
            now = int(time())
            if now >= self._retry:
                try:
                    self._paths = _frames(now)
                    self._retry, self._stale = now + 300, False
                except (ValueError, RecursionError, OSError, HTTPException):
                    self._retry, self._stale = now + 60, True
            times = [stamp for stamp in self._paths if now - _MAX_AGE <= stamp <= now]
            return {'ok': True, 'frames': times, 'stale': self._stale or not times or now - times[-1] > 1200}

    def image(self, stamp):
        # A browser can request only an observation in the previously read catalog.
        with self._download:
            with self._catalog:
                now = int(time())
                if stamp not in self._paths or not now - _MAX_AGE <= stamp <= now:
                    return None
                path = self._paths[stamp]
                keep = set(self._paths.values())
            for cache in self._images, self._failed:
                for key in cache.keys() - keep:
                    del cache[key]
            if path in self._images:
                return self._images[path]
            if self._failed.get(path, 0) > now:
                return None
            try:
                raw = _read(f'{_TILES}{path}/{_CENTER}/2/1_0.png', 'image/png', 1_200_000)
                if (len(raw) < 57 or raw[:16] != b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'
                        or unpack_from('>II', raw, 16) != (512, 512) or raw[-8:] != b'IEND\xaeB\x60\x82'):
                    raise ValueError('image')
                self._images[path] = raw
                return raw
            except (OSError, ValueError, HTTPException):
                self._failed[path] = now + 30
                return None


radar = Radar()


def _pixel(lon, lat):
    y = (asinh(tan(radians(45.90))) - asinh(tan(radians(lat)))) / (2 * pi)
    return round(256 + _WORLD * (lon - 16.84) / 360), round(256 + _WORLD * y)


@lru_cache(maxsize=1)
def basemap():
    """Only public roads and rivers from the local OSM extract. No track access."""
    from studio_analytics.osm_local import URI, rings
    lines = {'roads': [], 'rivers': [], 'highways': []}
    try:
        with closing(sqlite3.connect(URI, uri=True)) as db:
            for layer, where in (('waterways', "a.fclass='river'"),
                                 ('roads', "a.fclass IN ('primary','motorway','trunk')")):
                sql = f"""SELECT a.fclass, a.geom FROM idx_{layer} i
                    CROSS JOIN gis_osm_{layer}_free a ON a.fid=i.fid
                    WHERE i.xmin<=18.26 AND i.xmax>=15.42 AND i.ymin<=46.9 AND i.ymax>=44.9 AND {where}"""
                for category, blob in db.execute(sql):
                    dest = lines['rivers' if category == 'river' else 'roads' if category == 'primary' else 'highways']
                    for line in rings(blob):
                        points = []
                        for lon, lat in line:
                            xy = _pixel(lon, lat)
                            if not points or xy != points[-1]:
                                points.append(xy)
                        if len(points) > 1:
                            dest.append('M' + ' '.join(f'{x},{y}' for x, y in points))
    except (OSError, sqlite3.Error, ValueError, StructError, IndexError, OverflowError):
        return {'ok': True, 'available': False}
    return {'ok': True, 'available': any(lines.values()), **{k: ''.join(v) for k, v in lines.items()}}
