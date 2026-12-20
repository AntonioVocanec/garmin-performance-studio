"""Read the optional, already-provisioned and account-bound running VO2 archive.
Never initialize an archive, mutate a profile, or call a provider on a chart read.
"""
from datetime import date, timedelta
from pathlib import Path
import hashlib
import json
import math
import os
import re

CONTRACT = 'running-vo2-dated-v1'
NATIVE = 'garminconnect.get_max_metrics_range:daily:running'
MCP = 'get_vo2max_trend:get_max_metrics:running'
WINDOWS = (7, 28, 90, 365)
_MAX_BYTES = 2 * 1024 * 1024
MAX = _MAX_BYTES
BIND = 'chart-account-binding-v1.json'

def _owner(s):
    v=s.get('account') if isinstance(s,dict) else None
    return v if isinstance(v,str) and re.fullmatch('[a-f0-9]{64}',v) else None

def _ref(db):
    if not db or str(db)==':memory:':raise ValueError('Not a persistent Studio')
    return hashlib.sha256(os.path.normcase(str(Path(db).resolve())).encode()).hexdigest()

def _plain(p):
    p=Path(p)
    if p.is_symlink() or any(q.is_symlink() or (hasattr(q,'is_junction') and q.is_junction()) for q in (p,*p.parents)):
        raise ValueError('Unsafe archive location')
    return p

def _get(p,cap=MAX):
    p=_plain(p)
    with p.open('rb') as f:raw=f.read(cap+1)
    if len(raw)>cap:raise ValueError('Archive size limit')
    return raw

def _pin(raw, db=None):
    v=json.loads(raw)
    if not isinstance(v,dict) or set(v)!={'kind','account','archive'} or v['kind']!='dated-history-binding-v1' or not _owner(v) or not re.fullmatch('[a-f0-9]{64}',str(v['archive'])):
        raise ValueError('Invalid account binding')
    if db is not None and v['archive']!=_ref(db):raise ValueError('Different Studio database')
    return v

def account_ok(directory,db,snapshot):
    try:return _pin(_get(Path(directory)/BIND,2048),db)['account']==_owner(snapshot)
    except (OSError,ValueError,TypeError):return False

def _date(value):
    if not isinstance(value, str) or len(value) != 10:
        raise ValueError('Missing source calendar date')
    found = date.fromisoformat(value)
    if found.isoformat() != value:
        raise ValueError('Not a canonical calendar date')
    return found

def _value(value):
    return type(value) in (float, int) and math.isfinite(value) and 0 < value <= 120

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
        buf=_get(archive_path, _MAX_BYTES)
    except FileNotFoundError:
        return {}
    if len(buf)>_MAX_BYTES: raise ValueError('Archive size limit')
    data=json.loads(buf)
    if not isinstance(data,dict) or data.get('contract')!=CONTRACT or not isinstance(data.get('observations'),list):
        raise ValueError('Invalid archive')
    old={}
    for raw in data['observations']: _put(old,_verified(raw))
    return old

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
