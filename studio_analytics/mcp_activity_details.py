"""Exact bounded, nonlocation projections from the pinned stock MCP tools.

The original FIT is not a Garmin Connect edited-activity response. Preserve only
actual selected record values, never GPS coordinates, raw bytes or plan text.
"""
from datetime import datetime, timezone
from math import isfinite
import re

FIT_LIMIT=5000
FIT_MAX_SECONDS=4800
FIT_MAX_BYTES=16*1024*1024
FIT_FIELDS=('timestamp','start_time','sport','sub_sport','total_elapsed_time','total_timer_time','total_distance',
            'distance','heart_rate','enhanced_speed','speed','enhanced_altitude','altitude','power')
FIT_CHART_PARAMS={'maxChartSize':1200,'maxPolylineSize':0,'maxHeatMapSize':0}
ID=re.compile(r'[1-9][0-9]{0,19}\Z')
KEY=re.compile(r'[A-Z][A-Z0-9_]{0,100}\Z')


def fit_args(aid):
    return dict(activity_id=str(aid),message_types=['record','session'],include_records=True,message_offset=0,
                message_limit=FIT_LIMIT,fields=list(FIT_FIELDS),output_format='columnar',every_n=1)


def aid(value):
    return str(value) if type(value) in (str,int) and ID.fullmatch(str(value)) else None


def num(value,lo=0,hi=1200000):
    if type(value) not in (int,float):return None
    try:return value if isfinite(value) and lo<=value<=hi else None
    except OverflowError:return None


def utc(value):
    if not isinstance(value,str) or len(value)>40 or ('T' not in value and ' ' not in value):return None
    try:
        stamp=datetime.fromisoformat(value.replace('Z','+00:00'))
        if stamp.tzinfo is not None and stamp.utcoffset()!=timezone.utc.utcoffset(stamp):return None
        return stamp.replace(tzinfo=timezone.utc).timestamp()
    except (ValueError,TypeError,OverflowError,OSError):return None


def _near(value,expected,lo=0):
    if num(value,lo) is None or num(expected,lo) is None:return False
    return abs(value-expected)<=max(2,.001*abs(expected))


def _single(table,name):
    values=table.get(name)
    return values[0] if isinstance(values,list) and len(values)==1 else None


# Direct SDK FIT fields, not fabricated Garmin-derived cadence/pause estimates.
# The API chart descriptor names use the existing server convention and the
# exact converted units expected by normalize_activity_details/quality.
FIELD_MAP=(('distance',('distance',),'m','m',0,1200000),
           ('heartRate',('heart_rate',),'bpm','bpm',25,240),
           ('speed',('enhanced_speed','speed'),'m/s','m/s',0,100),
           ('altitude',('enhanced_altitude','altitude'),'m','m',-600,10000),
           ('power',('power',),'watts','W',0,4000))


def fit_trace(row,summary,raw):
    if (not row.get('isRun') or not isinstance(summary,dict) or not isinstance(raw,dict) or
            aid(raw.get('activity_id'))!=row.get('id') or raw.get('source')!='garmin_original_fit' or raw.get('format')!='columnar'):
        raise ValueError('FIT identity')
    columns=raw.get('columns'); counts=raw.get('message_counts'); returned=raw.get('returned_message_counts')
    stream=raw.get('record_stream'); page=raw.get('pagination'); units=raw.get('units')
    if any(not isinstance(x,dict) for x in (columns,counts,returned,stream,page,units)):
        raise ValueError('FIT envelope')
    records=counts.get('record');session=columns.get('session');table=columns.get('record')
    if type(raw.get('fit_size_bytes')) is not int or not 1<=raw['fit_size_bytes']<=FIT_MAX_BYTES:raise ValueError('FIT resource bound')
    if (type(records) is not int or not 1<=records<FIT_LIMIT or counts.get('session')!=1 or
            returned.get('record')!=records or returned.get('session')!=1 or
            stream!={'included':True,'total_count':records,'returned_count':records} or
            page.get('offset')!=0 or page.get('limit')!=FIT_LIMIT or page.get('returned_count')!=records+1 or
            page.get('total_eligible_count')!=records+1 or 'next_offset' in page or page.get('truncated_by_size') or
            not isinstance(session,dict) or not isinstance(table,dict)):
        raise ValueError('FIT partial or multiple sessions')
    su=units.get('session');ru=units.get('record')
    if not isinstance(su,dict) or not isinstance(ru,dict) or any(su.get(k)!=u for k,u in
            [('total_elapsed_time','s'),('total_timer_time','s'),('total_distance','m')]):raise ValueError('FIT session units')
    start,end=utc(_single(session,'start_time')),utc(_single(session,'timestamp'))
    expected=utc(summary.get('startTimeGMT')); elapsed=_single(session,'total_elapsed_time'); timer=_single(session,'total_timer_time'); distance=_single(session,'total_distance')
    if (_single(session,'sport')!='running' or expected is None or start is None or end is None or abs(start-expected)>1 or
            num(elapsed,1,604800) is None or num(timer,1,FIT_MAX_SECONDS) is None or timer>elapsed+2 or
            abs((end-start)-elapsed)>2 or not _near(timer,row.get('durationSeconds'),1) or
            not _near(distance,row.get('distanceMeters')) or
            summary.get('elapsedDuration') is not None and not _near(elapsed,summary['elapsedDuration'],1)):
        raise ValueError('FIT session timing or totals')
    # The source contains the original FIT UTC record clock. Explicitly check
    # the current same-date summary rather than assigning midnight or interpolating.
    timestamps=table.get('timestamp');indices=table.get('message_index');single_idx=_single(session,'message_index')
    if (not isinstance(timestamps,list) or len(timestamps)!=records or not isinstance(indices,list) or len(indices)!=records or
            type(single_idx) is not int or single_idx<0 or any(type(i) is not int or i<0 for i in indices) or
            any(a>=b for a,b in zip(indices,indices[1:])) or single_idx in indices):raise ValueError('FIT records')
    times=[utc(v) for v in timestamps]
    if any(t is None or not start-1<=t<=end+1 for t in times) or any(a>=b for a,b in zip(times,times[1:])):
        raise ValueError('FIT clock order')
    fields=[];series=[]
    for key,sources,source_unit,ui_unit,lo,hi in FIELD_MAP:
        validated=[]
        for source in sources:
            if source not in table:continue
            values=table[source]
            if ru.get(source)!=source_unit or not isinstance(values,list) or len(values)!=records:
                raise ValueError('FIT selected field unit or length')
            validated.append(values)
        if not validated:continue
        values=[next((n for col in validated if (n:=num(col[i],lo,hi)) is not None),None) for i in range(records)]
        if not any(v is not None for v in values):continue
        if key=='distance':
            measured=[v for v in values if v is not None]
            if any(a>b+.01 for a,b in zip(measured,measured[1:])) or any(v>distance+max(3,.001*distance) for v in measured):
                raise ValueError('FIT distance order or total')
        fields.append(key);series.append(values)
    if not any(k in ('heartRate','speed','power') and sum(v is not None for v in column)>=2 for k,column in zip(fields,series)):
        raise ValueError('FIT no usable measured chart series')
    # Compact private local projection: measured nonlocation values only. FIT
    # field names, GPS positions, device identifiers, plan, raw bytes omitted.
    return {'version':1,'source':'garmin_original_fit','startGmt':start,'endGmt':end,'fields':fields,
            'samples':[[t,*[column[i] for column in series]] for i,t in enumerate(times)]}


# MCP-13 long original FIT. One source-dispatch plus guarded local cursor
# pages; every page must be from the same account, file and exact cursor.
from . import mcp_activity_fit_companion_contract as rich_fit

RICH_FIT_TOOL=rich_fit.TOOL
RICH_FIT_MAX_SECONDS=24*3600
RICH_FIT_WORK_SECONDS=150
RICH_FIT_MAX_PAGES=128

# Existing short stock-tool semantics remain pinned as fallback only.
RICH_SPORTS={
    'cycling':'cycling','indoor_cycling':'cycling','road_biking':'cycling',
    'mountain_biking':'cycling','gravel_cycling':'cycling','virtual_ride':'cycling',
    'walking':'walking','hiking':'hiking','treadmill_walking':'walking',
    'lap_swimming':'swimming','open_water_swimming':'swimming','swimming':'swimming',
}
MULTISPORT_TYPES=frozenset(('multi_sport','multisport','triathlon','duathlon','brick','multi_sport_activity'))
MULTISPORT_SPORTS=frozenset(('running','cycling','swimming','walking','hiking','transition'))


def rich_fit_applicable(row):
    return bool((row.get('isRun') or row.get('type') in RICH_SPORTS or row.get('type') in MULTISPORT_TYPES)
                and num(row.get('durationSeconds'),1,RICH_FIT_MAX_SECONDS) is not None)


def _fit_envelope(raw,activity,owner=None):
    if (not isinstance(raw,dict) or raw.get('contract')!=rich_fit.CONTRACT or
            raw.get('source')!=rich_fit.SOURCE or raw.get('requestedActivityId')!=aid(activity) or
            'profileId' in raw and aid(raw.get('profileId'))!=raw.get('profileId') or
            owner is not None and raw.get('profileId')!=owner):
        raise ValueError('FIT page identity')
    return {'contract','source','requestedActivityId','state'}|({'profileId'} if 'profileId' in raw else set())


def _fit_end_state(raw,base):
    state=raw.get('state')
    if state=='empty' and set(raw)==base:return state
    if state in ('bounded','invalid') and set(raw)==base|{'reason'} and type(raw.get('reason')) is str and re.fullmatch(r'[a-z_]{1,60}',raw['reason']):
        return state
    return None


def collect_fit_pages(read,activity,clock=None):
    """read(arguments) uses the already-owned, guarded MCP session.
    Only a full exact sequence with CRC EOF is returned as a measurement.
    No source payload is written/retained on partial, invalid, or lost pages.
    """
    import time
    clock=clock or time.monotonic
    started=clock()
    activity=aid(activity)
    if activity is None:raise ValueError('FIT activity')
    raw=read({'activity_id':activity})
    if raw is None:return None
    base=_fit_envelope(raw,activity);owner=raw.get('profileId')
    terminal=_fit_end_state(raw,base)
    if terminal:return raw
    if (raw.get('state')!='opened' or set(raw)!=base|{'token','offset','fitSizeBytes','recordFields','sessionFields'}
            or type(raw.get('token')) is not str or not rich_fit.TOKEN.fullmatch(raw['token']) or
            type(raw.get('offset')) is not int or raw['offset']!=0 or
            type(raw.get('fitSizeBytes')) is not int or not 1<=raw['fitSizeBytes']<=rich_fit.MAX_BYTES or
            raw.get('recordFields')!=[list(f) for f in rich_fit.RECORD_FIELDS] or
            raw.get('sessionFields')!=[list(f) for f in rich_fit.SESSION_FIELDS]):
        raise ValueError('FIT cursor opening')
    token,size=raw['token'],raw['fitSizeBytes'];off=0;records=[];sessions=[]
    for _ in range(RICH_FIT_MAX_PAGES):
        if clock()-started>RICH_FIT_WORK_SECONDS:raise ValueError('FIT local work deadline')
        page=read({'activity_id':activity,'offset':off,'token':token})
        if page is None:return None
        page_base=_fit_envelope(page,activity,owner)
        if page_base!=base or page.get('profileId')!=owner:raise ValueError('FIT page owner changed')
        terminal=_fit_end_state(page,page_base)
        if terminal in ('bounded','invalid'):return page
        if terminal is not None:raise ValueError('FIT continuation cannot newly be empty')
        if (set(page)!=base|{'token','offset','nextOffset','fitSizeBytes','records','sessions','recordCount','sessionCount'} or
                page.get('token')!=token or type(page.get('offset')) is not int or page['offset']!=off
                or type(page.get('fitSizeBytes')) is not int or page['fitSizeBytes']!=size or
                type(page.get('nextOffset')) is not int or not off<=page['nextOffset']<=min(off+rich_fit.PAGE_SCAN,rich_fit.MAX_MESSAGES)
                or page.get('state') not in ('complete','partial') or page['state']=='partial' and page['nextOffset']<=off):
            raise ValueError('FIT cursor order')
        stop=page['nextOffset']
        values=(page.get('records'),page.get('sessions'))
        if (any(not isinstance(x,list) for x in values) or sum(map(len,values))>rich_fit.PAGE_RECORDS
                or type(page.get('recordCount')) is not int or type(page.get('sessionCount')) is not int
                or page['recordCount']!=len(records)+len(values[0]) or page['sessionCount']!=len(sessions)+len(values[1])
                or page['recordCount']>rich_fit.MAX_RECORDS or page['sessionCount']>rich_fit.MAX_SESSIONS):
            raise ValueError('FIT cumulative counts')
        indices=set()
        for rows,fields,out in zip(values,(rich_fit.RECORD_FIELDS,rich_fit.SESSION_FIELDS),(records,sessions)):
            prior=off-1
            for record in rows:
                if (not isinstance(record,list) or len(record)!=len(fields)+1 or type(record[0]) is not int
                        or not prior<record[0]<stop or record[0] in indices):
                    raise ValueError('FIT page indices')
                prior=record[0];indices.add(prior)
            out.extend(rows)
        off=stop
        if page['state']=='complete':
            # Handle and owner identifier are transient; only caller-bound
            # identity, nonlocation fields and exact file-order evidence.
            return dict(contract=rich_fit.CONTRACT,source=rich_fit.SOURCE,requestedActivityId=activity,
                        state='complete',fitSizeBytes=size,records=records,sessions=sessions,
                        recordCount=len(records),sessionCount=len(sessions),scannedCount=off)
    raise ValueError('FIT local page bound')


# Rich storage keeps original measured fields individually; the chart maps
# enhanced/ordinary values to the existing semantic display without changing
# the underlying trace. FIT cadence is rpm, NOT invented running steps/min.
RICH_FIELD_MAP=(
    ('distance','distance','m',0,1200000),('heartRate','heart_rate','bpm',0,255),
    ('enhancedSpeed','enhanced_speed','m/s',0,150),('speed','speed','m/s',0,150),
    ('enhancedAltitude','enhanced_altitude','m',-2000,12000),('altitude','altitude','m',-2000,12000),
    ('power','power','W',0,65534),('cadence','cadence','rpm',0,254),
    ('fractionalCadence','fractional_cadence','rpm',0,2),
)
RUN_DYNAMICS=(
    ('strideLength','step_length','mm',0,6553.4),
    ('groundContactTime','stance_time','ms',0,6553.4),
    ('verticalOscillation','vertical_oscillation','mm',0,6553.4),
    ('verticalRatio','vertical_ratio','%',0,655.34),
)
RICH_FIELDS={key:(unit,lo,hi) for key,_,unit,lo,hi in RICH_FIELD_MAP+RUN_DYNAMICS}


def _exact_unpaused_session(row,summary,records,start,elapsed,timer,distance):
    """A repeated session stamp can leave less than two seconds after the last whole-second record."""
    # Require the entire unpaused, one-Hz sequence and independent totals.
    # Use the session clock only for its end. Never create an extra sample.
    def agrees(value,reference,tolerance):
        return num(value) is not None and abs(value-reference)<=tolerance
    return (num(distance,1) is not None and agrees(timer,elapsed,.001)
            and all(agrees(v,elapsed,.001) for v in (row.get('durationSeconds'),
                    summary.get('duration'),summary.get('elapsedDuration')))
            and all(agrees(v,distance,.01) for v in (row.get('distanceMeters'),
                    summary.get('distance'),records[-1][2]))
            and all(utc(r[1])==start+i for i,r in enumerate(records)))


def fit_trace_rich(row,summary,raw):
    if (not rich_fit_applicable(row) or not isinstance(summary,dict) or not isinstance(raw,dict) or
            raw.get('contract')!=rich_fit.CONTRACT or raw.get('source')!=rich_fit.SOURCE or
            raw.get('requestedActivityId')!=row.get('id') or raw.get('state')!='complete'):
        raise ValueError('FIT original identity')
    records=raw.get('records');sessions=raw.get('sessions'); scanned=raw.get('scannedCount')
    if (not isinstance(records,list) or not 1<=len(records)<=rich_fit.MAX_RECORDS or
            not isinstance(sessions,list) or not 1<=len(sessions)<=rich_fit.MAX_SESSIONS or
            type(scanned) is not int or not 1<=scanned<=rich_fit.MAX_MESSAGES or
            type(raw.get('fitSizeBytes')) is not int or not 1<=raw['fitSizeBytes']<=rich_fit.MAX_BYTES or
            type(raw.get('recordCount')) is not int or raw['recordCount']!=len(records) or
            type(raw.get('sessionCount')) is not int or raw['sessionCount']!=len(sessions)):
        raise ValueError('FIT original coverage')
    indices=set()
    for rows,fields in ((records,rich_fit.RECORD_FIELDS),(sessions,rich_fit.SESSION_FIELDS)):
        prior=-1
        for record in rows:
            if (not isinstance(record,list) or len(record)!=len(fields)+1 or type(record[0]) is not int
                    or not prior<record[0]<scanned or record[0] in indices):
                raise ValueError('FIT original indices')
            prior=record[0];indices.add(prior)
    source_sport='running' if row.get('isRun') else RICH_SPORTS.get(row.get('type'))
    multi=row.get('type') in MULTISPORT_TYPES
    if (not multi and len(sessions)!=1) or multi and len(sessions)<2:
        raise ValueError('FIT session coverage')
    decoded=[]
    for index,*values in sessions:
        item=dict(zip((key for key,_ in rich_fit.SESSION_FIELDS),values))
        start=utc(item['start_time']);end=utc(item['timestamp'])
        elapsed=item['total_elapsed_time'];timer=item['total_timer_time'];distance=item['total_distance']
        sport=item['sport'];sub=item['sub_sport']
        # Some watches repeat start_time in session.timestamp. An indoor ride
        # requires the exact subtype and stricter independent bounds than a run.
        running=row.get('isRun') and sport=='running'
        indoor=(not row.get('isRun') and row.get('type')=='indoor_cycling'
                and sport=='cycling' and sub=='indoor_cycling')
        if ((running or indoor) and len(sessions)==1
                and start is not None and end==start and num(elapsed,3,RICH_FIT_MAX_SECONDS) is not None):
            first,last=utc(records[0][1]),utc(records[-1][1])
            expected=utc(summary.get('startTimeGMT'))
            expected_time=num(summary.get('elapsedDuration'),1,RICH_FIT_MAX_SECONDS)
            if (running and first is not None and last is not None and expected is not None and expected_time is not None
                    and abs(first-start)<=1 and abs(expected-start)<=1
                    and abs(last-start-elapsed)<=1 and abs(expected_time-elapsed)<=1
                    and _near(distance,row.get('distanceMeters'),1) and _near(records[-1][2],distance,1)
                    and _near(timer,row.get('durationSeconds'),1)):
                end=last
            elif (start==first==expected and last is not None and 0<=elapsed-(last-start)<2
                  and (indoor or elapsed-(last-start)>1)
                  and _exact_unpaused_session(row,summary,records,start,elapsed,timer,distance)):
                end=start+elapsed
        if (type(sport) is not str or (sport not in MULTISPORT_SPORTS if multi else sport!=source_sport and not (source_sport=='hiking' and sport=='walking'))
                or sub is not None and not (type(sub) is str and re.fullmatch('[a-z0-9_]{1,60}',sub) or type(sub) is int and 0<=sub<=254)
                or start is None or end is None or end<start or num(elapsed,0,RICH_FIT_MAX_SECONDS) is None
                or num(timer,0,RICH_FIT_MAX_SECONDS) is None or timer>elapsed+2 or
                abs(end-start-elapsed)>2 or distance is not None and num(distance,0,1200000) is None):
            raise ValueError('FIT original session totals')
        if decoded and (start<decoded[-1]['endGmt']-1 or end<decoded[-1]['endGmt']):
            raise ValueError('FIT session order')
        decoded.append(dict(messageIndex=index,startGmt=start,endGmt=end,sport=sport,subSport=sub,
                            elapsedSeconds=elapsed,timerSeconds=timer,distanceMeters=distance))
    start,end=decoded[0]['startGmt'],decoded[-1]['endGmt']
    expected=utc(summary.get('startTimeGMT'))
    distance=row.get('distanceMeters')
    if (expected is None or abs(start-expected)>1 or end-start>RICH_FIT_MAX_SECONDS or
            not _near(sum(x['timerSeconds'] for x in decoded),row.get('durationSeconds'),1) or
            distance is not None and (any(x['distanceMeters'] is None for x in decoded) or
                                      not _near(sum(x['distanceMeters'] for x in decoded),distance)) or
            summary.get('elapsedDuration') is not None and not _near(end-start,summary['elapsedDuration'],1)):
        raise ValueError('FIT original activity totals')
    column_indices={k:i+1 for i,(k,_) in enumerate(rich_fit.RECORD_FIELDS)}
    selection=RICH_FIELD_MAP+RUN_DYNAMICS if row.get('isRun') else RICH_FIELD_MAP
    source_indices=[column_indices[k] for _,k,_,_,_ in selection]
    fields=[key for key,_,_,_,_ in selection]
    present=[False]*len(fields);samples=[];message_indices=[];last_time=None;last_distance=None;session_index=0
    for record in records:
        timestamp=utc(record[column_indices['timestamp']])
        if timestamp is None or not start-1<=timestamp<=end+1 or last_time is not None and timestamp<last_time:
            raise ValueError('FIT original clock order')
        last_time=timestamp
        while session_index+1<len(decoded) and timestamp>decoded[session_index]['endGmt']:
            session_index+=1;last_distance=None
        sample=[timestamp]
        for j,((key,_,_,lo,hi),source_index) in enumerate(zip(selection,source_indices)):
            value=record[source_index]
            if value is not None:
                if num(value,lo,hi) is None:raise ValueError('FIT selected source value')
                present[j]=True
            if key=='distance' and value is not None:
                if last_distance is not None and value<last_distance-.01 or distance is not None and value>distance+max(3,.001*distance):
                    raise ValueError('FIT original distance order')
                last_distance=value
            sample.append(value)
        samples.append(sample);message_indices.append(record[0])
    if not any(present):
        raise ValueError('FIT no selected chart measurement')
    # Drop only entirely unmeasured columns, never actual record points.
    used=[i for i,v in enumerate(present) if v]
    if len(used)!=len(fields):
        samples=[[row[0],*[row[i+1] for i in used]] for row in samples]
        fields=[fields[i] for i in used]
    return dict(version=2,source=rich_fit.SOURCE,startGmt=start,endGmt=end,fields=fields,samples=samples,
                messageIndices=message_indices,sessions=decoded,recordCount=len(samples),fitSizeBytes=raw['fitSizeBytes'],
                **({'sessionTimestampGmt':start} if len(decoded)==1 and end>start and utc(sessions[0][2])==start else {}))


def _rich_chart(trace,aid_,params,validate_only=False):
    fields=trace.get('fields');samples=trace.get('samples')
    start=trace.get('startGmt');end=trace.get('endGmt');indices=trace.get('messageIndices')
    sessions=trace.get('sessions')
    if (not isinstance(fields,list) or not fields or any(not isinstance(k,str) or k not in RICH_FIELDS for k in fields)
            or len(set(fields))!=len(fields) or not isinstance(samples,list) or not 1<=len(samples)<=rich_fit.MAX_RECORDS
            or type(trace.get('recordCount')) is not int or trace['recordCount']!=len(samples)
            or num(start,100000000,253402300799) is None or num(end,start,253402300799) is None
            or end-start>RICH_FIT_MAX_SECONDS or not isinstance(indices,list) or len(indices)!=len(samples)
            or not isinstance(sessions,list) or not 1<=len(sessions)<=rich_fit.MAX_SESSIONS):
        return None
    if (any(type(i) is not int or not 0<=i<rich_fit.MAX_MESSAGES for i in indices) or
            any(a>=b for a,b in zip(indices,indices[1:]))):return None
    prior=None
    for sample in samples:
        if (not isinstance(sample,list) or len(sample)!=len(fields)+1 or num(sample[0],start-1,end+1) is None or
                prior is not None and sample[0]<prior or any(v is not None and num(v,*RICH_FIELDS[k][1:]) is None for k,v in zip(fields,sample[1:]))):
            return None
        prior=sample[0]
    # Validate session projection at read time without reconstructing rows.
    prior_end=None;message_ids=set(indices);prior_idx=-1
    for session in sessions:
        if (not isinstance(session,dict) or set(session)!={'messageIndex','startGmt','endGmt','sport','subSport','elapsedSeconds','timerSeconds','distanceMeters'} or
                type(session['messageIndex']) is not int or not prior_idx<session['messageIndex']<rich_fit.MAX_MESSAGES or session['messageIndex'] in message_ids or
                num(session['startGmt'],start-1,end+1) is None or num(session['endGmt'],session['startGmt'],end+1) is None or
                type(session['sport']) is not str or session['sport'] not in MULTISPORT_SPORTS or
                session['subSport'] is not None and not (type(session['subSport']) is str and re.fullmatch('[a-z0-9_]{1,60}',session['subSport']) or type(session['subSport']) is int and 0<=session['subSport']<=254) or
                num(session['elapsedSeconds'],0,RICH_FIT_MAX_SECONDS) is None or num(session['timerSeconds'],0,RICH_FIT_MAX_SECONDS) is None or
                session['timerSeconds']>session['elapsedSeconds']+2 or
                abs(session['endGmt']-session['startGmt']-session['elapsedSeconds'])>2 or
                session['distanceMeters'] is not None and num(session['distanceMeters'],0,1200000) is None or
                prior_end is not None and session['startGmt']<prior_end-1):
            return None
        prior_idx=session['messageIndex'];prior_end=session['endGmt']
    if sessions[0]['startGmt']!=start or sessions[-1]['endGmt']!=end:return None
    if validate_only:return True
    # Source-level storage contains both enhanced and ordinary values. The
    # consumer's stable chart names choose the actual enhanced measurement
    # where present, otherwise the actual ordinary measurement.
    layout=[]
    for name,sources,unit in (
        ('distance',('distance',),'m'),('heartRate',('heartRate',),'bpm'),
        ('speed',('enhancedSpeed','speed'),'m/s'),('altitude',('enhancedAltitude','altitude'),'m'),
        ('power',('power',),'W'),('cadence',('cadence',),'rpm'),('fractionalCadence',('fractionalCadence',),'rpm'),
        ('strideLength',('strideLength',),'mm'),('groundContactTime',('groundContactTime',),'ms'),
        ('verticalOscillation',('verticalOscillation',),'mm'),('verticalRatio',('verticalRatio',),'%')):
        positions=tuple(fields.index(k)+1 for k in sources if k in fields)
        if positions:layout.append((name,positions,unit))
    descriptors=[dict(key='timestamp',metricsIndex=0,unit='s')]+[
        dict(key=key,metricsIndex=i+1,unit=unit) for i,(key,_,unit) in enumerate(layout)]
    rows=[dict(metrics=[row[0],*[next((row[pos] for pos in positions if row[pos] is not None),None)
                                  for _,positions,_ in layout]]) for row in samples]
    return dict(activityId=str(aid_),detailsAvailable=True,source=rich_fit.SOURCE,selectedRecordCount=len(samples),
                metricDescriptors=descriptors,activityDetailMetrics=rows)


def fit_chart(trace,aid_,params,*,validate_only=False):
    if not isinstance(trace,dict) or trace.get('source')!='garmin_original_fit' or params!=FIT_CHART_PARAMS:return None
    if trace.get('version')==2:return _rich_chart(trace,aid_,params,validate_only)
    if trace.get('version')!=1:return None
    fields=trace.get('fields');samples=trace.get('samples');start=trace.get('startGmt');end=trace.get('endGmt')
    supported={key:(ui_unit,lo,hi) for key,_,_,ui_unit,lo,hi in FIELD_MAP}
    if (not isinstance(fields,list) or not fields or any(k not in supported for k in fields) or len(set(fields))!=len(fields) or
            not isinstance(samples,list) or not 1<=len(samples)<FIT_LIMIT or num(start,100000000,253402300799) is None or
            num(end,start,253402300799) is None):return None
    prior=None
    for sample in samples:
        if (not isinstance(sample,list) or len(sample)!=len(fields)+1 or num(sample[0],start-1,end+1) is None or
                prior is not None and sample[0]<=prior or any(v is not None and num(v,*supported[k][1:]) is None for k,v in zip(fields,sample[1:]))):return None
        prior=sample[0]
    if validate_only:return True
    # MCP-13 returns every stored observation; the route identifier remains
    # compatible with older consumers but no local source point is discarded.
    n=len(samples)
    descriptors=[{'key':'timestamp','metricsIndex':0,'unit':'s'}]+[
        {'key':k,'metricsIndex':i+1,'unit':supported[k][0]} for i,k in enumerate(fields)]
    return {'activityId':str(aid_),'detailsAvailable':True,'source':'garmin_original_fit','selectedRecordCount':n,
            'metricDescriptors':descriptors,'activityDetailMetrics':[{'metrics':r} for r in samples]}


def sets_for(row,raw):
    if row.get('type')!='strength_training' or not isinstance(raw,dict) or aid(raw.get('activityId'))!=row.get('id'):
        raise ValueError('Exercise sets identity')
    values=raw.get('exerciseSets')
    if not isinstance(values,list) or not 0<len(values)<=1000:raise ValueError('Exercise sets envelope')
    out=[];unparsed=0
    for i,item in enumerate(values,1):
        if not isinstance(item,dict) or item.get('setType') not in ('ACTIVE','REST'):
            unparsed+=1;continue
        view={'setNumber':i,'type':item['setType']};duration=num(item.get('duration'),0,604800);weight=num(item.get('weight'),0,1000000);reps=item.get('repetitionCount')
        incomplete=(item.get('duration') is not None and duration is None or item.get('weight') is not None and weight is None and item['weight']!=-1 or
                    reps is not None and not (type(reps) is int and 0<=reps<=10000))
        if duration is not None:view['durationSeconds']=duration
        if weight is not None:view['weightKg']=weight/1000  # stock wire format grams; -1 unweighted unknown
        if type(reps) is int and 0<=reps<=10000:view['repetitions']=reps
        exercises=item.get('exercises')
        if isinstance(exercises,list) and len(exercises)<=30:
            cleaned=[]
            for exercise in exercises:
                if not isinstance(exercise,dict):incomplete=True;continue
                category=exercise.get('category');name=exercise.get('name')
                record={k:v for k,v in [('category',category),('name',name)] if isinstance(v,str) and KEY.fullmatch(v)}
                if any(v is not None and not (isinstance(v,str) and KEY.fullmatch(v)) for v in (category,name)):incomplete=True
                if record:cleaned.append(record)
            if cleaned:view['exercises']=cleaned
        elif exercises is not None:incomplete=True
        if not any(k in view for k in ('durationSeconds','weightKg','repetitions','exercises')):
            unparsed+=1;continue
        out.append(view)
        if incomplete:unparsed+=1
    if not out:raise ValueError('No verified sets')
    return {'recordedSets':out,'unparsedSets':unparsed},not unparsed


def sets_projection(value):
    """Strictly read the local projection; malformed file content never becomes UI data."""
    if not isinstance(value,dict) or set(value)!={'recordedSets','unparsedSets'}:return None
    rows=value['recordedSets'];count=value['unparsedSets']
    if not isinstance(rows,list) or not 1<=len(rows)<=1000 or type(count) is not int or not 0<=count<=1000:return None
    prior=0
    for row in rows:
        if (not isinstance(row,dict) or set(row)-{'setNumber','type','durationSeconds','weightKg','repetitions','exercises'} or
                type(row.get('setNumber')) is not int or not prior<row['setNumber']<=1000 or row.get('type') not in ('ACTIVE','REST')):return None
        prior=row['setNumber']
        if 'durationSeconds' in row and num(row['durationSeconds'],0,604800) is None:return None
        if 'weightKg' in row and num(row['weightKg'],0,1000) is None:return None
        if 'repetitions' in row and (type(row['repetitions']) is not int or not 0<=row['repetitions']<=10000):return None
        if 'exercises' in row:
            items=row['exercises']
            if not isinstance(items,list) or not 1<=len(items)<=30:return None
            for item in items:
                if (not isinstance(item,dict) or not item or set(item)-{'category','name'} or
                        any(not isinstance(v,str) or not KEY.fullmatch(v) for v in item.values())):return None
    return value
