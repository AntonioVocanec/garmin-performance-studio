"""Private dated Garmin Hill scores. GET never fetches or starts a job.

Native recent snapshot may include activities; only date plus genuine scores are ever
persisted here. The exposed series is account-level, not a purported primary device.
"""
from datetime import timedelta
import json
from pathlib import Path
from .vo2_dated_archive import _date, _get, private_destination as vo2_path

CONTRACT='hill-dated-v1'
MCP='get_hill_score:daily_scores'
CACHED='studio-hill-native-snapshot-v2'
KEYS=('score','strength','endurance')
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

def _load(p):
    try:
        raw=_get(p, 2097152)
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

def read_window(p,day,vo2_days=()):
    end=_date(day);start=str(end-timedelta(days=364));by_day=_load(p)
    o2={r['date']:r.get('value') for r in vo2_days if isinstance(r,dict) and r.get('value') is not None}
    days=[dict(date=d,**{k:by_day.get(d,{}).get(k) for k in KEYS},vo2=o2.get(d))
          for i in range(365) for d in [(end-timedelta(days=364-i)).isoformat()]]
    return dict(ok=True,contract=CONTRACT,initialized=Path(p).is_file(),start=start,end=day,days=days,
                scoreDays=sum(r['score'] is not None for r in days),scope='account')
