"""Single-consumer local backfill. Garmin reads are bounded and resumable."""
import asyncio
from datetime import date, timedelta
import json
import logging
import os
from pathlib import Path
import re
from threading import Lock
from time import time, monotonic
from typing import Literal
from zipfile import ZipFile, ZIP_DEFLATED

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict

from .run_archive import LOCK, LocalRuns
from .run_purpose import _PRIVATE, _save

LOG = logging.getLogger(__name__)


def backup_runs(db_path, destination):
    folder=LocalRuns(db_path).folder
    if not folder or not folder.exists():
        return
    if folder.is_symlink():
        raise ValueError('storage')
    target=destination.with_suffix('.run-data.zip')
    temp=target.with_suffix('.zip.tmp')
    with LOCK:
        try:
            with ZipFile(temp,'x',ZIP_DEFLATED) as z:
                for p in folder.iterdir():
                    if re.fullmatch(r'[a-f0-9]{64}\.(metrics|fuel)\.json|expectations\.json',p.name):
                        if p.is_symlink() or not p.is_file():
                            raise ValueError('storage')
                        z.writestr(p.name,p.read_bytes())
            with ZipFile(temp) as z:
                if z.testzip():
                    raise ValueError('zip')
            os.replace(temp,target)
        finally:
            temp.unlink(missing_ok=True)


class Automation(BaseModel):
    model_config=ConfigDict(extra='forbid',strict=True)
    enabled:bool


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
            and (row['plan']['intent']!='intervals' or bool(data.get('protocol') and data.get('work') and 'drop30' in data['work'][0])))


class ForegroundRuns:
    """Let an interactive request finish before acquiring another background job."""
    def __init__(self,app,history):
        self.app,self.history=app,history

    async def __call__(self,scope,receive,send):
        path=scope.get('path','')
        if scope['type']!='http' or not path.startswith(('/api/analytics/run-review','/api/analytics/run-local',
                '/api/analytics/run-archive','/api/analytics/run-progression','/api/analytics/run-sections',
                '/api/analytics/run-conditions','/api/activity/')):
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
        self.foreground=0
        self.resume_at=0
        self.next_prediction=0
        self.predict=None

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
        return dict({'days':90,'enabled':False,'until':0,'skipped':{},'limited':False,'failures':0},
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
                s['failures']=0
            self.save(s)

    def status(self,now,fetch=False):
        with LOCK:
            s=self.state()
        today=self.core.iso_today()
        from .run_evidence import _diaries
        from .run_diagnostics import confirmed
        with self.core.archive_connection() as db:
            rows=self.outdoor(db,today-timedelta(days=s['days']-1),today)
            diaries=_diaries(db,today-timedelta(days=s['days']),today) if not fetch and db is not None and rows else {}
        ready=deferred=partial=0
        coverage=dict(km=0,pulse=0,power=0,wind=0,intervals=0,series=0,food=0)
        pending=[]
        for r in reversed(rows):
            if (r['distanceMeters'] or 0)<1000 or not re.fullmatch(r'[1-9][0-9]{0,19}',str(r['id'])):
                continue
            data=self.store.read(r)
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
            if complete(r,data):
                ready+=1
                continue
            partial+=bool(data.get('km'))
            key=self.store.path(r,'metrics').stem.split('.')[0]
            if s['skipped'].get(key,0)>now:
                deferred+=1
            else:
                pending.append((r,key))
        if fetch:
            return pending[0] if pending else None
        shared=self.cooldown()
        wait=max(shared,0,int(s['until']-now))
        eta=wait+max(0,len(pending)-1)*20 if pending and s['enabled'] else None
        return dict(ok=True,coverage=coverage,eta=eta,automatic=bool(s.get('automatic')),
                    priority=bool(self.foreground or self.resume_at>monotonic()),days=s['days'],enabled=s['enabled'],done=ready,partial=partial,
                    deferred=deferred,total=ready+deferred+len(pending),running=self.busy.locked(),
                    wait=wait,limited=bool(shared or s['limited'] and s['until']>now),
                    failures=s['failures'])

    def tick(self):
        if not self.busy.acquire(False):
            return 15
        try:
            now=time()
            if self.predict and self.state().get('automatic') and self.next_prediction<=now:
                self.next_prediction=now+900
                try:
                    self.predict()
                except Exception:
                    LOG.warning('Local prediction deferred')
            if self.foreground or monotonic()<self.resume_at or self.cooldown():
                return 10
            with LOCK:
                s=self.state()
                if not s['enabled']:
                    return 10
                if s['until']>now:
                    return min(60,s['until']-now)
            candidate=self.status(now,True)
            if not candidate:
                return 120
            row,key=candidate
            with LOCK:
                s=self.state()
                if not s['enabled'] or self.foreground or monotonic()<self.resume_at or self.cooldown():
                    return 10
                s.update(until=now+20,limited=False)
                self.save(s)
            limited=False
            try:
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
                if not success and not limited:
                    s['skipped'][key]=now+86400
                s['failures']=0 if success else min(10,s['failures']+1)
                delay=900 if limited or s['failures']>=3 else 20
                s.update(until=now+delay,limited=limited)
                self.save(s)
            return min(delay,60)
        finally:
            self.busy.release()

    async def serve(self):
        while True:
            try:
                delay=await asyncio.to_thread(self.tick)
            except Exception:
                LOG.warning('Local history check deferred')
                delay=120
            await asyncio.sleep(delay)


def register_history(router,history,check):
    router.run_history=history

    def result(command=None):
        try:
            if command:
                history.control(command)
            return history.status(time())
        except (OSError,ValueError,TypeError,AttributeError,KeyError):
            raise HTTPException(503,'Lokalna arhiva nije dostupna.') from None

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
