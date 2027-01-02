"""MCP-13 profile reads and exact dated formal observations.

Only the existing worker owns provider admission. Projected source evidence is
persisted under the existing immutable archive/account binding. Unknowns, failed
pages and shorter contradictory observations cannot delete a confirmed value.
This module is never an independent scheduler and never creates a Garmin session.
"""
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import json
import re
import os
from hashlib import sha256
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from zipfile import ZipFile
from . import daily_source_archive as archive, mcp_overview_settings as settings
from . import period_archive_retention as retention
from . import mcp_profile_companion_contract as contract

SOURCES = {
    'profile_gear': (21600, 600),
    'profile_records': (3600, 3600),
    'fitness_age': (3600, 1800),
    'fitness_age_history': (21600, 1800),
    'health_status': (600, 1800),
}
RACE_HISTORY='race_prediction'
DATED = ('fitness_age','fitness_age_history','health_status',RACE_HISTORY)
BODY_HISTORY='profile_body_history'
MAX_BYTES = 4 * 1024 * 1024
MAX_RECORD_HISTORY=4_000
PREFIX='mcp-profile-extra-v1/'
MAX_BACKUP_BYTES=64*1024*1024
MAX_BACKUP_ENTRIES=20_000
MANIFEST=PREFIX+'manifest.json'
COVERAGES=frozenset({'current','confirmed_empty','partial','unknown'})


@dataclass(frozen=True)
class CaptureResult:
    state: str
    coverage: str
    changed: bool=False
    records: int=0
    source_day: str|None=None


def _directory(core, owner, directory=None):
    root=retention.root() if directory is None else retention._plain(directory)
    bound=settings._scope(root,core.ARCHIVE_PATH,owner)
    return retention._plain(bound/'mcp-profile-extra-v1')


def _path(core,owner,key,day=None,directory=None):
    if key not in SOURCES and key not in (BODY_HISTORY,RACE_HISTORY):raise ValueError('Unknown profile source')
    if key in DATED:
        if day is None or str(contract.day(str(day)))!=str(day):raise ValueError('Missing source date')
        leaf=key+'-'+str(day)+'.json'
    else:
        if day is not None:raise ValueError('Inventory/record snapshots are not daily measurements')
        leaf=key+'.json'
    return retention._plain(_directory(core,owner,directory)/leaf)


def _encode(value):
    raw=json.dumps(value,ensure_ascii=True,allow_nan=False,separators=(',',':'),sort_keys=True).encode()
    if len(raw)>MAX_BYTES:raise ValueError('Profile archive exceeds size limit')
    return raw


def _stamps(stamps):
    if not isinstance(stamps,tuple) or len(stamps)!=2:raise ValueError('No verified source timestamp')
    requested,fetched=(archive._instant(x) for x in stamps)
    if requested>fetched or fetched>datetime.now(timezone.utc):
        raise ValueError('Invalid source observation order')
    return requested,fetched


def _canonical_dated(key,row,day):
    item=(contract.health_item(row) if key=='health_status' else contract.race_prediction_item(row) if key==RACE_HISTORY
          else contract.fitness_item(row,details=key=='fitness_age'))
    if item!=row or item['calendarDate']!=str(day):raise ValueError('Unverified stored date/shape')
    return item


def _gear_rows(rows,maximum=contract.MAX_GEAR):
    if not isinstance(rows,list) or len(rows)>maximum:raise ValueError('Invalid retained inventory')
    if [contract.gear_item(x) for x in rows]!=rows:raise ValueError('Invalid retained inventory item')
    if len({contract._uuid(x) for x in rows})!=len(rows):raise ValueError('Duplicate retained gear UUID')
    return rows


def _record_rows(rows,maximum=contract.MAX_RECORDS):
    if not isinstance(rows,list) or len(rows)>maximum:raise ValueError('Invalid official records collection')
    if [contract.record_item(x) for x in rows]!=rows:raise ValueError('Invalid retained official record')
    if len({contract.ident(x['id']) for x in rows})!=len(rows):raise ValueError('Duplicate retained record ID')
    return rows


def _read(core,owner,key,day=None,directory=None):
    path=_path(core,owner,key,day,directory)
    try:record=json.loads(retention._get(path,MAX_BYTES),object_pairs_hook=settings._pairs)
    except FileNotFoundError:return None
    record=_validate_record(core,owner,key,day,record)
    _directory(core,owner,directory)
    return record


def _validate_record(core,owner,key,day,record):
    if not isinstance(record,dict) or record.get('kind')!=key+'-v1' or (record.get('archive'),record.get('account'))!=owner:
        raise ValueError('Different stored profile identity')
    base={'kind','archive','account','requestedAt','observedAt','changedAt'}
    required=base|({'date','coverage','data','observations'} if key==RACE_HISTORY else {'date','coverage','data'} if key in DATED else
                   {'snapshot','builder','previousItems'} if key=='profile_gear' else
                   {'observations'} if key==BODY_HISTORY else {'snapshot','history'})
    optional={'unsupportedAt'} if key=='profile_gear' else set()
    if not required<=set(record)<=required|optional:raise ValueError('Unexpected stored profile fields')
    requested,fetched=_stamps((record['requestedAt'],record['observedAt']))
    changed=archive._instant(record['changedAt'])
    if changed>fetched:raise ValueError('Invalid change timestamp')
    if key in DATED:
        if record.get('date')!=str(day) or day is None or contract.day(str(day))>core.iso_today():
            raise ValueError('Invalid stored source date')
        if record.get('coverage') not in ('current','confirmed_empty','partial'):
            raise ValueError('Invalid source evidence')
        row=_canonical_dated(key,record['data'],day)
        if record['coverage']=='confirmed_empty' and (key!='health_status' or row['metrics']):
            raise ValueError('Inconsistent absent source date')
        if key==RACE_HISTORY:
            observations=record['observations']
            if not isinstance(observations,list) or not 1<=len(observations)<=1000:
                raise ValueError('Invalid dated prediction observations')
            seen=set()
            for item in observations:
                if not isinstance(item,dict) or set(item)!={'data','source','requestedAt','observedAt'} or item['source'] not in ('latest','daily_range'):
                    raise ValueError('Invalid prediction observation evidence')
                stamp=_stamps((item['requestedAt'],item['observedAt']))
                if stamp[1]>fetched:raise ValueError('Prediction observation exceeds record timestamp')
                _canonical_dated(key,item['data'],day)
                identity=(item['source'],json.dumps(item['data'],sort_keys=True))
                if identity in seen:raise ValueError('Duplicate prediction observation evidence')
                seen.add(identity)
            if _race_choice(observations)!=record['data'] or record['coverage']!=('current' if len(row)==len(contract.RACE_FIELDS)+1 else 'partial'):
                raise ValueError('Invalid selected race prediction')
    elif key=='profile_gear':
        snapshot,builder,retired=record['snapshot'],record['builder'],record['previousItems']
        if record.get('unsupportedAt') is not None and archive._instant(record['unsupportedAt'])>fetched:
            raise ValueError('Invalid inventory cap observation')
        if snapshot is not None:
            if not isinstance(snapshot,dict) or set(snapshot)!={'items','coverage','requestedAt','observedAt'}:
                raise ValueError('Unexpected inventory snapshot fields')
            _gear_rows(snapshot['items'])
            if snapshot.get('coverage') not in ('current','confirmed_empty'):raise ValueError('Invalid inventory completion evidence')
            if snapshot['coverage']=='confirmed_empty' and snapshot['items']:raise ValueError('Conflicting empty inventory')
            _stamps((snapshot['requestedAt'],snapshot['observedAt']))
        if builder is not None:
            if not isinstance(builder,dict) or set(builder)!={'items','coverage','requestedAt','observedAt','next'} or builder['coverage']!='partial':
                raise ValueError('Unexpected inventory continuation fields')
            rows=_gear_rows(builder['items'])
            _stamps((builder['requestedAt'],builder['observedAt']))
            if not rows or len(rows)%contract.GEAR_LIMIT or builder.get('next')!=len(rows) or len(rows)>=contract.MAX_GEAR:
                raise ValueError('Invalid inventory continuation')
        _gear_rows(retired,MAX_RECORD_HISTORY)
    elif key==BODY_HISTORY:
        from .mcp_profile_refresh import _body
        rows=record['observations']
        if _body(rows,core.iso_today(),first=date.min)!=rows or len({json.dumps(x,sort_keys=True) for x in rows})!=len(rows):
            raise ValueError('Invalid retained composition source observations')
    elif key=='profile_records':
        current,history=record['snapshot'],record['history']
        if current is not None:
            if not isinstance(current,dict) or set(current)!={'items','coverage','requestedAt','observedAt'}:
                raise ValueError('Unexpected official record snapshot fields')
            rows=_record_rows(current['items'])
            if current.get('coverage') not in ('current','confirmed_empty','partial') or current['coverage']=='confirmed_empty' and rows:
                raise ValueError('Invalid current official-record evidence')
            _stamps((current['requestedAt'],current['observedAt']))
        _record_rows(history,MAX_RECORD_HISTORY)
    return record


def _check_bound(core,mcp,owner,marker,stamps,directory=None):
    if (owner is None or mcp.current_scope()!=owner or mcp.current_producer()!=owner or
            not mcp.marker_current(marker)):
        raise ValueError('No verified producer lease')
    _directory(core,owner,directory)
    return _stamps(stamps)


def _projection(key,raw,args):
    if not isinstance(raw,dict) or raw.get('contract')!=contract.CONTRACTS[key]:
        raise ValueError('Unknown MCP profile contract')
    if raw.get('coverage') not in COVERAGES and not (key=='fitness_age' and raw.get('coverage')=='stale'):
        raise ValueError('Unknown MCP profile contract')
    allowed={'contract','profileId','coverage','items',*args}
    if key=='profile_gear':allowed.add('hasMore')
    if set(raw)-allowed or any(raw.get(name)!=value for name,value in args.items()):
        raise ValueError('Different MCP request parameters')
    rows=raw.get('items')
    coverage=raw['coverage']
    if coverage=='unknown':
        if rows!=[]:raise ValueError('Contradictory unknown result')
        return rows,coverage
    if key=='profile_gear':
        expected=contract.project_gear(rows,**args)
        if expected['items']!=rows or expected['coverage']!=coverage or expected['hasMore'] is not raw.get('hasMore'):
            raise ValueError('Noncanonical inventory envelope')
    elif key=='profile_records':
        _record_rows(rows)
        if not rows and coverage=='current' or rows and coverage=='confirmed_empty':
            raise ValueError('Contradictory official-record result')
    elif key=='fitness_age':
        if coverage not in ('current','stale') or not isinstance(rows,list) or len(rows)!=1:raise ValueError('Date not verified')
        expected=contract.day(args['date'])
        if coverage=='stale':
            expected-=timedelta(days=1)
            if not isinstance(rows[0],dict) or not rows[0].get('lastUpdated'):raise ValueError('Missing source stamp')
        _canonical_dated(key,rows[0],expected)
    else:
        expected=contract.project_range(rows,**args,kind=key)
        if expected['items']!=rows or coverage=='current' and expected['coverage']!='current' or coverage=='confirmed_empty' and rows:
            raise ValueError('Noncanonical dated range')
    return rows,coverage


def _base(key,owner,old,requested,fetched,changed):
    return {'kind':key+'-v1','archive':owner[0],'account':owner[1],
            'requestedAt':archive._iso(requested),'observedAt':archive._iso(fetched),
            'changedAt':archive._iso(fetched) if changed or not old else old['changedAt']}


def _observation(rows,coverage,requested,fetched):
    return {'items':rows,'coverage':coverage,'requestedAt':archive._iso(requested),'observedAt':archive._iso(fetched)}


def _write(core,mcp,owner,marker,key,row,day=None,directory=None):
    path=_path(core,owner,key,day,directory)
    _validate_record(core,owner,key,day,row)
    raw=_encode(row)
    path.parent.mkdir(parents=True,exist_ok=True)
    if mcp.current_scope()!=owner or not mcp.marker_current(marker):
        raise ValueError('Retired producer')
    archive._replace(path,raw)


def _newer(old,requested,fetched):
    return not old or (archive._instant(old['requestedAt'])<requested and archive._instant(old['observedAt'])<=fetched)


def _merge_health(old,new):
    previous={v['type']:v for v in old['metrics']}
    incoming={v['type']:v for v in new['metrics']}
    # A shorter or degraded response never replaces a prior valid formal
    # nightly report. Do not mix bounds/status/outlier totals across responses.
    if not previous.keys()<=incoming.keys():return False
    for kind,oldm in previous.items():
        newm=incoming[kind]
        if any(oldm.get(k) is not None and newm.get(k) is None for k in ('value','baselineLowerLimit','baselineUpperLimit')):
            return False
        if oldm['status']!='UNKNOWN' and newm['status']=='UNKNOWN':return False
    return True


def _merge_fitness(old,new):
    # Existing detailed component values are not displaced by a less complete
    # detail response. Daily sources are independent from detail sources.
    if not {k for k in old if k!='components'}<=set(new):return False
    for key,fields in old.get('components',{}).items():
        if not set(fields)<=set(new.get('components',{}).get(key,{})):return False
    return True


def capture(core,mcp,key,raw,owner,marker,stamps,args,*,directory=None):
    """Capture one already admitted and identity-bound source response.

    History lane may pass exact requested ranges; every returned row is checked
    against that interval and independently dated. Absence of a day in a sparse
    response does not write an absence record. Return actual coverage, not an
    inference from the requested interval.
    """
    if key not in SOURCES:raise ValueError('Unknown profile source')
    requested,fetched=_check_bound(core,mcp,owner,marker,stamps,directory)
    mcp._validate_explicit_owner(raw,owner)
    rows,coverage=_projection(key,raw,args)
    if coverage=='unknown':return CaptureResult('deferred','unknown')
    if ((key in DATED and any(contract.day(r['calendarDate'])>core.iso_today() for r in rows)) or
            (key=='profile_records' and any(contract.day(r['date'])>core.iso_today() for r in rows))):
        raise ValueError('Future source date')
    if key=='fitness_age' and coverage=='stale':
        # A successful read of yesterday's detail is evidence of its source day,
        # never a new record for today or permission to rewrite yesterday.
        if contract.day(args['date'])!=core.iso_today():return CaptureResult('deferred','unknown')
        return CaptureResult('received','stale',False,0,rows[0]['calendarDate'])
    root=retention.root() if directory is None else directory
    with mcp.producer_lease(owner),retention._lock(root):
        _check_bound(core,mcp,owner,marker,stamps,directory)
        if key=='profile_gear':
            return _capture_inventory(core,mcp,key,owner,marker,requested,fetched,rows,coverage,args,directory)
        if key=='profile_records':
            return _capture_records(core,mcp,key,owner,marker,requested,fetched,rows,coverage,directory)
        # Prevalidate every prior shard before performing any write. An invalid
        # row or unreadable prior file may not be silently replaced.
        selected=[];protected=0
        for row in rows:
            d=row['calendarDate'];old=_read(core,owner,key,d,directory)
            if not _newer(old,requested,fetched):
                protected+=1;continue
            if old and not (_merge_health(old['data'],row) if key=='health_status' else _merge_fitness(old['data'],row)):
                protected+=1;continue
            changed=not old or old['data']!=row
            row_coverage='confirmed_empty' if key=='health_status' and not row['metrics'] else 'current'
            # A row missing one or more measured metrics may still have genuine
            # formal thresholds. Store it as partial, never fabricate the rest.
            if key=='health_status' and row_coverage=='current' and len({m['type'] for m in row['metrics'] if m['type']!='SKIN_TEMP_F'})<5:
                row_coverage='partial'
            record={**_base(key,owner,old,requested,fetched,changed),'date':d,'data':row,'coverage':row_coverage}
            _encode(record);selected.append((record,changed))
        for record,_ in selected:_write(core,mcp,owner,marker,key,record,record['date'],directory)
        if not selected:
            return CaptureResult('empty' if coverage=='confirmed_empty' else 'deferred','confirmed_empty' if coverage=='confirmed_empty' else 'partial' if protected else coverage)
        final_coverage='partial' if protected or coverage=='partial' or any(r['coverage']=='partial' for r,_ in selected) else coverage
        measured=[r['date'] for r,_ in selected if r['coverage']!='confirmed_empty']
        state='received' if measured else 'empty'
        return CaptureResult(state,final_coverage,any(ch for _,ch in selected),
                             len(measured),max(measured) if measured else None)


def _capture_inventory(core,mcp,key,owner,marker,requested,fetched,rows,coverage,args,directory):
    old=_read(core,owner,key,directory=directory)
    if not _newer(old,requested,fetched):return CaptureResult('deferred','partial')
    snapshot=old['snapshot'] if old else None;builder=old['builder'] if old else None
    previous=old['previousItems'] if old else []
    start=args['start']
    if start==0:collected=[]
    elif (builder is None or start!=builder['next'] or
          requested-archive._instant(builder['requestedAt'])>timedelta(days=1)):
        return CaptureResult('deferred','partial')
    else:collected=builder['items']
    if {contract._uuid(x) for x in collected}&{contract._uuid(x) for x in rows}:
        # Repeated page/order mutation: restage from page zero on a later
        # admitted slot. Previously completed inventory is kept.
        record={**_base(key,owner,old,requested,fetched,False),'snapshot':snapshot,'builder':None,'previousItems':previous}
        _write(core,mcp,owner,marker,key,record,directory=directory)
        return CaptureResult('deferred','partial')
    combined=[*collected,*rows]
    if coverage=='partial':
        if len(combined)>=contract.MAX_GEAR:
            # At the safety cap the terminal page has not been proven.
            record={**_base(key,owner,old,requested,fetched,False),'snapshot':snapshot,
                    'builder':None,'previousItems':previous,'unsupportedAt':archive._iso(fetched)}
            _write(core,mcp,owner,marker,key,record,directory=directory)
            return CaptureResult('deferred','unsupported')
        builder={**_observation(combined,'partial',requested,fetched),
                 'requestedAt':builder['requestedAt'] if start and builder else archive._iso(requested),'next':len(combined)}
        record={**_base(key,owner,old,requested,fetched,False),'snapshot':snapshot,'builder':builder,'previousItems':previous}
        _write(core,mcp,owner,marker,key,record,directory=directory)
        return CaptureResult('deferred','partial',False,len(rows))
    old_items=snapshot['items'] if snapshot else []
    # Missing from a newer complete inventory does not destroy earlier
    # observations. They are retained separately, not displayed as current.
    by_id={contract._uuid(x):x for x in [*previous,*old_items]}
    for item in combined:by_id.pop(contract._uuid(item),None)
    prior=list(by_id.values());_gear_rows(prior,MAX_RECORD_HISTORY)
    changed=not snapshot or old_items!=combined
    snapshot=_observation(combined,'current' if combined else 'confirmed_empty',requested,fetched)
    record={**_base(key,owner,old,requested,fetched,changed),'snapshot':snapshot,'builder':None,'previousItems':prior}
    _write(core,mcp,owner,marker,key,record,directory=directory)
    return CaptureResult('received' if combined else 'empty',snapshot['coverage'],changed,len(combined))


def _capture_records(core,mcp,key,owner,marker,requested,fetched,rows,coverage,directory):
    from collections import Counter
    old=_read(core,owner,key,directory=directory)
    if not _newer(old,requested,fetched):return CaptureResult('deferred','partial')
    if coverage=='partial' and not rows:return CaptureResult('deferred','partial')
    snapshot=old['snapshot'] if old else None
    # A new record may replace an ID, but a partial list cannot retire a discipline.
    accepted=(coverage!='partial' or snapshot is None or
              (snapshot['coverage']=='partial' and
               Counter(r['typeId'] for r in rows)>=Counter(r['typeId'] for r in snapshot['items'])))
    current=_observation(rows,coverage,requested,fetched) if accepted else snapshot
    previous=old['history'] if old else []
    by_id={contract.ident(x['id']):x for x in previous}
    by_id.update({contract.ident(x['id']):x for x in rows})
    history=list(by_id.values());_record_rows(history,MAX_RECORD_HISTORY)
    changed=(snapshot is None or current['items']!=snapshot['items'] or current['coverage']!=snapshot['coverage'] or history!=previous)
    record={**_base(key,owner,old,requested,fetched,changed),'snapshot':current,'history':history}
    _write(core,mcp,owner,marker,key,record,directory=directory)
    return CaptureResult('empty' if coverage=='confirmed_empty' else 'received' if accepted else 'deferred',
                         coverage,changed,len(rows))


def _date_records(core,owner,key,start,end,directory=None):
    """Enumerate existing local shards, never probe 365 absent filenames."""
    if key not in DATED or owner is None or core.garmin_mcp_source.client.current_scope()!=owner:return {}
    lo,hi=contract.range_days(str(start),str(end),365)
    result={}
    prefix=key+'-'
    try:
        folder=_directory(core,owner,directory)
        candidates=tuple(folder.glob(prefix+'*.json')) if folder.is_dir() else ()
    except (ValueError,OSError,TypeError):return {}
    for path in candidates:
        try:
            d=path.stem[len(prefix):];date=contract.day(d)
        except (ValueError,TypeError):continue
        if not lo<=date<=hi:continue
        try:row=_read(core,owner,key,d,directory)
        except (ValueError,OSError,TypeError,KeyError,OverflowError):
            result[d]=None;continue
        if row:result[d]=row
    return result if core.garmin_mcp_source.client.current_scope()==owner else {}


def recorded_dates(core,owner,key,start,end,*,directory=None):
    """Return exact persisted date states only; absent date is unverified."""
    return {d:row['coverage'] if row else 'unavailable'
            for d,row in _date_records(core,owner,key,start,end,directory).items()}


def _safe_read(core,owner,key,day=None,directory=None):
    if owner is None or core.garmin_mcp_source.client.current_scope()!=owner:return None
    try:record=_read(core,owner,key,day,directory)
    except (ValueError,OSError,TypeError,KeyError,OverflowError):return None
    return record if core.garmin_mcp_source.client.current_scope()==owner else None


def gear_inventory(core,owner,*,directory=None):
    record=_safe_read(core,owner,'profile_gear',directory=directory)
    if not record or record['snapshot'] is None:return None
    value=record['snapshot'];raw=value['items']
    normalized=core.normalize_garmin_gear_inventory(raw)
    by_uuid={item['uuid']:item for item in raw}
    for item in normalized['items']:
        row=by_uuid[item['uuid']]
        types=row.get('associatedActivityTypes')
        item['defaultsAvailable']=types is not None
        item['defaultSports']=sorted(x['activityTypeKey'] for x in types or [] if x['defaultGear'])
        item['isDefault']=bool(item['defaultSports']) if types is not None else None
    return dict(normalized,source='Garmin MCP',inventoryComplete=True,
                _fetchedAt=value['observedAt']) if core.garmin_mcp_source.client.current_scope()==owner else None


def personal_records(core,owner,through,*,directory=None):
    record=_safe_read(core,owner,'profile_records',directory=directory)
    if not record or record['snapshot'] is None:return None
    snapshot=record['snapshot']
    # Preserve the source's discipline, ID, exact value/unit and local date.
    # The existing training panel currently shows running records only.
    valid=[r for r in snapshot['items'] if r.get('activityType')=='running' and 1<=r['typeId']<=7 and
           contract.day(r['date'])<=through]
    labels={1:"Najbrži 1 km",2:"Najbrža milja",3:"Najbržih 5 km",4:"Najbržih 10 km",
            5:"Najbrži polumaraton",6:"Najbrži maraton",7:"Najdulje trčanje"}
    normalized=[]
    for source in sorted(valid,key=lambda r:r['typeId']):
        result=dict(typeId=source['typeId'],label=labels[source['typeId']],value=source['value'],date=source['date'],
                    activityName=source.get('activityName'),activityId=source.get('activityId'),
                    recordId=source['id'],sourceValue=source['value'],sourceUnit=source['unit'],
                    sourceDate=source['date'],sourceStatus='ACCEPTED')
        result.update(distanceKm=source['value']/1000) if source['typeId']==7 else result.update(timeSeconds=source['value'])
        normalized.append(result)
    return {'items':normalized,'partial':snapshot['coverage']=='partial','fetchedAt':snapshot['observedAt']} if core.garmin_mcp_source.client.current_scope()==owner else None


def fitness_history(core,owner,start,end,*,directory=None):
    records=_date_records(core,owner,'fitness_age_history',start,end,directory)
    return [record['data'] for _,record in sorted(records.items()) if record and record['coverage']=='current']


def covered_exact(path,params):
    return (re.fullmatch(r'fitnessage-service/fitnessage/v2/\d{4}-\d{2}-\d{2}',path) is not None
            and params in (None,{}))


def read_exact(core,path,params,owner,*,directory=None):
    if not covered_exact(path,params):return None
    date=path.rsplit('/',1)[1]
    row=_safe_read(core,owner,'fitness_age',date,directory)
    if row is None:row=_safe_read(core,owner,'fitness_age_history',date,directory)
    if row is None:return None
    return {'ok':True,'data':row['data'],'_fetchedAt':row['observedAt'],'_noSourceRead':True,
            'freshness':'stale','partial':row['kind']=='fitness_age_history-v1'}


HEALTH_NAMES={'HR':'heart','HRV':'hrv','RESPIRATION':'respiration','SKIN_TEMP_C':'temperature','SPO2':'oxygen'}
STATUS={'IN_RANGE':'within','ABOVE':'high','BELOW':'low','UNKNOWN':'unknown'}


def health_status(core,through,owner,*,directory=None):
    if owner is None or through>core.iso_today():return None
    # Keep the existing 56-slot view unless the local archive actually has
    # a real earlier formal observation. The existing chart controls can then
    # expose 90 or 365 slots, with unverified dates still explicit gaps.
    records=_date_records(core,owner,'health_status',through-timedelta(days=364),through,directory)
    oldest=min((contract.day(d) for d,row in records.items() if row and row['data']['metrics']),default=through)
    length=365 if (through-oldest).days>=90 else 90 if (through-oldest).days>=56 else 56
    first=through-timedelta(days=length-1);days=[];stamps=[];complete=True;available=False
    for offset in range(length):
        date=str(first+timedelta(days=offset))
        record=records.get(date)
        readings={name:dict(value=None,low=None,high=None,status='missing',count=None) for name in HEALTH_NAMES.values()}
        outliers=None
        if record:
            raw=record['data'];stamps.append(record['observedAt'])
            for item in raw['metrics']:
                kind=HEALTH_NAMES.get(item['type'])
                if kind is None:continue
                value=item['value'];state=STATUS[item['status']]
                # Garmin's UNKNOWN+0 is the old native absent-value sentinel;
                # preserve the raw value privately, expose no fake measured zero.
                if state=='unknown' and (value is None or kind!='temperature' and value==0):value=None;state='missing'
                readings[kind]=dict(value=value,low=item['baselineLowerLimit'],high=item['baselineUpperLimit'],
                                    status=state,count=None)
                available |= item['baselineLowerLimit'] is not None and item['baselineUpperLimit'] is not None
            outliers=raw['outliersCount']
            complete &= record['coverage'] in ('current','confirmed_empty')
        else:complete=False
        days.append(dict(date=date,readings=readings,outliers=outliers,
                         sourceCoverage=record['coverage'] if record else 'unknown',source='Garmin MCP' if record else None))
    if not available or core.garmin_mcp_source.client.current_scope()!=owner:return None
    return dict(ok=True,through=str(through),days=days,fetchedAt=min(stamps),
                latestFetchedAt=max(stamps,key=archive._instant),stale=True,partial=not complete,
                measuredOnly=False,baselinesAvailable=True,_noSourceRead=True)


def _args(core,owner,key):
    day=core.iso_today()
    if key=='profile_gear':
        record=_read(core,owner,key)
        builder=record['builder'] if record else None
        if record and record.get('unsupportedAt') and datetime.now(timezone.utc)-archive._instant(record['unsupportedAt'])<timedelta(days=7):
            return None
        if builder and datetime.now(timezone.utc)-archive._instant(builder['requestedAt'])>timedelta(days=1):
            builder=None
        return {'start':builder['next'] if builder else 0,'limit':contract.GEAR_LIMIT}
    if key=='profile_records':return {}
    if key=='fitness_age':return {'date':str(day)}
    return {'start_date':str(day-timedelta(days=6 if key=='fitness_age_history' else 1)),'end_date':str(day)}


def _result(value,fetched=None,retry_after=0):
    from . import local_mcp_refresh as refresh
    # Old isolated regression harness uses Outcome before the integrated
    # scheduler's Observation metadata exists; no extra provider calls.
    if not hasattr(refresh,'Observation'):return refresh.Outcome(value.state,retry_after)
    evidence=refresh.Observation(changed=value.changed,coverage=value.coverage,source_day=value.source_day,
                                fetched_at=fetched,records=value.records)
    return refresh.Outcome(value.state,retry_after,evidence=evidence)


def make_job(core,mcp,scope,key):
    from .local_mcp_refresh import RefreshJob, Outcome
    tool=contract.TOOLS[key][0]
    interval,retry=SOURCES[key]
    def run():
        if mcp.tools is None or tool not in mcp.tools:
            return _result(CaptureResult('deferred','unsupported'),retry_after=interval)
        with mcp.refresh_permission():
            owner=scope()
            if owner is None or mcp.current_producer()!=owner:return Outcome('blocked')
            try:_directory(core,owner);args=_args(core,owner,key)
            except (OSError,ValueError,TypeError,KeyError,OverflowError):return Outcome('blocked')
            if args is None:return _result(CaptureResult('deferred','unsupported'),retry_after=interval)
            raw=mcp.read_bound(tool,args,owner)
            if raw is None:return Outcome('deferred')
            marker,stamps=mcp.marker(),mcp.stamps()
            if scope()!=owner or not mcp.marker_current(marker):return Outcome('blocked')
            try:value=capture(core,mcp,key,raw,owner,marker,stamps,args)
            except (OSError,ValueError,TypeError,KeyError,OverflowError):return Outcome('deferred')
            fetched=stamps[1]
            return _result(value,fetched,retry_after=interval if value.coverage=='unsupported' else 0)
    return RefreshJob(key,interval,run,retry=retry,manual_interval=interval)


def jobs(core,mcp,scope):
    return tuple(make_job(core,mcp,scope,key) for key in SOURCES)



def retain_body_history_locked(core,mcp,owner,marker,requested,fetched,rows):
    """Call under the existing owner producer lease AND private archive lock.

    Store already measured composition observations separately before updating
    the current MCP-12-compatible 365-day snapshot. The older writer does not
    know this namespace, so rollback cannot erase earlier measurements or
    superseded daily source corrections. No new Garmin job or extra payload.
    """
    from .mcp_profile_refresh import _body
    rows=_body(rows,core.iso_today(),first=date.min)
    if not rows:return
    old=_read(core,owner,BODY_HISTORY)
    previous=old['observations'] if old else []
    # Exact canonical rows only. Preserve distinct source observations;
    # neither infer timestamps nor merge missing values from different rows.
    existing={json.dumps(r,sort_keys=True) for r in previous}
    merged=list(previous)
    for row in rows:
        digest=json.dumps(row,sort_keys=True)
        if digest not in existing:
            merged.append(row);existing.add(digest)
    if merged==previous:return
    if not _newer(old,requested,fetched):raise ValueError('Older composition history observation')
    record={**_base(BODY_HISTORY,owner,old,requested,fetched,True),'observations':merged}
    _write(core,mcp,owner,marker,BODY_HISTORY,record)



def _race_choice(observations):
    # Never fill a missing distance from a different observation. Retain all
    # distinct real rows; the latest complete row is preferred for a date,
    # otherwise show the latest partial row with only its actual distances.
    return max(observations,key=lambda item:(len(item['data'])==len(contract.RACE_FIELDS)+1,
                archive._instant(item['observedAt']),archive._instant(item['requestedAt']),item['source']=='latest'))['data']


def retain_race_history_locked(core,mcp,owner,marker,requested,fetched,rows,*,source='latest',directory=None):
    """Existing producer lease + archive lock only; no provider dispatch."""
    if source not in ('latest','daily_range'):raise ValueError('Invalid prediction source')
    _check_bound(core,mcp,owner,marker,(archive._iso(requested),archive._iso(fetched)),directory)
    selected=[];dates=set()
    for input_row in rows:
        row=contract.race_prediction_item(input_row);d=row['calendarDate']
        if row!=input_row or d in dates or contract.day(d)>core.iso_today():raise ValueError('Invalid retained prediction date')
        dates.add(d);old=_read(core,owner,RACE_HISTORY,d,directory)
        observations=list(old['observations']) if old else []
        if any(o['source']==source and o['data']==row for o in observations):continue
        observations.append(dict(data=row,source=source,requestedAt=archive._iso(requested),observedAt=archive._iso(fetched)))
        if len(observations)>1000:raise ValueError('Prediction observations exceed safety bound')
        chosen=_race_choice(observations)
        # Seeding the previous latest observation may introduce an older fetch;
        # the envelope's observed timestamp stays at its greatest real value.
        last=max(observations,key=lambda o:(archive._instant(o['observedAt']),archive._instant(o['requestedAt'])))
        req,obs=_stamps((last['requestedAt'],last['observedAt']))
        record={**_base(RACE_HISTORY,owner,old,req,obs,True),'date':d,'data':chosen,
                'coverage':'current' if len(chosen)==len(contract.RACE_FIELDS)+1 else 'partial','observations':observations}
        _encode(record);_validate_record(core,owner,RACE_HISTORY,d,record);selected.append((record,d))
    for record,d in selected:_write(core,mcp,owner,marker,RACE_HISTORY,record,d,directory)
    return len(selected)


def capture_race_range(core,mcp,raw,owner,marker,stamps,args,*,directory=None):
    """Only a separately admitted one-time MCP daily range may call this."""
    requested,fetched=_check_bound(core,mcp,owner,marker,stamps,directory)
    mcp._validate_explicit_owner(raw,owner)
    if (not isinstance(raw,dict) or raw.get('contract')!=contract.RACE_HISTORY_CONTRACT or
            set(args)!={'start_date','end_date'} or any(raw.get(k)!=v for k,v in args.items()) or
            set(raw)-{'contract','profileId','coverage','items','diagnostic',*args}):
        raise ValueError('Invalid race history response contract')
    lo,hi=contract.range_days(args['start_date'],args['end_date'],90)
    if hi>core.iso_today():raise ValueError('Future prediction query')
    coverage=raw.get('coverage');rows=raw.get('items')
    if coverage=='unknown':
        if rows!=[]:raise ValueError('Contradictory unknown race result')
        return CaptureResult('deferred','unknown')
    if coverage not in ('current','partial','confirmed_empty') or not isinstance(rows,list):raise ValueError('Invalid race history coverage')
    projected=contract.project_race_daily(rows,**args)
    if projected['items']!=rows or (coverage=='current' and projected['coverage']!='current') or (coverage=='confirmed_empty' and rows):
        raise ValueError('Noncanonical race history response')
    if not rows:return CaptureResult('empty' if coverage=='confirmed_empty' else 'deferred',coverage)
    with mcp.producer_lease(owner),retention._lock(retention.root() if directory is None else directory):
        changed=retain_race_history_locked(core,mcp,owner,marker,requested,fetched,rows,source='daily_range',directory=directory)
    return CaptureResult('received',coverage,bool(changed),len(rows),max(r['calendarDate'] for r in rows))


def race_history(core,owner,through,*,directory=None):
    """Passive local chart; exact source dates, no page/force provider calls."""
    end=min(through,core.iso_today());start=end-timedelta(days=89)
    records=_date_records(core,owner,RACE_HISTORY,start,end,directory)
    rows={d:record['data'] for d,record in records.items() if record and record['coverage'] in ('current','partial')}
    # Backward-compatible cold view of the existing current snapshot before
    # the first eligible hourly write seeds the new independent history.
    from . import mcp_profile_refresh as source
    existing=source.read(core,owner,'profile_race')
    if existing is not None and str(start)<=existing['calendarDate']<=str(end):
        d=existing['calendarDate'];old=rows.get(d)
        if old is None or len(existing)==len(contract.RACE_FIELDS)+1:rows[d]=existing
    if not owner or core.garmin_mcp_source.client.current_scope()!=owner:return None
    result=[dict(date=d,**{k:v for k,v in rows[d].items() if k!='calendarDate'}) for d in sorted(rows)]
    return dict(through=str(end),**{'from':str(start)},rows=result,source='Garmin MCP',
                partial=len(result)<90 or any(len(row)!=len(contract.RACE_FIELDS)+1 for row in result))


def _backup_key(name):
    for key in ('profile_gear','profile_records',BODY_HISTORY):
        if name==key+'.json':return key,None
    for key in DATED:
        match=re.fullmatch(re.escape(key)+r'-(\d{4}-\d{2}-\d{2})\.json',name)
        if match:
            contract.day(match[1]);return key,match[1]
    raise ValueError('Unexpected profile backup filename')


def backup_entries(directory,db,owner):
    """Existing private backup can add this optional owner-bound pack.

    No raw SDK payloads, credentials or profile primary keys. Every archived
    record is validated before its exact bytes and a final manifest are returned.
    Broken optional data does not alter the current store or the caller's other
    backup namespaces. Cap aggregate memory independently of any one shard.
    """
    core=SimpleNamespace(ARCHIVE_PATH=db,iso_today=date.today)
    directory=retention._plain(directory)
    with retention._lock(directory):
        folder=_directory(core,owner,directory)
        if not folder.is_dir():return {}
        entries={};files={};total=0
        for path in sorted(folder.glob('*.json')):
            key,d=_backup_key(path.name)
            raw=retention._get(path,MAX_BYTES)
            _validate_record(core,owner,key,d,json.loads(raw,object_pairs_hook=settings._pairs))
            total+=len(raw)
            if total>MAX_BACKUP_BYTES or len(entries)>=MAX_BACKUP_ENTRIES:
                raise ValueError('Profile backup exceeds bounded capacity')
            entries[PREFIX+path.name]=raw
            files[path.name]={'bytes':len(raw),'sha256':sha256(raw).hexdigest()}
        _directory(core,owner,directory)
        if entries:
            entries[MANIFEST]=_encode(dict(schema=1,archive=owner[0],account=owner[1],files=files))
        return entries


def restore_entries(zippath,directory,db,owner):
    """Explicit offline same-account restore. Do not overwrite any existing row.

    The caller must provision the verified installation binding first. Rebind
    only the local archive fingerprint; retain Garmin observations and times.
    """
    core=SimpleNamespace(ARCHIVE_PATH=db,iso_today=date.today)
    directory=retention._plain(directory)
    with retention._lock(directory),ZipFile(zippath) as z:
        folder=_directory(core,owner,directory)
        infos=[i for i in z.infolist() if i.filename.startswith(PREFIX)]
        if (not infos or len(infos)>MAX_BACKUP_ENTRIES+1 or
                len({i.filename for i in infos})!=len(infos) or
                any(i.is_dir() or i.flag_bits&1 or i.file_size>MAX_BYTES or i.compress_size>MAX_BYTES for i in infos) or
                sum(i.file_size for i in infos)>MAX_BACKUP_BYTES+MAX_BYTES):
            raise ValueError('Invalid profile backup envelope')
        manifest_info=next((i for i in infos if i.filename==MANIFEST),None)
        if manifest_info is None:raise ValueError('Profile backup manifest missing')
        manifest=json.loads(z.read(manifest_info),object_pairs_hook=settings._pairs)
        if (not isinstance(manifest,dict) or set(manifest)!={'schema','archive','account','files'} or
                type(manifest['schema']) is not int or manifest['schema']!=1 or manifest['account']!=owner[1] or
                not isinstance(manifest['archive'],str) or not re.fullmatch('[a-f0-9]{64}',manifest['archive']) or
                not isinstance(manifest['files'],dict) or not manifest['files']):
            raise ValueError('Different or invalid profile backup account')
        if {i.filename for i in infos}!={MANIFEST,*[PREFIX+n for n in manifest['files']]}:
            raise ValueError('Profile backup entries differ from manifest')
        old_scope=(manifest['archive'],owner[1])
        files={}
        total=0
        for name,expected in manifest['files'].items():
            key,d=_backup_key(name)
            raw=z.read(PREFIX+name);total+=len(raw)
            if (total>MAX_BACKUP_BYTES or expected!={'bytes':len(raw),'sha256':sha256(raw).hexdigest()}):
                raise ValueError('Profile backup bytes differ')
            data=json.loads(raw,object_pairs_hook=settings._pairs)
            _validate_record(core,old_scope,key,d,data)
            data['archive']=owner[0]
            _validate_record(core,owner,key,d,data)
            files[name]=_encode(data)
        if any(retention._plain(folder/name).exists() for name in files):
            raise ValueError('Profile restore would overwrite existing data')
        folder.parent.mkdir(parents=True,exist_ok=True)
        with TemporaryDirectory(dir=folder.parent) as temp:
            stage=retention._plain(temp)
            for name,raw in files.items():(stage/name).write_bytes(raw)
            _directory(core,owner,directory)
            folder.mkdir(exist_ok=True)
            added=[]
            try:
                for name in files:
                    destination=retention._plain(folder/name)
                    os.link(stage/name,destination);added.append(destination)
            except Exception:
                for destination in added:destination.unlink()
                raise
        return len(files)
