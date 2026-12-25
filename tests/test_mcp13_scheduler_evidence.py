"""MCP-13 scheduler evidence, priority, recovery and 7-day synthetic soak.
No external provider, client session, user DB or active process is used.
"""
from contextlib import nullcontext
from datetime import datetime, timezone, timedelta
from pathlib import Path
from copy import deepcopy
from types import SimpleNamespace
import asyncio
import gc
import json
import tempfile
import threading
import tracemalloc
import unittest
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from studio_analytics import local_mcp_refresh as refresh, mcp_refresh_evidence as evidence
from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome, Observation
from studio_analytics.mcp_refresh_jobs import _daily_evidence, _sleep_wait, FAST_SINGLE_READS
from studio_analytics.mcp_tool_freshness import ToolFreshness, TOOLS
from test_mcp_refresh_scheduler import Clock


class EvidenceSchedule(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'synthetic-state.json';self.clock=Clock();self.calls=[]
    def worker(self,jobs,**kwargs):
        return ServerRefresh(self.path,jobs,enabled=True,available=lambda:True,initial_delay=0,
            clock=lambda:self.clock.wall,monotonic=lambda:self.clock.mono,sleep=self.clock.sleep,**kwargs)

    async def test_real_change_and_unchanged_receipt_revision_diagnostics_and_restart(self):
        counter=[0,0];checks=[True,False]; owner=('a'*64,'b'*64)
        def read():
            counter[0]+=1;counter[1]+=128
            self.calls.append(self.clock.wall)
            self.clock.advance(1.0)
            return Outcome('received',evidence=Observation(changed=checks.pop(0),coverage='current',
                source_day='2027-01-15',measurement_at='2027-01-15T06:00:00+00:00',
                fetched_at=evidence.utc_at(self.clock.wall),records=1))
        def pace(reset=False):return (1,owner,counter[0],not reset)
        worker=self.worker((RefreshJob('sleep',600,read),),pacing_snapshot=pace,
                           transport_snapshot=lambda:(1,*counter))
        initial=worker.observe(('sleep',))[0]
        await worker.cycle();first=worker.observe(('sleep',))[0]
        self.assertGreater(first,initial)
        self.clock.advance(600-self.clock.mono)
        await worker.cycle();self.assertEqual(worker.observe(('sleep',))[0],first)
        report=worker.diagnostics();row=report['jobs']['sleep'];cycle=report['cycles'][-1]
        self.assertEqual(row['lastChangeAt'],report['cycles'][0]['finishedAt'])
        self.assertNotEqual(row['lastSuccessfulFetchAt'],row['lastChangeAt'])
        self.assertEqual((row['lastChanged'],row['mcpToolCalls'],row['reservedLogicalAttempts'],row['responseBytes']), (False,1,1,128))
        self.assertEqual((cycle['unchanged'],cycle['externalHttpRequests']), (1,None))
        state=json.loads(self.path.read_text())
        self.assertEqual(set(state),{'schema','savedAt','nextAt','manualAfter','jobs'})
        self.assertEqual(set(state['jobs']['sleep']),{'state','dueAt','manualAfter'})
        raw=worker._evidence_path.read_text();self.assertNotIn(owner[0],raw);self.assertNotIn(owner[1],raw)
        restarted=self.worker((RefreshJob('sleep',600,lambda:Outcome('received')),))
        self.assertEqual(restarted.diagnostics()['jobs']['sleep']['lastChangeAt'],row['lastChangeAt'])
        self.assertEqual(len(restarted.diagnostics()['cycles']),2)

    async def test_adaptive_sleep_deadline_does_not_stall_previous_cycle(self):
        worker=self.worker((RefreshJob('sleep',600,lambda:self.calls.append(('sleep',self.clock.mono)) or Outcome('received',1800)),
                            RefreshJob('heart_rate',600,lambda:self.calls.append(('heart',self.clock.mono)) or Outcome('received'))))
        await worker.cycle()
        for at in (600,1200):
            self.clock.advance(at-self.clock.mono)
            self.assertEqual(await worker.cycle(),1)
            self.assertEqual(self.clock.mono,at)
        self.clock.advance(1800-self.clock.mono)
        # Sleep was paced 30s after first reader; not eligible until 1830s,
        # so the ordinary cycle is not artificially held before its due date.
        self.assertEqual(await worker.cycle(),1)
        self.assertEqual([k for k,t in self.calls].count('sleep'),1)
        self.clock.advance(2400-self.clock.mono)
        self.assertEqual(await worker.cycle(),2)
        self.assertEqual([k for k,t in self.calls].count('sleep'),2)

    async def test_interrupted_admission_never_retried_even_after_week_or_manual(self):
        now=self.clock.wall
        self.path.write_text(json.dumps({'schema':1,'savedAt':now,'nextAt':now,'manualAfter':now,'jobs':{
            'uncertain':dict(state='admitted',dueAt=now-5000,manualAfter=now-5000)}}))
        worker=self.worker((RefreshJob('uncertain',600,lambda:self.fail('unsafe repeat')),
                            RefreshJob('safe',600,lambda:self.calls.append(1) or Outcome('received'))))
        self.assertEqual(await worker.cycle(),1)
        self.assertTrue(worker.diagnostics()['jobs']['uncertain']['confirmationUnknown'])
        self.clock.advance(7*86400)
        self.assertTrue(worker.request_refresh());self.assertEqual(await worker.cycle(),1)
        self.assertEqual(self.calls,[1,1]);self.assertEqual(json.loads(self.path.read_text())['jobs']['uncertain']['state'],'admitted')

    async def test_optional_one_tail_and_only_published_keys_revision(self):
        def tail(deadline):
            self.calls.append('tail');return dict(state='received',publishedKeys=['sleep','unknown','secret'],found=3,filled=1)
        worker=self.worker((RefreshJob('sleep',600,lambda:Outcome('empty',evidence=Observation(changed=False))),
                             RefreshJob('alpha',600,lambda:Outcome('empty'))),idle_tail=tail,idle_tail_ready=lambda:True)
        a=worker.observe(('alpha',),hint=False)[0];b=worker.observe(('sleep',),hint=False)[0]
        self.assertEqual(await worker.cycle(),2);self.assertEqual(self.calls,['tail'])
        self.assertEqual(worker.observe(('alpha',),hint=False)[0],a)
        self.assertGreater(worker.observe(('sleep',),hint=False)[0],b)
        self.assertEqual(worker.diagnostics()['cycles'][-1]['historyFilled'],1)
        self.assertNotIn('secret',worker._evidence_path.read_text())
        self.clock.advance(600);self.assertTrue(worker.request_refresh())
        await worker.cycle();self.assertEqual(self.calls,['tail'])

    async def test_partial_deferred_publication_is_not_a_completed_job(self):
        for state,changed,coverage,expect in (
                ('deferred',True,'partial',True),('deferred',False,'partial',False),
                ('deferred',None,'partial',False),('deferred',True,'unknown',False),
                ('blocked',True,'partial',False),('failed',True,'partial',False)):
            with self.subTest(state=state,changed=changed,coverage=coverage):
                self.path=self.path.with_name(f'{state}-{changed}-{coverage}.json')
                stamp=evidence.utc_at(self.clock.wall)
                obs=Observation(changed=changed,coverage=coverage,fetched_at=stamp,records=1)
                worker=self.worker((RefreshJob('ecg_listing',600,lambda:Outcome(state,600,obs)),))
                initial=worker.observe(('ecg_listing',),hint=False)[0]
                self.assertEqual(await worker.cycle(),1)
                row=worker.diagnostics()['jobs']['ecg_listing']
                self.assertEqual(row['state'],state)
                self.assertIsNone(row.get('lastSuccessfulJobAt'))
                self.assertEqual(row.get('lastSuccessfulFetchAt'),stamp if expect else None)
                self.assertEqual(worker.observe(('ecg_listing',),hint=False)[0]>initial,expect)
                self.assertEqual(json.loads(self.path.read_text())['jobs']['ecg_listing']['state'],state)
                if state in ('blocked','failed'):
                    self.assertIsNone(row.get('lastChangeAt'))
                    self.assertEqual(row['coverage'],'unknown')

    async def test_partial_tail_receipt_publication_excludes_failed_or_blocked(self):
        for state,keys,expect in (
                ('deferred',['sleep'],True),('deferred',[],False),
                ('failed',['sleep'],False),('blocked',['sleep'],False)):
            with self.subTest(state=state,keys=keys):
                self.path=self.path.with_name(f'tail-{state}-{len(keys)}.json')
                worker=self.worker((RefreshJob('sleep',600,lambda:Outcome('empty',
                    evidence=Observation(changed=False))),),
                    idle_tail=lambda deadline:dict(state=state,publishedKeys=keys),idle_tail_ready=lambda:True)
                initial=worker.observe(('sleep',),hint=False)[0]
                self.assertEqual(await worker.cycle(),1)
                self.assertEqual(worker.observe(('sleep',),hint=False)[0]>initial,expect)
                self.assertEqual(worker.diagnostics()['cycles'][-1]['tailState'],state)

    async def test_optional_evidence_failure_no_provider_retry_and_untrusted_sidecar(self):
        worker=self.worker((RefreshJob('alpha',600,lambda:Outcome('received')),))
        with patch.object(evidence,'save',side_effect=OSError('private value')):
            self.assertEqual(await worker.cycle(),1)
        self.assertFalse(worker.diagnostics()['available'])
        self.assertEqual(json.loads(self.path.read_text())['jobs']['alpha']['state'],'received')
        worker._evidence_path.write_text('{"schema":1,"jobs":{"alpha":{"secret":"should-never-leak"}},"cycles":[]}')
        fresh=self.worker((RefreshJob('alpha',600,lambda:self.fail('duplicate')),))
        self.assertEqual(await fresh.cycle(),0)
        self.assertNotIn('should-never-leak',json.dumps(fresh.diagnostics()))

    async def test_event_priority_follows_new_source_evidence_with_oldest_fairness(self):
        def job(key):
            def run():
                self.calls.append(key)
                if key=='recent_activity':return Outcome('received',evidence=Observation(changed=True,event='activity',coverage='partial'))
                return Outcome('received')
            return RefreshJob(key,600,run)
        keys=['recent_activity','alpha','beta','gamma','training_status_load','vo2max','running_economy','other']
        now=self.clock.wall;self.path.write_text(json.dumps({'schema':1,'savedAt':now,'nextAt':now,'manualAfter':now,'jobs':{
             k:dict(state='received',dueAt=now-(100-i),manualAfter=now-(100-i)) for i,k in enumerate(keys)}}))
        worker=self.worker(tuple(job(k) for k in keys))
        self.assertEqual(await worker.cycle(),len(keys))
        self.assertEqual(self.calls[:4],['recent_activity','training_status_load','vo2max','alpha'])
        self.assertEqual(set(self.calls),set(keys))

    async def test_revision_mode_does_not_hint_and_activity_ids_never_persist(self):
        worker=self.worker((RefreshJob('recent_activity',600,lambda:Outcome('received')),))
        app=FastAPI();app.state.mcp_refresh=worker;app.add_middleware(ToolFreshness)
        @app.get('/api/source-refresh')
        def status():return worker.status()
        with TestClient(app) as http:
            for _ in range(100):
                result=http.get('/api/source-refresh',headers={'X-Studio-Tool':'activity','X-Studio-Tool-Mode':'revision','Sec-Fetch-Site':'same-origin'})
                self.assertIn('X-Studio-Revision',result.headers)
            self.assertEqual(worker._interest,{})
            self.assertFalse(worker.path.exists());self.assertFalse(worker.status()['pending'])
        for i in range(11):
            worker.observe(('recent_activity',),activity_id=str(10000000000+i))
        self.assertEqual(len(worker.activity_interest()),8)
        self.assertFalse(worker.path.exists())
        await worker.cycle()
        self.assertNotIn('100000000',worker._evidence_path.read_text())
        self.clock.advance(601);self.assertEqual(worker.activity_interest(),())


class SleepEvidence(unittest.TestCase):
    def test_explicit_interval_and_equal_values_do_not_masquerade_as_new(self):
        day='2026-12-25';first='2026-12-25T10:00:00+00:00';second='2026-12-25T10:10:00+00:00'
        core=SimpleNamespace(LOCAL_TZ=timezone(timedelta(hours=1)),iso_today=lambda:datetime.fromisoformat(day).date())
        end=int(datetime(2026,12,25,7,tzinfo=timezone.utc).timestamp()*1000)
        def snap(stamp,duration):
            return {('sleep',day):{key:dict(value=value,requestedAt=stamp,fetchedAt=stamp) for key,value in {
                    'totalSeconds':duration,'sleepTargetMinutes':420,'interval':dict(startAt=end-25000000,endAt=end)}.items()}}
        old=snap(first,25000);new=snap(second,25000)
        measured=_daily_evidence(core,'get_sleep_data',day,old,new,(second,second))
        self.assertEqual((measured.changed,measured.coverage,measured.event),(False,'current',None))
        self.assertEqual(measured.measurement_at,'2026-12-25T07:00:00+00:00')
        self.assertEqual(_sleep_wait(core,measured,(second,second)),1800)
        revised=_daily_evidence(core,'get_sleep_data',day,old,snap(second,25001),(second,second))
        self.assertTrue(revised.changed);self.assertEqual(revised.event,'sleep')
        self.assertEqual(_sleep_wait(core,revised,(second,second)),0)
        partial=snap(second,25000);partial[('sleep',day)].pop('sleepTargetMinutes')
        observed=_daily_evidence(core,'get_sleep_data',day,old,partial,(second,second))
        self.assertEqual(observed.coverage,'partial');self.assertEqual(_sleep_wait(core,observed,(second,second)),0)
        midnight='2026-12-25T22:50:00+00:00'
        self.assertEqual(_sleep_wait(core,measured,(midnight,midnight)),600)


class WeekSoak(unittest.IsolatedAsyncioTestCase):
    async def test_24_hours_and_seven_days_29_jobs_no_growth_or_duplicate_dispatch(self):
        keys=sorted({key for group in TOOLS.values() for key in group});self.assertEqual(len(keys),29)
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        clock=Clock();owner=('synthetic-owner-a','synthetic-owner-b');counter=[0,0]
        called={key:0 for key in keys};last={};per_cycle=set();peak=[0];active=[0]
        mem_state={'schema':1,'savedAt':clock.wall,'nextAt':clock.wall,'manualAfter':clock.wall,'jobs':{}}
        long={'settings_profile':86400,'profile_race':3600,'profile_body':3600,'running_hr_zones':21600,
              'profile_gear':21600,'profile_records':3600,'fitness_age':3600,'fitness_age_history':21600}
        local=threading.local()
        def pace(reset=False):
            if reset:local.mark=False
            return 1,owner,counter[0],getattr(local,'mark',False)
        def factory(key):
            interval=long.get(key,600)
            def run():
                self.assertEqual(active[0],0);active[0]+=1;peak[0]=max(active[0],peak[0])
                try:
                    self.assertNotIn(key,per_cycle);per_cycle.add(key)
                    if key in last:self.assertGreaterEqual(clock.mono-last[key],interval)
                    called[key]+=1;counter[0]+=1;counter[1]+=100;local.mark=True
                    clock.advance(.25);last[key]=clock.mono
                    return Outcome('received',evidence=Observation(changed=called[key]%4==1,coverage='current',records=1))
                finally:active[0]-=1
            return RefreshJob(key,interval,run,manual_interval=interval if interval>600 else 60)
        worker=ServerRefresh(Path(tmp.name)/'simulated.json',tuple(factory(k) for k in keys),enabled=True,
            available=lambda:True,clock=lambda:clock.wall,monotonic=lambda:clock.mono,sleep=clock.sleep,initial_delay=0,
            fast_keys=FAST_SINGLE_READS|{'running_economy','hrv_raw','hydration_raw','ecg_listing','ecg_waveform'},
            pacing_snapshot=pace,transport_snapshot=lambda:(1,*counter))
        # Exercise the actual admission loop, clocks, backpressure, evidence,
        # source order and scheduler logic. In-memory ledger I/O allows 7 days
        # of synthetic time without 40k real fsyncs; persistence is separately tested.
        def read(now):
            value=deepcopy(mem_state);worker._rebase(value,now,value['savedAt']);return value
        def write(value):mem_state.clear();mem_state.update(deepcopy(value))
        worker._read=read;worker._write=write
        tracemalloc.start();self.addCleanup(tracemalloc.stop)
        first=None
        with patch.object(refresh,'_state_lock',lambda path:nullcontext()),patch.object(evidence,'save',lambda *args:None):
            for i in range(7*24*6):
                per_cycle.clear()
                for _ in range(3):
                    worker.observe(TOOLS['overview']);worker.observe(TOOLS['health']);worker.observe(TOOLS['training'],hint=False)
                clock.advance(max(0,worker._next_local-clock.mono))
                before=sum(called.values());count=await worker.cycle()
                self.assertEqual(count,sum(called.values())-before)
                self.assertEqual(active[0],0)
                self.assertLessEqual(len(worker._evidence['cycles']),evidence.MAX_CYCLES)
                if i==143:
                    gc.collect();first=tracemalloc.get_traced_memory()[0]
            gc.collect();after=tracemalloc.get_traced_memory()[0]
        self.assertEqual(peak[0],1);self.assertEqual(worker.completed_cycles,1008)
        self.assertTrue(all(called.values()));self.assertLessEqual(after-first,2_000_000)
        self.assertLessEqual(len(json.dumps(worker._evidence)),evidence.MAX_BYTES)
        print(f'MCP-13 1008 synthetic cycles, {sum(called.values())} jobs/actual mock calls, 24h/7d retained memory {first}/{after} B, elapsed {clock.mono:.0f} seconds, max active {peak[0]}')
