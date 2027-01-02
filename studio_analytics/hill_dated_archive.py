"""Private dated Garmin Hill scores. GET never fetches or starts a job.

Native recent snapshot may include activities; only date plus genuine scores are ever
persisted here. The exposed series is account-level, not a purported primary device.
"""
from datetime import timedelta
import json
import os
from pathlib import Path
import tempfile
from threading import RLock
from .vo2_dated_archive import _date, private_destination as vo2_path

CONTRACT='hill-dated-v1'
MCP='get_hill_score:daily_scores'
CACHED='studio-hill-native-snapshot-v2'
KEYS=('score','strength','endurance')
_LOCK=RLock()
def private_destination():
    return vo2_path().with_name('garmin-hill-dated-v1.json')

def _check(v):
    if v is None:return None
    if type(v) not in (int,float) or not (0<=v<=100) or v!=int(v):raise ValueError('Invalid native Hill score')
    return int(v)

def _make(day,s,src):
    _date(day)
    if src not in (MCP,CACHED):raise ValueError('Unverified Hill source')
    fields={k:_check(s.get(k)) for k in KEYS}
    if not any(v is not None for v in fields.values()):return None
    return dict(date=day,sourceDate=day,source=src,scope='account',**fields)

def _merge(rows,r):
    if not r:return
    day=r['date'];old=rows.get(day)
    if not old:rows[day]=r;return
    if old==r:return
    if any(old[k]!=r[k] and old[k] is not None and r[k] is not None for k in KEYS):
        raise ValueError('Conflicting dated Hill rows')
    # Do not silently misattribute a mix of incomplete rows with different provenance.
    if all(old[k] is None or old[k]==r[k] for k in KEYS): rows[day]=r
    elif not all(r[k] is None or old[k]==r[k] for k in KEYS): raise ValueError('Conflicting coverage of overlapping Hill rows')

def from_mcp(payload, *, start,end):
    first,last=_date(start),_date(end)
    if not isinstance(payload,dict) or not isinstance(payload.get('daily_scores'),list) or last<first or (last-first).days>=275:
        raise ValueError('Expected bounded Hill daily_scores, at most 275 dates')
    for key,expected in [('start_date',start),('end_date',end)]:
        if payload.get(key)!=expected:raise ValueError('Mismatched Hill date bounds')
    result={}
    for r in payload['daily_scores']:
        if not isinstance(r,dict) or r.get('carried_forward',False) is not False:continue
        d=r.get('date')
        if not isinstance(d,str):continue
        _date(d)
        if not start<=d<=end or r.get('source_date',d)!=d:continue
        _merge(result,_make(d,dict(score=r.get('overall'),strength=r.get('strength'),endurance=r.get('endurance')),MCP))
    return list(sorted(result.values(),key=lambda x:x['date']))

def from_cached_hill(snapshot):
    if not isinstance(snapshot,dict) or snapshot.get('version')!=2 or not isinstance(snapshot.get('days'),list):
        raise ValueError('Unverified native Hill cache')
    start,end=_date(snapshot.get('start')),_date(snapshot.get('end'))
    if len(snapshot['days'])!=90 or (end-start).days!=89:raise ValueError('Invalid snapshot range')
    rows={}
    for i,r in enumerate(snapshot['days']):
        if not isinstance(r,dict) or r.get('date')!=(start+timedelta(days=i)).isoformat():raise ValueError('Invalid native dated row')
        _merge(rows,_make(r['date'],r,CACHED))
    return list(rows.values())

def _load(p):
    try:
        with Path(p).open('rb') as f:raw=f.read(2097153)
    except FileNotFoundError:return {}
    if len(raw)>2097152:raise ValueError('Archive size limit')
    d=json.loads(raw)
    if not isinstance(d,dict) or d.get('contract')!=CONTRACT or not isinstance(d.get('observations'),list):raise ValueError('Invalid format')
    rows={}
    for r in d['observations']:_merge(rows,_verified(r))
    return rows

def _verified(r):
    if not isinstance(r,dict) or r.get('scope')!='account' or r.get('sourceDate')!=r.get('date'):
        raise ValueError('Invalid provenance')
    return _make(r['date'],r,r.get('source'))

def store(p, observations):
    dst=Path(p)
    with _LOCK:
        old=_load(dst);new=dict(old)
        for r in observations:_merge(new,_verified(r))
        return _commit(dst,old,new)

def refresh_recent_mcp(p, observations, before):
    """Only the live job may accept a complete correction from the same producer."""
    dst=Path(p)
    with _LOCK:
        old=_load(dst);new=dict(old);conflicts=0
        for item in observations:
            row=_verified(item)
            if not row or row['source']!=MCP:raise ValueError('Invalid MCP Hill observation')
            day=row['date'];existing=old.get(day)
            if existing==row:continue
            if existing!=before.get(day):
                conflicts+=1;continue
            if existing and existing['source']==MCP and all(row[k] is not None for k in KEYS):
                new[day]=row
            else:
                try:_merge(new,row)
                except ValueError:conflicts+=1
        return _commit(dst,old,new),conflicts

def _commit(dst,old,new):
    if new==old:return 0
    data=json.dumps(dict(contract=CONTRACT,observations=[new[d] for d in sorted(new)]),separators=(',',':'),allow_nan=False).encode()
    if len(data)>2097152:raise ValueError('Archive size limit')
    fd,name=tempfile.mkstemp(prefix=dst.name+'.',dir=dst.parent)
    try:
        with os.fdopen(fd,'wb') as out:out.write(data);out.flush();os.fsync(out.fileno())
        os.replace(name,dst)
    finally:Path(name).unlink(missing_ok=True)
    return sum(old.get(d)!=r for d,r in new.items())

def read_window(p,day,vo2_days=()):
    end=_date(day);start=str(end-timedelta(days=364));by_day=_load(p)
    o2={r['date']:r.get('value') for r in vo2_days if isinstance(r,dict) and r.get('value') is not None}
    days=[dict(date=d,**{k:by_day.get(d,{}).get(k) for k in KEYS},vo2=o2.get(d))
          for i in range(365) for d in [(end-timedelta(days=364-i)).isoformat()]]
    return dict(ok=True,contract=CONTRACT,initialized=Path(p).is_file(),start=start,end=day,days=days,
                scoreDays=sum(r['score'] is not None for r in days),scope='account')

