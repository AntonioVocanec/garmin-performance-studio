"""Background activity discovery and validated local measurements."""
from collections import Counter, defaultdict
from datetime import datetime, date, timezone, timedelta
from time import time, monotonic
from hashlib import sha256
from threading import RLock
from statistics import mean
import json,re,logging
from copy import deepcopy
from .full_run_archive import token, verified_summary, OUTDOOR
from .training import is_sauna_activity
from .run_archive import LOCK
from .run_queue import read_state, save_state

from studio_analytics.run_archive import identity
from studio_analytics.run_history_native_guard import NativeHold, _rate_wait, elapsed_remaining, restored_hold, UNBOUNDED_HOLD
from studio_analytics.activity_quality import clock_value, columns, converter
from studio_analytics.activity_review import decode

from studio_analytics.health import finite

BIKE={'cycling','road_biking','indoor_cycling','virtual_ride','mountain_biking','gravel_cycling','e_bike_mountain','e_bike_fitness'}
WALK={'walking','hiking'}
STRENGTH={'strength_training','fitness_equipment'}
WELL={'sauna','meditation','breathwork','yoga','pilates'}
FIELDS={
'trainingLoad':('activityTrainingLoad',0,5000),'trainingEffect':('trainingEffect',0,5),
'anaerobicEffect':('anaerobicTrainingEffect',0,5),'strokes':('totalNumberOfStrokes',0,100000),
'swolf':('averageSwolf',0,10000),'poolLengths':('numberOfActiveLengths',0,50000),
'avgHeartRate': ('averageHR',25,240), 'maxHeartRate':('maxHR',25,240),
'power':('averagePower',0,2000), 'maxPower':('maxPower',0,2500),
'elevationGain':('elevationGain',0,10000),'elevationLoss':('elevationLoss',0,10000),
'avgSpeedMps':('averageSpeed',0,35), 'maxSpeedMps':('maxSpeed',0,45),
'cadenceRpm':('averageBikingCadenceInRevPerMinute',0,280),
'maxCadenceRpm':('maxBikingCadenceInRevPerMinute',0,300),
'calories':('calories',0,20000), 'durationSeconds':('duration',1,604800),
'elapsedSeconds':('elapsedDuration',1,604800), 'distanceMeters':('distance',0,1200000),
}

def sport(r):
    if r.get('isSauna'):return 'sauna'
    if r.get('isRun') and r.get('type') in (*OUTDOOR,'treadmill_running'):return 'run'
    t=r['type']
    return 'bike' if t in BIKE else 'walk' if t in WALK else 'strength' if t in STRENGTH else t if t in WELL else 'other'

def number(v,lo,hi):
    if isinstance(v,bool):return None
    n=finite(v)
    return n if n is not None and lo<=n<=hi else None

def exact_summary(row,raw):
    if not isinstance(raw,dict) or str(raw.get('activityId'))!=str(row['id']):return None
    kind=raw.get('activityTypeDTO') or raw.get('activityType') or raw.get('activityTypeKey')
    if isinstance(kind,dict):kind=kind.get('typeKey')
    if kind!=row['type']:return None
    data=raw.get('summaryDTO')
    if not isinstance(data,dict):return None
    try:
        local=data.get('startTimeLocal')
        if not isinstance(local,str) or datetime.fromisoformat(local).date()!=date.fromisoformat(row['date']):return None
    except (ValueError,TypeError):return None
    dt=number(data.get('duration'),1,604800)
    elapsed=number(data.get('elapsedDuration'),1,604800)
    original=number(row.get('durationSeconds'),1,604800)
    m=number(data.get('distance'),0,1200000)
    old=number(row.get('distanceMeters'),0,1200000)
    if (original is not None and dt is not None and abs(original-dt)>max(3,.002*original)) or (
        old is not None and m is not None and abs(old-m)>max(3,.002*old)) or (
        dt is not None and elapsed is not None and elapsed+3<dt):
        return None
    available={'trainingLoad','trainingEffect','anaerobicEffect','strokes','swolf','poolLengths','avgHeartRate','maxHeartRate','calories','durationSeconds','elapsedSeconds'}
    available|={'distanceMeters','elevationGain','elevationLoss','avgSpeedMps','maxSpeedMps'}
    available|={'power','maxPower','cadenceRpm','maxCadenceRpm'}
    rpe,feel=decode(data)
    result={k:n for k,(src,lo,hi) in FIELDS.items() if k in available and (n:=number(data.get(src),lo,hi)) is not None}
    if rpe is not None:result['watchRpe']=rpe
    if feel is not None:result['watchFeel']=feel
    return result

def explicit_rpm(raw):
    for d in raw if isinstance(raw,list) else []:
        if not isinstance(d,dict) or type(d.get('metricsIndex'))!=int:continue
        k=str(d.get('key','')).lower()
        u=d.get('unit') or {}
        u=str(u.get('key','') if isinstance(u,dict) else u).lower()
        if k in ('directbikecadence','directcyclingcadence','directcadence','cadence','bikecadence') and (
            u in ('rpm','revolutionsperminute','rev/min') or (not u and k in ('directbikecadence','directcyclingcadence'))):
            if 0<=d['metricsIndex']<128:return d['metricsIndex']
    return None

def parse_track(row,raw,summary=None):
    if not isinstance(raw,dict) or str(raw.get('activityId'))!=str(row['id']):return 'unverified',None
    if raw.get('detailsAvailable') is False:return 'confirmed-absent',None
    metrics=raw.get('activityDetailMetrics')
    if not isinstance(metrics,list) or not metrics or len(metrics)>10000:return 'unverified',None
    stamp,c=columns(raw)
    if not stamp:return 'unverified',None
    k=row['category']
    requested={'heartRate':(25,240)}
    if k not in WELL:
        requested.update(distance=(0,1200000),speed=(0,45))
        if row['type'] not in ('indoor_cycling','virtual_ride'):
            requested['altitude']=(-600,9500)
    if k in ('bike','run'):requested['power']=(0,2500)
    if k in ('walk','run'):requested['cadence']=(1,300)
    factors={n:(c[n][0],f) for n in requested if (f:=converter(n,c[n])) is not None}
    if k=='bike' and (rpm:=explicit_rpm(raw.get('metricDescriptors'))) is not None:
         factors['cadenceRpm']=(rpm,1);requested['cadenceRpm']=(0,300)
    if not factors:return 'unverified',None
    points={}; mixed=set()
    for entry in metrics:
        r=entry.get('metrics') if isinstance(entry,dict) else None
        if not isinstance(r,list) or stamp[0]>=len(r):continue
        clock=clock_value(r[stamp[0]],stamp)
        if not clock:continue
        mode,t=clock; mixed.add(mode)
        values={n:round(x*f,4) for n,(idx,f) in factors.items() if idx<len(r) and f>0
                and (x:=number(r[idx],requested[n][0]/f,requested[n][1]/f)) is not None}
        if not values:continue
        if t in points:
            points[t]=None
        else:points[t]=values
    if len(points)<2 or len(mixed)!=1:return 'unverified',None
    seq=sorted((t,v) for t,v in points.items() if v is not None)
    if len(seq)<2:return 'unverified',None
    mode=next(iter(mixed))
    zero=0 if mode=='relative' else seq[0][0]
    if mode=='absolute':
        inferred=datetime.fromtimestamp(zero,timezone.utc).date()
        if abs((inferred-date.fromisoformat(row['date'])).days)>1:return 'unverified',None
    total=(summary or {}).get('elapsedSeconds') or row.get('elapsedSeconds') or row.get('durationSeconds')
    if number(total,1,604800) is None:return 'unverified',None
    if seq[0][0]-zero<0 or seq[-1][0]-zero>total+max(5,.01*total):return 'unverified',None
    gathered=defaultdict(lambda:defaultdict(list))
    for ts,vals in seq:
        rel=ts-zero
        slot=int(rel//15)
        for key,val in vals.items():
            gathered[slot][key].append((rel,val))
    out=[];counts=Counter()
    for slot,metrics in sorted(gathered.items()):
        fields={key:{'n':len(v),'v':round(v[-1][1] if key=='distance' else mean(p[1] for p in v),3)}
                for key,v in metrics.items()}
        out.append(dict(fromSeconds=slot*15,metrics=fields))
        counts.update({key:v['n'] for key,v in fields.items()})
    return 'saved',dict(source='native-activity-details',periodSeconds=15,
         startAnchor='recorded-elapsed' if mode=='relative' else 'first-recorded-sample',
         samples=dict(counts),bins=out)

def enum(x):return x if isinstance(x,str) and re.fullmatch(r'[A-Z][A-Z0-9_]{0,80}',x) and x not in ('UNKNOWN','UNCLASSIFIED','NONE') else None

def parse_sets(row,raw):
    if not isinstance(raw,dict) or ('activityId' in raw and str(raw['activityId'])!=str(row['id'])):
        return 'unverified',None
    a=raw.get('exerciseSets')
    if not isinstance(a,list) or len(a)>600:return 'unverified',None
    if not a:return 'confirmed-absent',None
    accepted=[]; rejected=0
    for p in a:
        if not isinstance(p,dict):rejected+=1;continue
        phase=p.get('setType')
        if phase not in ('ACTIVE','REST','RECOVERY'):rejected+=1;continue
        item=dict(type=phase,setNumber=len(accepted)+rejected+1)
        if (n:=number(p.get('duration'),.1,21600)) is not None:item['durationSeconds']=round(n,3)
        reps=p.get('repetitionCount')
        if type(reps) is int and 0<reps<=1000 and phase=='ACTIVE':item['repetitions']=reps
        if phase=='ACTIVE':
            known=[]
            if isinstance(p.get('exercises'),list) and len(p['exercises'])<=20:
                for x in p['exercises']:
                    if not isinstance(x,dict):continue
                    category,name=enum(x.get('category')),enum(x.get('name') or x.get('exerciseName'))
                    if category or name:known.append({k:v for k,v in dict(category=category,name=name).items() if v})
            if not known:
                category,name=enum(p.get('category')),enum(p.get('exerciseName'))
                if category or name:known=[{k:v for k,v in dict(category=category,name=name).items() if v}]
            if known:item['exercises']=known
            unit=p.get('weightUnit')
            unit=unit.get('key') if isinstance(unit,dict) else unit
            ratio={'kg':1,'lbs':.45359237,'lb':.45359237,'g':.001}.get(str(unit).lower())
            direct=number(p.get('weightInKilograms'),0,1000)
            if direct is not None:item['weightKg']=round(direct,3)
            elif ratio and (n:=number(p.get('weight'),0,1000/ratio)) is not None:item['weightKg']=round(n*ratio,3)
        if len(item)<=2:rejected+=1;continue
        accepted.append(item)
    return ('partial' if rejected else 'saved',dict(source='native-exercise-sets',recordedSets=accepted,
                          nativeSetCount=len(a),unparsedSets=rejected)) if accepted else ('unverified',None)


LIMIT=256
VO2_LIMIT=3  # Separate daily metrics endpoint, not an activity detail request.
SPACING=86400/LIMIT  # Minimum interval between activity request starts, including across UTC midnight.
SOURCE_PAUSE=22  # Short guard between different sources after a response.
STATE='activity-sync-v2.json'
LAP_FIELDS={'distance':'distanceMeters','duration':'durationSeconds','averageHR':'avgHeartRate',
            'maxHR':'maxHeartRate','averagePower':'power','averageSwolf':'swolf',
            'totalNumberOfStrokes':'strokes','numberOfActiveLengths':'poolLengths',
            'elevationGain':'elevationGain','averageSpeed':'avgSpeedMps'}


def sources(row):
    steps=['summary','track']
    if row['category']=='strength':steps.append('sets')
    if row['category']=='run':steps.append('typed')
    if row['category'] not in WELL:steps.append('splits')
    if row['category'] in ('run','walk','bike'):steps.append('gear')
    return steps


def laps(raw):
    result=[]
    for index,lap in enumerate((raw.get('lapDTOs') or [])[:2000],1):
        if not isinstance(lap,dict):continue
        fields={key:value for src,key in LAP_FIELDS.items()
                if (value:=number(lap.get(src),0,1200000)) is not None}
        if fields:result.append(dict(lap=index,**fields))
        for pos,length in enumerate((lap.get('lengthDTOs') or lap.get('lengths') or [])[:2000],1):
            if not isinstance(length,dict):continue
            fields={key:value for src,key in LAP_FIELDS.items()
                    if (value:=number(length.get(src),0,1200000)) is not None}
            if fields:result.append(dict(lap=index,length=pos,**fields))
    return result


def legacy_sections(row,saved):
    fields=saved.get('multisport') or {}
    history=saved.get('historicalMetrics') or {}
    entry={}
    if not isinstance(fields,dict):fields={}
    summary=fields.get('summary')
    if isinstance(summary,dict):
        # exact_summary stores decoded exertion (0-10) and the original five feel levels.
        rpe,feel=summary.get('watchRpe'),summary.get('watchFeel')
        if ((type(rpe) in (int,float) and rpe in range(11))
                or (type(feel) in (int,float) and feel in (0,25,50,75,100))
                or any(number(summary.get(k),lo,hi) is not None for k,(_,lo,hi) in FIELDS.items())):
            entry['summary']='saved'
    track=fields.get('track')
    if (isinstance(track,dict) and track.get('source')=='native-activity-details'
            and isinstance(track.get('bins'),list) and any(isinstance(b,dict) and b.get('metrics') for b in track['bins'])):
        entry['track']='saved'
    elif row['category']=='run' and isinstance(history,dict) and history.get('contract')=='historical-exact-track-v1':
        if history.get('status') in ('saved','partial','confirmed-absent','unsupported'):
            entry['track']=history['status']
    if isinstance(fields.get('gear'),list) and fields['gear']:entry['gear']='saved'
    if isinstance(fields.get('splits'),list) and any(isinstance(lap,dict) and
            any(number(lap.get(k),0,1200000) is not None for k in LAP_FIELDS.values()) for lap in fields['splits']):
        entry['splits']='saved'
    sets=fields.get('sets')
    if isinstance(sets,dict) and sets.get('source')=='native-exercise-sets' and sets.get('recordedSets'):
        entry['sets']='partial' if sets.get('unparsedSets') else 'saved'
    # Unknown sections wait for an explicit check, including on an upgraded ledger.
    return {step:entry.get(step,'unchecked') for step in sources(row)}


class ActivitySync:
    def __init__(self,history,quiet,clock=None,*,hill=None):
        self.hill=hill
        self.history=history
        self.core=history.core
        self.store=history.store
        self.batch=history.full_archive
        self.quiet=quiet
        self.clock=clock or time
        # The real worker needs elapsed time as well as a persistent UTC wall deadline.
        # A supplied simulation clock drives both unless the test simulates clock correction.
        self.elapsed=clock or monotonic
        self.lock=RLock()
        self.active=False
        self.restart_pending=False
        self.storage_error=False
        self.unsaved_completion=False
        self.prior_session=None
        try:
            self.state=read_state(self.store.folder,STATE)
            if self.state or (self.store.folder/STATE).is_file():
                if (not {'enabled','used','day','until','page','items'}.issubset(self.state)
                        or type(self.state['enabled']) is not bool
                        or not isinstance(self.state['items'],dict)
                        or any(not isinstance(item,dict) for item in self.state['items'].values())):
                    raise ValueError('incomplete activity ledger')
            for name in ('nextActivity','until','page'):
                value=self.state.get(name,0)
                if type(value) not in (int,float) or not 0<=value<=2**53:
                    raise ValueError('activity deadline')
            for name,limit in (('used',LIMIT),('vo2Used',VO2_LIMIT)):
                value=self.state.get(name,0)
                if type(value) is not int or not 0<=value<=limit:
                    raise ValueError('activity counter')
            observation=self.state.get('sessionObservation',0)
            if type(observation) is not int or not 0<=observation<2**53-1:
                raise ValueError('activity session sequence')
            stamp=self.state.get('day','')
            if stamp!='' and str(date.fromisoformat(stamp))!=stamp:
                raise ValueError('activity UTC day')
        except (OSError,ValueError,TypeError,AttributeError):
            # A damaged/unreadable ledger might conceal a provider refusal.
            # Do not silently reset the shared activity transport.
            self.core._limit('garmin:activity-service',UNBOUNDED_HOLD)
            raise
        # The atomically saved reservation must survive even when writing the
        # provider's outcome fails. Unknown outcomes cannot supply a Retry-After.
        self.uncertain_outcome=self.state.get('requestPending',False) is not False
        if self.uncertain_outcome:
            self.core._limit('garmin:activity-service',UNBOUNDED_HOLD)
        self.started=self.elapsed()
        # Monotonic time is shared across processes on Windows. After an OS reboot
        # its origin can reset: wait at most one *additional* full spacing interval.
        self.next_elapsed=self.started+elapsed_remaining(self.state,'nextActivityElapsed',self.started,SPACING)
        self.rows={}
        self.scan_due=0
        self.bound=False
        self.scan()
        # The two archives share the activity transport. Restore either persisted refusal
        # before other workers start; a restart must not move traffic to the other queue.
        now=self.clock()
        wait=(restored_hold(self.state,'rateUntil',now,self.started) if 'rateUntil' in self.state else
              restored_hold(self.state,'until',now,self.started) if self.state.get('reason')=='limited' else 0)
        if self.batch:
            try:
                other=self.batch._read()
                if other.get('requestPending',False) is not False:
                    wait=UNBOUNDED_HOLD
                elif other.get('reason')=='rate_limit':
                    wait=max(wait,restored_hold(other,'notBefore',now,self.started))
            except (OSError,ValueError,TypeError,AttributeError):
                # If an optional ledger is unreadable, its source refusal is unknown.
                # Keep the application available but hold this source until repair/restart.
                logging.getLogger(__name__).warning('Activity source paused: restore the optional archive ledger and restart Studio.')
                wait=UNBOUNDED_HOLD
        if wait>0:self.core._limit('garmin:activity-service',wait)

    def save(self):
        save_state(self.store.folder,STATE,self.state)

    def flush_pending_completion(self):
        # Called before the shared cooldown gate, but never sends anything.
        # A known response can be persisted once local storage works again.
        with self.lock:
            if not self.unsaved_completion:return
            marker=self.state.pop('requestPending')
            try:self.save()
            except (OSError,ValueError):
                self.state['requestPending']=marker
                self.storage_error=True
                raise
            self.unsaved_completion=False
            self.storage_error=False

    def scan(self):
        with self.core.archive_connection() as db:
            records=db.execute("""SELECT activity_id,activity_date,sport,is_run,distance_meters,duration_seconds,name
                FROM activities WHERE activity_date<=? ORDER BY activity_date DESC,activity_id DESC""",
                (str(self.core.iso_today()),)).fetchall()
        rows={}
        for key,day,kind,running,distance,duration,name in records:
            if not re.fullmatch(r'[1-9][0-9]{0,19}',str(key)):continue
            row=dict(id=str(key),date=day,type=kind,isRun=bool(running),distanceMeters=distance,
                     durationSeconds=duration,isSauna=is_sauna_activity(name,kind,running))
            row['category']=sport(row)
            rows[token(row)]=row
        with self.lock:
            self.rows=rows
            self.scan_due=self.clock()+60
            initial='items' not in self.state
            if initial:
                self.state.update(items={},enabled=True,used=0,day='',until=0,page=0)
            adopt_ratings=not self.state.get('watchRatingsAdopted')
            changed=self._queue_runs(rows) or initial or adopt_ratings
            for key,row in rows.items():
                entry=self.state['items'].get(key,{})
                if initial or entry.get('legacy'):
                    saved=self.store.read(row)
                    if entry or saved.get('historicalMetrics') or saved.get('multisport'):
                        entry.pop('legacy',None)
                        self.state['items'][key]={**legacy_sections(row,saved),**entry}
                        changed=True
                elif adopt_ratings and entry.get('summary')=='unchecked':
                    # Repair old ledgers once, without re-reading files on every scan.
                    if legacy_sections(row,self.store.read(row)).get('summary')=='saved':
                        entry['summary']='saved'
            self.state['watchRatingsAdopted']=True
            if changed:self.save()

    def _queue_runs(self, rows):
        # Observe committed rows, including imports that beat the next catalogue page.
        # On first install only today's runs need a catch-up, not the entire history.
        if self.hill is None:return False
        today=self.core.iso_today()
        start=str(today-timedelta(days=364))
        counts=Counter(r['date'] for r in rows.values()
                       if r['category']=='run' and start<=r['date']<=str(today))
        prior=self.state.get('vo2Runs')
        checks=self.state.setdefault('vo2Checks',{})
        for d in list(checks):
            if d<start:del checks[d]
        for day,n in counts.items():
            if day not in checks and (day==str(today) if prior is None else n>prior.get(day,0)):
                checks[day]=dict(status='pending',since=self.clock(),attempts=0,initial=prior is None)
        self.state['vo2Runs']=dict(counts)
        return prior!=counts

    def _vo2_due(self,now):
        if self.hill is None or not self.state.get('owner'):return None
        if any(self.core._cooldown(k) for k in ('garmin-connect-hill','garmin-connect-training','connect-login')):
            return None
        for day,job in sorted(self.state['vo2Checks'].items(),reverse=True):
            retry_empty=(job['status']=='empty' and job.get('retryEmptyAt',float('inf'))<=now)
            if (self.state['vo2Runs'].get(day) and (job['status'] in ('pending','error','limited') or retry_empty)
                    and job['attempts']<(1 if job['initial'] else 3) and now>=job.get('after',0)):
                return day

    def _vo2_check(self,day):
        from . import period_archive_retention as retention, vo2_dated_archive as archive
        from .hill_sync import INTERVAL as hill_interval
        core=self.core
        job=self.state['vo2Checks'][day]
        def empty(checked):
            first_verified='checked' not in job
            job.pop('retryEmptyAt',None)
            job.update(status='empty',checked=checked)
            # For newly queued runs only. Prefer existing coverage; when no later regular
            # refresh has covered the run, permit one delayed check (never a retry loop).
            # Old imports outside the normal 90-day reader can wait a full day.
            if first_verified and not job['initial'] and job['attempts']<3:
                current_window=day>str(core.iso_today()-timedelta(days=89))
                job['retryEmptyAt']=self.clock()+(6*3600 if current_window else 86400)
        folder=retention.root()
        dest=archive.private_destination()
        try:
            if not retention.account_ok(folder,core.ARCHIVE_PATH,self.hill.data) or not dest.is_file():
                raise ValueError('unbound')
            account=self.hill.data['account']
            # A normal refresh may already have covered this job while we waited.
            snapshot=self.hill.data
            exists=day in archive._load(dest)
            stamp=snapshot.get('vo2Checked') or 0
            recent=job['status']!='empty' or stamp>=self.clock()-hill_interval-60
            covered=(recent and stamp>=job['since'] and stamp>job.get('checked',0)
                     and snapshot['start']<=day<=snapshot['end']
                     and snapshot.get('datedSourceVerified',{}).get('vo2'))
            if exists and (covered or job['initial'] or job['attempts']>1):
                self.state['vo2Used']-=1
                job.update(status='confirmed')
                if covered:job['checked']=snapshot['vo2Checked']
                return
            if (covered and not job['initial'] and not any(
                    r['date']==day and r.get('vo2') is not None for r in snapshot['days'])):
                self.state['vo2Used']-=1
                empty(snapshot['vo2Checked'])
                return
            with core._garmin_connect_api_lock:
                if self.hill.running or any(core._cooldown(k) for k in ('garmin-connect-hill','garmin-connect-training','connect-login')):
                    self.state['vo2Used']-=1
                    job.update(attempts=job['attempts']-1,after=self.clock()+SOURCE_PAUSE)
                    return
                api=core._get_garmin_connect_client()
                profile=api.profile_id
                if (type(profile) is not int or profile<=0 or sha256(str(profile).encode()).hexdigest()!=account
                    or sha256(('studio-activity-v2:'+str(profile)).encode()).hexdigest()!=self.state['owner']):
                    raise ValueError('account')
                raw=api.get_max_metrics_range(day,day,aggregation='daily',sport='running')
                after=getattr(api,'profile_id',None)
                if type(after) is not int or after!=profile:
                    raise ValueError('account changed during read')
            if not isinstance(raw,list):raise ValueError('response')
            for entry in raw:
                if not isinstance(entry,dict):raise ValueError('entry')
                for item in (entry,entry.get('generic') or {}):
                    if not isinstance(item,dict) or any(item.get(k) is not None and str(item[k])!=str(profile)
                            for k in ('userProfilePK','userProfileId','ownerId')):
                        raise ValueError('owner')
            observations=archive.from_native(raw,start=day,end=day,requested_sport='running',aggregation='daily')
            with retention._lock(folder):
                if (not retention.account_ok(folder,core.ARCHIVE_PATH,self.hill.data)
                        or self.hill.data['account']!=account or not retention._plain(dest).is_file()):
                    raise ValueError('binding changed')
                if observations:archive.store(dest,observations)
            if observations:job.update(status='confirmed',checked=self.clock())
            else:empty(self.clock())
        except Exception as exc:
            try:
                core._native_limit(exc)
            except core.GarminError as limited:
                core._limit('garmin-connect-hill',limited.retry_after or 300)
                core._limit('garmin-connect-training',limited.retry_after or 300)
                wait=max(300,core._cooldown('garmin-connect-hill'))
                job.update(status='limited',after=self.clock()+wait)
                self.state['until']=max(self.state['until'],job['after'])
                self.state['reason']='limited'
            else:
                job.update(status='error',after=self.clock()+300*job['attempts'])

    def _session_status(self):
        state=self.state
        session=state.get('sessionState')
        if session not in ('verified','due','sign_in_required','denied','wrong_profile','limited','unavailable'):
            session='unknown'
        stamp=state.get('sessionChecked')
        stamp=stamp if type(stamp) is int and 0<stamp<2**53 else None
        sequence=state.get('sessionObservation')
        return dict(state=session,checkedAt=stamp,
                    **({'sequence':sequence} if type(sequence) is int and 0<sequence<2**53 else {}))

    def observe_session(self,status):
        # A wall-clock correction must not make a confirmed later owner check look older.
        # This advances only on a provider auth/owner observation, never from a browser or restart.
        sequence=self.state.get('sessionObservation',0)+1
        self.state.update(sessionState=status,sessionChecked=int(self.clock()),sessionObservation=sequence)

    def operator_status(self):
        # Cheap and local: used by Settings and by visible-tab notifications.
        with self.lock:
            state=self.state
            session=(self.prior_session if self.prior_session is not None and
                     (self.active or self.unsaved_completion or self.uncertain_outcome) else self._session_status())
            reason=state.get('reason')
            storage=('uncertain' if self.uncertain_outcome else 'retrying' if self.storage_error else None)
            return dict(enabled=bool(state['enabled']),running=self.active,restartPending=self.restart_pending,
                        workerState=getattr(self.history,'activity_worker_state',lambda:'unknown')(),
                        session=session,
                        reason='storage' if storage else reason if reason in ('budget','limited','account','offline','catalogue') else None,
                        wait=max(0,int(state['until']-self.clock())),
                        **({'storageState':storage} if storage else {}))

    def session_revision(self):
        fn=getattr(self.batch.reader,'saved_session_revision',None)
        value=fn() if callable(fn) else None
        return value if type(value) is int and value>=0 else None

    def status(self):
        with self.lock:
            state=self.state
            items=state['items']
            done=measured=partial=0
            for key,row in self.rows.items():
                entry=items.get(key,{})
                steps=sources(row)
                flags=[entry.get(step) for step in steps]
                done+=all(flags) and 'unchecked' not in flags
                measured+=any(entry.get(step) in ('saved','partial') for step in steps if step!='gear')
                partial+=any(flag in ('partial','unchecked','unverified','error') for flag in flags)
            return dict(**self.operator_status(),total=len(self.rows),done=done,
                        measured=measured,partial=partial,used=state['used'] if state['day']>=self.day() else 0,
                        limit=LIMIT,checked=state.get('checked'),updated=state.get('updated'))

    def day(self):
        return str(datetime.fromtimestamp(self.clock(),timezone.utc).date())

    def control(self,action):
        with self.lock:
            if self.uncertain_outcome:
                raise ValueError('Previous request outcome unknown')
            if action=='restart':
                # V2 is a logical worker in History's serial loop, not a separate process.
                # An in-flight operation keeps its entire reservation. Do not wake or force a fetch.
                self.restart_pending=True
                return
            def change(state):
                if action=='check':
                    state['page']=0
                    for entry in state['items'].values():
                        for step in list(entry):
                            if entry[step] in ('unchecked','unverified','error'):
                                del entry[step]
                                entry.pop(step+'Tries',None)
                else:
                    state['enabled']=action=='resume'
            # Persist the requested settings before advertising them. Keep the
            # original dict (and in-flight entry references) alive for the worker.
            candidate=deepcopy(self.state)
            change(candidate)
            try:save_state(self.store.folder,STATE,candidate)
            except (OSError,ValueError):
                self.storage_error=True
                raise
            change(self.state)
            if action=='check':self.scan_due=0
            self.storage_error=self.unsaved_completion
        if self.history.wake:self.history.wake()

    CATALOGUE_FIELDS=('name','distanceMeters','durationSeconds','paceSecondsPerKm',
                      'avgHeartRate','trainingLoad','elevationGain')

    @staticmethod
    def catalogue_supplied(row):
        # The catalogue can omit fields. Only merge supplied validated values.
        supplied={}
        if isinstance(row.get('name'),str) and row['name'].strip():
            supplied['name']=row['name']
        for k,low,upper in (('distanceMeters',0.01,1200000),('durationSeconds',1,604800),
                            ('avgHeartRate',25,240),('trainingLoad',0,5000),('elevationGain',0,120000)):
            if (n:=number(row.get(k),low,upper)) is not None:supplied[k]=n
        return supplied

    def catalogue_merge(self,row,values):
        supplied=self.catalogue_supplied(row)
        # Metrics and fuel are keyed by both dimensions. Never orphan them.
        dimensions=('distanceMeters','durationSeconds')
        moved=any(k in supplied and supplied[k]!=values[k] for k in dimensions)
        if moved and any(self.store.path(row,kind).exists() for kind in ('metrics','fuel')):
            for k in dimensions:
                if k in supplied and supplied[k]!=values[k]:supplied.pop(k)
        changes={k:v for k,v in supplied.items() if v!=values[k]}
        if any(k in changes for k in dimensions):
            distance=changes.get('distanceMeters',values['distanceMeters'])
            duration=changes.get('durationSeconds',values['durationSeconds'])
            if distance and duration:changes['paceSecondsPerKm']=duration*1000/distance
        return bool(supplied),changes

    def catalogue_snapshot(self,db,row):
        record=db.execute('SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id=?',
                          (str(row['id']),)).fetchone()
        if record is None:return None,None
        try:item=json.loads(record[0])
        except (ValueError,TypeError):return record,None
        if (not isinstance(item,dict) or str(item.get('id'))!=str(row['id'])
                or str(item.get('date'))[:10]!=row['date'][:10] or item.get('type')!=row['type']):
            return record,None  # Incompatible identity is never a new observation of this row.
        return record,item

    def mirror_catalogue(self,db,row,item,values,is_run,stamp,*,insert_only=False,has_snapshot=False):
        confirmed,changes=self.catalogue_merge(row,values)
        if not confirmed:return False
        # Preserve omitted earlier measurements, while accepting the now-observed
        # composite row. This is observation order, not a Garmin revision or a
        # claim that every individual field was observed at the same instant.
        values.update(changes)
        merged={**item,**values,'isRun':is_run}
        if 'name' in changes or 'isSauna' not in merged:
            merged['isSauna']=is_sauna_activity(values['name'],row['type'],is_run)
        # Same-value confirmations still advance observation time, but no
        # unnecessary update/re-serialization of an unchanged base/body.
        if has_snapshot and not insert_only and merged==item and not changes:
            db.execute('UPDATE analytics_activity_snapshots SET fetched_at=? WHERE activity_id=?',
                       (stamp,str(row['id'])))
            return True
        self.core.persist_activities([merged],connection=db,insert_only=insert_only)
        db.execute("""INSERT INTO analytics_activity_snapshots(activity_id,data_json,fetched_at)
            VALUES (?,?,?) ON CONFLICT(activity_id) DO UPDATE SET data_json=excluded.data_json,
            fetched_at=excluded.fetched_at""",(str(row['id']),json.dumps(merged,allow_nan=False),stamp))
        return True

    def refresh_known(self,db,row,stamp):
        from .health import instant
        old=db.execute("""SELECT name,distance_meters,duration_seconds,pace_seconds_per_km,
            average_heart_rate,training_load,elevation_gain,is_run FROM activities
            WHERE activity_id=? AND activity_date=? AND sport=?""",
            (str(row['id']),row['date'][:10],row['type'])).fetchone()
        if not old:return
        snap,item=self.catalogue_snapshot(db,row)
        if snap:
            # Same strict instant comparison as the dashboard snapshot writer,
            # protected by the same BEGIN IMMEDIATE transaction.
            prior=instant(snap[1])
            if item is None or prior is None or instant(stamp)<=prior:return
        else:item=row
        base=dict(zip(self.CATALOGUE_FIELDS,old[:-1]))
        # Archives written before the shared ordering guard may already have
        # divergent rows. An omitted native field cannot demote a measured
        # snapshot value to whichever older value remained in the base row.
        values={k:item.get(k) if snap and item.get(k) is not None else base[k]
                for k in self.CATALOGUE_FIELDS}
        if (any(values[k]!=base[k] for k in ('distanceMeters','durationSeconds'))
                and any(self.store.path(row,kind).exists() for kind in ('metrics','fuel'))):
            return  # Do not silently detach confirmed per-activity files.
        self.mirror_catalogue(db,row,item,values,bool(old[-1]),stamp,
                              has_snapshot=snap is not None and values==base)

    def restore_snapshot_only(self,db,row,snap,item,stamp):
        from .health import instant
        prior=instant(snap[1])
        observed=instant(stamp)
        if item is None or prior is None or observed<prior:return False
        if observed==prior:
            # Equal time can fill a missing base row only from the same
            # confirmed values, not overwrite a contradictory snapshot.
            fields=('date','type','isRun',*self.CATALOGUE_FIELDS)
            if not all(item.get(k)==row.get(k) for k in fields):return False
            self.core.persist_activities([item],connection=db,insert_only=True)
            return True
        return self.mirror_catalogue(db,row,item,{k:item.get(k) for k in self.CATALOGUE_FIELDS},
                                     bool(item.get('isRun')),stamp,insert_only=True)

    def page(self,raw,offset,stamp=None):
        from .health import instant
        stamp=stamp or datetime.now(timezone.utc).isoformat(timespec='microseconds')
        if instant(stamp) is None:raise NativeHold(502,'catalogue')
        if not isinstance(raw,list) or len(raw)>100:raise NativeHold(502,'catalogue')
        if not raw and not offset:raise NativeHold(503,'empty')
        owners={str(item.get('ownerId')) for item in raw}
        state=self.state
        if raw:
            if len(owners)!=1 or not re.fullmatch(r'[1-9][0-9]{0,19}',next(iter(owners))):
                raise NativeHold(403,'owner')
            owner=sha256(('studio-activity-v2:'+owners.pop()).encode()).hexdigest()
            if state.get('owner',owner)!=owner:raise NativeHold(403,'owner')
        incoming=[]
        for item in raw:
            if not re.fullmatch(r'[1-9][0-9]{0,19}',str(item.get('activityId'))):raise NativeHold(502,'catalogue')
            row=self.core.normalize_activity_item(item)
            if str(row['id'])!=str(item['activityId']) or not row['type'] or date.fromisoformat(row['date'][:10])>self.core.iso_today():
                raise NativeHold(502,'catalogue')
            incoming.append(row)
        keys={str(row['id']) for row in incoming}
        if len(keys)!=len(incoming):raise NativeHold(502,'catalogue')
        with LOCK,self.core.archive_connection() as db:
            db.execute('BEGIN IMMEDIATE')
            known={str(key) for key, in db.execute('SELECT activity_id FROM activities')}
            if not state.get('owner') and (known or db.execute('SELECT 1 FROM analytics_activity_snapshots LIMIT 1').fetchone()):
                def matches_archive(row):
                    if str(row['id']) in known:
                        return db.execute('SELECT 1 FROM activities WHERE activity_id=? AND activity_date=? AND sport=?',
                                          (str(row['id']),row['date'][:10],row['type'])).fetchone() is not None
                    # A confirmed snapshot-only identity also belongs to this archive;
                    # a missing base row is not permission to bind a different owner.
                    record,body=self.catalogue_snapshot(db,row)
                    return body is not None and instant(record[1]) is not None
                if not any(matches_archive(row) for row in incoming):raise NativeHold(403,'owner')
            fresh=[]
            restored=0
            for row in incoming:
                if str(row['id']) in known:
                    if state.get('owner'):self.refresh_known(db,row,stamp)
                    continue
                snap,item=self.catalogue_snapshot(db,row)
                if snap:
                    restored+=self.restore_snapshot_only(db,row,snap,item,stamp)
                else:
                    fresh.append(row)  # Preserve genuinely new activity identities, even with no measurements.
            if fresh:
                self.core.persist_activities(fresh,connection=db)
                db.executemany('INSERT INTO analytics_activity_snapshots(activity_id,data_json,fetched_at) VALUES (?,?,?)',
                               [(str(item['id']),json.dumps(item,allow_nan=False),stamp) for item in fresh])
        if raw:
            state['owner']=owner
            self.observe_session('verified')
            state.pop('sessionBlockedAtRevision',None)
        state['offset']=offset+100 if len(raw)==100 and (fresh or restored) else 0
        state['page']=0 if state['offset'] else self.clock()+3600
        state['checked']=int(self.clock())
        self.bound=True
        self.scan_due=0

    def request(self,row,step,entry):
        reader=self.batch.reader
        if step=='sets' and not entry.get('setsTries'):
            mcp=getattr(self.core,'garmin_mcp_source',None)
            if mcp and mcp.client.session is not None:
                try:
                    if not self.core._external_reads.acquire(False):raise NativeHold(503,'busy')
                    try:raw=mcp.client.read('get_activity_exercise_sets',{'activity_id':row['id']})
                    finally:self.core._external_reads.release()
                except mcp.SourceLimited:raise NativeHold(429,'source_cooldown') from None
                if not isinstance(raw,dict):raise NativeHold(503,'mcp')
                return raw
        kind='swim' if step=='track' and row['type'] in ('lap_swimming','pool_swimming') else step
        return reader.read(kind,row['id'])

    def apply(self,row,step,raw,entry):
        if isinstance(raw,dict) and str(raw.get('activityId',row['id']))!=row['id']:
            raise NativeHold(422,'identity')
        with self.core.archive_connection() as db:
            found=db.execute('SELECT activity_date,sport,distance_meters,duration_seconds FROM activities WHERE activity_id=?',(row['id'],)).fetchone()
            if not found or [row['id'],found[0],found[1],*[round(float(n),2) if n is not None else None for n in found[2:]]]!=identity(row):
                raise NativeHold(422,'identity')
        with LOCK:
            if self.store.path(row,'metrics').exists() and not self.store.read(row):
                raise NativeHold(422,'identity')
        running=row['category']=='run'
        verdict='saved'
        data=None
        if step=='summary':
            if raw.get('ownerId') is not None and sha256(('studio-activity-v2:'+str(raw['ownerId'])).encode()).hexdigest()!=self.state['owner']:
                raise NativeHold(403,'owner')
            data=exact_summary(row,raw)
            if not data:return 'unverified'
            if running and verified_summary(row,raw):
                _,updates=self.batch._apply(row,step,raw,{'track':'pending'})
                entry.update(updates)
        elif step=='typed':
            return self.batch._apply(row,step,raw,entry)[0]
        elif step=='track':
            summary=self.store.read(row).get('multisport',{}).get('summary')
            verdict,data=parse_track(row,raw,summary)
            if running and entry.get('nativeSummary'):
                km_status=self.batch._apply(row,step,raw,entry)[0]
                if km_status=='saved' or not data:verdict=km_status
                elif km_status!='saved':verdict='partial'
        elif step=='sets':
            verdict,data=parse_sets(row,raw)
        elif step=='splits':
            data=laps(raw)
        elif step=='gear':
            data=[str(item.get('displayName') or item.get('customMakeModel') or item.get('gearName'))[:100]
                  for item in raw if isinstance(item,dict) and (item.get('displayName') or item.get('customMakeModel') or item.get('gearName'))] if isinstance(raw,list) else []
        if data:
            with LOCK:
                saved=self.store.read(row)
                fields=dict(saved.get('multisport',{}))
                old=fields.get(step)
                if isinstance(old,dict) and step=='summary':fields[step]={**data,**old}
                else:fields.setdefault(step,data)
                self.store.update(row,multisport=fields)
        elif step in ('gear','splits'):verdict='confirmed-absent'
        return verdict

    def tick(self):
        now=self.clock()
        self.flush_pending_completion()
        with self.lock:
            if self.uncertain_outcome:
                # A restart is a worker control, not clearance for an unknown provider response.
                self.restart_pending=False
                return None
            if self.restart_pending:
                if self.active:return None
                self.restart_pending=False
                # Restart only derived scheduling state between operations. Durable state, the
                # owner binding, source/call deadlines and other workers are deliberately untouched.
                self.started=self.elapsed()
                self.scan_due=0
                return None
        if not self.state['enabled']:return None
        if self.elapsed()<self.started+90:return None
        if self.scan_due<=now:self.scan()
        with self.lock:
            state=self.state
            today=self.day()
            if state['day']>today:return None  # Never rewind an already-accounted UTC day.
            if state['day']<today:
                state.update(day=today,used=0,vo2Used=0)
                if state['until']<=now:state['reason']=None
            day=self._vo2_due(now) if state.get('vo2Used',0)<VO2_LIMIT else None
            if not day and state['used']>=LIMIT:
                state['reason']='budget'
                return None
            if not day and (state.get('nextActivity',0)>now or self.elapsed()<self.next_elapsed):return None
            if state['until']>now:return min(5,state['until']-now) if not state.get('reason') else None
            if not self.quiet() or self.history.foreground or self.history.resume_at>monotonic() or self.history.cooldown():
                return 5
            revision=self.session_revision()
            if 'sessionBlockedAtRevision' in state:
                if revision is None or revision==state['sessionBlockedAtRevision']:return None
                # The local authorization changed after a rejection. Rebind using the next
                # scheduled catalogue call before VO2 or activity details may use it.
                day=None
                self.bound=False
                if state['used']>=LIMIT or state.get('nextActivity',0)>now or self.elapsed()<self.next_elapsed:return None
            entry={}
            offset=state.get('offset',0)
            step='vo2' if day else 'page'
            if not day and self.bound and now<state['page']:
                for key,row in self.rows.items():
                    entry=state['items'].get(key,{})
                    if entry.get('retryAt',0)>now:continue
                    step=next((name for name in sources(row) if not entry.get(name)),None)
                    if step:break
                else:return None
            # Keep the pre-reservation state for a rejected durable write. Do
            # not copy the history on idle polls that found no eligible work.
            previous=deepcopy(state)
            elapsed=self.next_elapsed
            self.prior_session=self._session_status()
            if day:
                job=state['vo2Checks'][day]
                job.update(attempts=job['attempts']+1,after=now+300)
            elif step!='page':
                state['items'][key]=entry
            # Reserve the slot before I/O. A restart, retry or missed slot cannot cause a burst.
            if not day:
                state['nextActivity']=now+SPACING
                self.next_elapsed=self.elapsed()+SPACING
                state['nextActivityElapsed']=self.next_elapsed
            counter='vo2Used' if day else 'used'
            state[counter]=state.get(counter,0)+1
            for key in ('rateUntil','rateElapsed','rateDelay'):
                state.pop(key,None)
            state.update(until=now+SOURCE_PAUSE,reason=None)
            state['requestPending']=True
            try:self.save()
            except (OSError,ValueError):
                self.state=previous
                self.next_elapsed=elapsed
                self.storage_error=True
                raise
            self.storage_error=False
            self.active=True
        completed=False
        try:
            if step=='vo2':
                self._vo2_check(day)
            elif step=='page':
                raw=self.batch.reader.read('page',str(offset+1))
                # Same local observation boundary as dashboard safe_call:
                # the completed read, before normalization or SQLite waiting.
                stamp=datetime.now(timezone.utc).isoformat(timespec='microseconds')
                self.page(raw,offset,stamp)
            else:
                result=self.apply(row,step,self.request(row,step,entry),entry)
                if result=='unverified' and not entry.get(step+'Tries'):
                    entry.update({step+'Tries':1,'retryAt':now+1800})
                else:
                    entry[step]=result
                    if step=='track':entry.pop('nativeSummary',None)
                if result in ('saved','partial'):state['updated']=int(self.clock())
            completed=True
        except NativeHold as exc:
            if exc.status==429:
                wait=_rate_wait(exc.retry_after)
                deadline=self.clock()+wait
                state.update(until=deadline,reason='limited',rateUntil=deadline,rateDelay=wait,rateElapsed=self.elapsed()+wait)
                state.update(sessionState='limited',sessionChecked=int(self.clock()))
                self.core._limit('garmin:activity-service',wait)
            elif exc.status in (401,403):
                status=('wrong_profile' if exc.reason=='owner' else 'denied' if exc.status==403 else
                        'due' if exc.reason=='session_due' else 'sign_in_required')
                self.observe_session(status)
                state.update(until=self.clock()+1800,reason='account',sessionBlockedAtRevision=revision)
                self.bound=False
            elif step=='page':
                state.update(until=self.clock()+600,reason='offline')
            else:
                tries=entry.get(step+'Tries',0)+1
                entry[step+'Tries']=tries
                if exc.status==404 and tries>=2:entry[step]='confirmed-absent'
                elif exc.status==422 or tries>=3:entry[step]='error'
                else:entry['retryAt']=now+min(3600,300*tries)
                if exc.status>=500:state.update(until=now+120,reason='offline')
            completed=True
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError,IndexError):
            if step=='page':state.update(until=now+900,reason='catalogue')
            else:entry[step]='unverified'
            completed=True
        finally:
            with self.lock:
                state['until']=max(state['until'],self.clock()+SOURCE_PAUSE)
                self.active=False
                if completed:
                    self.unsaved_completion=True
                    self.flush_pending_completion()
                else:
                    self.uncertain_outcome=True
                    self.core._limit('garmin:activity-service',UNBOUNDED_HOLD)
        return 5
