"""One recent-activity job in the existing bound local MCP refresh queue.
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
from . import local_mcp_refresh as _refresh
from . import gps_private as gps, mcp_gps_companion_contract as gps_contract
from .period_archive_retention import _plain, _ref
from .run_archive import LocalRuns, LOCK, identity
from .run_history_native_guard import restored_hold, UNBOUNDED_HOLD
from .run_purpose import _save
from .run_queue import read_state
from .run_review import execution
from .mcp_activity_details import (FIT_MAX_SECONDS, FIT_CHART_PARAMS, fit_args, fit_trace, fit_chart, sets_for,
    RICH_FIT_TOOL, rich_fit_applicable, collect_fit_pages, fit_trace_rich, rich_fit, utc)
from .mcp_activity_gear_companion_contract import TOOL as RICH_GEAR_TOOL, validate_envelope

NAME='mcp-activity-cadence.json'
LIMIT=256
SPACING=337.5
CATALOGUE_LIMIT=20
CATALOGUE_DAYS=2
CATALOGUE_WHEN_PENDING=1800
RUN_TOOLS={gps_contract.CATALOGUE,gps_contract.TRACK,RICH_FIT_TOOL,'get_activity','get_activity_splits'}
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
        self._grant=None
    def _read(self,now,*,follow=False,background=False):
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
        # Only the current invocation can continue its exact last reservation.
        # Another owner, restart, clock rollback or a newly raised hold must
        # never inherit a short interval. Persist the full gap on every call.
        discount=0
        if follow:
            if self._grant!=(state['day'],state['used'],state['notBefore'],state['elapsedUntil']):
                return None,SPACING
            discount=SPACING-_refresh.SINGLE_READ_GAP
        if state['day']!=today:state.update(day=today,used=0)
        wait=max(wait,state['notBefore']-discount-now,min(SPACING,state['elapsedUntil']-discount-self.monotonic()))
        next_midnight=datetime.combine(date.fromisoformat(today)+timedelta(days=1),datetime.min.time(),timezone.utc).timestamp()
        # Optional gear, review and older details may use only the surplus
        # beyond the remaining ten-minute discovery slots of this UTC day.
        future=int((next_midnight-now)//_refresh.CHECK_INTERVAL) if background else 0
        if state['used']+retired_used+future>=LIMIT:
            wait=max(wait,next_midnight-now)
        return state,max(0,wait)
    def inspect(self):
        self.path.parent.mkdir(exist_ok=True)
        with _state_lock(self.path):return self._read(self.clock())
    def reserve(self,*,follow=False,background=False):
        self.path.parent.mkdir(exist_ok=True)
        with _state_lock(self.path):
            now=self.clock(); state,wait=self._read(now,follow=follow,background=background)
            if wait:return False,wait
            state.update(used=state['used']+1,notBefore=now+SPACING,elapsedUntil=self.monotonic()+SPACING)
            _save(self.path,state)
            self._grant=(state['day'],state['used'],state['notBefore'],state['elapsedUntil'])
            return True,0
    def catalogue_done(self):
        with _state_lock(self.path):
            state,_=self._read(self.clock())
            if state is not None:
                state['lastCatalogue']=self.clock();_save(self.path,state)


def catalogue(raw,core,today,start=0,limit=CATALOGUE_LIMIT):
    if (not isinstance(raw,dict) or raw.get('start')!=start or raw.get('limit')!=limit or
            not isinstance(raw.get('activities'),list) or type(raw.get('count')) is not int or
            raw['count']!=len(raw['activities']) or raw['count']>limit):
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


def _gps_rows(raw):
    if raw.get('contract')!=gps_contract.CONTRACT:
        raise ValueError('GPS catalogue contract')
    rows={}
    for item in raw['activities']:
        if not isinstance(item,dict):raise ValueError('GPS catalogue item')
        aid=activity_id(item.get('id'))
        stamp=timestamp(item.get('start_time'))
        hint=item.get('gps')
        if not aid or stamp is None or aid in rows or hint not in (*gps.TrackQueue.HINTS,'absent'):
            raise ValueError('GPS catalogue identity or flag')
        rows[aid]=(stamp.date().isoformat(),hint)
    return rows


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


def _continuous_run(row,entry,dto=None):
    """A complete continuous run has no interval sequence. Run/walk overlays overlap it."""
    attempts=entry.get('attempts') or {}
    summary=entry.get('summaryDTO')
    if not isinstance(attempts,dict) or not isinstance(attempts.get('summary'),dict):return False
    if dto is None:
        last=attempts.get('typed')
        if not isinstance(last,dict) or last.get('state') not in ('partial','verified') or 'checkedAt' in last:return False
        dto=entry.get('typedDTO')
    if (not row.get('isRun') or attempts['summary'].get('state')!='verified'
            or not isinstance(summary,dict) or not isinstance(dto,dict)
            or not activity_id(row.get('id')) or dto.get('activityId')!=str(row['id'])):return False
    parts=dto.get('splits')
    if not isinstance(parts,list) or not 1<=len(parts)<=1000:return False
    active=None
    for part in parts:
        if not isinstance(part,dict):return False
        if part.get('type') in ('RWD_RUN','RWD_WALK','RWD_STAND'):continue
        if active is not None or part.get('type')!='INTERVAL_ACTIVE':return False
        active=part
    if active is None:return False
    start,end=utc(active.get('startTimeGMT')),utc(active.get('endTimeGMT'))
    origin=utc(summary.get('startTimeGMT'));elapsed=number(summary.get('elapsedDuration'),1,604800)
    metres=number(active.get('distance'),.01);timer=number(active.get('duration'),.01,604800)
    if None in (start,end,origin,elapsed,metres,timer):return False
    if end<=start or timer>end-start+3 or abs(start-origin)>1 or abs(end-origin-elapsed)>2:return False
    return all(number(n,.01) is not None and abs(n-value)<=max(2,.001*n)
               for n,value in ((row.get('distanceMeters'),metres),(summary.get('distance'),metres),
                               (row.get('durationSeconds'),timer),(summary.get('duration'),timer)))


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


def _missing(row,saved,scope,now,advertised=None):
    entry=bound_record(saved,scope);legacy=saved.get('multisport') or {}
    verdicts=entry.get('attempts') or {}
    keys=['summary']
    # The pinned MCP omits missing metadata and may omit ordinary lap intensity
    # or workout-step hints. A new bound verified running summary is sufficient
    # for one bounded exact split read. The narrow transport sentinel separates
    # confirmed empty from refusals. Only measured laps admit typed splits;
    # no fan-out, old bulk download, or guessed interval sequence.
    verified_summary=verdicts.get('summary',{}).get('state')=='verified' and isinstance(entry.get('summaryDTO'),dict)
    new_run=bool(row['isRun'] and verified_summary)
    rich=RICH_FIT_TOOL in (advertised or ())
    # Explicit Garmin metadata with both negative indicators disallows a
    # pointless ordinary split request; an unknown/absent field is not false.
    no_splits=entry.get('hasSplits') is False and type(entry.get('lapCount')) is int and entry['lapCount']==0
    if (new_run and not no_splits) or entry.get('hasSplits') is True or (number(entry.get('lapCount'),1,1000) is not None):
        keys.append('splits')
    if new_run and entry.get('splits'):keys.append('typed')
    # A legacy kilometre summary is not a full source time series. Original
    # FIT may safely supplement it without replacing the existing geometry.
    # Older companions retain the prior short-running-only policy.
    if (verified_summary and not entry.get('fitTrace') and not legacy.get('track') and
            ((rich and rich_fit_applicable(row)) or
             (not rich and new_run and number(row.get('durationSeconds'),1,FIT_MAX_SECONDS) is not None and not saved.get('km')))):
        keys.append('fit')
    if (row.get('type')=='strength_training' and verdicts.get('summary',{}).get('state')=='verified' and
            isinstance(entry.get('summaryDTO'),dict) and not legacy.get('sets')):keys.append('sets')
    # Gear endpoint is explicitly requested at this ID by the verified SDK
    # contract. The list itself may omit an activityId: never fabricate one.
    if row['isRun'] or (row['distanceMeters'] or 0)>0:keys.append('gear')
    for key in keys:
        status=verdicts.get(key,{}); due=status.get('retryAt',0)
        if number(due,0,2**53) is None:continue
        if status.get('state') in ('verified','bounded') or number(due,0,2**53) is not None and due>now:continue
        if key=='typed' and _continuous_run(row,entry):continue
        if key=='fit' and status.get('state')=='confirmed-absent' and status.get('contract')==rich_fit.CONTRACT:continue
        # Already complete native measurements are retained, not re-downloaded.
        known=legacy.get(key)
        if (key=='summary' and isinstance(known,dict) and 'durationSeconds' in known and (row['distanceMeters'] is None or 'distanceMeters' in known)
            and (not row['isRun'] or row.get('watchRpe') is not None) and (legacy.get('splits') or not row['isRun'])) or (
            key in ('splits','gear') and isinstance(known,list) and known) or (key=='typed' and saved.get('actualBlocks')):continue
        yield key


def activity_completeness(row,saved,scope,advertised=None):
    """Derived local availability; no duplicated archive or provider read.
    'legacy' means an older valid local projection, not a fully confirmed
    original FIT. No-count catalogue/summary never implies complete detail.
    """
    if not isinstance(saved,dict):saved={}
    row=dict(row)
    if 'isRun' not in row:
        row['isRun']=row.get('type') in ('running','trail_running','treadmill_running','track_running')
    entry=bound_record(saved,scope)
    legacy=saved.get('multisport') if isinstance(saved.get('multisport'),dict) else {}
    attempts=entry.get('attempts') if isinstance(entry.get('attempts'),dict) else {}
    summary=entry.get('summaryDTO') if isinstance(entry.get('summaryDTO'),dict) else {}
    summary_ok=bool(summary and timestamp(summary.get('startTimeGMT')) is not None and number(summary.get('duration'),0,604800) is not None)
    timed_activity=bool(rich_fit_applicable(row) or row.get('isRun'))
    fit_valid=bool(fit_chart(entry.get('fitTrace'),row.get('id'),FIT_CHART_PARAMS,validate_only=True))
    no_splits=entry.get('hasSplits') is False and type(entry.get('lapCount')) is int and entry['lapCount']==0
    split_expected=(not no_splits and bool(row.get('isRun') or entry.get('hasSplits') is True or number(entry.get('lapCount'),1,1000) is not None))
    # For non-running activities where the source omits lap metadata, the
    # absence itself is not evidence that no laps exist.
    split_unknown=not no_splits and not split_expected and entry.get('hasSplits') is None
    typed_expected=bool(row.get('isRun') and not no_splits)
    gear_expected=bool(row.get('isRun') or (row.get('distanceMeters') or 0)>0)
    sets_expected=row.get('type')=='strength_training'
    def stage(key,valid,applicable=True,previous=False):
        item=attempts.get(key,{})
        if not isinstance(item,dict):item={}
        state=item.get('state')
        if key=='gear' and state=='verified' and entry.get('gearRich')==[]:return 'confirmed_empty'
        if valid:return 'verified' if state=='verified' else 'partial'
        if previous:return 'legacy'
        if not applicable:return 'not_applicable'
        if state=='confirmed-absent':return 'confirmed_empty'
        if state=='verified':return 'partial'  # projection missing/corrupt
        if state=='bounded':return 'bounded'
        if state in ('deferred','partial'):return state
        if advertised is not None and tool_for(key,advertised) not in advertised:return 'unsupported'
        return 'missing'
    stages={
        'summary':stage('summary',summary_ok,True,bool(legacy.get('summary'))),
        'splits':stage('splits',bool(entry.get('splitDTOs')),split_expected or split_unknown,bool(legacy.get('splits'))),
        'typed':'verified' if _continuous_run(row,entry) else stage('typed',bool(entry.get('actualBlocks')),typed_expected,bool(saved.get('actualBlocks'))),
        'fit':stage('fit',fit_valid,timed_activity,bool(legacy.get('track'))),
        'gear':stage('gear',bool(entry.get('gearRich') or entry.get('gear')),gear_expected,bool(legacy.get('gear'))),
        'sets':stage('sets',bool(entry.get('sets')),sets_expected,bool(legacy.get('sets'))),
    }
    fit=entry.get('fitTrace') if fit_valid else {}
    fields=set(fit.get('fields',[]))
    def metric(trace_fields,summary_fields):
        if fields.intersection(trace_fields):return 'verified_series'
        if any(summary.get(name) is not None for name in summary_fields):return 'summary_only'
        return 'missing'
    sessions=fit.get('sessions') if isinstance(fit.get('sessions'),list) else []
    multi=row.get('type') in ('multi_sport','multisport','triathlon','duathlon','brick','multi_sport_activity')
    metrics={
        'time':'verified_series' if fit_valid else 'summary_only' if summary_ok else 'missing',
        'duration':'summary_only' if summary.get('duration') is not None else 'missing',
        'distance':metric(('distance',),('distance',)),
        'heart_rate':metric(('heartRate',),('averageHR','maxHR')),
        'speed':metric(('speed','enhancedSpeed'),('averageSpeed','maxSpeed')),
        'pace':metric(('speed','enhancedSpeed'),('averageSpeed','maxSpeed')),
        'altitude':metric(('altitude','enhancedAltitude'),('elevationGain','elevationLoss')),
        'power':metric(('power',),('averagePower','maxPower')),
        'cadence':metric(('cadence','fractionalCadence'),('averageRunCadence',)),
        'disciplines':'verified' if multi and sessions else 'missing' if multi else 'not_applicable',
        'transitions':'verified' if multi and any(x.get('sport')=='transition' for x in sessions) else 'missing' if multi else 'not_applicable',
    }
    terminal={'verified','confirmed_empty','not_applicable'}
    return dict(stages=stages,metrics=metrics,complete=all(v in terminal for v in stages.values()),
                measuredRecords=len(fit.get('samples',[])) if fit_valid else None)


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


def _apply(core,store,row,key,raw,mcp,marker,scope,at,clock,completed_at=None):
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
        verified=bool(fields['actualBlocks'])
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
        if isinstance(raw,dict) and raw.get('contract')==rich_fit.CONTRACT:
            fields['fitTrace']=fit_trace_rich(row,fit_summary,raw)
        else:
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
                                  fields['fitTrace'].get('version')==1 and previous.get('km') or
                                  (previous.get('multisport') or {}).get('track')):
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
                if key=='fit' and (old.get('summaryDTO')!=fit_summary or
                                  fields['fitTrace'].get('version')==1 and saved.get('km') or
                                  (saved.get('multisport') or {}).get('track')):
                    raise ValueError('Activity summary/trace changed')
                entry=dict(old or {'schema':1,'scope':list(scope)}); attempts=dict(entry.get('attempts') or {})
                if key=='typed' and not verified:
                    verified=_continuous_run(row,entry,fields['typedDTO'])
                attempts[key]={'state':'verified' if verified else 'partial','fetchedAt':at,'retryAt':0 if verified else clock()+DETAIL_RETRY}
                if key=='fit' and fields['fitTrace'].get('version')==2:
                    attempts[key]['contract']=rich_fit.CONTRACT
                    if completed_at is not None:attempts[key]['completedAt']=completed_at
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


def _defer(core,store,row,key,mcp,marker,scope,at,clock,confirmed_empty=False,bounded=False,contract=None,reason=None):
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
                if contract==rich_fit.CONTRACT:
                    attempts[key]['contract']=contract
                    if reason is not None and re.fullmatch(r'[a-z_]{1,60}',reason):attempts[key]['reason']=reason
                entry['attempts']=attempts
                if mcp.marker_current(marker):store.update(row,mcpActivity=entry)

def tool_for(key,advertised):
    # Select only before admission. Never fall back after a dispatch/rejection.
    if key=='gps':return gps_contract.TRACK
    if key=='catalogue' and {gps_contract.CATALOGUE,gps_contract.TRACK}.issubset(advertised or ()):
        return gps_contract.CATALOGUE
    if key=='gear' and RICH_GEAR_TOOL in (advertised or ()):return RICH_GEAR_TOOL
    if key=='fit' and RICH_FIT_TOOL in (advertised or ()):return RICH_FIT_TOOL
    return TOOLS[key]


def _observed(state,*,changed=None,coverage='unknown',source_day=None,fetched_at=None,records=None,event=None):
    # The MCP-13 scheduler supplies Observation; keep standalone tests on
    # the existing scheduler API until integration. No inference of physical
    # HTTP count from a logical MCP result.
    factory=getattr(_refresh,'Observation',None)
    if factory is None:return Outcome(state)
    return Outcome(state,evidence=factory(changed=changed,coverage=coverage,source_day=source_day,
                                          fetched_at=fetched_at,records=records,event=event))


def _preferred_ids(interest):
    if interest is None:return ()
    try:values=interest()
    except Exception:return ()
    if isinstance(values,(str,int)):values=(values,)
    if not isinstance(values,(tuple,list)):return ()
    return tuple(dict.fromkeys(str(x) for x in values[:20] if activity_id(x)))


def _recent_work(core,store,owner,now_day,now,tools,interest,tracks,head=None):
    """Prioritize one recent run over equipment and the other GPS backlog."""
    hints=_preferred_ids(interest)
    available=[]
    first_day,last_day=str(now_day-timedelta(days=CATALOGUE_DAYS-1)),str(now_day)
    with core.archive_connection() as db:
        ids=db.execute('SELECT activity_id FROM activities WHERE activity_date BETWEEN ? AND ? ORDER BY activity_date DESC,activity_id DESC LIMIT 20',
            (first_day,last_day)).fetchall()
        # Prefer actual catalogue order over lexical (variable length) IDs.
        ordered=dict.fromkeys([*(head or ()),*(aid for (aid,) in ids)])
        for aid in ordered:
            if not activity_id(aid):continue
            row=_current(db,aid)
            if not row or not first_day<=row['date']<=last_day:continue
            wanted=[k for k in _missing(row,store.read(row),owner,now,tools) if tool_for(k,tools) in tools]
            if head is not None and row['isRun']:
                pending=tracks.pending.get(row['id'])
                if (any(k in wanted for k in ('summary','splits','fit')) or
                        pending and pending[0]==row['date'] and pending[2]<=now):
                    return 'run',row
            if wanted:available.append((wanted[0],row))
    # A passive hint can prioritize existing due details, never postpone a
    # missing base summary, or advance retry deadlines.
    if not available:return 'catalogue',None
    return min(available,key=lambda pair:(pair[0]!='summary',
        hints.index(pair[1]['id']) if pair[1]['id'] in hints else len(hints)))


def _activity_result(head,steps):
    """Keep insert evidence and publish usable partial results after a deferral."""
    if not steps:return head
    last=steps[-1]
    if last.state in ('failed','blocked'):return last
    deferred=any(s.state=='deferred' for s in steps)
    inserted=head.evidence.records
    changed=bool(inserted) or any(s.state=='received' and s.evidence.changed is not False for s in steps)
    latest=next((s.evidence for s in reversed(steps) if s.evidence and s.state in ('received','empty')),head.evidence)
    return _observed('deferred' if deferred else 'received',changed=True if changed else None,
                     coverage='partial',source_day=latest.source_day,fetched_at=latest.fetched_at,
                     records=inserted,event=head.evidence.event)


def activity_job(core,mcp,scope,history=None,clock=time.time,monotonic=time.monotonic,interest=None,sleep=time.sleep):
    store=LocalRuns(core.ARCHIVE_PATH)
    def run():
        owner=scope()
        if owner is None or mcp.current_producer()!=owner:return Outcome('deferred')
        if history is not None and not history.busy.acquire(False):return Outcome('deferred')
        def fetch(key,row=None,*,start=0,limit=CATALOGUE_LIMIT,reviewing=False,follow=False,background=False):
            tool=tool_for(key,mcp.tools)
            if tool not in (mcp.tools or ()):return Outcome('deferred')
            if follow:
                previous=mcp.marker()
                sleep(gap)
                if (not mcp.marker_current(previous) or scope()!=owner or mcp.current_producer()!=owner
                        or core._cooldown('garmin:activity-service') or core._cooldown('garmin-auth')
                        or getattr(mcp,'guard',None) is not None and mcp.guard.blocked() is not None):
                    return Outcome('blocked')
                if row is not None and key!='gps':
                    with core.archive_connection() as db:current=_current(db,row['id'])
                    if not current or identity(current)!=identity(row):return Outcome('deferred')
            now=clock()
            allowed,delay=cadence.reserve(follow=follow,background=background)
            if not allowed:return Outcome('deferred',delay)
            with mcp.refresh_permission():
                args={'start':start,'limit':limit} if row is None else fit_args(row['id']) if key=='fit' and tool!=RICH_FIT_TOOL else {'activity_id':row['id']}
                local_invalid=False;opening_stamps=None;opening_marker=None
                if key=='gps':
                    tracks.reserve(row['id'],now+DETAIL_RETRY,mcp.current_producer)
                if tool in (RICH_FIT_TOOL,gps_contract.TRACK):
                    # The single cadence reservation authorizes only the
                    # open/dl operation. Every subsequent call requires the
                    # same already-open cursor; that pinned companion cannot
                    # access Garmin on continuation. The central MCP provider
                    # guard still reserves/counts every logical invocation.
                    def read_page(arguments):
                        nonlocal opening_stamps,opening_marker
                        result=mcp.read_bound(tool,arguments,owner)
                        if 'token' not in arguments and result is not None:
                            opening_stamps=mcp.stamps();opening_marker=mcp.marker()
                        return result
                    try:
                        raw=(gps.collect(read_page,row['id']) if key=='gps'
                             else collect_fit_pages(read_page,row['id'],clock=monotonic))
                    except ValueError:
                        raw={};local_invalid=True
                else:
                    raw=mcp.read_bound(tool,args,owner)
                if raw is None:return Outcome('deferred')
                mark,stamps=mcp.marker(),mcp.stamps()
                if follow and mark!=previous:return Outcome('blocked')
                if not mcp.marker_current(mark) or not isinstance(stamps,tuple) or len(stamps)!=2:return Outcome('blocked')
                from .health import instant
                requested,fetched=(instant(x) for x in stamps)
                if requested is None or fetched is None or fetched<requested:return Outcome('blocked')
                source_at=stamps[1]
                if tool in (RICH_FIT_TOOL,gps_contract.TRACK):
                    # Distinguish the actual Garmin download's stamp from
                    # the last in-process continuation/publication stamp.
                    if (not isinstance(opening_stamps,tuple) or len(opening_stamps)!=2 or
                            opening_marker!=mark or not mcp.marker_current(opening_marker)):
                        return Outcome('blocked')
                    first_request,first_fetch=(instant(x) for x in opening_stamps)
                    if first_request is None or first_fetch is None or not first_request<=first_fetch<=fetched:
                        return Outcome('blocked')
                    source_at=opening_stamps[1]
                if key=='gps':
                    record=None
                    if not local_invalid:
                        with mcp.producer_lease(owner):
                            if not mcp.marker_current(mark):return Outcome('blocked')
                            record=tracks.finish(row['id'],raw,mcp.current_producer)
                    if record is None:
                        return _observed('deferred',coverage='partial',source_day=row['date'],fetched_at=source_at)
                    absent=record['state']=='no_gps'
                    return _observed('empty' if absent else 'received',changed=not absent,
                                     coverage='confirmed_empty' if absent else 'partial',source_day=row['date'],
                                     fetched_at=source_at,records=0 if absent else 1)
                if row is None:
                    data=catalogue(raw,core,now_day,start,limit)
                    if tracks is not None:
                        rows=_gps_rows(raw)
                        with mcp.producer_lease(owner):
                            if not mcp.marker_current(mark):return Outcome('blocked')
                            tracks.discover(rows,CATALOGUE_LIMIT,mcp.current_producer,now,reviewing,head=fast and not start)
                    if fast and not start:head.extend(x['id'] for x in data)
                    inserted=_save_catalogue(core,data,stamps[1],mcp,mark,owner)
                    if not reviewing:cadence.catalogue_done()
                    # Count only a genuine catalogue INSERT as a new-activity
                    # event. A repeated catalogue may contain corrections
                    # which this insert-only projection does not prove equal.
                    return _observed('received',changed=True if inserted else None,coverage='partial',
                                     source_day=now_day.isoformat() if data and all(str(x['date'])[:10]==now_day.isoformat() for x in data) else None,
                                     fetched_at=stamps[1],records=inserted,event='activity' if inserted else None)
                else:
                    if tool==RICH_FIT_TOOL:
                        state=raw.get('state') if isinstance(raw,dict) else None
                        if local_invalid or state in ('bounded','invalid','empty'):
                            confirmed=state=='empty' and not local_invalid
                            bounded=not confirmed
                            reason='invalid_page_contract' if local_invalid else raw.get('reason') if bounded else None
                            _defer(core,store,row,key,mcp,mark,owner,stamps[1],clock,confirmed_empty=confirmed,bounded=bounded,
                                   contract=rich_fit.CONTRACT,reason=reason)
                            return _observed('empty' if confirmed else 'deferred',coverage='confirmed_empty' if confirmed else 'partial',
                                             source_day=row['date'],fetched_at=stamps[1],records=0 if confirmed else None)
                    empty=(isinstance(raw,dict) and raw=={'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedActivityId':row['id']})
                    if key=='splits' and isinstance(raw,dict) and activity_id(raw.get('activity_id'))==row['id'] and raw.get('lap_count')==0 and raw.get('laps')==[]:empty=True
                    if key=='typed' and isinstance(raw,dict) and activity_id(raw.get('activityId'))==row['id'] and raw.get('splits')==[]:empty=True
                    if key=='sets' and isinstance(raw,dict) and activity_id(raw.get('activityId'))==row['id'] and raw.get('exerciseSets')==[]:empty=True
                    if empty:
                        _defer(core,store,row,key,mcp,mark,owner,stamps[1],clock,confirmed_empty=True,bounded=key=='fit')
                        return _observed('empty',coverage='confirmed_empty',source_day=row['date'],fetched_at=stamps[1],records=0)
                    try:
                        if key=='gear' and (tool==RICH_GEAR_TOOL)!=isinstance(raw,dict):raise ValueError('Wrong gear transport contract')
                        verified=_apply(core,store,row,key,raw,mcp,mark,owner,source_at,clock,completed_at=stamps[1] if tool==RICH_FIT_TOOL else None)
                    except ValueError:
                        # A truncated/ambiguous original FIT is not repeatedly
                        # re-downloaded. It is not a successful trace either.
                        _defer(core,store,row,key,mcp,mark,owner,stamps[1],clock,bounded=key=='fit',
                               contract=rich_fit.CONTRACT if tool==RICH_FIT_TOOL else None,
                               reason='fit_activity_identity_or_quality' if tool==RICH_FIT_TOOL else None)
                        return _observed('deferred',coverage='partial',source_day=row['date'],fetched_at=stamps[1])
                    if not verified:return _observed('deferred',coverage='partial',source_day=row['date'],fetched_at=stamps[1])
                    if tool==RICH_GEAR_TOOL and validate_envelope(raw,row['id'])==[]:
                        return _observed('empty',coverage='confirmed_empty',source_day=row['date'],fetched_at=stamps[1],records=0)
                    return _observed('received',changed=None,coverage='partial',source_day=row['date'],fetched_at=source_at)
            return Outcome('received')
        try:
            if core._cooldown('garmin:activity-service') or core._cooldown('garmin-auth'):return Outcome('blocked')
            if scope()!=owner:return Outcome('blocked')
            cadence=ActivityCadence(store,clock,monotonic)
            now=clock();state,wait=cadence.inspect()
            if wait:return Outcome('deferred',wait)
            now_day=core.iso_today()
            tools=mcp.tools or ()
            tracks=gps.TrackQueue(core.ARCHIVE_PATH,owner) if tool_for('catalogue',tools)==gps_contract.CATALOGUE else None
            fast=RUN_TOOLS.issubset(tools)
            head=[] if fast else None
            gap=_refresh.SINGLE_READ_GAP
            if fast:
                # The current installed companion can serve the entire run.
                # Always discover new uploads before selecting older details.
                first=fetch('catalogue')
                if first.state!='received':return first
                now=clock()
            key,row=_recent_work(core,store,owner,now_day,now,tools,interest,tracks,head)
            if key=='run':
                steps=[]
                # Never switch IDs inside this bounded sequence. Re-read the
                # saved summary and laps before allowing dependent stages.
                for part in ('summary','splits','fit','gps','typed'):
                    if part=='gps':
                        track=tracks.next_due(clock(),mcp.current_producer,only=row['id'])
                        if not track or track['date']!=row['date']:continue
                        result=fetch(part,track,follow=True)
                    else:
                        if tool_for(part,tools) not in tools or part not in _missing(row,store.read(row),owner,clock(),tools):continue
                        result=fetch(part,row,follow=True)
                    # A verified FIT/GPS cursor has only local continuation
                    # pages. Retain the full gap after an uncertain projection.
                    gap=_refresh.DISPATCH_GAP if result.state=='deferred' else _refresh.SINGLE_READ_GAP
                    steps.append(result)
                    if result.state in ('blocked','failed') or result.state=='deferred' and result.evidence is None:break
                return _activity_result(first,steps)

            # Older companions keep their original one-stage policy. The
            # installed companion may use one spare admission after its head
            # page, preserving GPS continuation, reviews and non-run work.
            start=0
            limit=CATALOGUE_LIMIT
            reviewing=False
            if tracks is not None:
                start=tracks.offset
                if key!='summary' and not start:
                    track=tracks.next_due(now,mcp.current_producer)
                    if track:key,row='gps',track
                if (key=='catalogue' and not start and tracks.review and now>=tracks.review_at
                        and (fast or now-state['lastCatalogue']<CATALOGUE_WHEN_PENDING)):
                    reviewing=True
                    start,limit=tracks.review,tracks.REVIEW_LIMIT
            if start or not fast and now-state['lastCatalogue']>=CATALOGUE_WHEN_PENDING:
                key,row='catalogue',None
            if not fast:return fetch(key,row,start=start,limit=limit,reviewing=reviewing)
            if key=='catalogue' and not start:
                return Outcome(first.state,first.retry_after,first.evidence,single_read=True)
            result=fetch(key,row,start=start,limit=limit,reviewing=reviewing,follow=True,background=True)
            if result.state=='deferred' and result.retry_after:return first
            if key=='catalogue' and result.state=='received':
                return first if first.evidence.event else result
            return _activity_result(first,[result])
        finally:
            if history is not None:history.busy.release()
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
    if attempt.get('state') in ('partial','verified'):
        with core.archive_connection() as db:row=_current(db,str(aid))
        if row and _continuous_run(row,entry):return {'ok':True,'_noSourceRead':True,'data':entry['typedDTO']}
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
