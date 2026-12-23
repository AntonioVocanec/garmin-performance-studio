"""Offline-only archive of dated account-level running VO2 observations.

No Garmin login, network, automatic imports, external writes or device assumption.
Caller binds archive_path to the same user's private Studio data folder.
A background importer can supply native chunks from its existing authenticated session.
Do not import cached display summaries, weekly aggregates or sport-unqualified points.
"""
from datetime import date, timedelta
from pathlib import Path
from threading import RLock
import json
import math
import os
import tempfile

CONTRACT = 'running-vo2-dated-v1'
NATIVE = 'garminconnect.get_max_metrics_range:daily:running'
MCP = 'get_vo2max_trend:get_max_metrics:running'
WINDOWS = (7, 28, 90, 365)
_LOCK = RLock()
_MAX_BYTES = 2 * 1024 * 1024

def _date(value):
    if not isinstance(value, str) or len(value) != 10:
        raise ValueError('Missing source calendar date')
    found = date.fromisoformat(value)
    if found.isoformat() != value:
        raise ValueError('Not a canonical calendar date')
    return found

def _value(value):
    return type(value) in (float, int) and math.isfinite(value) and 0 < value <= 120

def _scope(start, end):
    return _date(start) <= _date(end) and (_date(end)-_date(start)).days < 90

def chunks(start, end):
    if _date(start) > _date(end):
        raise ValueError('Invalid interval')
    d, last = _date(start), _date(end)
    while d <= last:
        stop = min(last, d + timedelta(days=89))
        yield d.isoformat(), stop.isoformat()
        d = stop + timedelta(days=1)

def _put(rows, row):
    old = rows.get(row['date'])
    if old and old['value'] != row['value']:
        raise ValueError('Conflicting dated observations; keep existing archive')
    if old and old['watchValue'] is not None and row['watchValue'] is not None and old['watchValue'] != row['watchValue']:
        raise ValueError('Conflicting watch values; keep existing archive')
    if not old or (row['source'] == NATIVE and (old['source'] == MCP or row['watchValue'] is not None)):
        rows[row['date']] = row

def _row(day, value, watch, source):
    return dict(date=day, value=value, watchValue=watch, source=source,
                sourceDate=day, sport='running', scope='account-sport')

def running_day(entry, item, day):
    """Reject explicit contradictory provenance even on a running-only request."""
    return all(not part.get('carried_forward') and not part.get('carriedForward')
               and str(part.get('sport') or 'running').lower() == 'running'
               and all(part.get(k, day) == day for k in ('calendarDate', 'sourceDate', 'source_date'))
               for part in (entry, item))


def from_native(raw, *, start, end, requested_sport, aggregation):
    """Use ONLY result of get_max_metrics_range(start,end,aggregation='daily',sport='running')."""
    if requested_sport != 'running' or aggregation != 'daily' or not _scope(start,end) or not isinstance(raw,list):
        raise ValueError('Expected native daily running response, at most 90 calendar days')
    rows = {}
    for entry in raw:
        if not isinstance(entry,dict) or not isinstance(entry.get('generic'),dict):
            continue  # native cycling group is separate
        item = entry['generic']
        day = item.get('calendarDate')
        if not isinstance(day,str) or not start <= day <= end:
            continue
        _date(day)
        if not running_day(entry,item,day):
            continue
        v, w = item.get('vo2MaxPreciseValue'), item.get('vo2MaxValue')
        if v is None:
            v = w
        if not _value(v):
            continue
        watch = int(w) if _value(w) and int(w) == w else None
        _put(rows,_row(day,v,watch,NATIVE))
    return list(sorted(rows.values(),key=lambda r:r['date']))

def from_mcp(payload, *, start, end):
    if not isinstance(payload,dict) or not _scope(start,end) or (
        payload.get('start_date'),payload.get('end_date'),payload.get('sport')) != (start,end,'running') or not isinstance(payload.get('trend'),list):
        raise ValueError('Expected matching MCP running trend and interval')
    rows = {}
    for item in payload['trend']:
        if not isinstance(item,dict) or item.get('source') != 'get_max_metrics' or item.get('carried_forward',False) is not False:
            continue
        day = item.get('date')
        if not isinstance(day,str) or not start <= day <= end or not _value(item.get('vo2_max')):
            continue
        _date(day)
        if item.get('sport','running') != 'running' or item.get('source_date',day) != day:
            continue
        _put(rows,_row(day,item['vo2_max'],None,MCP))
    return list(sorted(rows.values(),key=lambda r:r['date']))

def _verified(raw):
    if not isinstance(raw,dict):
        raise ValueError('Invalid observation')
    day=raw.get('date')
    _date(day)
    if (day!=raw.get('sourceDate') or raw.get('sport')!='running' or raw.get('scope')!='account-sport'
            or raw.get('source') not in (NATIVE,MCP) or not _value(raw.get('value'))
            or (raw.get('watchValue') is not None and not (type(raw['watchValue']) is int and _value(raw['watchValue'])))):
        raise ValueError('Invalid observation provenance or value')
    return _row(day,raw['value'],raw.get('watchValue'),raw['source'])

def _load(archive_path):
    try:
        with Path(archive_path).open('rb') as f: buf=f.read(_MAX_BYTES+1)
    except FileNotFoundError:
        return {}
    if len(buf)>_MAX_BYTES: raise ValueError('Archive size limit')
    data=json.loads(buf)
    if not isinstance(data,dict) or data.get('contract')!=CONTRACT or not isinstance(data.get('observations'),list):
        raise ValueError('Invalid archive')
    old={}
    for raw in data['observations']: _put(old,_verified(raw))
    return old

def store(archive_path, observations):
    """Single Studio process; stage validated rows, preserve all other dates, then replace atomically."""
    dst=Path(archive_path)
    with _LOCK:
        old=_load(dst); merged=dict(old)
        for row in observations: _put(merged,_verified(row))
        if merged==old: return 0
        data=dict(contract=CONTRACT,observations=[merged[d] for d in sorted(merged)])
        raw=json.dumps(data,ensure_ascii=True,separators=(',',':'),allow_nan=False).encode()
        if len(raw)>_MAX_BYTES: raise ValueError('Archive size limit')
        fd,name=tempfile.mkstemp(prefix=dst.name+'.',dir=dst.parent)
        try:
            with os.fdopen(fd,'wb') as out:
                out.write(raw);out.flush();os.fsync(out.fileno())
            os.replace(name,dst)
        finally:
            Path(name).unlink(missing_ok=True)
        return sum(old.get(d)!=row for d,row in merged.items())

def read_window(archive_path, through, days, *, today):
    if days not in WINDOWS: raise ValueError('Unsupported window')
    last=min(_date(through),_date(today)); first=last-timedelta(days=days-1)
    by_day=_load(archive_path)
    observed=sorted(d for d in by_day if first.isoformat()<=d<=last.isoformat())
    history=[dict(date=dt,value=by_day[dt]['value'] if dt in by_day else None)
             for i in range(days) for dt in [(first+timedelta(days=i)).isoformat()]]
    final=by_day[observed[-1]] if observed else {}
    return dict(sport='running',scope='account-sport',windowStart=first.isoformat(),windowEnd=last.isoformat(),
                windowDays=days,history=history,dataDays=len(observed),date=final.get('date'),
                value=final.get('value'),watchValue=final.get('watchValue'),source='local-dated-archive')


def private_destination():
    parent = Path(os.environ.get('LOCALAPPDATA') or Path.home()/'.local'/'share')
    return parent/'Garmin Performance Studio'/'Privatni podaci'/'garmin-running-vo2-dated-v1.json'

def has_source_issue(issues):
    # The producer uses the display label with subscript two; older saved inputs use ASCII.
    return isinstance(issues, list) and any(x in ("VO\u2082 max", "VO2 max") for x in issues)

def from_cached_hill(snapshot):
    """Same producer semantics: hill_sync.fetch_snapshot -> dated get_max_metrics_range daily/running.
    This cache intentionally contains no watch integer or device provenance."""
    if not isinstance(snapshot,dict) or snapshot.get('version') != 2 or not isinstance(snapshot.get('issues'),list) or has_source_issue(snapshot['issues']):
        raise ValueError('Unverified Hill VO2 data')
    start,end=snapshot.get('start'),snapshot.get('end')
    if not _scope(start,end) or (_date(end)-_date(start)).days!=89: raise ValueError('Invalid Hill window')
    days=snapshot.get('days')
    if not isinstance(days,list) or len(days)!=90: raise ValueError('Invalid Hill series')
    raw=[]
    for i,r in enumerate(days):
        if not isinstance(r,dict) or r.get('date')!=(_date(start)+timedelta(days=i)).isoformat(): raise ValueError('Invalid Hill dates')
        if r.get('vo2') is not None:
            if not _value(r['vo2']): raise ValueError('Invalid Hill VO2 value')
            raw.append(dict(generic=dict(calendarDate=r['date'],vo2MaxPreciseValue=r['vo2'])))
    return from_native(raw,start=start,end=end,requested_sport='running',aggregation='daily')
