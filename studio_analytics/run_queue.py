"""Single-consumer local backfill. Garmin reads are bounded and resumable."""
import asyncio
from contextlib import closing
from datetime import date, timedelta
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
import warnings
from threading import Lock
from time import time, monotonic
from typing import Literal
from zipfile import ZipFile, ZIP_DEFLATED

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict

from .run_archive import LOCK, VERSION, LocalRuns, identity
from .run_purpose import _PRIVATE, _save

LOG = logging.getLogger(__name__)


def _snapshot_identities(destination):
    # Read only the finished SQLite snapshot, once, not the changing live DB.
    keys=('id','date','type','distanceMeters','durationSeconds')
    with closing(sqlite3.connect(destination.resolve().as_uri()+'?mode=ro', uri=True)) as db:
        return {row[0]:identity(dict(zip(keys,row))) for row in db.execute(
            'SELECT activity_id,activity_date,sport,distance_meters,duration_seconds FROM activities')}


def _matches_snapshot(raw, identities, name, local):
    try:
        record=json.loads(raw)
        saved=record['choices']['identity']
        if record['version']!=VERSION or not isinstance(saved,list) or len(saved)!=5:
            return False
        expected=identities.get(saved[0])
        if expected is None or expected!=saved:
            return False
        # The same identity under the wrong hash would not be found at restore.
        return local.path(dict(id=saved[0],date=saved[1],type=saved[2],
                               distanceMeters=saved[3],durationSeconds=saved[4]),
                          name.split('.')[-2]).name==name
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError,OSError):
        return False


def backup_runs(db_path, destination, *, verify_snapshot=False, daily_zone=None):
    local=LocalRuns(db_path)
    folder=local.folder
    # Optional files live outside the web root and must match this specific SQLite archive.
    # An unavailable chart archive must not block or degrade the existing run-data backup.
    try:
        from .period_archive_retention import backup_entries
        chart_pack=backup_entries(db_path)
    except Exception:
        chart_pack={}
        LOG.warning('Optional dated chart history omitted; regular run data will still be backed up.')
    daily_scope=None
    daily_namespaces=[]
    settings_pack={}
    if daily_zone is not None:
        from . import period_archive_retention as retention, daily_source_archive as daily
        daily_directory=retention.root()
        try:
            # Native chart pack and daily observations share a private binding,
            # not a success dependency. A damaged optional Hill/VO2 pack cannot
            # omit valid daily, weight or special-health observations.
            pin=retention._pin(retention._get(daily_directory/retention.BIND,2048),db_path)
            daily_scope=(pin['archive'],pin['account'])
            if chart_pack:
                chart_pin=retention._pin(chart_pack[retention.PREFIX+retention.BIND],db_path)
                if (chart_pin['archive'],chart_pin['account'])!=daily_scope:
                    raise ValueError('Different backup scope')
        except FileNotFoundError:
            daily_scope=None
        except (OSError,ValueError,TypeError,KeyError):
            daily_scope=None
            LOG.warning('Optional daily source history omitted; binding unavailable.')
        if daily_scope is not None:
            try:
                from .mcp_overview_settings import backup_entries as settings_entries
                settings_pack=settings_entries(daily_directory,db_path,daily_scope)
            except (OSError,ValueError,TypeError):
                LOG.warning('Optional current settings omitted; existing backup remains available.')
            try:
                from .mcp_profile_extra import backup_entries as extra_entries
                settings_pack.update(extra_entries(daily_directory,db_path,daily_scope))
            except (OSError,ValueError,TypeError):
                LOG.warning('Optional MCP profile records omitted; existing backup remains available.')
            for namespace in daily.backup_namespaces():
                try:
                    if daily._scope(daily_directory,db_path,daily_scope,namespace).is_dir():
                        daily_namespaces.append(namespace)
                except (OSError,ValueError,TypeError):
                    LOG.warning('Optional daily source archive namespace unavailable.')
    if not folder or (not folder.exists() and not chart_pack and not daily_namespaces and not settings_pack):
        return
    if folder.is_symlink():
        raise ValueError('storage')
    target=destination.with_suffix('.run-data.zip')
    temp=target.with_suffix('.zip.tmp')
    identities=None
    if verify_snapshot:
        try:
            identities=_snapshot_identities(destination)
        except (OSError,sqlite3.Error,ValueError,TypeError):
            # Keep even an older pre-migration DB and raw sidecars recoverable.
            # Do not silently classify them as verified.
            pass
    incompatible=0
    unverified=0
    try:
        with ZipFile(temp,'x',ZIP_DEFLATED) as z:
            # Hold the run archive lock only while capturing its own files.
            # The daily archive has its own owner binding and lock, and may be
            # large after years of use. Stream it without holding run writers.
            with LOCK:
                for p in (folder.iterdir() if folder.is_dir() else ()):
                    if re.fullmatch(r'[a-f0-9]{64}\.(metrics|fuel)\.json|expectations\.json|all-running-archive-v1\.json|activity-sync-v2\.json|garmin-mcp-source-guard\.json|mcp-activity-cadence\.json',p.name):
                        if p.is_symlink() or not p.is_file():
                            raise ValueError('storage')
                        raw=p.read_bytes()
                        if verify_snapshot and p.name.endswith(('.metrics.json','.fuel.json')):
                            if identities is None:
                                unverified+=1
                            elif not _matches_snapshot(raw,identities,p.name,local):
                                incompatible+=1
                        # Preserve raw archive bytes for a possible manual recovery.
                        # LocalRuns.read still rejects a different complete identity.
                        z.writestr(p.name,raw)
            for name,raw in chart_pack.items():z.writestr(name,raw)
            for name,raw in settings_pack.items():z.writestr(name,raw)
            for namespace in daily_namespaces:
                entries=iter(daily.iter_backup_entries(daily_directory,db_path,daily_scope,
                                                         zone=daily_zone,namespace=namespace))
                while True:
                    try:name,raw=next(entries)
                    except StopIteration:break
                    except (OSError,ValueError,TypeError):
                        # Each optional namespace has its own final manifest.
                        # Keep other healthy namespaces and original SQLite/run
                        # backup valid even if this one is incomplete.
                        LOG.warning('Optional daily source history incomplete; existing backup remains available.')
                        break
                    z.writestr(name,raw)
        with ZipFile(temp) as z:
            if z.testzip():
                raise ValueError('zip')
        os.replace(temp,target)
    finally:
        temp.unlink(missing_ok=True)
    if incompatible or unverified:
        # Keep the valid SQLite backup and all companion bytes. A new measurement
        # of an edited activity may have arrived after the SQLite snapshot.
        import studio_diagnostics as diag
        diag.observe('database backup companions',error=True)
        message=('SQLite kopija i arhiva mjerenja trcanja nisu potpuno uskladjene '
                 f'({incompatible} neusklađenih, {unverified} neprovjerenih zapisa). '
                 'Za odgovarajuca mjerenja provjeri prethodnu valjanu kopiju.')
        LOG.warning(message)
        warnings.warn(message,RuntimeWarning,stacklevel=2)


class Automation(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    enabled:bool


class WeatherControl(Automation):
    dailyLimit:Literal[4,12,24]|None=None


class WeatherLimit(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    dailyLimit:Literal[4,12,24]


class Control(BaseModel):
    model_config=ConfigDict(extra='forbid')
    action:Literal['start','pause','retry']
    days:Literal[90,180,365]


def read_state(folder,name):
    if not folder or folder.is_symlink():
        raise ValueError('storage')
    p=folder/name
    if p.is_symlink():
        raise ValueError('storage')
    try:
        model=json.loads(p.read_bytes())
        if model.get('version')!=1 or not isinstance(model.get('choices'),dict):
            raise ValueError('version')
        return model['choices']
    except FileNotFoundError:
        return {}


def save_state(folder,name,state):
    if not folder or folder.is_symlink() or (folder/name).is_symlink():
        raise ValueError('storage')
    folder.mkdir(exist_ok=True)
    _save(folder/name,state)


def complete(row,data):
    expected=int(row['distanceMeters']//1000)
    return (len(data.get('km',[]))>=expected and all(r.get('pulse') is not None
            and r.get('ascent') is not None for r in data.get('km',[]))
            and (row['plan']['intent']!='intervals' or bool(data.get('protocol') and data.get('work') and all('restReason' in w for w in data['work']))))


class ForegroundRuns:
    """Let an interactive request finish before acquiring another background job."""
    def __init__(self,app,history):
        self.app,self.history=app,history

    async def __call__(self,scope,receive,send):
        path=scope.get('path','')
        if scope['type']!='http' or not path.startswith(('/api/analytics/run-review','/api/analytics/run-local',
                '/api/analytics/run-archive','/api/analytics/run-progression','/api/analytics/run-sections',
                '/api/analytics/run-conditions','/api/analytics/run-route-match','/api/analytics/run-halves','/api/activity/','/api/activities/')):
            return await self.app(scope,receive,send)
        self.history.foreground+=1
        try:
            return await self.app(scope,receive,send)
        finally:
            self.history.foreground-=1
            self.history.resume_at=monotonic()+10


class History:
    def __init__(self,core,store,outdoor,load):
        self.core,self.store,self.outdoor,self.load=core,store,outdoor,load
        self.busy=Lock()
        self._status_metrics={}
        self.foreground=0
        self.resume_at=0
        self.next_prediction=0
        self.monitor=None
        self.next_monitor=0
        self.predict=None
        self.wind_load=None
        self.wind_ready=None
        self.full_archive=None
        self.wake=None

    def set_wind(self,enabled,limit=None):
        with LOCK:
            s=self.state()
            if enabled is not None:
                s['wind']=enabled
            if limit is not None and enabled is not False:
                s['windLimit']=limit
            self.save(s)
        if self.wake:
            self.wake()

    def wind_allowed(self):
        with LOCK:
            s=self.state()
            return s['enabled'] and s.get('wind') is True

    def save_auto(self,plan,today):
        from .run_patterns import save_prediction
        with LOCK:
            if self.state().get('automatic'):
                save_prediction(self.store.folder,plan,today)

    def set_auto(self,enabled):
        with LOCK:
            s=self.state()
            s['automatic']=enabled
            self.save(s)
            self.next_prediction=0

    def cooldown(self):
        delay=getattr(self.core,'_cooldown',None)
        return max(delay('garmin:activity-service'),delay('garmin-auth')) if delay else 0


    def state(self):
        return dict({'days':90,'enabled':False,'wind':True,'until':0,'skipped':{},'limited':False,'failures':0},
                    **read_state(self.store.folder,'queue.json'))

    def save(self,s):
        save_state(self.store.folder,'queue.json',s)

    def control(self,cmd):
        with LOCK:
            s=self.state()
            s['enabled']=cmd.action!='pause'
            if s['enabled']:
                s['days']=cmd.days
            if cmd.action=='retry':
                s['skipped']={}
                s['rechecked']=[]
                s['failures']=0
            self.save(s)
        if self.wake:
            self.wake()

    def weather_budget(self,state):
        day=str(self.core.iso_today())
        used=state.get('windUsed',0) if state.get('windDay')==day else 0
        return day,used,state.get('windLimit',12)

    def _weather_coverage(self,row,data,mcp):
        expected=int(row['distanceMeters']//1000)
        heads={k.get('km') for k in data.get('km',[]) if k.get('head') is not None}
        wind=all(n in heads for n in range(1,expected+1))
        weather=data.get('temperature') is not None and data.get('humidity') is not None
        if mcp:
            # A short run has no full km. Its route estimate still needs actual coverage.
            try:
                cached=self.store.read(row,'wind')
                summary=cached.get('summary',{}) if cached.get('version')==1 else {}
                wind=wind and summary.get('wind',{}).get('status')=='available'
                obs=summary.get('weather',{})
                weather=(weather and obs.get('status')=='available'
                         and all(obs.get(k) is not None for k in ('temp','humidity','wind','rain','gust'))
                         and (obs['wind']==0 or obs.get('direction') is not None))
            except (OSError,ValueError,TypeError,AttributeError):
                return False,False
        return wind,weather

    def _metrics(self, row, retained, budget):
        # Only passive status reads share data. Recompute priority, diary, date and
        # cooldown on every poll. LocalRuns replaces files atomically.
        try:
            path=self.store.path(row,'metrics')
            stamp=path.stat(follow_symlinks=False)
        except OSError:
            return self.store.read(row),budget
        key=(path,tuple(identity(row)),stamp.st_ino,stamp.st_size,stamp.st_mtime_ns,stamp.st_ctime_ns)
        data=self._status_metrics.get(key)
        if data is None:
            data=self.store.read(row)
        if data and stamp.st_size<=budget:
            # Preserve the source distinction when both legacy and MCP data exist.
            if 'multisport' in data and 'mcpActivity' not in data:
                retained[key]={k:v for k,v in data.items() if k!='multisport'}
            else:
                retained[key]=data
            budget-=stamp.st_size
        return data,budget

    def status(self,now,fetch=False):
        with LOCK:
            s=self.state()
        today=self.core.iso_today()
        from .run_evidence import _diaries
        from .run_diagnostics import confirmed
        from .run_archive_priority import choose, recovery_coverage
        from .training import daily_loads
        cutoff=today-timedelta(days=89)
        with self.core.archive_connection() as db:
            outdoor=self.outdoor(db,today-timedelta(days=s['days']-1),today)
            outdoor=[r for r in outdoor if (r['distanceMeters'] or 0)>0 and re.fullmatch(r'[1-9][0-9]{0,19}',str(r['id']))]
            rows=[r for r in outdoor if r['distanceMeters']>=1000]
            loads=(daily_loads(db,cutoff-timedelta(days=1),today-timedelta(days=1))
                   if db is not None and rows else {})
            diaries=_diaries(db,today-timedelta(days=s['days']),today) if not fetch and db is not None and rows else {}
        ready=deferred=partial=0
        coverage=dict(km=0,pulse=0,power=0,wind=0,intervals=0,series=0,food=0)
        pending=[]
        wind_jobs=[]
        wind_total=wind_done=wind_deferred=weather_done=both_done=0
        archive={}
        rechecks=[]
        recovery=recovery_total=0
        retained={}
        budget=8*1024*1024
        for r in reversed(outdoor):
            recent=r['date']>=str(cutoff)
            short=r['distanceMeters']<1000
            if short and not (recent and self.wind_ready):
                continue
            if fetch:
                data=self.store.read(r)
            else:
                data,budget=self._metrics(r,retained,budget)
            # MCP routes can be ready before HR, ascent or interval protocol. Do not
            # reserve a weather request while the verified local inputs are pending.
            measured=not short and complete(r,data)
            if recent:
                source=None
                if self.wind_ready and 'mcpActivity' in data:
                    full_wind,weather_ready=self._weather_coverage(r,data,True)
                    # Completed runs never need a fresh GPS read at every poll.
                    source=True if full_wind and weather_ready else self.wind_ready(r,data)
                if source is None:
                    if short:
                        continue
                    full_wind,weather_ready=self._weather_coverage(r,data,False)
                weather_done+=weather_ready
                both_done+=full_wind and weather_ready
                wind_total+=1
                wind_done+=full_wind
                eligible=measured if source is None else source
                if (eligible and not (full_wind and weather_ready) and s.get('wind') is True
                        and not data.get('windForgotten')):
                    key=('wind:mcp:' if source else 'wind:')+self.store.path(r,'metrics').stem.split('.')[0]
                    if s['skipped'].get(key,0)>now:
                        wind_deferred+=1
                    else:
                        wind_jobs.append((r,key))
            if short:
                continue
            archive[r['id']]=data
            refresh=False
            if r['plan']['intent']=='intervals':
                have,total,refresh=recovery_coverage(data)
                recovery+=have
                recovery_total+=total
            if not fetch:
                km=data.get('km',[])
                count=int(r['distanceMeters']//1000)
                coverage['km']+=len(km)>=count
                for field,key in [('pulse','pulse'),('power','power'),('head','wind')]:
                    coverage[key]+=sum(x.get(field) is not None for x in km)>=count
                if r['plan']['intent']=='intervals':
                    coverage['intervals']+=1
                    coverage['series']+=bool(data.get('protocol'))
                coverage['food']+=confirmed(diaries,str(date.fromisoformat(r['date'])-timedelta(days=1))) is not None
            if measured:
                ready+=1
                if refresh:
                    key='recovery:'+self.store.path(r,'metrics').stem.split('.')[0]
                    if key not in s.get('rechecked',[]) and s['skipped'].get(key,0)<=now:
                        rechecks.append((r,key))
                continue
            partial+=bool(data.get('km'))
            key=self.store.path(r,'metrics').stem.split('.')[0]
            if s['skipped'].get(key,0)>now:
                deferred+=1
            else:
                pending.append((r,key))
        if not fetch:
            self._status_metrics=retained
        _,used,limit=self.weather_budget(s)
        jobs=(pending+rechecks+(wind_jobs if used<limit else [])) if s['enabled'] else []
        # A tie for the latest MCP activity should not block weather behind unrelated metrics.
        jobs.sort(key=lambda job:not job[1].startswith('wind:mcp:'))
        if fetch and not jobs:
            return None
        candidate,plan=choose(self.core,archive,rows,loads,str(cutoff),jobs)
        if fetch:
            return candidate
        plan.update(recovery=recovery,recoveryTotal=recovery_total,recoveryPending=len(rechecks))
        shared=self.cooldown()
        wait=max(shared,0,int(s['until']-now))
        tasks=len(pending)+len(rechecks)+len(wind_jobs)
        eta=wait+max(0,tasks-1)*20 if tasks and s['enabled'] else None
        if used+len(wind_jobs)>limit:
            eta=None  # Attempts will span multiple calendar days.
        return dict(ok=True,coverage=coverage,priorityPlan=plan,eta=eta,windLimit=limit,windUsed=used,wind=s.get('wind') is True,windTotal=wind_total,
                    weatherDone=weather_done,bothDone=both_done,windDone=wind_done,windDeferred=wind_deferred,windPending=len(wind_jobs),automatic=bool(s.get('automatic')),
                    priority=bool(self.foreground or self.resume_at>monotonic()),days=s['days'],enabled=s['enabled'],done=ready,partial=partial,
                    deferred=deferred,total=ready+deferred+len(pending),running=self.busy.locked(),
                    wait=wait,limited=bool(shared or s['limited'] and s['until']>now),
                    failures=s['failures'])

    def tick(self):
        if not self.busy.acquire(False):
            return 15
        try:
            now=time()
            if self.monitor and self.next_monitor<=now:
                self.next_monitor=now+900
                try:
                    self.monitor()
                except Exception:
                    LOG.warning('Local comparison deferred')
            if self.predict and self.state().get('automatic') and self.next_prediction<=now:
                self.next_prediction=now+900
                try:
                    self.predict()
                except Exception:
                    LOG.warning('Local prediction deferred')
            if self.full_archive:self.full_archive.flush_pending_completion()
            if self.foreground or monotonic()<self.resume_at or self.cooldown():
                return 10
            with LOCK:
                s=self.state()
                ordinary=s['enabled']
                if ordinary and s['until']>now:
                    return min(60,s['until']-now)
            candidate=self.status(now,True) if ordinary else None
            if not candidate:
                if self.full_archive:
                    try:
                        if self.full_archive.tick():
                            return 20
                    except Exception:
                        LOG.warning('Optional full running archive paused for a local error.')
                return 120
            row,key=candidate
            wind=key.startswith('wind:')
            with LOCK:
                s=self.state()
                day,used,limit=self.weather_budget(s)
                if wind and (s.get('wind') is not True or used>=limit):
                    return 10
                if not s['enabled'] or self.foreground or monotonic()<self.resume_at or self.cooldown():
                    return 10
                # Reserve before I/O, including failed attempts. Pausing, retrying or
                # restarting the process must never reset the daily allowance.
                if wind:
                    s.update(windDay=day,windUsed=used+1)
                if key.startswith('recovery:'):
                    # One attempt per archival identity, including restarts.
                    s['rechecked']=[*s.get('rechecked',[]),key]
                s.update(until=now+20,limited=False)
                self.save(s)
            limited=False
            try:
                if wind:
                    self.wind_load(row)
                    if not self.wind_allowed():
                        return 20
                    success=all(self._weather_coverage(row,self.store.read(row),key.startswith('wind:mcp:')))
                else:
                    self.load(row)
                    success=complete(row,self.store.read(row))
            except HTTPException as e:
                limited=e.status_code==429
                success=False
            except Exception:
                LOG.warning('Run history item unavailable')
                success=False
            with LOCK:
                s=self.state()
                now=time()
                s['skipped']={k:t for k,t in s['skipped'].items() if t>now}
                if limited and key.startswith('recovery:'):
                    s['rechecked']=[k for k in s.get('rechecked',[]) if k!=key]
                if not success and not limited:
                    s['skipped'][key]=now+(3600 if key.startswith('wind:mcp:') else 86400)
                s['failures']=0 if success else min(10,s['failures']+1)
                delay=900 if limited or s['failures']>=3 else 20
                s.update(until=now+delay,limited=limited)
                self.save(s)
            return min(delay,60)
        finally:
            self.busy.release()

    def restore_retired_activity_holds(self):
        # Read only provider refusals from retained ledgers, never restart retired work.
        from .run_history_native_guard import restored_hold, UNBOUNDED_HOLD
        now,elapsed=time(),monotonic()
        wait=0
        try:
            retired=read_state(self.store.folder,'activity-sync-v2.json')
            if retired or (self.store.folder/'activity-sync-v2.json').is_file():
                if (not {'enabled','used','day','until','page','items'}.issubset(retired)
                        or type(retired['enabled']) is not bool
                        or not isinstance(retired['items'],dict)
                        or any(not isinstance(item,dict) for item in retired['items'].values())
                        or type(retired['used']) is not int or not 0<=retired['used']<=256
                        or type(retired.get('vo2Used',0)) is not int or not 0<=retired.get('vo2Used',0)<=3
                        or type(retired.get('sessionObservation',0)) is not int or not 0<=retired.get('sessionObservation',0)<2**53-1
                        or any(type(retired.get(name,0)) not in (int,float) or not 0<=retired.get(name,0)<=2**53
                               for name in ('nextActivity','until','page'))):
                    raise ValueError('retired ledger')
                day=retired['day']
                if day!='' and str(date.fromisoformat(day))!=day:
                    raise ValueError('retired UTC day')
                if retired.get('reason') not in (None,'budget','limited','account','offline','catalogue'):
                    raise ValueError('retired hold state')
                if retired.get('requestPending',False) is not False:
                    wait=UNBOUNDED_HOLD
                elif 'rateUntil' in retired:
                    wait=restored_hold(retired,'rateUntil',now,elapsed)
                elif retired.get('reason')=='limited':
                    wait=restored_hold(retired,'until',now,elapsed)
            if self.full_archive:
                legacy=self.full_archive._read()
                if legacy.get('requestPending',False) is not False:
                    wait=UNBOUNDED_HOLD
                elif legacy.get('reason')=='rate_limit':
                    wait=max(wait,restored_hold(legacy,'notBefore',now,elapsed))
        except (OSError,ValueError,TypeError,AttributeError,KeyError):
            LOG.warning('Activity source paused: retained archive ledger unavailable.')
            wait=UNBOUNDED_HOLD
        if wait>0:self.core._limit('garmin:activity-service',wait)

    async def serve(self):
        loop=asyncio.get_running_loop()
        changed=asyncio.Event()
        self.wake=lambda:loop.call_soon_threadsafe(changed.set)
        while True:
            changed.clear()
            try:
                pending=asyncio.create_task(asyncio.to_thread(self.tick))
                try:delay=await asyncio.shield(pending)
                except asyncio.CancelledError:
                    # An old thread must finish its durable outcome before its owner exits.
                    await asyncio.gather(pending,return_exceptions=True)
                    raise
            except Exception:
                LOG.warning('Local history check deferred')
                delay=120
            try:
                await asyncio.wait_for(changed.wait(),timeout=delay)
            except TimeoutError:
                pass


def register_history(router,history,check):
    router.run_history=history

    def result(command=None):
        try:
            if command:
                history.control(command)
            report=history.status(time())
            return report
        except (OSError,ValueError,TypeError,AttributeError,KeyError):
            raise HTTPException(503,'Lokalna arhiva nije dostupna.') from None

    @router.post('/run-wind')
    def wind(command:WeatherControl|WeatherLimit,response:Response,request:Request):
        check(response,history.core.iso_today(),request)
        try:
            history.set_wind(getattr(command,'enabled',None),command.dailyLimit)
        except (OSError,ValueError,TypeError,AttributeError):
            raise HTTPException(503,'Postavku nije moguće spremiti.') from None
        return result()

    @router.post('/run-automation')
    def automation(command:Automation,response:Response,request:Request):
        check(response,history.core.iso_today(),request)
        try:
            history.set_auto(command.enabled)
        except (OSError,ValueError,TypeError,AttributeError):
            raise HTTPException(503,'Postavku nije moguće spremiti.') from None
        return result()

    @router.get('/run-history')
    def status(response:Response):
        response.headers.update(_PRIVATE)
        return result()

    @router.post('/run-history')
    def manage(command:Control,response:Response,request:Request):
        check(response,history.core.iso_today(),request)
        return result(command)
