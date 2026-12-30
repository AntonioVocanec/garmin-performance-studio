"""Per-run historical weather. Keep neither coordinates nor Garmin samples on disk."""
from dataclasses import astuple
from hashlib import sha256
from math import ceil
from struct import pack
from threading import RLock

from . import run_weather

_LOCKS = [RLock() for _ in range(32)]
_LIMITS = ((-100,70), (0,100), (0,500), (0,500), (0,360), (0,600))


def _valid(hour):
    return (hour.source in ('Open-Meteo', 'Open-Meteo Forecast', 'Open-Meteo Archive')
            and all(value is None or run_weather._within(value, lo, hi)
                    for value,(lo,hi) in zip(astuple(hour),_LIMITS))
            and hour.wind is not None and (hour.wind == 0 or hour.direction is not None))


def _trace(start, end, legs):
    digest = sha256(pack('!dd', start, end))
    for leg in legs:
        digest.update(pack('!8d', leg.start, leg.end, leg.offset, leg.meters, leg.lat, leg.lon,
                           leg.heading if leg.heading is not None else -1, leg.seconds))
    return digest.hexdigest()


class WindHistory:
    def __init__(self, store, run):
        self.store = store
        self.run = run
        self.lock = _LOCKS[int(sha256(str(run['id']).encode()).hexdigest()[:4],16) % len(_LOCKS)]
        self.trace = None
        self.saved = False
        self.hit = False

    def _read(self):
        try:
            data = self.store.read(self.run, 'wind')
            if data.get('version') == 1 and isinstance(data.get('areas'), dict):
                return data
        except (OSError,ValueError,TypeError,AttributeError):
            pass
        return {}

    def _write(self, record):
        try:
            self.store.write(self.run, 'wind', record)
            return True
        except (OSError,ValueError,TypeError):
            return False

    def remember(self, report):
        if not self.saved or report['wind']['status'] != 'available':
            return
        with self.lock:
            data = self._read()
            if data.get('trace') != self.trace:
                return
            # Only coarse weather and the derived wind, no biometric or position samples.
            snapshot = dict(weather=report['weather'],wind=report['wind'],
                            head=report['insight']['head'],cross=report['insight']['cross'])
            if data.get('summary') != snapshot:
                self._write(dict(data,summary=snapshot))

    def offline(self, report):
        with self.lock:
            summary = self._read().get('summary')
        if not isinstance(summary,dict):
            return None
        try:
            weather,wind = summary['weather'],summary['wind']
            if wind['status'] != 'available' or weather['status'] not in ('available','partial'):
                return None
            report['insight'].update(temp=weather['temp'], humidity=weather['humidity'],
                wind=weather['wind'],head=summary['head'],cross=summary['cross'],coverage=wind['coverage'])
        except (KeyError,TypeError):
            return None
        return dict(report,weather=weather,wind=wind,windCache='offline',
                    reason='Spremljena procjena za ovo trčanje. Garmin nije dostupan za provjeru traga.')

    def forget(self):
        with self.lock:
            if self.store.read(self.run).get('mcpActivity'):
                self.store.update(self.run, windForgotten=True)
            self.store.path(self.run,'wind').unlink(missing_ok=True)

    def history(self, area, start, end, legs, retry=False, *, current=None):
        # The same trace can cross area boundaries. An exact subsection can need another cell.
        key = sha256(pack('!ii', *(round(v*10) for v in area))).hexdigest()
        self.trace = trace = _trace(start,end,legs)
        stamps = range(int(start)//3600*3600,ceil(end/3600)*3600+1,3600)
        with self.lock:
            if current and not current():
                return {}
            record = self._read()
            if record.get('trace') != trace:
                replaced = bool(record)
                record = dict(version=1,trace=trace,areas={})
                # Do not let a failed refresh revive the old route on a later outage.
                if replaced:
                    self._write(record)
            areas = record['areas']
            try:
                rows = {stamp:run_weather.Hour(*values) for stamp,values in zip(stamps,areas[key],strict=True)}
                if not rows or not all(_valid(h) for h in rows.values()):
                    rows = {}
            except (KeyError,ValueError,TypeError):
                rows = {}
            if rows and (not retry or all(run_weather._complete(h) for h in rows.values())):
                self.saved = self.hit = True
                return rows
            fresh = run_weather.history(*area,start,end,**({'retry':True} if retry else {}))
            if current and not current():
                return {}
            if not all(t in fresh and _valid(fresh[t]) for t in stamps):
                self.saved = self.hit = bool(rows)
                return rows or fresh
            if len(areas)>=16 and key not in areas:
                areas.pop(next(iter(areas)))
            areas[key] = [list(astuple(fresh[t])) for t in stamps]
            self.saved = self._write(record)
            return fresh


def history(source, mid, *, retry=False):
    area = round(mid.lat,1),round(mid.lon,1)
    start,end = source['start'],source['end']
    cache = source.get('_windHistory')
    if cache:
        return cache.history(area,start,end,source['legs'],retry)
    return run_weather.history(*area,start,end,**({'retry':True} if retry else {}))
