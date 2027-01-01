"""RainViewer observations for the same fixed Bjelovar viewport on every device."""
from contextlib import closing
from functools import lru_cache
from http.client import HTTPException
import json
from math import asinh, pi, radians, tan
import re
import sqlite3
from struct import error as StructError, unpack_from
from threading import Lock
from time import time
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
    width = 512 * (2 ** _ZOOM)
    y = (asinh(tan(radians(45.90))) - asinh(tan(radians(lat)))) / (2 * pi)
    return round(256 + width * (lon - 16.84) / 360), round(256 + width * y)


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
