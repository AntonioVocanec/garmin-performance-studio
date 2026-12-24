"""Only timestamped VO2 rows returned by the existing MCP. This is a private display
overlay, not native measurement history. No network, extrapolation or new login.
The sync caller must hold its verified local producer generation lease until capture returns."""
import json
import os
import re
import tempfile
from pathlib import Path
from .vo2_dated_archive import _date, _scope, _value

FILE = 'garmin-running-vo2-mcp-display-v1.json'
BACKUP = 'mcp-chart-display/' + FILE
CONTRACT = 'mcp-running-vo2-display-v1'
LIMIT = 2 * 1024 * 1024
SOURCES = frozenset({'get_max_metrics','get_training_status'})

def _valid_date(value):
    try:
        _date(value)
        return True
    except (ValueError,TypeError):
        return False

def rows(payload, start, end):
    if (not _scope(start,end) or not isinstance(payload,dict) or
        (payload.get('start_date'),payload.get('end_date'),payload.get('sport'))!=(start,end,'running') or
        payload.get('request_errors') or not isinstance(payload.get('trend'),list) or len(payload['trend'])>180):
        raise ValueError('Unconfirmed MCP window')
    found={}
    for item in payload['trend']:
        if not isinstance(item,dict) or item.get('sport','running')!='running':continue
        d=item.get('date');v=item.get('vo2_max');kind=item.get('source');carry=item.get('carried_forward',False)
        if not _valid_date(d) or not start<=d<=end or not _value(v) or not isinstance(kind,str) or kind not in SOURCES or type(carry) is not bool:continue
        origin=item.get('source_date')
        if origin is not None and (not _valid_date(origin) or origin>d or (not carry and origin!=d)):continue
        row=dict(date=d,value=v,source=kind,carriedForward=carry,sourceDate=origin)
        if d in found and found[d]!=row:raise ValueError('Contradictory MCP rows')
        found[d]=row
    return found

def load(path,owner):
    if not isinstance(owner,str) or not re.fullmatch('[a-f0-9]{64}',owner):raise ValueError('Unbound source')
    try:
        with Path(path).open('rb') as f:raw=f.read(LIMIT+1)
    except FileNotFoundError:return {}
    if len(raw)>LIMIT:raise ValueError('MCP display archive size limit')
    doc=json.loads(raw)
    if not isinstance(doc,dict) or doc.get('contract')!=CONTRACT or doc.get('owner')!=owner or not isinstance(doc.get('rows'),list):
        raise ValueError('Invalid MCP display archive')
    found={}
    for row in doc['rows']:
        if not isinstance(row,dict) or set(row)!={'date','value','source','carriedForward','sourceDate'}:raise ValueError('Invalid stored row')
        d=row['date'];origin=row['sourceDate'];carry=row['carriedForward']
        if (not _valid_date(d) or d in found or not _value(row['value']) or not isinstance(row['source'],str) or row['source'] not in SOURCES or type(carry) is not bool or
           origin is not None and (not _valid_date(origin) or origin>d or (not carry and origin!=d))):raise ValueError('Invalid stored row')
        found[d]=row
    return found

def retain(path,owner,updates,verified):
    old=load(path,owner); merged=dict(old)
    for d,row in updates.items():
        prev=merged.get(d)
        if prev and not prev['carriedForward'] and row['carriedForward']:continue
        if prev and prev['value']!=row['value'] and row['carriedForward']==prev['carriedForward']:
            raise ValueError('Conflicting reported observations')
        merged[d]=row
    if merged==old:return 0
    data=json.dumps(dict(contract=CONTRACT,owner=owner,rows=[merged[d] for d in sorted(merged)]),
                    separators=(',',':'),allow_nan=False).encode()
    if len(data)>LIMIT:raise ValueError('MCP display archive size limit')
    fd,name=tempfile.mkstemp(prefix=FILE+'.',dir=path.parent)
    try:
        with os.fdopen(fd,'wb') as out:out.write(data);out.flush();os.fsync(out.fileno())
        verified()
        os.replace(name,path)
    finally:Path(name).unlink(missing_ok=True)
    return sum(old.get(d)!=row for d,row in merged.items())

def overlay(base,reported):
    if not reported:return base
    history=[]
    for seed in base['history']:
        row=reported.get(seed['date'])
        history.append(dict(row,reportedByMcp=True) if row is not None else seed)
    visible=[row for row in history if row['value'] is not None]
    last=visible[-1] if visible else {}
    watch=base.get('watchValue') if (last.get('date'),last.get('value'))==(base.get('date'),base.get('value')) else None
    return dict(base,history=history,dataDays=len(visible),date=last.get('date'),value=last.get('value'),watchValue=watch)
