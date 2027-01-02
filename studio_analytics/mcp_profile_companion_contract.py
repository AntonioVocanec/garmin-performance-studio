"""Read-only, one-SDK-call Studio profile extensions on the existing MCP.

Each tool admits exactly one documented SDK method. No login, fallback, endpoint
guess, exception swallowing, provider pagination loop or writes. A successful
but incompatible DTO returns an explicit unknown/partial contract, not empty.
All source dates and numeric precision survive; identifiers stay local.
"""
from datetime import date as Day, datetime, timedelta
import json
import math
import re

CONTRACTS = {
    'profile_gear': 'studio-gear-inventory-page-v1',
    'profile_records': 'studio-accepted-personal-records-v1',
    'fitness_age': 'studio-fitness-age-detail-v1',
    'fitness_age_history': 'studio-fitness-age-daily-v1',
    'health_status': 'studio-health-status-range-v1',
}
TOOLS = {
    'profile_gear': ('get_studio_gear_inventory_page', 'get_gear_list'),
    'profile_records': ('get_studio_personal_records', 'get_personal_record'),
    'fitness_age': ('get_studio_fitness_age_detail', 'get_fitness_age_details'),
    'fitness_age_history': ('get_studio_fitness_age_daily', 'get_fitness_age_daily'),
    'health_status': ('get_studio_health_status_range', 'get_health_status_range'),
}
RACE_HISTORY_TOOL='get_studio_race_predictions_daily'
RACE_HISTORY_CONTRACT='studio-race-predictions-daily-v1'
RACE_FIELDS=('time5K','time10K','timeHalfMarathon','timeMarathon')
OWNER_KEYS = ('ownerId', 'userProfilePK', 'userProfilePk', 'userProfileId', 'profileId')
UUID = re.compile(r'(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\Z')
POSITIVE = re.compile(r'[1-9][0-9]{0,19}\Z')
KEY = re.compile(r'[A-Za-z][A-Za-z0-9_]{0,63}\Z')
GEAR_LIMIT = 100
MAX_GEAR = 1_000
MAX_RECORDS = 2_000
MAX_BYTES = 1_500_000
AGE_FIELDS = ('chronologicalAge', 'fitnessAge', 'achievableFitnessAge', 'previousFitnessAge')
GEAR_TEXT = ('name','brand','model','gearType','status','firstUseDate','retiredDate','dateEnd','usageType','notes')
GEAR_NUMBER = ('distanceUsedMeters','maxUsageDistanceMeters','durationUsedSeconds','maxUsageDurationSeconds','numActivitiesLinked','daysUsed')
HEALTH_TYPES = frozenset({'HR','HRV','RESPIRATION','SKIN_TEMP_C','SKIN_TEMP_F','SPO2'})
HEALTH_STATUSES = frozenset({'IN_RANGE','ABOVE','BELOW','UNKNOWN'})
# Pinned SDK get_personal_record doc + stock MCP PR_TYPE_MAPPING. No unit guessed
# for a new typeId; leave it explicitly unsupported.
PR_UNITS = {**{k:'seconds' for k in (1,2,3,4,5,6,10,11,18,19,20,21,22,23)},
            **{k:'meters' for k in (7,8,9,17)}, **{k:'count' for k in (12,13,14)},
            **{k:'days' for k in (15,16)}}


def ident(v):
    if type(v) not in (int,str) or not POSITIVE.fullmatch(str(v)):
        raise ValueError('Invalid source numeric identity')
    return str(v)


def day(v):
    if type(v) is not str or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',v):
        raise ValueError('Invalid source date')
    return Day.fromisoformat(v)


def _requested_day(v):
    d=day(v)
    if not Day.today()-timedelta(days=364)<=d<=Day.today():
        raise ValueError('Outside bounded MCP-13 date window')
    return d


def range_days(start,end,limit):
    first,last=day(start),day(end)
    if not 0 <= (last-first).days < limit:raise ValueError('Invalid date range')
    return first,last


def _requested_range(start,end,limit):
    _requested_day(start);_requested_day(end)
    return range_days(start,end,limit)


def _text(v,maximum=200):
    if type(v) is not str or len(v)>maximum or any(ord(c)<32 and c not in '\t\n\r' for c in v):
        raise ValueError('Invalid text field')
    return v


def _number(v,lo=0,hi=2**53):
    if type(v) not in (int,float) or not math.isfinite(v) or not lo<=v<=hi:
        raise ValueError('Invalid numeric field')
    return v


def _stamp(v):
    if type(v) is not str or len(v)>40 or 'T' not in v:
        raise ValueError('Missing source local timestamp')
    return datetime.fromisoformat(v)


def _owner(raw,before,after):
    # The proxy already belongs to one admitted session. Preserve explicit
    # numeric owner evidence instead of stripping contradictions in projection.
    try:
        if before!=after:raise ValueError('Changed profile')
        found=set() if before is None else {ident(before)}
        pending=[raw];count=0
        while pending:
            value=pending.pop();count+=1
            if count>100_000:raise ValueError('Owner tree exceeds limit')
            if isinstance(value,dict):
                for key,child in value.items():
                    if key in OWNER_KEYS and child is not None:found.add(ident(child))
                    if isinstance(child,(list,dict)):pending.append(child)
            elif isinstance(value,list):
                pending.extend(x for x in value if isinstance(x,(list,dict)))
        if len(found)>1:raise ValueError('Different source owner')
    except ValueError:
        # The existing transport recognizes 403 and retains the identity guard.
        # Never include the identifiers in the exception.
        raise RuntimeError('403 source owner verification failed') from None
    return next(iter(found)) if found else None


def gear_item(row):
    if not isinstance(row,dict):raise ValueError('Invalid gear row')
    uid=row.get('uuid')
    if type(uid) is not str or not UUID.fullmatch(uid):raise ValueError('Missing gear UUID')
    if row.get('status') not in ('ACTIVE','RETIRED'):raise ValueError('Unknown gear status')
    out={'uuid':uid}
    for key in GEAR_TEXT:
        value=row.get(key)
        if value is not None:
            out[key]=_text(value,2000 if key=='notes' else 200)
            if key in ('firstUseDate','retiredDate','dateEnd'):
                # Preserve actual returned date or timestamp. Do not truncate.
                day(value) if len(value)==10 else _stamp(value)
    for key in GEAR_NUMBER:
        if row.get(key) is not None:out[key]=_number(row[key])
    associated=row.get('associatedActivityTypes')
    if associated is not None:
        if not isinstance(associated,list) or len(associated)>100:raise ValueError('Invalid gear associations')
        types=[];seen=set()
        for assoc in associated:
            if (not isinstance(assoc,dict) or not isinstance(assoc.get('activityTypeKey'),str)
                    or not KEY.fullmatch(assoc['activityTypeKey']) or type(assoc.get('defaultGear')) is not bool):
                raise ValueError('Unknown gear association')
            key=assoc['activityTypeKey']
            if key in seen:raise ValueError('Duplicate gear association')
            seen.add(key);values={'activityTypeKey':key,'defaultGear':assoc['defaultGear']}
            if assoc.get('preferredGear') is not None:
                if type(assoc['preferredGear']) is not bool:raise ValueError('Unknown preferred gear status')
                values['preferredGear']=assoc['preferredGear']
            types.append(values)
        out['associatedActivityTypes']=types
    return out


def _uuid(row):
    return row['uuid'].replace('-','').lower()


def project_gear(raw,start,limit=GEAR_LIMIT):
    if type(start) is not int or type(limit) is not int or start<0 or limit!=GEAR_LIMIT or start%limit or start>=MAX_GEAR:
        raise ValueError('Invalid inventory page')
    if not isinstance(raw,list) or len(raw)>limit:raise ValueError('Invalid inventory response')
    items=[gear_item(row) for row in raw]
    if len({_uuid(item) for item in items})!=len(items):raise ValueError('Duplicate gear UUID')
    return {'start':start,'limit':limit,'items':items,'hasMore':len(items)==limit,
            'coverage':'confirmed_empty' if not items and start==0 else 'current' if len(items)<limit else 'partial'}


def record_item(row):
    if not isinstance(row,dict) or row.get('status')!='ACCEPTED':
        raise ValueError('No confirmed accepted record')
    typ=row.get('typeId')
    if type(typ) is not int or typ not in PR_UNITS:raise ValueError('Unknown source record type')
    rid=ident(row.get('id'))
    activity=row.get('activityType')
    activity_id=row.get('activityId')
    # The first seven are expressly running records in the SDK contract.
    if typ<=7 and activity!='running':raise ValueError('Unverified record discipline')
    # Keep the source subtype for the verified virtual 100 km ride.
    if 8<=typ<=11 and activity!='cycling' and not (typ==10 and activity=='virtual_ride'):
        raise ValueError('Unverified record discipline')
    if typ>=17 and activity not in ('swimming','lap_swimming'):raise ValueError('Unverified record discipline')
    if activity is not None and (not isinstance(activity,str) or not KEY.fullmatch(activity)):
        raise ValueError('Invalid activity type')
    # Step totals and goal streaks can be independent of any activity. The
    # source uses integer zero for that link, never for the record's own ID.
    standalone=12<=typ<=16 and activity is None
    if standalone and type(activity_id) is int and activity_id==0:
        activity_id=None
    if not 12<=typ<=16 and activity_id is None:raise ValueError('Missing activity identity')
    if activity_id is not None:ident(activity_id)
    values={'id':row['id'],'typeId':typ,'status':'ACCEPTED','value':_number(row.get('value')),
            'unit':PR_UNITS[typ]}
    # An explicitly reported weekly streak can be zero. _number still
    # rejects absent, boolean, negative and non-finite measurements.
    if values['value']==0 and not (typ==16 and standalone and activity_id is None):
        raise ValueError('Invalid record value')
    local=[]
    # The installed SDK's actual PR DTO contains a numeric local activity
    # timestamp plus its separate formatted local timestamp. Keep the integer
    # as source evidence, but derive the date ONLY from explicit local text.
    raw_start=row.get('activityStartDateTimeLocal')
    if raw_start is not None:
        if type(raw_start) is str:
            local.append(_stamp(raw_start).date())
            values['activityStartDateTimeLocal']=_text(raw_start)
        elif type(raw_start) is int:
            values['activityStartDateTimeLocal']=_number(raw_start)
        else:raise ValueError('Invalid source local timestamp type')
    for field in ('activityStartDateTimeLocalFormatted','prStartTimeLocalFormatted'):
        if row.get(field) is not None:local.append(_stamp(row[field]).date())
    if not local or any(d!=local[0] for d in local):raise ValueError('Missing/conflicting local record date')
    values['date']=str(local[0])
    for key in ('activityStartDateTimeLocalFormatted','prStartTimeLocalFormatted','prStartTimeGmtFormatted',
                'actStartDateTimeInGMTFormatted','activityName','activityType','prTypeLabelKey','poolLengthUnit'):
        if row.get(key) is not None:values[key]=_text(row[key])
    for key in ('activityStartDateTimeInGMT','prStartTimeLocal','prStartTimeGmt'):
        if row.get(key) is not None:values[key]=_number(row[key])
    if activity_id is not None:values['activityId']=activity_id
    return values


def project_records(raw):
    if not isinstance(raw,list) or len(raw)>MAX_RECORDS:raise ValueError('Invalid official-record response')
    data={};conflicts=set();partial=False
    for row in raw:
        if not isinstance(row,dict) or not isinstance(row.get('status'),str) or not row['status']:
            partial=True;continue
        if row['status']!='ACCEPTED':
            # Explicitly not accepted; never present it as accepted.
            continue
        try:item=record_item(row)
        except (ValueError,TypeError,OverflowError):
            partial=True;continue
        rid=ident(item['id'])
        if rid in data or rid in conflicts:
            partial=True;data.pop(rid,None);conflicts.add(rid);continue
        data[rid]=item
    return {'items':list(data.values()),'coverage':'partial' if partial else 'current' if data else 'confirmed_empty'}


def fitness_item(raw,*,details):
    if not isinstance(raw,dict):raise ValueError('Invalid fitness-age row')
    # The current Fitness Age details DTO uses an explicit lastUpdated
    # timestamp instead of calendarDate. Derive only its own civil day,
    # never the requested date or the fetch timestamp. Keep the raw stamp.
    source_dates=[];result={}
    if raw.get('calendarDate') is not None:source_dates.append(day(raw['calendarDate']))
    if details and raw.get('lastUpdated') is not None:
        stamp=raw['lastUpdated'];source_dates.append(_stamp(stamp).date());result['lastUpdated']=_text(stamp)
    if not source_dates or any(d!=source_dates[0] for d in source_dates):
        raise ValueError('Missing/conflicting Fitness Age source date')
    result['calendarDate']=str(source_dates[0])
    for key in AGE_FIELDS:
        if raw.get(key) is not None:result[key]=_number(raw[key],0,150)
    # The daily stats DTO returns its exact observation inside `values`.
    # Retain this source representation alongside the established scalar
    # fields. Never infer a daily observation from the detail or other row.
    if not details and raw.get('values') is not None:
        nested=raw['values']
        if not isinstance(nested,dict) or len(nested)>30:raise ValueError('Invalid Fitness Age daily values')
        accepted={}
        for key in (*AGE_FIELDS,'bmi','rhr','vigorousDaysAvg','vigorousMinutesAvg'):
            if nested.get(key) is None:continue
            v=_number(nested[key],0,150 if key in AGE_FIELDS else 1_000_000)
            if key in AGE_FIELDS:
                if key in result and result[key]!=v:raise ValueError('Conflicting Fitness Age daily value')
                result[key]=v
            accepted[key]=v
        if accepted:result['values']=accepted
    if 'fitnessAge' not in result:raise ValueError('No explicitly dated Fitness Age')
    # Only existing Studio detail fields. Never expose DOB or account profile.
    if details and raw.get('components') is not None:
        source=raw['components']
        if not isinstance(source,dict) or len(source)>30:raise ValueError('Unknown Fitness Age component schema')
        components={}
        for key,row in source.items():
            if not isinstance(key,str) or not KEY.fullmatch(key) or not isinstance(row,dict):
                raise ValueError('Invalid Fitness Age component')
            fields={}
            for fld in ('value','targetValue','potentialAge','priority'):
                if row.get(fld) is not None:fields[fld]=_number(row[fld],-1_000_000,1_000_000)
            if row.get('stale') is not None:
                if type(row['stale']) is not bool:raise ValueError('Invalid component validity')
                fields['stale']=row['stale']
            # The installed DTO includes independent BMI measurement-date
            # metadata and improvement-week count. Keep only validated source
            # metadata; neither field is a substitute for Fitness Age's date.
            if row.get('lastMeasurementDate') is not None:
                measurement=row['lastMeasurementDate']
                try:
                    if type(measurement) is str and 'T' in measurement:_stamp(measurement)
                    else:day(measurement)
                    fields['lastMeasurementDate']=_text(measurement)
                except ValueError:
                    pass  # Unknown optional metadata cannot erase a measured age.
            if type(row.get('numOfWeeksForIm')) is int and 0<=row['numOfWeeksForIm']<=1_000_000:
                fields['numOfWeeksForIm']=row['numOfWeeksForIm']
            if fields:components[key]=fields
        if components:result['components']=components
    return result


def project_fitness_detail(raw,requested,*,allow_previous=False):
    target=day(requested);item=fitness_item(raw,details=True)
    # The detail service can return its last dated observation until today's
    # measurement is ready. Carry its own timestamp, never relabel the row.
    if allow_previous and 'lastUpdated' in item and day(item['calendarDate'])==target-timedelta(days=1):
        return {'date':requested,'items':[item],'coverage':'stale'}
    if item['calendarDate']!=requested:raise ValueError('Different Fitness Age date')
    return {'date':requested,'items':[item],'coverage':'current'}


def race_prediction_item(raw):
    """One actual Garmin dated prediction; exact seconds, no interpolation."""
    if not isinstance(raw,dict):raise ValueError('Invalid race prediction row')
    row={'calendarDate':str(day(raw.get('calendarDate')))}
    for key in RACE_FIELDS:
        if raw.get(key) is not None:row[key]=_number(raw[key],1,86400)
    if len(row)==1:raise ValueError('No dated prediction value')
    return row


def project_race_daily(raw,start_date,end_date):
    lo,hi=range_days(start_date,end_date,90)
    # The SDK documents daily history but the actual live container is not
    # established. Accept only explicit dated rows, never guess a wrapper or
    # derive the x axis from the request interval.
    if isinstance(raw,dict) and 'calendarDate' in raw:raw=[raw]
    if not isinstance(raw,list) or len(raw)>1000:raise ValueError('Invalid race predictions range')
    rows={};conflicts=set();partial=False
    for item in raw:
        try:
            row=race_prediction_item(item);d=row['calendarDate']
            if not lo<=day(d)<=hi:raise ValueError('Prediction date outside requested interval')
        except (ValueError,TypeError,OverflowError):partial=True;continue
        if d in conflicts:continue
        if d in rows:
            if rows[d]!=row:
                rows.pop(d);conflicts.add(d);partial=True
            continue
        rows[d]=row
    partial |= bool(raw) and (len(rows)!=(hi-lo).days+1 or any(len(r)!=len(RACE_FIELDS)+1 for r in rows.values()))
    return {'start_date':start_date,'end_date':end_date,'items':[rows[d] for d in sorted(rows)],
            'coverage':'partial' if partial else 'current' if rows else 'confirmed_empty'}


def _race_shape(raw):
    # Bounded schema-only evidence if Garmin changes the DTO. No values,
    # identities or arbitrary keys from dynamic object maps are returned.
    known={'calendarDate',*RACE_FIELDS,'racePredictions','dailyRacePredictions','data','items','values','date'}
    rows=raw[:90] if isinstance(raw,list) else [raw]
    fields={}
    for row in rows:
        if isinstance(row,dict):
            for k,v in row.items():
                field=k if k in known else '<other>'
                fields.setdefault(field,set()).add(type(v).__name__)
    return {'container':type(raw).__name__,'count':len(raw) if isinstance(raw,(list,dict)) else None,
            'fields':{k:sorted(v) for k,v in sorted(fields.items())}}


def health_item(row):
    if not isinstance(row,dict):raise ValueError('Invalid Health Status row')
    d=str(day(row.get('calendarDate')))
    metrics=row.get('metrics')
    if not isinstance(metrics,list) or len(metrics)>6:raise ValueError('Unknown Health Status metrics schema')
    output=[];seen=set();count=0
    for raw in metrics:
        if not isinstance(raw,dict):raise ValueError('Invalid Health Status metric')
        kind,stat=raw.get('type'),raw.get('status')
        if kind not in HEALTH_TYPES or kind in seen or stat not in HEALTH_STATUSES:
            raise ValueError('Unknown or duplicate Health Status metric')
        seen.add(kind)
        item={'type':kind,'status':stat}
        lo=-100 if kind.startswith('SKIN_TEMP') else 0
        hi=100 if kind=='SPO2' else 1_000_000
        for key in ('value','baselineLowerLimit','baselineUpperLimit'):
            # Required explicit source fields: absent is not equivalent to null.
            if key not in raw:raise ValueError('Incomplete formal metric')
            item[key]=None if raw[key] is None else _number(raw[key],lo,hi)
        v,l,h=item['value'],item['baselineLowerLimit'],item['baselineUpperLimit']
        if (l is None)!=(h is None) or l is not None and l>h:raise ValueError('Invalid source baseline')
        if stat!='UNKNOWN':
            if v is None or l is None or v==0 and kind not in ('SKIN_TEMP_C','SKIN_TEMP_F'):
                raise ValueError('Comparable metric lacks source measurement')
            if ('BELOW' if v<l else 'ABOVE' if v>h else 'IN_RANGE')!=stat:
                raise ValueError('Contradictory Health Status source status')
            if stat in ('ABOVE','BELOW') and kind!='SKIN_TEMP_F':count+=1
        output.append(item)
    outliers=row.get('outliersCount')
    if 'outliersCount' not in row or not ((not metrics and outliers is None) or
            (type(outliers) is int and outliers==count)):
        raise ValueError('Missing/conflicting source outlier count')
    return {'calendarDate':d,'metrics':output,'outliersCount':outliers}


def project_range(raw,start_date,end_date,*,kind):
    start,end=start_date,end_date
    lo,hi=range_days(start,end,365 if kind=='fitness_age_history' else 56)
    if not isinstance(raw,list) or len(raw)>(hi-lo).days+1:
        raise ValueError('Invalid source range')
    rows={};conflicts=set();partial=False
    for r in raw:
        try:
            item=fitness_item(r,details=False) if kind=='fitness_age_history' else health_item(r)
            d=item['calendarDate']
            if not lo<=day(d)<=hi:raise ValueError('Out-of-range source date')
        except (ValueError,TypeError,OverflowError):
            partial=True;continue
        if d in rows or d in conflicts:
            partial=True;rows.pop(d,None);conflicts.add(d);continue
        rows[d]=item
    return {'start_date':start,'end_date':end,'items':[rows[d] for d in sorted(rows)],
            'coverage':'partial' if partial or raw and len(rows)!=(hi-lo).days+1 else 'current' if rows else 'confirmed_empty'}


def _encode(key,raw,args,before,after):
    owner=_owner(raw,before,after)
    try:
        if key=='profile_gear':result=project_gear(raw,**args)
        elif key=='profile_records':result=project_records(raw)
        elif key=='fitness_age':result=project_fitness_detail(raw,args['date'],allow_previous=args['date']==str(Day.today()))
        else:result=project_range(raw,**args,kind=key)
    except (ValueError,TypeError,OverflowError):
        # No successful-looking empty after a malformed DTO.
        result={**args,'items':[],'coverage':'unknown'}
    out={'contract':CONTRACTS[key],**result}
    if owner is not None:out['profileId']=owner
    result=json.dumps(out,ensure_ascii=True,allow_nan=False,separators=(',',':'))
    if len(result)>MAX_BYTES:
        out={'contract':CONTRACTS[key],**args,'items':[],'coverage':'unknown'}
        if owner is not None:out['profileId']=owner
        result=json.dumps(out,separators=(',',':'))
    return result


def register_tools(app,client,*,capability_type=None):
    cap=client if capability_type is None else capability_type
    names=[]
    def expose(fn,method):
        if callable(getattr(cap,method,None)):
            app.tool()(fn);names.append(fn.__name__)
    def run(key,args,method,*sdk_args,**sdk_kwargs):
        before=getattr(client,'profile_id',None)
        # Provider failure is NOT a shape error. Let transport observe it.
        raw=getattr(client,method)(*sdk_args,**sdk_kwargs)
        return _encode(key,raw,args,before,getattr(client,'profile_id',None))
    async def get_studio_gear_inventory_page(start: int=0, limit: int=GEAR_LIMIT)->str:
        """One official v2 inventory page; active and retired, no stats fan-out."""
        if type(start) is not int or start<0 or start>=MAX_GEAR or type(limit) is not int or limit!=GEAR_LIMIT or start%limit:
            raise ValueError('Invalid gear page')
        return run('profile_gear',{'start':start,'limit':limit},'get_gear_list',
                   start=start,limit=limit,gear_statuses=['ACTIVE','RETIRED'])
    async def get_studio_personal_records()->str:
        """Current official ACCEPTED personal records, explicit discipline/date/unit."""
        return run('profile_records',{},'get_personal_record',include_history=False)
    async def get_studio_fitness_age_detail(date: str)->str:
        """Original explicitly dated Fitness Age details, no rounded estimates."""
        _requested_day(date)
        return run('fitness_age',{'date':date},'get_fitness_age_details',date)
    async def get_studio_fitness_age_daily(start_date: str,end_date: str)->str:
        """Original daily Fitness Age, sparse observations; no date fabrication."""
        _requested_range(start_date,end_date,365)
        return run('fitness_age_history',dict(start_date=start_date,end_date=end_date),
                   'get_fitness_age_daily',start_date,end_date)
    async def get_studio_race_predictions_daily(start_date: str,end_date: str)->str:
        """One official daily history request, <=90 days and exact source dates."""
        _requested_range(start_date,end_date,90)
        before=getattr(client,'profile_id',None)
        raw=client.get_race_predictions(startdate=start_date,enddate=end_date,_type='daily')
        owner=_owner(raw,before,getattr(client,'profile_id',None))
        try:result=project_race_daily(raw,start_date,end_date)
        except (ValueError,TypeError,OverflowError):
            result={'start_date':start_date,'end_date':end_date,'items':[],'coverage':'unknown','diagnostic':_race_shape(raw)}
        if result['coverage']=='partial' and not result['items']:
            result['diagnostic']=_race_shape(raw)
        result={'contract':RACE_HISTORY_CONTRACT,**result}
        if owner is not None:result['profileId']=owner
        return json.dumps(result,ensure_ascii=True,allow_nan=False,separators=(',',':'))
    expose(get_studio_race_predictions_daily,'get_race_predictions')
    async def get_studio_health_status_range(start_date: str,end_date: str)->str:
        """Official date range and personal Health Status metrics/baselines."""
        _requested_range(start_date,end_date,56)
        return run('health_status',dict(start_date=start_date,end_date=end_date),
                   'get_health_status_range',start_date,end_date)
    for fn,method in ((get_studio_gear_inventory_page,'get_gear_list'),
                      (get_studio_personal_records,'get_personal_record'),
                      (get_studio_fitness_age_detail,'get_fitness_age_details'),
                      (get_studio_fitness_age_daily,'get_fitness_age_daily'),
                      (get_studio_health_status_range,'get_health_status_range')):
        expose(fn,method)
    return tuple(names)
