"""Owner-bound, bounded local ECG observations via the existing MCP session.

No network on reads, no secondary session, no invented waveform or historical
backfill. Explicit source ID and local timestamp pair are required. The source
may be partial; never remove a previous measurement because a page is empty.
"""
from datetime import date, datetime, timedelta, timezone
from math import isfinite
import re
from . import daily_source_archive as archive, period_archive_retention as retention

LIST_TOOL='get_studio_ecg_list'
DETAIL_TOOL='get_studio_ecg_detail'
SOURCE='ecgReadings'
ID=re.compile(r'[A-Za-z0-9_-]{1,128}\Z')
MAX_RECORDS=100
MAX_SAMPLES=100_000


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


def capture_list(core,mcp,raw,first,last,owner,marker,stamps,*,directory=None):
    fetched=_bound(mcp,owner,marker,raw,stamps)
    if type(first) is not date or type(last) is not date or not 0<=(last-first).days<31 or last>core.iso_today():
        raise ValueError('Invalid ECG source range')
    if not isinstance(raw,dict) or not isinstance(raw.get('content'),list) or len(raw['content'])>20:
        raise ValueError('Invalid ECG list page')
    groups={};identities={}
    for item in raw['content']:
        day,row=_raw_summary(item,core.LOCAL_TZ,fetched)
        if not first<=day<=last or row['id'] in identities and identities[row['id']]!=day:
            raise ValueError('Contradictory ECG source range or identity')
        identities[row['id']]=day;groups.setdefault(day,[]).append(row)
    # Fully validate all rows before committing any related date shard.
    groups={d:validate_field(v,'ecgSummaries',d,core.LOCAL_TZ,fetched) for d,v in groups.items()}
    folder=retention.root() if directory is None else directory
    saved=0
    with mcp.producer_lease(owner):
        _bound(mcp,owner,marker,raw,stamps)
        recent=local_rows(core,first,last,owner,mcp.current_scope,directory=folder)
        if groups and recent is None:raise ValueError('Unverified existing ECG archive')
        existing=recent[0] if recent else {}
        # Only a genuinely new list ID needs the full local owner archive
        # inspection. Repeated pages do not rescan or re-download history.
        if any((str(day),identity) not in existing for identity,day in identities.items()):
            complete=local_rows(core,last-timedelta(days=364),last,owner,mcp.current_scope,directory=folder)
            if complete is None:raise ValueError('Unverified previous ECG identities')
            existing=complete[0]
        # Reject any contradictory identifier or immutable field before any
        # related date shard is published, rather than poisoning future reads.
        for day,rows in groups.items():
            for row in rows:
                identity=row['id'];key=(str(day),identity)
                if any(k[1]==identity and k[0]!=key[0] for k in existing):
                    raise ValueError('ECG identity conflicts with previous source day')
                if key in existing:_merge_dict(existing[key],row)
        for day,rows in groups.items():
            saved+=archive.save_day(folder,core.ARCHIVE_PATH,owner,day=str(day),source_date=str(day),
                source=SOURCE,producer='mcp',values={'summaries':rows},requested_at=stamps[0],
                fetched_at=stamps[1],zone=core.LOCAL_TZ)
        _bound(mcp,owner,marker,raw,stamps)
    return {'saved':saved,'observed':bool(groups),'partial':bool(raw.get('nextPage') or raw.get('nextPageToken') or raw.get('totalPages',1)!=1)}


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
        saved=archive.save_day(folder,core.ARCHIVE_PATH,owner,day=str(day),source_date=str(day),
            source=SOURCE,producer='mcp',values={'details':[detail]},requested_at=stamps[0],
            fetched_at=stamps[1],zone=core.LOCAL_TZ)
        _bound(mcp,owner,marker,raw,stamps)
    return {'saved':saved,'observed':True}


def local_rows(core,first,last,owner,current_scope,*,directory=None):
    if owner is None or current_scope()!=owner:return None
    if type(first) is not date or type(last) is not date or not 0<=(last-first).days<366 or last>core.iso_today():return None
    folder=retention.root() if directory is None else directory
    try:table=archive.read_range(folder,core.ARCHIVE_PATH,owner,first=str(first),last=str(last),source=SOURCE,zone=core.LOCAL_TZ)
    except (ValueError,OSError,ArithmeticError,TypeError):return None
    records={};details={};stamps=[]
    try:
        for day,candidates in table.items():
            fields=candidates.get('mcp',{})
            for field in ('summaries','details'):
                entry=fields.get(field)
                if not entry:continue
                stamps.append(archive._instant(entry['fetchedAt']))
                for item in entry['value']:
                    row=item if field=='summaries' else item['summary']
                    identity=row['id'];key=(day,identity)
                    if any(k[1]==identity and k[0]!=day for k in records):return None
                    records[key]=_merge_dict(records.get(key,{}),row)
                    if field=='details':details[key]=item
    except (ValueError,TypeError):return None
    if current_scope()!=owner:return None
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
    raw={'reading':{'samples':detail['samples'],'sampleRate':detail.get('sampleRate'),
                  'durationInSeconds':detail.get('durationSeconds')}}
    return core._normalize_ecg_waveform(raw,day)


def local_list(core,through,owner,current_scope,*,directory=None):
    loaded=local_rows(core,through-timedelta(days=364),through,owner,current_scope,directory=directory)
    if loaded is None:return None
    records,details,stamp=loaded
    ordered=_ordered(records)[:12]
    if not ordered or current_scope()!=owner:return None
    rows=[_public_record(day,row) for (day,_),row in ordered]
    key=ordered[0][0];detail=details.get(key)
    return {'ok':True,'data':{'readings':rows,'latest':rows[0],
            'waveform':_waveform(core,key[0],detail) if detail else None},
            'freshness':'stale','partial':True,'_noSourceRead':True,'fetchedAt':stamp}


def local_detail(core,identity,owner,current_scope,*,directory=None):
    identity=_id(identity)
    through=core.iso_today();loaded=local_rows(core,through-timedelta(days=364),through,owner,current_scope,directory=directory)
    if loaded is None:return None
    records,details,stamp=loaded
    key=next((key for key in records if key[1]==identity),None)
    if key is None or key not in details or current_scope()!=owner:return None
    return {'ok':True,'representationScope':retention.representation_scope(owner),
            'data':{'reading':_public_record(key[0],records[key]),'waveform':_waveform(core,key[0],details[key])},
            'freshness':'stale','partial':True,'_noSourceRead':True,'fetchedAt':stamp}


def make_job(core,mcp,scope,key,tool):
    from .local_mcp_refresh import RefreshJob,Outcome
    if tool not in (LIST_TOOL,DETAIL_TOOL):raise ValueError('Unknown ECG job')
    def run():
        if mcp.tools is None or tool not in mcp.tools:return Outcome('deferred')
        with mcp.refresh_permission():
            owner=scope()
            if owner is None or mcp.current_producer()!=owner:return Outcome('blocked')
            today=core.iso_today();first=today-timedelta(days=1)
            if tool==LIST_TOOL:
                raw=mcp.read_bound(tool,{'start_date':str(first),'end_date':str(today)},owner)
                if raw is None:return Outcome('deferred')
                result=capture_list(core,mcp,raw,first,today,owner,mcp.marker(),mcp.stamps())
                return Outcome('received' if result['observed'] else 'empty')
            # Select one newest undetailed ID from the same current recent
            # observed range. Never scan or redownload historical archives.
            loaded=local_rows(core,first,today,owner,mcp.current_scope)
            if loaded is None:return Outcome('deferred')
            records,details,_=loaded
            key=next((k for k,_ in _ordered(records) if k not in details),None)
            if key is None:return Outcome('empty')
            day,identity=key
            raw=mcp.read_bound(tool,{'ecg_id':identity,'date':day},owner)
            if raw is None:return Outcome('deferred')
            capture_detail(core,mcp,raw,archive._day(day),identity,owner,mcp.marker(),mcp.stamps())
            return Outcome('received')
    return RefreshJob(key,600,run,retry=1800)
