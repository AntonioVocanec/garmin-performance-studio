"""Owner-bound, bounded local ECG observations via the existing MCP session.

No network on reads, no secondary session, no invented waveform.
History uses one eligible, bounded page or detail inside the existing MCP worker. Explicit source ID and local timestamp pair are required. The source
may be partial; never remove a previous measurement because a page is empty.
"""
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from garmin_mcp_source import SourceBlocked
from pathlib import Path
import json
import time
import threading
import re
from . import daily_source_archive as archive, period_archive_retention as retention

LIST_TOOL='get_studio_ecg_list'
DETAIL_TOOL='get_studio_ecg_detail'
SOURCE='ecgReadings'
ID=re.compile(r'[A-Za-z0-9_-]{1,128}\Z')
MAX_RECORDS=100
MAX_SAMPLES=100_000
PAGE_SIZE=20
MAX_PAGES=160
TOKEN_LIMIT=1024
COVERAGE_FILE='mcp-ecg-coverage-v1.json'
MAX_COVERAGE_BYTES=512*1024
_HINT_LOCK=threading.Lock()
_HINT=None


def _id(value):
    if not isinstance(value,str) or not ID.fullmatch(value):
        raise ValueError('Missing source ECG identity')
    return value


def _short(value):
    if not isinstance(value,str) or len(value)>128 or any(ord(x)<32 for x in value):
        raise ValueError('Invalid ECG field')
    return value


def _summary(raw, day, zone, fetched):
    if not isinstance(raw,dict):raise ValueError('Invalid ECG summary')
    identity=_id(raw.get('id'))
    stamp=archive._local_source_stamp(raw.get('localTime'),day,zone,fetched)
    result={'id':identity,'localTime':stamp}
    specs={'rhythmClassification':_short,'mountingSide':_short,'deviceName':_short,
           'heartRateAverage':(1,300),'rmssdHrv':(0,1000),'symptomCount':(0,1000)}
    if set(raw)-set(specs)-set(result):raise ValueError('Unexpected ECG summary field')
    for key,spec in specs.items():
        if key not in raw or raw[key] is None:continue
        value=raw[key]
        if callable(spec):value=spec(value)
        elif not archive._number(value,spec):raise ValueError('Invalid ECG summary number')
        if key=='symptomCount' and type(value) is not int:raise ValueError('Invalid ECG symptom count')
        result[key]=value
    return result


def _detail(raw,day,zone,fetched):
    if not isinstance(raw,dict) or set(raw)-{'summary','samples','sampleRate','durationSeconds'}:
        raise ValueError('Invalid ECG detail')
    row={'summary':_summary(raw.get('summary'),day,zone,fetched)}
    samples=raw.get('samples')
    if (not isinstance(samples,list) or not 1<=len(samples)<=MAX_SAMPLES
            or not any(v is not None for v in samples)
            or any(v is not None and not archive._number(v,(-1e9,1e9)) for v in samples)):
        raise ValueError('Invalid ECG original sample series')
    row['samples']=samples
    for key,spec in (('sampleRate',(1,100000)),('durationSeconds',(0,86400))):
        if key in raw and raw[key] is not None:
            if not archive._number(raw[key],spec):raise ValueError('Invalid ECG sample metadata')
            row[key]=raw[key]
    return row


def _merge_dict(old,new):
    merged=dict(old)
    for key,value in new.items():
        if key in merged and merged[key]!=value:
            raise ValueError('Contradictory immutable ECG source record')
        merged[key]=value
    return merged


def validate_field(value,spec,day,zone,fetched):
    if spec not in ('ecgSummaries','ecgDetails') or not isinstance(value,list) or len(value)>2*MAX_RECORDS:
        raise ValueError('Invalid ECG observation set')
    entries={}
    for item in value:
        if spec=='ecgSummaries':
            row=_summary(item,day,zone,fetched);identity=row['id']
        else:
            row=_detail(item,day,zone,fetched);identity=row['summary']['id']
        if identity in entries:
            if spec=='ecgSummaries':row=_merge_dict(entries[identity],row)
            else:
                before=entries[identity]
                summary=_merge_dict(before['summary'],row['summary'])
                row={**_merge_dict({k:v for k,v in before.items() if k!='summary'},
                                  {k:v for k,v in row.items() if k!='summary'}),'summary':summary}
        entries[identity]=row
    if len(entries)>MAX_RECORDS:raise ValueError('Daily ECG record bound exceeded')
    if spec=='ecgDetails' and sum(len(r['samples']) for r in entries.values())>MAX_SAMPLES:
        raise ValueError('Daily ECG sample bound exceeded')
    return [entries[key] for key in sorted(entries)] or None


def combine_field(old,new,spec,day,zone,fetched):
    # Missing subsequent pages and incomplete rows never erase a known ECG.
    return validate_field(old+new,spec,day,zone,fetched)


def _raw_summary(raw,zone,fetched):
    if not isinstance(raw,dict):raise ValueError('Invalid ECG source summary')
    summary=raw.get('summary',raw)
    if not isinstance(summary,dict):raise ValueError('Invalid ECG source summary')
    identity=_id(summary.get('detailId'))
    if raw.get('detailId',identity)!=identity:
        raise ValueError('Contradictory ECG identity')
    stamp=summary.get('startTimeLocal')
    if not isinstance(stamp,str):raise ValueError('Missing ECG source timestamp')
    day=archive._day(stamp[:10])
    if raw.get('calendarDate',str(day))!=str(day) or summary.get('calendarDate',str(day))!=str(day):
        raise ValueError('Contradictory ECG source day')
    result={'id':identity,'localTime':stamp}
    for key in ('rhythmClassification','heartRateAverage','rmssdHrv','mountingSide'):
        if summary.get(key) is not None:result[key]=summary[key]
    if isinstance(summary.get('deviceInfo'),dict) and summary['deviceInfo'].get('productName') is not None:
        result['deviceName']=summary['deviceInfo']['productName']
    if isinstance(summary.get('symptoms'),list):result['symptomCount']=len(summary['symptoms'])
    # Persist symptom count only, not the underlying personal symptom texts.
    return day,_summary(result,day,zone,fetched)


def _raw_detail(raw,day,identity,zone,fetched):
    observed,summary=_raw_summary(raw,zone,fetched)
    if observed!=day or summary['id']!=identity:raise ValueError('Different ECG source identity or day')
    reading=raw.get('reading')
    if not isinstance(reading,dict) or reading.get('detailId',identity)!=identity or reading.get('calendarDate',str(day))!=str(day):
        raise ValueError('Different ECG waveform identity or day')
    row={'summary':summary,'samples':reading.get('samples')}
    if reading.get('sampleRate') is not None:row['sampleRate']=reading['sampleRate']
    if reading.get('durationInSeconds') is not None:row['durationSeconds']=reading['durationInSeconds']
    return _detail(row,day,zone,fetched)


def _bound(mcp,owner,marker,raw,stamps):
    if (owner is None or mcp.current_scope()!=owner or mcp.current_producer()!=owner
            or not mcp.marker_current(marker) or not isinstance(stamps,tuple) or len(stamps)!=2):
        raise ValueError('Unverified ECG source binding')
    mcp._validate_explicit_owner(raw,owner)
    return archive._instant(stamps[1])


def _page_token(value):
    if (not isinstance(value,str) or not 1<=len(value)<=TOKEN_LIMIT or
            not value.isascii() or any(ord(c)<33 or ord(c)>126 for c in value)):
        raise ValueError('Invalid ECG continuation cursor')
    return value


def _page_metadata(raw):
    token=raw.get('nextPageToken')
    alternate=raw.get('nextPage')
    if isinstance(alternate,str) and alternate:
        if token not in (None,'',alternate):raise ValueError('Conflicting ECG cursor')
        token=alternate
    elif alternate is not None and type(alternate) is not bool:
        # The installed SDK supports opaque string page tokens, not numbers.
        if type(alternate) is not int or alternate<0:raise ValueError('Invalid ECG page metadata')
    if token in (None,''):token=None
    else:token=_page_token(token)
    totals={}
    for key in ('totalElements','totalPages'):
        if raw.get(key) is not None:
            v=raw[key]
            if type(v) is not int or not 0<=v<=MAX_RECORDS*31:
                raise ValueError('Invalid ECG page totals')
            totals[key]=v
    return token,bool(alternate),totals


def capture_list(core,mcp,raw,first,last,owner,marker,stamps,*,directory=None):
    fetched=_bound(mcp,owner,marker,raw,stamps)
    if type(first) is not date or type(last) is not date or not 0<=(last-first).days<31 or last>core.iso_today():
        raise ValueError('Invalid ECG source range')
    if not isinstance(raw,dict) or not isinstance(raw.get('content'),list) or len(raw['content'])>PAGE_SIZE:
        raise ValueError('Invalid ECG list page')
    token,more,totals=_page_metadata(raw)
    groups={};identities={}
    for item in raw['content']:
        day,row=_raw_summary(item,core.LOCAL_TZ,fetched)
        if not first<=day<=last or row['id'] in identities and identities[row['id']]!=day:
            raise ValueError('Contradictory ECG source range or identity')
        identities[row['id']]=day;groups.setdefault(day,[]).append(row)
    # Fully validate all rows before committing any related date shard.
    groups={d:validate_field(v,'ecgSummaries',d,core.LOCAL_TZ,fetched) for d,v in groups.items()}
    folder=retention.root() if directory is None else directory
    saved=0;changed=0;new_ids=0
    with mcp.producer_lease(owner):
        _bound(mcp,owner,marker,raw,stamps)
        recent=local_rows(core,first,last,owner,mcp.current_scope,directory=folder,details_for=())
        if groups and recent is None:raise ValueError('Unverified existing ECG archive')
        existing=recent[0] if recent else {}
        # Only a genuinely new list ID needs the full local owner archive
        # inspection. Repeated pages do not rescan or re-download history.
        if any((str(day),identity) not in existing for identity,day in identities.items()):
            complete=local_rows(core,core.iso_today()-timedelta(days=364),core.iso_today(),owner,mcp.current_scope,directory=folder,details_for=())
            if complete is None:raise ValueError('Unverified previous ECG identities')
            existing=complete[0]
        # Reject any contradictory identifier or immutable field before any
        # related date shard is published, rather than poisoning future reads.
        for day,rows in groups.items():
            for row in rows:
                identity=row['id'];key=(str(day),identity)
                if any(k[1]==identity and k[0]!=key[0] for k in existing):
                    raise ValueError('ECG identity conflicts with previous source day')
                if key in existing:
                    merged=_merge_dict(existing[key],row)
                    changed+=int(merged!=existing[key])
                else:changed+=1;new_ids+=1
            if len({k[1] for k in existing if k[0]==str(day)}|{r['id'] for r in rows})>MAX_RECORDS:
                raise ValueError('Daily ECG record bound exceeded')
        for day,rows in groups.items():
            saved+=archive.save_day(folder,core.ARCHIVE_PATH,owner,day=str(day),source_date=str(day),
                source=SOURCE,producer='mcp',values={'summaries':rows},requested_at=stamps[0],
                fetched_at=stamps[1],zone=core.LOCAL_TZ)
        _bound(mcp,owner,marker,raw,stamps)
    return {'saved':saved,'changed':changed,'newIds':new_ids,'observed':bool(groups),
            'partial':bool(token or more or totals.get('totalPages',1)>1
                           or totals.get('totalElements',len(identities))>len(identities)
                           or len(raw['content'])==PAGE_SIZE and 'totalElements' not in totals and 'totalPages' not in totals)}


def capture_detail(core,mcp,raw,day,identity,owner,marker,stamps,*,directory=None):
    fetched=_bound(mcp,owner,marker,raw,stamps)
    identity=_id(identity)
    if type(day) is not date or day>core.iso_today():raise ValueError('Invalid ECG source date')
    detail=_raw_detail(raw,day,identity,core.LOCAL_TZ,fetched)
    folder=retention.root() if directory is None else directory
    with mcp.producer_lease(owner):
        _bound(mcp,owner,marker,raw,stamps)
        candidates=archive.read_day(folder,core.ARCHIVE_PATH,owner,day=str(day),source=SOURCE,zone=core.LOCAL_TZ)
        summaries=candidates.get('mcp',{}).get('summaries',{}).get('value',[])
        known=next((x for x in summaries if x['id']==identity),None)
        if known is None:raise ValueError('ECG detail not in confirmed same-owner list')
        detail['summary']=_merge_dict(known,detail['summary'])
        known_inline=any(x['summary']['id']==identity for x in candidates.get('mcp',{}).get('details',{}).get('value',[]))
        def overflow():
            return archive.save_ecg_signal(folder,core.ARCHIVE_PATH,owner,day=str(day),detail=detail,
                                           requested_at=stamps[0],fetched_at=stamps[1],zone=core.LOCAL_TZ)
        if archive.read_ecg_signal(folder,core.ARCHIVE_PATH,owner,day=str(day),identity=identity,zone=core.LOCAL_TZ):
            saved=overflow()
        else:
            try:
                saved=archive.save_day(folder,core.ARCHIVE_PATH,owner,day=str(day),source_date=str(day),
                    source=SOURCE,producer='mcp',values={'details':[detail]},requested_at=stamps[0],
                    fetched_at=stamps[1],zone=core.LOCAL_TZ)
            except ValueError as exc:
                if known_inline or str(exc) not in ('Daily ECG sample bound exceeded','Snapshot shard size limit'):
                    raise
                # Preserve the older shard byte-for-byte; each overflow record
                # is still limited to 100k samples and the same 2 MiB file limit.
                saved=overflow()
            else:
                if not saved and not known_inline:
                    # An older field-wide fence cannot invalidate a newly
                    # confirmed distinct immutable source identity.
                    saved=overflow()
        _bound(mcp,owner,marker,raw,stamps)
    return {'saved':saved,'observed':True,'complete':_complete_signal(detail)}


def _complete_signal(detail):
    return bool(detail and detail.get('sampleRate') is not None and sum(x is not None for x in detail.get('samples',[]))>=2)


def local_rows(core,first,last,owner,current_scope,*,directory=None,details_for=None):
    if owner is None or current_scope()!=owner:return None
    if type(first) is not date or type(last) is not date or not 0<=(last-first).days<366 or last>core.iso_today():return None
    folder=retention.root() if directory is None else directory
    records={};details={};stamps=[];days={}
    try:
        # Read only actual shards and retain just requested waveforms in RAM.
        # Each archived day remains validated in full, even in lightweight scans.
        path=archive._scope(folder,core.ARCHIVE_PATH,owner,archive.ECG_FOLDER)
        files=sorted(path.glob('????-??-??.json'))
        for item_path in files:
            day=item_path.stem
            target=archive._day(day)
            if not first<=target<=last:continue
            candidates=archive.read_day(folder,core.ARCHIVE_PATH,owner,day=day,source=SOURCE,zone=core.LOCAL_TZ)
            fields=candidates.get('mcp',{})
            for field in ('summaries','details'):
                entry=fields.get(field)
                if not entry:continue
                stamps.append(archive._instant(entry['fetchedAt']))
                for item in entry['value']:
                    row=item if field=='summaries' else item['summary']
                    identity=row['id'];key=(day,identity)
                    if identity in days and days[identity]!=day:return None
                    days[identity]=day
                    records[key]=_merge_dict(records.get(key,{}),row)
                    if field=='details':
                        details[key]=item if details_for is None or identity in details_for else {'complete':_complete_signal(item)}
        for day,entry in archive.iter_ecg_signals(folder,core.ARCHIVE_PATH,owner,first=first,last=last,zone=core.LOCAL_TZ):
            stamps.append(archive._instant(entry['fetchedAt']))
            item=entry['value'][0];row=item['summary'];identity=row['id'];key=(day,identity)
            if key not in records or key in details or days.get(identity)!=day:return None
            records[key]=_merge_dict(records[key],row)
            details[key]=item if details_for is None or identity in details_for else {'complete':_complete_signal(item)}
        if current_scope()!=owner:return None
    except (ValueError,OSError,ArithmeticError,TypeError):return None
    return records,details,archive._iso(min(stamps)) if stamps else None


def _ordered(records):
    # Offset-bearing UTC chronology is proven. Unknown offsets retain explicit
    # wall time order, not an invented UTC instant (matching native behavior).
    items=sorted(records.items(),key=lambda item:item[1]['localTime'],reverse=True)
    aware=[]
    for index,item in enumerate(items):
        stamp=datetime.fromisoformat(item[1]['localTime'])
        if stamp.tzinfo is not None:aware.append((index,stamp.astimezone(timezone.utc),item))
    for (index,_,_),(_,_,item) in zip(aware,sorted(aware,key=lambda x:x[1],reverse=True)):
        items[index]=item
    return items


def _public_record(day,row):
    return {'date':day,**row}


def _waveform(core,day,detail):
    # The historic native projection decimates to 1,200 points. MCP's bounded
    # source keeps every amplitude and gap at its exact index, including zeros.
    samples=detail['samples']
    return {'date':day,'samples':samples,'sampleRate':detail.get('sampleRate'),
            'sampleStride':1,'sampleCount':sum(x is not None for x in samples),
            'durationSeconds':detail.get('durationSeconds')}


def local_list(core,through,owner,current_scope,*,directory=None):
    loaded=local_rows(core,through-timedelta(days=364),through,owner,current_scope,directory=directory,details_for=())
    if loaded is None:return None
    records,details,stamp=loaded
    ordered=_ordered(records)
    if current_scope()!=owner:return None
    try:
        state=_read_coverage(core,owner,directory)
    except (ValueError,OSError,TypeError):state=None
    checked=set(state['covered']) if state else set()
    # Only strictly past days can establish historical finality. Presence of an
    # ECG row is evidence of a recording, not coverage of all recordings.
    relevant=[str(through-timedelta(days=i)) for i in range(365)]
    unresolved=set(state['blocked']) if state else set()
    if state:
        for name in ('recent','history'):
            plan=state[name]
            if plan:unresolved.update(_days(archive._day(plan['first']),archive._day(plan['last'])))
    confirmed=sum(day in checked and day not in unresolved for day in relevant)
    current_observed=bool(state and str(through) in state['recentChecked'] and str(through) not in unresolved)
    expected=365-int(through==core.iso_today())
    coverage={'historyDays':365,'checkedDays':confirmed,
              'state':'complete' if confirmed==expected and (through!=core.iso_today() or current_observed) else 'partial',
              'currentDayProvisional':through==core.iso_today(),
              'missingSignals':sum(k not in details or not details[k]['complete'] for k in records),
              'blockedDays':sum(d in (state['blocked'] if state else {}) for d in relevant)}
    if not ordered:
        if not confirmed:return None
        return {'ok':True,'data':{'readings':[],'latest':None,'waveform':None,'coverage':coverage},
                'freshness':'stale','partial':coverage['state']!='complete','_noSourceRead':True,'fetchedAt':stamp}
    rows=[_public_record(day,row) for (day,_),row in ordered]
    key=ordered[0][0];detail=None
    if key in details:
        try:
            candidates=archive.read_day(retention.root() if directory is None else directory,core.ARCHIVE_PATH,owner,day=key[0],source=SOURCE,zone=core.LOCAL_TZ)
            detail=next((x for x in candidates.get('mcp',{}).get('details',{}).get('value',[]) if x['summary']['id']==key[1]),None)
            if detail is None:
                entry=archive.read_ecg_signal(retention.root() if directory is None else directory,core.ARCHIVE_PATH,owner,day=key[0],identity=key[1],zone=core.LOCAL_TZ)
                detail=entry['value'][0] if entry else None
        except (ValueError,OSError,TypeError):return None
    if current_scope()!=owner:return None
    return {'ok':True,'data':{'readings':rows,'latest':rows[0],
            'waveform':_waveform(core,key[0],detail) if detail else None,'coverage':coverage},
            'freshness':'stale','partial':coverage['state']!='complete' or coverage['missingSignals']>0,'_noSourceRead':True,'fetchedAt':stamp}


def _note_interest(owner,identity,day):
    # One expiring process-local hint, independent of browser count. Never
    # create work in response to a GET or persist a browser-supplied ID.
    global _HINT
    with _HINT_LOCK:_HINT=(owner,(day,identity),time.monotonic()+600)


def _interest(owner):
    with _HINT_LOCK:
        return _HINT[1] if _HINT and _HINT[0]==owner and _HINT[2]>time.monotonic() else None


def local_detail(core,identity,owner,current_scope,*,directory=None,interest=False):
    identity=_id(identity)
    through=core.iso_today();loaded=local_rows(core,through-timedelta(days=364),through,owner,current_scope,directory=directory,details_for=(identity,))
    if loaded is None:return None
    records,details,stamp=loaded
    key=next((key for key in records if key[1]==identity),None)
    if key is None or current_scope()!=owner:return None
    if key not in details:
        if interest:_note_interest(owner,identity,key[0])
        return None
    if interest and not _complete_signal(details[key]):_note_interest(owner,identity,key[0])
    return {'ok':True,'representationScope':retention.representation_scope(owner),
            'data':{'reading':_public_record(key[0],records[key]),'waveform':_waveform(core,key[0],details[key])},
            'freshness':'stale','partial':True,'_noSourceRead':True,'fetchedAt':stamp}


def _coverage_path(core,owner,directory=None):
    folder=retention._plain(retention.root() if directory is None else Path(directory))
    if retention.checked_bound_scope(folder,core.ARCHIVE_PATH,{'account':owner[1]})!=owner:
        raise ValueError('Unverified ECG history owner')
    return retention._plain(folder/COVERAGE_FILE)


def _blank_coverage(owner):
    return {'version':1,'owner':list(owner),'covered':{},'blocked':{},'narrow':[],
            'recent':None,'history':None,'recentChecked':{},'detailPending':None,'detailBlocked':{},'detailPartial':{}}


def _read_coverage(core,owner,directory=None):
    path=_coverage_path(core,owner,directory)
    try:raw=retention._get(path,MAX_COVERAGE_BYTES)
    except FileNotFoundError:return _blank_coverage(owner)
    from .native_performance_history import _unique
    state=json.loads(raw,object_pairs_hook=_unique)
    if not isinstance(state,dict) or set(state)!=set(_blank_coverage(owner)) or type(state['version']) is not int or state['version']!=1 or state['owner']!=list(owner):
        raise ValueError('Invalid ECG coverage receipt')
    for key in ('covered','blocked','recentChecked'):
        if not isinstance(state[key],dict) or len(state[key])>730:raise ValueError('Invalid ECG coverage days')
        for d,v in state[key].items():
            archive._day(d)
            if key in ('covered','recentChecked'):archive._instant(v)
            elif v not in ('ambiguous','uncertain','repeated','limit'):raise ValueError('Invalid ECG coverage status')
    if not isinstance(state['narrow'],list) or len(state['narrow'])>730 or len(set(state['narrow']))!=len(state['narrow']):
        raise ValueError('Invalid ECG narrow dates')
    for day in state['narrow']:archive._day(day)
    for name in ('recent','history'):
        plan=state[name]
        if plan is None:continue
        if not isinstance(plan,dict) or set(plan)!={'first','last','cursor','tokens','identities','pages','total','totalPages','admitted'}:
            raise ValueError('Invalid ECG plan')
        first,last=archive._day(plan['first']),archive._day(plan['last'])
        if not 0<=(last-first).days<31 or type(plan['pages']) is not int or not 0<=plan['pages']<=MAX_PAGES or type(plan['admitted']) is not bool:raise ValueError('Invalid ECG range state')
        if plan['cursor'] is not None:_page_token(plan['cursor'])
        if not isinstance(plan['tokens'],list) or len(plan['tokens'])>MAX_PAGES or not isinstance(plan['identities'],list) or len(plan['identities'])>MAX_RECORDS*31:
            raise ValueError('Invalid ECG continuation bounds')
        for key in ('tokens','identities'):
            if len(set(plan[key]))!=len(plan[key]) or any(not isinstance(x,str) or not re.fullmatch('[a-f0-9]{64}',x) for x in plan[key]):
                raise ValueError('Invalid ECG continuation receipt')
        if plan['total'] is not None and (type(plan['total']) is not int or not 0<=plan['total']<=MAX_RECORDS*31):
            raise ValueError('Invalid ECG expected count')
        if plan['totalPages'] is not None and (type(plan['totalPages']) is not int or not 0<=plan['totalPages']<=MAX_PAGES):
            raise ValueError('Invalid ECG expected page count')
    if not isinstance(state['detailBlocked'],dict) or len(state['detailBlocked'])>MAX_RECORDS*365:
        raise ValueError('Invalid ECG detail receipts')
    for digest,day in state['detailBlocked'].items():
        if not isinstance(digest,str) or not re.fullmatch('[a-f0-9]{64}',digest):raise ValueError('Invalid ECG detail receipt')
        archive._day(day)
    partial=state['detailPartial']
    if not isinstance(partial,dict) or len(partial)>MAX_RECORDS*365:raise ValueError('Invalid ECG partial receipts')
    for digest,entry in partial.items():
        if not isinstance(digest,str) or not re.fullmatch('[a-f0-9]{64}',digest) or not isinstance(entry,dict) or set(entry)!={'day','attempts'} or type(entry['attempts']) is not int or entry['attempts']!=1:
            raise ValueError('Invalid ECG partial receipt')
        archive._day(entry['day'])
    pending=state['detailPending']
    if pending is not None:
        if not isinstance(pending,dict) or set(pending)!={'digest','day'} or not isinstance(pending['digest'],str) or not re.fullmatch('[a-f0-9]{64}',pending['digest']):
            raise ValueError('Invalid ECG detail admission')
        archive._day(pending['day'])
    return state


def _save_coverage(core,owner,state,directory=None):
    path=_coverage_path(core,owner,directory)
    raw=json.dumps(state,allow_nan=False,sort_keys=True,separators=(',',':')).encode()
    if len(raw)>MAX_COVERAGE_BYTES:raise ValueError('ECG coverage receipt exceeds bound')
    archive._replace(path,raw)


def _digest(value):
    return sha256(value.encode()).hexdigest()


def _days(first,last):
    return [str(first+timedelta(days=i)) for i in range((last-first).days+1)]


def _new_plan(first,last):
    return dict(first=str(first),last=str(last),cursor=None,tokens=[],identities=[],pages=0,total=None,totalPages=None,admitted=False)


def _prune(state,today):
    earliest=str(today-timedelta(days=364))
    for key in ('covered','blocked','recentChecked'):
        state[key]={d:v for d,v in state[key].items() if d>=earliest}
    state['narrow']=[d for d in state['narrow'] if d>=earliest]
    state['detailBlocked']={d:v for d,v in state['detailBlocked'].items() if v>=earliest}
    state['detailPartial']={d:v for d,v in state['detailPartial'].items() if v['day']>=earliest}
    for key in ('recent','history'):
        plan=state[key]
        if plan and plan['first']<earliest:
            if plan['admitted']:
                for d in _days(archive._day(plan['first']),archive._day(plan['last'])):
                    if d>=earliest:state['blocked'][d]='uncertain'
            state[key]=None


def _block_plan(state,name,reason):
    plan=state[name]
    if plan:
        for d in _days(archive._day(plan['first']),archive._day(plan['last'])):
            state['blocked'][d]=reason
        state[name]=None


def _next_plan(state,name,today):
    old=state[name]
    earliest=today-timedelta(days=364)
    if old:
        if old['admitted']:return None
        # Continue a proven cursor across midnight. A historical tail must
        # not query the same date while this recent scan is still in progress.
        return old
    if name=='recent':
        candidates=[d for d in (today,today-timedelta(days=1)) if str(d) not in state['blocked']]
        if not candidates:return None
        narrowed=[d for d in reversed(candidates) if str(d) in state['narrow']]
        if narrowed:
            # Once a two-day page was saturated without a usable cursor, keep
            # per-day scheduling instead of fetching the same ambiguous range.
            target=min(candidates,key=lambda d:(state['recentChecked'].get(str(d),''),-d.toordinal()))
            return _new_plan(target,target)
        return _new_plan(min(candidates),max(candidates))
    last=today-timedelta(days=2)
    recent=state['recent']
    in_progress=set(_days(archive._day(recent['first']),archive._day(recent['last']))) if recent else set()
    for backwards in range(max(0,(last-earliest).days)+1):
        end=last-timedelta(days=backwards)
        if str(end) in state['covered'] or str(end) in state['blocked'] or str(end) in in_progress:continue
        first=end
        if str(end) not in state['narrow']:
            for _ in range(30):
                nxt=first-timedelta(days=1)
                if nxt<earliest or str(nxt) in state['covered'] or str(nxt) in state['blocked'] or str(nxt) in state['narrow'] or str(nxt) in in_progress:break
                first=nxt
        return _new_plan(first,end)
    return None


def _complete_plan(state,name,plan,when,today):
    dates=_days(archive._day(plan['first']),archive._day(plan['last']))
    for d in dates:
        # Todays list is only an observation; repeating is needed for new ECGs.
        # Yesterday becomes confirmed after a successful recent scan, while
        # remaining eligible for later corrections in the two-day job.
        if d<str(today):state['covered'][d]=when
        if name=='recent':state['recentChecked'][d]=when
    state[name]=None


def _coverage_signature(state):
    # Ignore renewed fetch timestamps: unchanged coverage is not a new local
    # representation. A completed historical empty window is a new fact.
    return (frozenset(state['covered']),frozenset(state['blocked'].items()),frozenset(state['narrow']))


def _run_page(core,mcp,owner,state,name,plan):
    from .local_mcp_refresh import Outcome,Observation
    before=_coverage_signature(state)
    first,last=archive._day(plan['first']),archive._day(plan['last'])
    args={'start_date':str(first),'end_date':str(last)}
    if plan['cursor'] is not None:args['page']=plan['cursor']
    plan['admitted']=True;state[name]=plan
    _save_coverage(core,owner,state)
    # Reserve durable progress before dispatch. If the process disappears or
    # transport outcome is uncertain, this exact window is never auto-reissued.
    try:raw=mcp.read_bound(LIST_TOOL,args,owner)
    except SourceBlocked as exc:
        if exc.reason in ('limited','authentication','busy','local_only','cancelled'):
            plan['admitted']=False;_save_coverage(core,owner,state)
        raise
    if raw is None:
        # No bound response is proof of no data. Existing provider guard owns
        # the admission/backoff; do not make a false complete receipt.
        plan['admitted']=False
        _save_coverage(core,owner,state)
        return Outcome('deferred')
    fetched=_bound(mcp,owner,mcp.marker(),raw,mcp.stamps())
    if not isinstance(raw,dict) or not isinstance(raw.get('content'),list) or len(raw['content'])>PAGE_SIZE:
        raise ValueError('Invalid ECG list page')
    token,more,totals=_page_metadata(raw)
    ids=[_digest(_raw_summary(item,core.LOCAL_TZ,fetched)[1]['id']) for item in raw['content']]
    plan['pages']+=1
    if len(set(ids))!=len(ids) or set(ids)&set(plan['identities']) or token is not None and _digest(token) in plan['tokens']:
        # A broken continuation cannot confirm coverage. Valid distinct rows
        # on that page still belong to the owner; retain them, without another
        # request for this same ambiguous window or treating it as complete.
        result=capture_list(core,mcp,raw,first,last,owner,mcp.marker(),mcp.stamps())
        _block_plan(state,name,'repeated')
        with mcp.producer_lease(owner):
            _bound(mcp,owner,mcp.marker(),raw,mcp.stamps());_save_coverage(core,owner,state)
        return Outcome('received' if result['changed'] else 'deferred',evidence=Observation(changed=bool(result['changed'] or before!=_coverage_signature(state)),coverage='partial',fetched_at=mcp.stamps()[1],records=len(ids),event='ecg' if result['newIds'] else None))
    total=totals.get('totalElements')
    if total is not None:
        if plan['total'] is not None and plan['total']!=total:raise ValueError('Contradictory ECG total count')
        plan['total']=total
    if plan['total'] is not None and len(plan['identities'])+len(ids)>plan['total']:raise ValueError('Contradictory ECG total count')
    pages=totals.get('totalPages')
    if pages is not None:
        if pages>MAX_PAGES or plan['totalPages'] is not None and plan['totalPages']!=pages:
            raise ValueError('Contradictory ECG page count')
        plan['totalPages']=pages
    if plan['totalPages'] is not None and (plan['pages']>plan['totalPages'] and not (plan['totalPages']==0 and plan['pages']==1 and not ids)
            or token is not None and plan['pages']>=plan['totalPages']):
        raise ValueError('Contradictory ECG page count')
    result=capture_list(core,mcp,raw,first,last,owner,mcp.marker(),mcp.stamps())
    plan['admitted']=False;plan['identities']+=ids
    page_count=plan['pages'];count=len(plan['identities'])
    pages=plan['totalPages']
    more_known=more or pages is not None and page_count<pages or plan['total'] is not None and count<plan['total']
    if token is not None:
        if not ids or page_count>=MAX_PAGES:
            _block_plan(state,name,'limit')
        else:
            plan['tokens'].append(_digest(token));plan['cursor']=token
    elif (more_known or len(raw['content'])==PAGE_SIZE and plan['total'] is None and pages is None):
        # The provider did not return a usable continuation. Narrow the range
        # rather than claim completeness or invent a token; a single saturated
        # calendar day remains explicitly unresolved.
        if first==last:_block_plan(state,name,'ambiguous')
        else:
            state['narrow']=sorted(set(state['narrow'])|set(_days(first,last)))
            state[name]=None
    else:
        _complete_plan(state,name,plan,mcp.stamps()[1],core.iso_today())
    with mcp.producer_lease(owner):
        _bound(mcp,owner,mcp.marker(),raw,mcp.stamps());_save_coverage(core,owner,state)
    complete=state[name] is None and not any(str(d) in state['blocked'] or str(d) in state['narrow'] for d in (first,last))
    coverage=('current' if result['observed'] else 'confirmed_empty') if complete else 'partial'
    return Outcome('received' if result['observed'] else 'empty',evidence=Observation(changed=bool(result['changed'] or before!=_coverage_signature(state)),coverage=coverage,fetched_at=mcp.stamps()[1],records=len(ids),event='ecg' if result['newIds'] else None))


def _detail_candidate(core,mcp,owner,state,*,historical):
    today=core.iso_today()
    loaded=local_rows(core,today-timedelta(days=364),today,owner,mcp.current_scope,details_for=())
    if loaded is None:return None
    records,details,_=loaded
    pending=state['detailPending']
    blocked=state['detailBlocked']
    def admissible(k):
        digest=_digest(k[0]+':'+k[1])
        return (k not in details or not details[k]['complete']) and digest not in blocked and (not pending or pending['digest']!=digest)
    hint=_interest(owner)
    if not historical and hint in records and admissible(hint):return hint
    return next((k for k,_ in _ordered(records) if admissible(k) and
                 ((archive._day(k[0])<today-timedelta(days=1))==historical)),None)


def _run_detail(core,mcp,owner,state,key):
    from .local_mcp_refresh import Outcome,Observation
    day,identity=key
    digest=_digest(day+':'+identity)
    state['detailPending']={'digest':digest,'day':day};_save_coverage(core,owner,state)
    try:raw=mcp.read_bound(DETAIL_TOOL,{'ecg_id':identity,'date':day},owner)
    except SourceBlocked as exc:
        if exc.reason in ('limited','authentication','busy','local_only','cancelled'):
            state['detailPending']=None;_save_coverage(core,owner,state)
        raise
    if raw is None:
        state['detailPending']=None;_save_coverage(core,owner,state)
        return Outcome('deferred')
    result=capture_detail(core,mcp,raw,archive._day(day),identity,owner,mcp.marker(),mcp.stamps())
    state['detailPending']=None
    if result['complete']:
        state['detailPartial'].pop(digest,None)
    elif digest in state['detailPartial']:
        # A second accepted signal with the same missing timing evidence is
        # retained, but is no longer an infinite retry candidate.
        state['detailPartial'].pop(digest);state['detailBlocked'][digest]=day
    else:
        state['detailPartial'][digest]={'day':day,'attempts':1}
    with mcp.producer_lease(owner):
        _bound(mcp,owner,mcp.marker(),raw,mcp.stamps());_save_coverage(core,owner,state)
    return Outcome('received' if result['complete'] else 'deferred',evidence=Observation(changed=bool(result['saved']),coverage='current' if result['complete'] else 'partial',source_day=day,fetched_at=mcp.stamps()[1],records=1))


def _recover_admissions(state):
    for name in ('recent','history'):
        if state[name] and state[name]['admitted']:_block_plan(state,name,'uncertain')
    pending=state['detailPending']
    if pending:
        state['detailBlocked'][pending['digest']]=pending['day'];state['detailPending']=None


def _run_job(core,mcp,scope,tool,*,historical=False):
    from .local_mcp_refresh import Outcome,_state_lock
    if mcp.tools is None or not ({LIST_TOOL,DETAIL_TOOL}&set(mcp.tools)):return Outcome('deferred')
    with mcp.refresh_permission():
        owner=scope()
        if owner is None or mcp.current_producer()!=owner:return Outcome('blocked')
        path=_coverage_path(core,owner)
        with _state_lock(path):
            state=_read_coverage(core,owner)
            old=json.dumps(state,sort_keys=True)
            _recover_admissions(state);_prune(state,core.iso_today())
            if json.dumps(state,sort_keys=True)!=old:_save_coverage(core,owner,state)
            if historical:
                # A confirmed local summary merits its missing waveform before
                # an uninspected range; neither task repeats an accepted ID/page.
                key=_detail_candidate(core,mcp,owner,state,historical=True) if DETAIL_TOOL in mcp.tools else None
                if key is not None:return _run_detail(core,mcp,owner,state,key)
                plan=_next_plan(state,'history',core.iso_today()) if LIST_TOOL in mcp.tools else None
                return _run_page(core,mcp,owner,state,'history',plan) if plan is not None else Outcome('empty')
            if tool not in mcp.tools:return Outcome('deferred')
            if tool==LIST_TOOL:
                plan=_next_plan(state,'recent',core.iso_today())
                return _run_page(core,mcp,owner,state,'recent',plan) if plan is not None else Outcome('deferred')
            key=_detail_candidate(core,mcp,owner,state,historical=False)
            if key is None:return Outcome('empty')
            return _run_detail(core,mcp,owner,state,key)


def history_ready(core,mcp,scope):
    # The existing scheduler checks available time and provider cadence before
    # calling this optional tail. This readiness check has no network or writes.
    try:
        owner=scope() if callable(scope) else scope
        if owner is None or mcp.current_producer()!=owner or mcp.tools is None:return False
        state=_read_coverage(core,owner);_recover_admissions(state);_prune(state,core.iso_today())
        return (DETAIL_TOOL in mcp.tools and _detail_candidate(core,mcp,owner,state,historical=True) is not None or
                LIST_TOOL in mcp.tools and _next_plan(state,'history',core.iso_today()) is not None)
    except (ValueError,OSError,TypeError,AttributeError):return False


def history_plan_snapshot(core,owner,*,directory=None):
    state=_read_coverage(core,owner,directory)
    _recover_admissions(state);_prune(state,core.iso_today())
    planned=[]
    while True:
        plan=_next_plan(state,'history',core.iso_today())
        if plan is None:break
        planned.append({'first':plan['first'],'last':plan['last'],'continuation':plan['cursor'] is not None})
        # Planning only: never persist these synthetic receipts or infer Garmin
        # coverage. This enumerates the currently uninspected calendar windows.
        for d in _days(archive._day(plan['first']),archive._day(plan['last'])):state['covered'][d]='planned'
        state['history']=None
    return {'ranges':planned,'unresolvedDays':len(state['blocked'])}

def make_history_job(core,mcp,scope,key='ecg_history'):
    from .local_mcp_refresh import RefreshJob
    return RefreshJob(key,600,lambda:_run_job(core,mcp,scope,None,historical=True),retry=1800)


def make_job(core,mcp,scope,key,tool):
    from .local_mcp_refresh import RefreshJob
    if tool not in (LIST_TOOL,DETAIL_TOOL):raise ValueError('Unknown ECG job')
    return RefreshJob(key,600,lambda:_run_job(core,mcp,scope,tool),retry=1800)
