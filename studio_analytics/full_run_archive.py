"""Opt-in one-time retained run backfill. State stores progress, not Garmin payloads.

One existing worker tick reserves at most one validated native GET. The inactive
module never communicates; confirmed historical absence and non-applicability
are terminal, with an explicit bounded resume on throttling/voluntary pause.
"""
from collections import Counter
from datetime import date, datetime, timezone
from hashlib import sha256
from pathlib import Path
from threading import RLock
import json
import re
from time import time, monotonic
from fastapi import HTTPException, Response, Request
from pydantic import BaseModel, ConfigDict
from typing import Literal

from .activity_review import decode, read as read_review
from .health import finite
from .run_archive import identity, measure
from .run_duel import _measurements
from .run_purpose import _save
from .run_review import execution
from .run_section_sources import OUTDOOR
from .run_sections import prepare_source
from .run_track import bounds
from .run_history_native_guard import ExistingActivitySession, NativeHold, RATE_HOLD_SECONDS, _rate_wait, restored_hold, UNBOUNDED_HOLD

WINDOW_LIMIT=1200
METRICS=('pace','pulse','cadence','strideLength','ascent','power','groundContactTime')
DAILY_GET_BUDGET=48
CALL_SPACING_SECONDS=20
MAX_TRIES=2
NAME='all-running-archive-v1.json'
OPEN={'pending','retry'}
COMPLETE={'saved','existing','partial','confirmed-absent','unsupported','unverified'}
PRIVATE={'Cache-Control':'private, no-store'}

def token(run):
    key=identity(run)
    return sha256(json.dumps(key,separators=(',',':'),allow_nan=False).encode()).hexdigest()

def verified_summary(run,raw):
    if not isinstance(raw,dict) or str(raw.get('activityId'))!=str(run['id']):
        return None
    s=raw.get('summaryDTO');typ=raw.get('activityTypeDTO') or raw.get('activityType') or raw.get('activityTypeKey')
    if isinstance(typ,dict):typ=typ.get('typeKey')
    if typ!=run['type'] or not isinstance(s,dict) or finite(s.get('distance')) is None:
        return None
    local,gmt=s.get('startTimeLocal'),s.get('startTimeGMT')
    try:
        if not isinstance(local,str) or not isinstance(gmt,str) or datetime.fromisoformat(local).date().isoformat()!=run['date']:
            return None
        if abs(s['distance']-run['distanceMeters'])>max(2,.001*run['distanceMeters']):
            return None
        elapsed,start,duration=[s.get(k) for k in ('elapsedDuration','startTimeGMT','duration')]
        result=dict(activityId=str(run['id']),summaryDTO=dict(startTimeLocal=local,startTimeGMT=start,
                    duration=duration,elapsedDuration=elapsed if elapsed is not None else duration,distance=s['distance']))
        if bounds(run,result) is None:
            return None
        return result
    except (ValueError,TypeError,OverflowError,KeyError):
        return None

def metric_result(run,stored):
    """Distinguish field absence from missing whole data; cadence-zero is not measured."""
    expected,rows,*_= _measurements(run,stored)
    expected=min(500,expected)
    counts={k:sum(r is not None and r.get(k) is not None for r in rows.values())
            for k in METRICS}
    return expected,counts

def needed_track(run,stored):
    n,c=metric_result(run,stored)
    required=['pace','pulse','cadence','strideLength','groundContactTime','power']
    if run['type'] in OUTDOOR:required.append('ascent')
    # A previous dated source verdict prevents re-reading an optional missing field.
    source=stored.get('historicalMetrics')
    return n>0 and (any(c[k]<n for k in required) and not (isinstance(source,dict)
         and source.get('contract')=='historical-exact-track-v1' and source.get('status') in ('saved','partial','confirmed-absent','unsupported')))

def _local_review(db,row):
    return read_review(db,str(row['id']),date.fromisoformat(row['date']))

def store_watch_values(core,row,raw):
    rpe,feel=decode(raw['summaryDTO'])
    if rpe is None and feel is None:
        return
    with core.archive_connection() as db:
        records=db.execute('SELECT activity_date,sport,is_run FROM activities WHERE activity_id=?',(str(row['id']),)).fetchone()
        if not records or tuple(records)!=(row['date'],row['type'],1):
            raise ValueError('Activity changed')
        db.execute("""INSERT INTO activity_reviews(activity_id,watch_rpe,watch_feel,checked_at) VALUES(?,?,?,?)
            ON CONFLICT(activity_id) DO UPDATE SET watch_rpe=COALESCE(watch_rpe,excluded.watch_rpe),
            watch_feel=COALESCE(watch_feel,excluded.watch_feel)""",(str(row['id']),rpe,feel,int(time())))
        db.commit()

class ArchiveControl(BaseModel):
    model_config=ConfigDict(extra='forbid')
    action:Literal['start','pause','resume']

class FullRunArchive:
    def __init__(self,core,store,all_runs,reader=None,clock=time):
        self.core,self.store,self.all_runs=core,store,all_runs
        self.reader=reader or ExistingActivitySession(core)
        self.clock=clock
        self.elapsed=monotonic if clock is time else clock
        self.lock=RLock()
        self.io=RLock()
        self._request_active=False
        self._pending_completion=None

    def _path(self):
        f=self.store.folder
        if not f or f.is_symlink() or (hasattr(f,'is_junction') and f.is_junction()):
            raise ValueError('Private store unavailable')
        p=f/NAME
        if p.is_symlink():raise ValueError('Unsafe archive state')
        return p

    def _read(self):
        path=self._path()
        try:
            with path.open('rb') as f:raw=f.read(2*1024*1024+1)
        except FileNotFoundError:
            return dict(version=1,state='idle',scope=None,items={},dayBudget={},notBefore=0,reason=None)
        if len(raw)>2*1024*1024:
            raise ValueError('Archive state too large')
        package=json.loads(raw)
        d=package.get('choices') if isinstance(package,dict) and package.get('version')==1 else None
        if (not isinstance(d,dict) or d.get('version')!=1 or d.get('state') not in ('idle','running','paused','complete','held')
                or not isinstance(d.get('items'),dict) or len(d['items'])>WINDOW_LIMIT
                or not isinstance(d.get('dayBudget'),dict) or len(d['dayBudget'])>1):
            raise ValueError('Bad archive ledger')
        return d

    def _save(self,state):
        p=self._path()
        p.parent.mkdir(parents=True,exist_ok=True)
        _save(p,state)

    def _catalog(self,scope=None):
        with self.core.archive_connection() as db:
            lo,hi=db.execute('SELECT min(activity_date),max(activity_date) FROM activities WHERE is_run=1 AND activity_date<=?',
                             (str(self.core.iso_today()),)).fetchone()
            if scope:
                lo,hi=scope
            if not lo or not hi:
                return None,[]
            rows=self.all_runs(db,date.fromisoformat(lo),date.fromisoformat(hi))
        eligible=[r for r in rows if re.fullmatch(r'[1-9][0-9]{0,19}',str(r['id']))
                  and r.get('isRun') and not r.get('isSauna') and r.get('date')<=str(self.core.iso_today())]
        if len(eligible)>WINDOW_LIMIT:
            raise ValueError('Archive exceeds one-time acquisition limit')
        if len({str(r['id']) for r in eligible})!=len(eligible):
            raise ValueError('Duplicate archive identity')
        return [lo,hi],eligible

    def _initial(self,no,run,watch):
        data=self.store.read(run)
        expected,counts=metric_result(run,data)
        summary='existing' if (watch.get('watchRpe') is not None and watch.get('watchFeel') is not None
                               and not needed_track(run,data)) else 'pending'
        track=('unsupported' if run['type'] not in (*OUTDOOR,'treadmill_running') or not (run.get('distanceMeters') or 0)>=1000
               else 'pending' if needed_track(run,data) else 'existing')
        typed=('existing' if data.get('actualBlocks') else 'pending') if run.get('plan',{}).get('intent')=='intervals' and run['type'] in OUTDOOR else 'unsupported'
        return dict(plan=no,summary=summary,track=track,typed=typed,tries={},priority=0 if track=='pending' and not data.get('km') else 1,
                    expected=expected,metrics=counts,ratingRpe=watch.get('watchRpe') is not None,
                    ratingFeel=watch.get('watchFeel') is not None)

    def control(self,action):
        with self.lock:
            state=self._read()
            if state.get('requestPending',False) is not False and not self._request_active:
                return self.status(state)  # Unknown result is not an ordinary voluntary pause.
            if action=='start' and state['state']=='idle':
                scope,rows=self._catalog()
                if not rows:return self.status(state)
                with self.core.archive_connection() as db:
                    state['items']={token(r):self._initial(i,r,_local_review(db,r)) for i,r in enumerate(reversed(rows))}
                state.update(state='running',scope=scope,notBefore=0,reason=None)
            elif action=='pause' and state['state']=='running':
                state.update(state='paused',reason='requested')
            elif (action=='resume' and state['state'] in ('paused','held') and state.get('notBefore',0)<=self.clock()
                  and not (state.get('reason')=='rate_limit' and restored_hold(state,'notBefore',self.clock(),self.elapsed()))):
                state.update(state='running',reason=None)
            else:
                return self.status(state)
            self._save(state)
            return self.status(state)

    @staticmethod
    def _task(item):
        for k in ('summary','track','typed'):
            if item.get(k) in OPEN:return k
        return None

    def status(self,state=None):
        with self.lock:
            state=state or self._read()
            items=list(state['items'].values())
            part={k:dict(Counter(r[k] for r in items)) for k in ('summary','track','typed')}
            today=str(datetime.fromtimestamp(self.clock(),timezone.utc).date())
            storage=state.get('requestPending',False) is not False and not self._request_active
            return dict(ok=True,state='held' if storage else state['state'],range=state.get('scope'),total=len(items),
                complete=sum(self._task(r) is None for r in items),sourceStatus=part,
                expectedKm=sum(r.get('expected',0) for r in items),
                exactCoverage={k:sum(r.get('metrics',{}).get(k,0) for r in items) for k in METRICS},
                ratingCoverage=dict(rpe=sum(i.get('ratingRpe') is True for i in items),feel=sum(i.get('ratingFeel') is True for i in items)),
                requestsToday=state.get('dayBudget',{}).get(today,0),budget=DAILY_GET_BUDGET,
                waitSeconds=max(0,int(state.get('notBefore',0)-self.clock())),reason='storage' if storage else state.get('reason'))

    def _candidate(self,state):
        pending=sorted((r.get('priority',1),r['plan'],k,self._task(r)) for k,r in state['items'].items() if self._task(r))
        if not pending:return None
        _,_,key,step=pending[0]
        scope,rows=self._catalog(state['scope'])
        a=next((x for x in rows if token(x)==key),None)
        return key,step,a

    def tick(self):
        if not self.io.acquire(False):return False
        try:
            return self._tick()
        finally:
            with self.lock:self._request_active=False
            self.io.release()

    def flush_pending_completion(self):
        with self.lock:
            if self._pending_completion is None:return
            self._save(self._pending_completion)
            self._pending_completion=None

    def _tick(self):
        self.flush_pending_completion()
        now=self.clock()
        with self.lock:
            state=self._read()
            if state.get('requestPending',False) is not False:
                # The last physical request could have been rate-limited. Never
                # infer its source deadline from the spacing alone.
                self.core._limit('garmin:activity-service',UNBOUNDED_HOLD)
                return False
            today=str(datetime.fromtimestamp(now,timezone.utc).date())
            if (state['state']!='running' or now<state.get('notBefore',0)
                    or state['dayBudget'].get(today,0)>=DAILY_GET_BUDGET):
                return False
            next_job=self._candidate(state)
            if not next_job:
                self._save(dict(state,state='complete',reason=None))
                return False
            key,step,run=next_job;item=state['items'][key]
            if item['tries'].get(step,0)>=MAX_TRIES:
                item[step]='unverified'
                self._save(state)
                return True
            if run is None:
                item[step]='unverified'
                self._save(state)
                return True
            if step=='summary':
                with self.core.archive_connection() as db:
                    local_watch=_local_review(db,run)
                item['ratingRpe']=local_watch.get('watchRpe') is not None
                item['ratingFeel']=local_watch.get('watchFeel') is not None
                if item['ratingRpe'] and item['ratingFeel'] and (item['track'] not in OPEN or not needed_track(run,self.store.read(run))):
                    item['summary']='existing'
                    if item['track'] in OPEN:
                        n,c=metric_result(run,self.store.read(run))
                        item.update(track='existing',expected=n,metrics=c)
                    self._save(state);return True
            if step=='typed' and self.store.read(run).get('actualBlocks'):
                item['typed']='existing';self._save(state);return True
            if step=='track' and not item.get('nativeSummary'):
                item[step]='unverified'
                self._save(state)
                return True
            if step=='track' and not needed_track(run,self.store.read(run)):
                n,c=metric_result(run,self.store.read(run))
                item.update(track='existing',expected=n,metrics=c)
                item.pop('nativeSummary',None);self._save(state)
                return True
            # Never spend this retired reader's budget or retries without a permitted transport.
            if getattr(self.core,'mcp_only',lambda:False)():
                return False
            # Reserve before touching the provider (including failures/restarts).
            state['dayBudget']={today:state['dayBudget'].get(today,0)+1}
            state['notBefore']=now+CALL_SPACING_SECONDS
            item['tries'][step]=item['tries'].get(step,0)+1
            state['requestPending']=True
            self._save(state)
            self._request_active=True
        refund=False
        hold_wait=RATE_HOLD_SECONDS
        try:
            raw=self.reader.read(step,str(run['id']))
            verdict,updates=self._apply(run,step,raw,item)
            held=None
        except NativeHold as exc:
            updates={}
            refund=exc.reason=='busy'
            if exc.status==429:hold_wait=_rate_wait(exc.retry_after)
            held=('authentication' if exc.status in (401,403) else 'rate_limit' if exc.status==429 else None)
            verdict=('confirmed-absent' if exc.status==404 and step!='summary' else
                     'unverified' if exc.status==404 or (not refund and not held and item['tries'][step]>=MAX_TRIES) else 'retry')
        except (ValueError,TypeError,OSError,KeyError):
            verdict,updates,held='unverified',{},None
        with self.lock:
            current=self._read()
            target=current['items'].get(key)
            if not target:return True
            target[step]=verdict
            target.update(updates)
            if refund:
                target['tries'][step]-=1
                current['dayBudget'][today]=max(0,current['dayBudget'].get(today,0)-1)
            if step=='track' and verdict in COMPLETE:target.pop('nativeSummary',None)
            if held:
                current.update(state='held',reason=held,notBefore=max(current['notBefore'],self.clock()+hold_wait))
                if held=='rate_limit':
                    current.update(rateDelay=hold_wait,rateElapsed=self.elapsed()+hold_wait)
            current.pop('requestPending',None)
            self._pending_completion=current
            self._request_active=False
            self.flush_pending_completion()
        return True

    def _check_current(self,db,run):
        row=db.execute('SELECT activity_date,sport,is_run,distance_meters,duration_seconds FROM activities WHERE activity_id=?',
                       (str(run['id']),)).fetchone()
        if not row or not row[2]:
            raise ValueError('Activity no longer exists')
        other=dict(id=run['id'],date=row[0],type=row[1],distanceMeters=row[3],durationSeconds=row[4])
        if identity(other)!=identity(run):
            raise ValueError('Activity changed')

    def _apply(self,run,step,raw,item):
        if str(raw.get('activityId'))!=str(run['id']):
            return 'unverified',{}
        if step=='summary':
            summary=verified_summary(run,raw)
            if not summary:return 'unverified',{}
            r,f=decode(raw['summaryDTO'])
            store_watch_values(self.core,run,raw)
            updates=dict(ratingRpe=item.get('ratingRpe',False) or r is not None,
                         ratingFeel=item.get('ratingFeel',False) or f is not None)
            if item['track'] in OPEN:updates['nativeSummary']=summary
            return ('saved' if r is not None and f is not None else 'partial' if r is not None or f is not None
                    else 'confirmed-absent' if all(k in raw['summaryDTO'] and raw['summaryDTO'][k] is None
                            for k in ('directWorkoutRpe','directWorkoutFeel')) else 'unverified'), updates
        if step=='typed':
            actual=execution(raw,run,[])
            if actual:
                with self.core.archive_connection() as db:
                    self._check_current(db,run)
                    if not self.store.read(run).get('actualBlocks'):
                        self.store.update(run,actualBlocks=self.store.measured(actual))
                return 'saved',{}
            sequence=raw.get('splits')
            if isinstance(sequence,list) and all(isinstance(r,dict) for r in sequence):
                if not any(str(r.get('type')).startswith('INTERVAL_') for r in sequence):
                    return 'confirmed-absent',{}
            return 'unverified',{}
        raw_size=raw.get('activityDetailMetrics')
        if raw.get('detailsAvailable') is False:return 'confirmed-absent',{}
        if not isinstance(raw_size,list) or not 1<=len(raw_size)<=10000:return 'unverified',{}
        summary=item['nativeSummary']
        if run['type'] in OUTDOOR:
            source=prepare_source(run,summary,raw)
            km=measure(run,source,raw,[])
        else:
            from .run_history_indoor import indoor_kilometers
            km=indoor_kilometers(run,summary,raw)
        if not km:return 'unverified',{}
        with self.core.archive_connection() as db:
            self._check_current(db,run)
            previous={r['km']:r for r in self.store.read(run).get('km',[])}
            for row in km:
                old=previous.get(row['km'],{})
                previous[row['km']]={**row,**{k:v for k,v in old.items() if v is not None}}
            combined=[previous[i] for i in sorted(previous)]
            expected,counts=metric_result(run,dict(km=combined))
            verdict='saved' if expected>0 and counts['pace']==counts['pulse']==expected else 'partial'
            self.store.update(run,km=combined,historicalMetrics=dict(contract='historical-exact-track-v1',
                              status=verdict,source='garmin-sampled-distance' if run['type'] in OUTDOOR else 'garmin-indoor-device-distance',
                              observed=counts,expected=expected))
        return verdict,dict(expected=expected,metrics=dict(counts))

def register_full_run_archive(router,batch,check):
    from .summary_goals import _origin_guard

    def request_origin(request,write):
        try:
            _origin_guard(request, writing=write)
        except HTTPException:
            raise HTTPException(403,'Otvori povijesnu arhivu unutar ovoga Studija.',headers=PRIVATE) from None

    @router.get('/run-history-full')
    def summary(response:Response,request:Request):
        request_origin(request,False)
        response.headers.update(PRIVATE)
        try:return batch.status()
        except (ValueError,OSError,KeyError,TypeError):
            raise HTTPException(503,'Stanje povijesne arhive nije dostupno.',headers=PRIVATE) from None

    @router.post('/run-history-full')
    def control(body:ArchiveControl,response:Response,request:Request):
        request_origin(request,True)
        try:
            check(response,batch.core.iso_today(),request)
        except HTTPException as error:
            raise HTTPException(error.status_code,error.detail,headers=PRIVATE) from None
        try:return batch.control(body.action)
        except (ValueError,OSError,KeyError,TypeError):
            raise HTTPException(503,'Povijesna arhiva nije dostupna.',headers=PRIVATE) from None

