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


def fit_chart(trace,aid_,params):
    if not isinstance(trace,dict) or trace.get('version')!=1 or trace.get('source')!='garmin_original_fit' or params!=FIT_CHART_PARAMS:return None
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
    # Match the existing display's cap. Select only real stored rows, preserve
    # first/last and never interpolate. All selected source records remain on disk.
    limit=params['maxChartSize']; n=len(samples)
    if n>limit:samples=[samples[i*(n-1)//(limit-1)] for i in range(limit)]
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
