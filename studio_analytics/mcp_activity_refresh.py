"""One recent-activity stage in the existing bound local MCP refresh queue.
No alternate session, new worker, raw payload archive or historical bulk scan.
Only immutable activity identity and verified projections are retained; existing
manual ratings, raw-source observations and user archives are not replaced.
"""
from datetime import date, datetime, timedelta, timezone
import math
from pathlib import Path
import re
import time

from .activity_review import decode
from .local_mcp_refresh import RefreshJob, Outcome, _state_lock
from .period_archive_retention import _plain, _ref
from .run_archive import LocalRuns, LOCK, identity
from .run_history_native_guard import restored_hold, UNBOUNDED_HOLD
from .run_purpose import _save
from .run_queue import read_state
from .run_review import execution
from .mcp_activity_details import FIT_MAX_SECONDS, FIT_CHART_PARAMS, fit_args, fit_trace, fit_chart, sets_for
from .mcp_activity_gear_companion_contract import TOOL as RICH_GEAR_TOOL, validate_envelope

NAME='mcp-activity-cadence.json'
LIMIT=256
SPACING=337.5
CATALOGUE_LIMIT=20
CATALOGUE_DAYS=2
CATALOGUE_WHEN_PENDING=1800
DETAIL_RETRY=6*3600
ID=re.compile(r'[1-9][0-9]{0,19}\Z')
SPORT=re.compile(r'[A-Za-z0-9_]{1,60}\Z')
TYPE=re.compile(r'[A-Z][A-Z0-9_]{0,59}\Z')
TOOLS={'catalogue':'get_activities','summary':'get_activity','splits':'get_activity_splits',
       'typed':'get_activity_typed_splits','gear':'get_activity_gear',
       'fit':'get_activity_fit_messages','sets':'get_activity_exercise_sets'}


def number(value,lo=0,hi=1200000):
    if type(value) not in (int,float):return None
    try:return value if math.isfinite(value) and lo<=value<=hi else None
    except OverflowError:return None

def activity_id(value):
    return str(value) if type(value) in (str,int) and ID.fullmatch(str(value)) else None

def timestamp(value):
    if not isinstance(value,str) or len(value)>40 or ('T' not in value and ' ' not in value):return None
    try:return datetime.fromisoformat(value.replace('Z','+00:00'))
    except (ValueError,TypeError):return None

def text(value,maxlen=200):
    return value if isinstance(value,str) and 0<len(value)<=maxlen and all(ord(c)>=32 for c in value) else None


class ActivityCadence:
    """Existing retired V2 ledger stays read-only. Count new logical activity
    admissions before dispatch, alongside any slots already used that UTC day.
    Internal SDK renewals/retries are not represented as a proven HTTP count.
    """
    def __init__(self,store,clock=time.time,monotonic=time.monotonic):
        self.store,self.clock,self.monotonic=store,clock,monotonic
        self.path=_plain(store.folder/NAME)
    def _read(self,now):
        today=datetime.fromtimestamp(now,timezone.utc).date().isoformat()
        retired=read_state(self.store.folder,'activity-sync-v2.json')
        if not retired and (self.store.folder/'activity-sync-v2.json').is_file():raise ValueError('Empty retired ledger')
        if retired:
            day=retired.get('day'); used=retired.get('used')
            if day!='' and (not isinstance(day,str) or str(date.fromisoformat(day))!=day):raise ValueError('Retired activity day')
            if day and day>today or type(used) is not int or not 0<=used<=LIMIT:raise ValueError('Retired activity budget')
            if retired.get('requestPending',False) is not False:return None,UNBOUNDED_HOLD
            wait=0
            if 'rateUntil' in retired:wait=restored_hold(retired,'rateUntil',now,self.monotonic())
            elif retired.get('reason')=='limited':wait=restored_hold(retired,'until',now,self.monotonic())
            for k in ('nextActivity','until'):
                value=number(retired.get(k,0),0,2**53)
                if value is None:raise ValueError('Retired activity timing')
                wait=max(wait,value-now)
            retired_used=used if day==today else 0
        else:wait,retired_used=0,0
        state=read_state(self.store.folder,NAME)
        if not state:
            if self.path.is_file():raise ValueError('Empty activity cadence')
            state=dict(schema=1,day=today,used=0,notBefore=0,elapsedUntil=0,lastCatalogue=0)
        if (set(state)!={'schema','day','used','notBefore','elapsedUntil','lastCatalogue'} or state['schema']!=1 or
                not isinstance(state['day'],str) or str(date.fromisoformat(state['day']))!=state['day'] or state['day']>today or
                type(state['used']) is not int or not 0<=state['used']<=LIMIT or
                any(number(state[k],0,2**53) is None for k in ('notBefore','elapsedUntil','lastCatalogue'))):
            raise ValueError('Activity cadence state')
        if state['day']!=today:state.update(day=today,used=0)
        wait=max(wait,state['notBefore']-now,min(SPACING,max(0,state['elapsedUntil']-self.monotonic())))
        if state['used']+retired_used>=LIMIT:
            next_midnight=datetime.combine(date.fromisoformat(today)+timedelta(days=1),datetime.min.time(),timezone.utc).timestamp()
            wait=max(wait,next_midnight-now)
        return state,max(0,wait)
    def inspect(self):
        self.path.parent.mkdir(exist_ok=True)
        with _state_lock(self.path):return self._read(self.clock())
    def reserve(self):
        self.path.parent.mkdir(exist_ok=True)
        with _state_lock(self.path):
            now=self.clock(); state,wait=self._read(now)
            if wait:return False,wait
            state.update(used=state['used']+1,notBefore=now+SPACING,elapsedUntil=self.monotonic()+SPACING)
            _save(self.path,state)
            return True,0
    def catalogue_done(self):
        with _state_lock(self.path):
            state,_=self._read(self.clock())
            if state is not None:
                state['lastCatalogue']=self.clock();_save(self.path,state)


def catalogue(raw,core,today):
    if (not isinstance(raw,dict) or raw.get('start')!=0 or raw.get('limit')!=CATALOGUE_LIMIT or
            not isinstance(raw.get('activities'),list) or type(raw.get('count')) is not int or
            raw['count']!=len(raw['activities']) or raw['count']>CATALOGUE_LIMIT):
        raise ValueError('Catalogue envelope')
    rows={};conflicts=set()
    for item in raw['activities']:
        if not isinstance(item,dict):continue
        aid=activity_id(item.get('id')); day=timestamp(item.get('start_time')); sport=item.get('type')
        if not aid or day is None or not isinstance(sport,str) or not SPORT.fullmatch(sport):continue
        if not today-timedelta(days=CATALOGUE_DAYS-1)<=day.date()<=today:continue
        dist=number(item.get('distance_meters')); duration=number(item.get('duration_seconds'),0,604800)
        if duration is None:continue
        name=text(item.get('name'),500) or ''
        canonical=dict(activityId=aid,startTimeLocal=item['start_time'],activityType={'typeKey':sport},activityName=name)
        for k,v in (('distance',dist),('duration',duration),('calories',number(item.get('calories'),0,20000)),
                    ('averageHR',number(item.get('avg_hr_bpm'),25,240)),('maxHR',number(item.get('max_hr_bpm'),25,240)),
                    ('elevationGain',number(item.get('elevation_gain_meters'),0,40000))):
            if v is not None:canonical[k]=v
        normalized=core.normalize_activity_item(canonical)
        normalized.update(id=aid,date=item['start_time'],distanceMeters=dist,durationSeconds=duration)
        # The installed curated catalogue omits raw load and detailed pulse zones.
        # Never treat the normalizer's default zeros in those missing fields as evidence.
        normalized.pop('zoneSeconds',None)
        if aid in rows and rows[aid]!=normalized:conflicts.add(aid)
        else:rows[aid]=normalized
    return [v for k,v in rows.items() if k not in conflicts]


# Canonical persisted summary fields, with verified raw units only.
SUMMARY={
 'distance_meters':('distance','distanceMeters',0,1200000),
 'duration_seconds':('duration','durationSeconds',0,604800),
 'elapsed_duration_seconds':('elapsedDuration','elapsedSeconds',0,604800),
 'avg_hr_bpm':('averageHR','avgHeartRate',25,240),'max_hr_bpm':('maxHR','maxHeartRate',25,240),
 'calories':('calories','calories',0,20000),'avg_speed_mps':('averageSpeed','avgSpeedMps',0,100),
 'max_speed_mps':('maxSpeed','maxSpeedMps',0,100),'avg_power_watts':('averagePower','power',0,4000),
 'max_power_watts':('maxPower','maxPower',0,4000),'training_load':('activityTrainingLoad','trainingLoad',0,10000),
 'training_effect':('trainingEffect','trainingEffect',0,5),'anaerobic_training_effect':('anaerobicTrainingEffect','anaerobicEffect',0,5),
 'elevation_gain_meters':('elevationGain','elevationGain',0,40000),'elevation_loss_meters':('elevationLoss','elevationLoss',0,40000),
 'avg_cadence':('averageRunCadence','cadence',0,400),'avg_ground_contact_time_ms':('groundContactTime','groundContactTime',0,2000),
 'avg_stride_length_cm':('strideLength',None,0,500),'avg_vertical_oscillation_cm':('verticalOscillation',None,0,100),
 'workout_rpe':('directWorkoutRpe',None,0,100),'workout_feel':('directWorkoutFeel',None,0,100),
}
LAPS={
 'distance_meters':('distance','distanceMeters',0,1200000), 'duration_seconds':('duration','durationSeconds',0,604800),
 'avg_hr_bpm':('averageHR','avgHeartRate',25,240),'max_hr_bpm':('maxHR','maxHeartRate',25,240),
 'avg_power_watts':('averagePower','power',0,4000),'avg_cadence':('averageRunCadence','cadence',0,400),
 'avg_speed_mps':('averageSpeed','avgSpeedMps',0,100),'avg_swolf':('averageSWOLF','swolf',0,1000),
 'total_strokes':('totalNumberOfStrokes','strokes',0,100000),'active_length_count':('numberOfActiveLengths','poolLengths',0,10000),
 'elevation_gain_meters':('elevationGain','elevationGain',0,40000),
}

def summary_for(row,raw):
    if (not isinstance(raw,dict) or activity_id(raw.get('id'))!=row['id'] or raw.get('type')!=row['type'] or
            (start:=timestamp(raw.get('start_time_local'))) is None or start.date().isoformat()!=row['date'] or
            timestamp(raw.get('start_time_gmt')) is None):raise ValueError('Activity summary identity')
    dto={'startTimeLocal':raw['start_time_local'],'startTimeGMT':raw['start_time_gmt']};view={}
    for key,(dest,shown,lo,hi) in SUMMARY.items():
        v=number(raw.get(key),lo,hi)
        if v is not None:
            dto[dest]=v
            if shown:view[shown]=v
    for k,f in (('distance','distanceMeters'),('duration','durationSeconds')):
        old=row[f];v=dto.get(k)
        if old is not None and (v is None or abs(old-v)>max(2,.001*abs(old))):raise ValueError('Changed activity measurement')
    if 'duration' not in dto:raise ValueError('Missing duration')
    if dto.get('elapsedDuration',dto['duration'])+3<dto['duration']:raise ValueError('Inconsistent duration')
    rpe,feel=decode(dto)
    if rpe is not None:view['watchRpe']=rpe
    if feel is not None:view['watchFeel']=feel
    return view,dto


def laps_for(row,raw):
    if (not isinstance(raw,dict) or activity_id(raw.get('activity_id'))!=row['id'] or not isinstance(raw.get('laps'),list)
            or type(raw.get('lap_count')) is not int or raw['lap_count']!=len(raw['laps']) or not 0<len(raw['laps'])<=1000):
        raise ValueError('Laps identity')
    views,dtos=[],[];seen=set()
    for lap in raw['laps']:
        if not isinstance(lap,dict):raise ValueError('Invalid lap')
        index=lap.get('lap_number')
        if type(index) is not int or not 0<=index<=5000 or index in seen:raise ValueError('Duplicate lap')
        seen.add(index);view={'lap':index};dto={'noOfSplits':index}
        for key,(dest,shown,lo,hi) in LAPS.items():
            v=number(lap.get(key),lo,hi)
            if v is not None and not (key=='distance_meters' and lap.get('distance_invalid') is True):
                dto[dest]=v;view[shown]=v
        if not any(k in dto for k in ('distance','duration','averageHR','averagePower','averageSWOLF','totalNumberOfStrokes')):
            raise ValueError('No measured lap values')
        for key,source in (('intensity','intensity_type'),('workoutStep','workout_step_index')):
            x=lap.get(source)
            if (source=='intensity_type' and isinstance(x,str) and TYPE.fullmatch(x)) or (source=='workout_step_index' and type(x) is int and 0<=x<=1000):view[key]=x
        views.append(view);dtos.append(dto)
    return views,dtos


def typed_for(row,raw):
    if (not isinstance(raw,dict) or activity_id(raw.get('activityId'))!=row['id'] or
            not isinstance(raw.get('splits'),list) or not 0<len(raw['splits'])<=1000):raise ValueError('Typed identity')
    views,canonical=[],[]
    for index,item in enumerate(raw['splits'],1):
        if not isinstance(item,dict) or not isinstance(item.get('type'),str) or not TYPE.fullmatch(item['type']):raise ValueError('Invalid typed segment')
        v={'lap':index,'kind':item['type']};dto={'type':item['type']}
        for source,target,lo,hi in (('distance','distanceMeters',0,1200000),('duration','durationSeconds',0,604800),
            ('averageHR','avgHeartRate',25,240),('maxHR','maxHeartRate',25,240),('averagePower','power',0,4000),
            ('averageRunCadence','cadence',0,400),('averageSpeed','avgSpeedMps',0,100)):
            n=number(item.get(source),lo,hi)
            if n is not None:v[target]=n;dto[source]=n
        for key in ('startTimeGMT','endTimeGMT'):
            if timestamp(item.get(key)) is not None:dto[key]=item[key]
        if not any(k in dto for k in ('distance','duration','averageHR','averagePower')):raise ValueError('No measured typed values')
        views.append(v);canonical.append(dto)
    dto={'activityId':row['id'],'splits':canonical}
    # The existing strict execution parser validates full distance, timer and
    # actual source interval taxonomy. No fabricated time or role/plan shift.
    known={'INTERVAL_ACTIVE','INTERVAL_WARMUP','INTERVAL_COOLDOWN','INTERVAL_REST','INTERVAL_RECOVERY'}
    unknown=any(x['type'].startswith('INTERVAL_') and x['type'] not in known for x in canonical)
    actual=[] if unknown else execution(dto,row,[])
    return views,dto,LocalRuns.measured(actual) if actual else []


def gear_for(row,raw):
    if not isinstance(raw,list) or not 0<len(raw)<=50:raise ValueError('Unverified gear')
    names=[]
    for item in raw:
        if not isinstance(item,dict) or ('activityId' in item and activity_id(item['activityId'])!=row['id']):raise ValueError('Gear identity')
        name=next((x for k in ('displayName','customMakeModel','gearName') if (x:=text(item.get(k),150)) is not None),None)
        if name is None:raise ValueError('Unknown gear name')
        if name not in names:names.append(name)
    return names


def bound_record(saved,scope):
    item=saved.get('mcpActivity') if isinstance(saved,dict) else None
    return item if isinstance(item,dict) and item.get('schema')==1 and item.get('scope')==list(scope or ()) else {}


def _current(db,aid):
    found=db.execute('''SELECT a.activity_id,a.activity_date,a.sport,a.distance_meters,a.duration_seconds,a.is_run,
        r.watch_rpe,r.watch_feel FROM activities a LEFT JOIN activity_reviews r ON a.activity_id=r.activity_id
        WHERE a.activity_id=?''',(aid,)).fetchone()
    if not found:return None
    return dict(zip(('id','date','type','distanceMeters','durationSeconds','isRun','watchRpe','watchFeel'),found))


def _missing(row,saved,scope,now):
    entry=bound_record(saved,scope);legacy=saved.get('multisport') or {}
    verdicts=entry.get('attempts') or {}
    keys=['summary']
    # The pinned MCP omits missing metadata and may omit ordinary lap intensity
    # or workout-step hints. A new bound verified running summary is sufficient
    # for one bounded exact split read. The narrow transport sentinel separates
    # confirmed empty from refusals. Only measured laps admit typed splits;
    # no fan-out, old bulk download, or guessed interval sequence.
    new_run=bool(row['isRun'] and verdicts.get('summary',{}).get('state')=='verified' and isinstance(entry.get('summaryDTO'),dict))
    if new_run or entry.get('hasSplits') is True or (number(entry.get('lapCount'),1,1000) is not None):
        keys.append('splits')
    if new_run and entry.get('splits'):keys.append('typed')
    # One original FIT download only for a recent, same-owner verified short
    # running summary without existing saved trace/geometry. No fan-out,
    # GPS/raw file, pagination loop, or bulk history scan.
    if (new_run and number(row.get('durationSeconds'),1,FIT_MAX_SECONDS) is not None and
            not saved.get('km') and not legacy.get('track')):keys.append('fit')
    if (row.get('type')=='strength_training' and verdicts.get('summary',{}).get('state')=='verified' and
            isinstance(entry.get('summaryDTO'),dict) and not legacy.get('sets')):keys.append('sets')
    # Gear endpoint is explicitly requested at this ID by the verified SDK
    # contract. The list itself may omit an activityId: never fabricate one.
    if row['isRun'] or (row['distanceMeters'] or 0)>0:keys.append('gear')
    for key in keys:
        status=verdicts.get(key,{}); due=status.get('retryAt',0)
        if number(due,0,2**53) is None:continue
        if status.get('state') in ('verified','bounded') or number(due,0,2**53) is not None and due>now:continue
        # Already complete native measurements are retained, not re-downloaded.
        known=legacy.get(key)
        if (key=='summary' and isinstance(known,dict) and 'durationSeconds' in known and (row['distanceMeters'] is None or 'distanceMeters' in known)
            and (not row['isRun'] or row.get('watchRpe') is not None) and (legacy.get('splits') or not row['isRun'])) or (
            key in ('splits','gear') and isinstance(known,list) and known) or (key=='typed' and saved.get('actualBlocks')):continue
        yield key


def _save_catalogue(core,rows,stamp,mcp,marker,scope):
    if not rows:return 0
    with mcp.producer_lease(scope):
        if _ref(core.ARCHIVE_PATH)!=scope[0] or not mcp.marker_current(marker):raise ValueError('Retired producer')
        with core._archive_lock, core.archive_connection() as db:
            db.execute('BEGIN IMMEDIATE')
            count=0
            from json import dumps
            for row in rows:
                if db.execute('SELECT 1 FROM activities WHERE activity_id=?',(row['id'],)).fetchone():continue
                if db.execute('SELECT 1 FROM analytics_activity_snapshots WHERE activity_id=?',(row['id'],)).fetchone():continue
                core.persist_activities([row],connection=db,insert_only=True)
                db.execute('INSERT INTO analytics_activity_snapshots(activity_id,data_json,fetched_at) VALUES(?,?,?)',
                           (row['id'],dumps(row,allow_nan=False),stamp));count+=1
            if not mcp.marker_current(marker):raise ValueError('Retired producer')
            return count


def _apply(core,store,row,key,raw,mcp,marker,scope,at,clock):
    fields={};verified=True;fit_summary=None
    if key=='summary':
        fields['summary'],fields['summaryDTO']=summary_for(row,raw)
        if type(raw.get('has_splits')) is bool:fields['hasSplits']=raw['has_splits']
        if type(raw.get('lap_count')) is int and 0<=raw['lap_count']<=1000:fields['lapCount']=raw['lap_count']
    elif key=='splits':
        fields['splits'],fields['splitDTOs']=laps_for(row,raw)
        for name,expected in (('distance',row['distanceMeters']),('duration',row['durationSeconds'])):
            vals=[x.get(name) for x in fields['splitDTOs']]
            if expected is not None and (any(v is None for v in vals) or abs(sum(v for v in vals if v is not None)-expected)>max(4,.01*abs(expected))):verified=False
    elif key=='typed':
        fields['typedSplits'],fields['typedDTO'],fields['actualBlocks']=typed_for(row,raw)
        verified=bool(fields['actualBlocks'])  # raw segments remain partial if exact execution fails
    elif key=='gear':
        if isinstance(raw,dict):
            rich=validate_envelope(raw,row['id'])
            normalized=core.normalize_garmin_gear_inventory(rich)
            fields['gearRich']=rich
            fields['gear']=list(dict.fromkeys(item['name'] for item in normalized['items']))
        else:fields['gear']=gear_for(row,raw)
    elif key=='sets':fields['sets'],verified=sets_for(row,raw)
    elif key=='fit':
        fit_summary=bound_record(store.read(row),scope).get('summaryDTO')
        fields['fitTrace']=fit_trace(row,fit_summary,raw)
    else:raise ValueError('Unknown stage')
    with mcp.producer_lease(scope):
        if _ref(core.ARCHIVE_PATH)!=scope[0] or not mcp.marker_current(marker):raise ValueError('Retired producer')
        # Use the same DB lock as ordinary writers. Commit DB before the local
        # file's completion marker, so a failed file can be safely retried.
        with core._archive_lock:
            with LOCK:
                previous=store.read(row)
                if store.path(row,'metrics').exists() and not previous:raise ValueError('Changed or unreadable local activity')
                if 'mcpActivity' in previous and not bound_record(previous,scope):raise ValueError('Foreign local activity scope')
                bound_previous=bound_record(previous,scope)
                if key=='fit' and (not fit_summary or bound_previous.get('summaryDTO')!=fit_summary or
                                  previous.get('km') or (previous.get('multisport') or {}).get('track')):
                    raise ValueError('Activity summary/trace changed')
                prior=(bound_previous.get('attempts') or {}).get(key,{})
                from .health import instant
                if prior.get('state') in ('verified','partial') and instant(prior.get('fetchedAt')) is not None:
                    if instant(at) is None or instant(at)<=instant(prior['fetchedAt']):raise ValueError('Older activity response')
            with core.archive_connection() as db:
                db.execute('BEGIN IMMEDIATE'); current=_current(db,row['id'])
                if not current or identity(current)!=identity(row):raise ValueError('Changed activity')
                if key=='summary':
                    summary=fields['summary']
                    # Newly fetched watch ratings live only in mcpActivity's
                    # verified owner-bound summary projection. The old SQL
                    # watch columns have no owner and must never be populated
                    # by this new source; preserve prior/manual ratings byte
                    # for byte under their existing legacy contract.
                    db.execute('''UPDATE activities SET training_load=COALESCE(training_load,?),
                       average_heart_rate=COALESCE(average_heart_rate,?),elevation_gain=COALESCE(elevation_gain,?) WHERE activity_id=?''',
                       (summary.get('trainingLoad'),summary.get('avgHeartRate'),summary.get('elevationGain'),row['id']))
                if not mcp.marker_current(marker):raise ValueError('Retired producer')
            with LOCK:
                saved=store.read(row)
                if store.path(row,'metrics').exists() and not saved:raise ValueError('Changed or unreadable local activity')
                old=bound_record(saved,scope)
                if 'mcpActivity' in saved and not old:raise ValueError('Foreign local activity scope')
                if key=='fit' and (old.get('summaryDTO')!=fit_summary or saved.get('km') or (saved.get('multisport') or {}).get('track')):
                    raise ValueError('Activity summary/trace changed')
                entry=dict(old or {'schema':1,'scope':list(scope)}); attempts=dict(entry.get('attempts') or {})
                attempts[key]={'state':'verified' if verified else 'partial','fetchedAt':at,'retryAt':0 if verified else clock()+DETAIL_RETRY}
                if verified:entry.update(fields)
                else:
                    # Newly confirmed complete data can replace a partial same-identity
                    # view. Another partial never erases a known projection.
                    for field,value in fields.items():
                        if not entry.get(field):entry[field]=value
                entry['attempts']=attempts
                if not mcp.marker_current(marker):raise ValueError('Retired producer')
                store.update(row,mcpActivity=entry)
    return verified


def _defer(core,store,row,key,mcp,marker,scope,at,clock,confirmed_empty=False,bounded=False):
    # A returned incompatible shape never becomes a completed measurement.
    # Record only that this exact activity stage can wait while other stages progress.
    with mcp.producer_lease(scope):
        with core._archive_lock:
            with core.archive_connection() as db:
                current=_current(db,row['id'])
                if not current or identity(current)!=identity(row) or not mcp.marker_current(marker):return
            with LOCK:
                saved=store.read(row); old=bound_record(saved,scope)
                if store.path(row,'metrics').exists() and not saved or 'mcpActivity' in saved and not old:return
                entry=dict(old or {'schema':1,'scope':list(scope)}); attempts=dict(entry.get('attempts') or {})
                prior=attempts.get(key,{})
                if prior.get('state')=='verified':return
                attempts[key]={**prior,'state':'bounded' if bounded else prior.get('state','confirmed-absent' if confirmed_empty else 'deferred'),
                               'checkedAt':at,'retryAt':0 if bounded else clock()+DETAIL_RETRY}
                entry['attempts']=attempts
                if mcp.marker_current(marker):store.update(row,mcpActivity=entry)

def tool_for(key,advertised):
    # Select only before admission. Never fall back after a dispatch/rejection.
    return RICH_GEAR_TOOL if key=='gear' and RICH_GEAR_TOOL in (advertised or ()) else TOOLS[key]


def activity_job(core,mcp,scope,history=None,clock=time.time,monotonic=time.monotonic):
    store=LocalRuns(core.ARCHIVE_PATH);cadence=ActivityCadence(store,clock,monotonic)
    def run():
        owner=scope()
        if owner is None or mcp.current_producer()!=owner:return Outcome('deferred')
        if history is not None and not history.busy.acquire(False):return Outcome('deferred')
        try:
            if core._cooldown('garmin:activity-service') or core._cooldown('garmin-auth'):return Outcome('blocked')
            if scope()!=owner:return Outcome('blocked')
            now=clock();state,wait=cadence.inspect()
            if wait:return Outcome('deferred',wait)
            now_day=core.iso_today();key='catalogue';row=None
            with core.archive_connection() as db:
                ids=db.execute('SELECT activity_id FROM activities WHERE activity_date BETWEEN ? AND ? ORDER BY activity_date DESC,activity_id DESC LIMIT 20',
                    (str(now_day-timedelta(days=CATALOGUE_DAYS-1)),str(now_day))).fetchall()
                for (aid,) in ids:
                    candidate=_current(db,aid)
                    if not activity_id(aid) or not candidate:continue
                    saved=store.read(candidate)
                    needed=next((x for x in _missing(candidate,saved,owner,now) if tool_for(x,mcp.tools) in (mcp.tools or ())),None)
                    if needed:
                        key,row=needed,candidate;break
            if key=='catalogue' or now-state['lastCatalogue']>=CATALOGUE_WHEN_PENDING:
                key,row='catalogue',None
            tool=tool_for(key,mcp.tools)
            if tool not in (mcp.tools or ()):return Outcome('deferred')
            allowed,delay=cadence.reserve()
            if not allowed:return Outcome('deferred',delay)
            with mcp.refresh_permission():
                args={'start':0,'limit':CATALOGUE_LIMIT} if row is None else fit_args(row['id']) if key=='fit' else {'activity_id':row['id']}
                raw=mcp.read_bound(tool,args,owner)
                if raw is None:return Outcome('deferred')
                mark,stamps=mcp.marker(),mcp.stamps()
                if not mcp.marker_current(mark) or not isinstance(stamps,tuple) or len(stamps)!=2:return Outcome('blocked')
                from .health import instant
                requested,fetched=(instant(x) for x in stamps)
                if requested is None or fetched is None or fetched<requested:return Outcome('blocked')
                if row is None:
                    data=catalogue(raw,core,now_day);_save_catalogue(core,data,stamps[1],mcp,mark,owner);cadence.catalogue_done()
                else:
                    empty=(isinstance(raw,dict) and raw=={'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedActivityId':row['id']})
                    if key=='splits' and isinstance(raw,dict) and activity_id(raw.get('activity_id'))==row['id'] and raw.get('lap_count')==0 and raw.get('laps')==[]:empty=True
                    if key=='typed' and isinstance(raw,dict) and activity_id(raw.get('activityId'))==row['id'] and raw.get('splits')==[]:empty=True
                    if key=='sets' and isinstance(raw,dict) and activity_id(raw.get('activityId'))==row['id'] and raw.get('exerciseSets')==[]:empty=True
                    if empty:
                        _defer(core,store,row,key,mcp,mark,owner,stamps[1],clock,confirmed_empty=True,bounded=key=='fit')
                        return Outcome('empty')
                    try:
                        if key=='gear' and (tool==RICH_GEAR_TOOL)!=isinstance(raw,dict):raise ValueError('Wrong gear transport contract')
                        verified=_apply(core,store,row,key,raw,mcp,mark,owner,stamps[1],clock)
                    except ValueError:
                        # A truncated/ambiguous original FIT is not repeatedly
                        # re-downloaded. It is not a successful trace either.
                        _defer(core,store,row,key,mcp,mark,owner,stamps[1],clock,bounded=key=='fit')
                        return Outcome('deferred')
                    if not verified:return Outcome('deferred')
            return Outcome('received')
        finally:
            if history is not None:history.busy.release()
    # The same server-owned package drains one logical recent-activity stage.
    return RefreshJob('recent_activity',600,run,retry=600,manual_interval=SPACING)


def read_record(core,aid,scope):
    if not activity_id(aid) or not isinstance(scope,(tuple,list)) or len(scope)!=2 or _ref(core.ARCHIVE_PATH)!=scope[0]:return {}
    with core.archive_connection() as db:row=_current(db,str(aid))
    return bound_record(LocalRuns(core.ARCHIVE_PATH).read(row),scope) if row else {}


def read_exact(core,path,params,scope):
    details=re.fullmatch(r'activity-service/activity/([1-9][0-9]{0,19})/details',path)
    if details and params==FIT_CHART_PARAMS:
        entry=read_record(core,details[1],scope)
        plot=fit_chart(entry.get('fitTrace'),details[1],params)
        stamp=(entry.get('attempts') or {}).get('fit',{}).get('fetchedAt')
        if plot is not None and stamp:
            # Original FIT has actual measured selected records, not all edited
            # Garmin chart/workout/map fields. Keep partial source contract.
            return {'ok':True,'partial':True,'freshness':'local','_noSourceRead':True,'_fetchedAt':stamp,'data':plot}
        return None
    matched=re.fullmatch(r'activity-service/activity/([1-9][0-9]{0,19})',path)
    if not matched or params:return None
    entry=read_record(core,matched[1],scope)
    summary=entry.get('summaryDTO');stamp=(entry.get('attempts') or {}).get('summary',{}).get('fetchedAt')
    if not isinstance(summary,dict) or not stamp:return None
    return {'ok':True,'_noSourceRead':True,'freshness':'stale','partial':True,'_fetchedAt':stamp,
            'data':{'activityId':matched[1],'summaryDTO':summary,'splitSummaries':entry.get('splitDTOs',[])}}


def _recorded(core,aid):
    if not activity_id(aid):return False
    with core.archive_connection() as db:row=_current(db,str(aid))
    if not row:return False
    store=LocalRuns(core.ARCHIVE_PATH);saved=store.read(row)
    return 'mcpActivity' in saved or not saved and store.path(row,'metrics').exists()


def covered_exact(core,path,params):
    details=re.fullmatch(r'activity-service/activity/([1-9][0-9]{0,19})/details',path)
    if details and params==FIT_CHART_PARAMS:
        with core.archive_connection() as db:row=_current(db,details[1])
        if not row:return False
        store=LocalRuns(core.ARCHIVE_PATH);saved=store.read(row);entry=saved.get('mcpActivity',{})
        if 'mcpActivity' in saved and not isinstance(entry,dict):return True
        attempts=entry.get('attempts',{})
        if not isinstance(attempts,dict):return True
        return bool(attempts.get('fit') or (not saved and store.path(row,'metrics').exists()))
    matched=re.fullmatch(r'activity-service/activity/([1-9][0-9]{0,19})',path)
    # A recorded slot with damaged or foreign binding remains local; never
    # retry the source just because a passive request cannot read its record.
    return bool(matched and not params and _recorded(core,matched[1]))


def read_typed(core,aid,scope):
    if not isinstance(scope,(tuple,list)) or len(scope)!=2 or scope[0]!=_ref(core.ARCHIVE_PATH):
        return {'ok':False,'partial':True,'_noSourceRead':True} if _recorded(core,aid) else None
    entry=read_record(core,aid,scope)
    # Explicitly retained exact execution, not a new successful provider read.
    if entry.get('actualBlocks') and isinstance(entry.get('typedDTO'),dict):
        return {'ok':True,'_noSourceRead':True,'data':entry['typedDTO']}
    attempt=(entry.get('attempts') or {}).get('typed',{})
    if attempt.get('state')=='confirmed-absent':return {'ok':False,'status':404,'_noSourceRead':True}
    # An already supplemented legacy geometry contains no source timestamps.
    # Do not invent a typed DTO from it or hide the previously available
    # explicit watch review merely because an unrelated MCP summary arrived.
    # The archive GET still displays the old local blocks without any source.
    if entry and not attempt:
        with core.archive_connection() as db:row=_current(db,str(aid))
        saved=LocalRuns(core.ARCHIVE_PATH).read(row) if row else {}
        if bound_record(saved,scope)==entry and saved.get('actualBlocks'):return None
    if attempt or entry or _recorded(core,aid):return {'ok':False,'partial':True,'_noSourceRead':True}
    return None
