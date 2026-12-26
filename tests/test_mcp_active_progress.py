import asyncio
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome
from test_mcp_refresh_scheduler import Clock
import app


class ActiveCycleProgress(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path=Path(temp.name)/'synthetic.json'
        self.clock=Clock()
        self.calls=[]
    def worker(self,jobs,available=lambda:True):
        return ServerRefresh(self.path,jobs,enabled=True,available=available,
            clock=lambda:self.clock.wall,monotonic=lambda:self.clock.mono,sleep=self.clock.sleep,initial_delay=0)
    def event(self):
        entered=threading.Event()
        release=threading.Event()
        self.addCleanup(release.set)
        return entered,release
    async def await_entered(self,event):
        self.assertTrue(await asyncio.to_thread(event.wait,5))

    async def test_real_route_counts_only_completed_outcomes_and_never_admits_work(self):
        e1,r1=self.event()
        e2,r2=self.event()
        def job(name,entered,release,result):
            self.calls.append(name)
            entered.set()
            if not release.wait(5):raise TimeoutError()
            return result
        w=self.worker((
            RefreshJob('first',600,lambda:job('first',e1,r1,Outcome('received'))),
            RefreshJob('second',600,lambda:job('second',e2,r2,Outcome('blocked',7200))),
            RefreshJob('third',600,lambda:self.fail('Unexpected call')),
        ))
        self.assertIsNone(w.status()['activeCycle'])
        self.assertTrue(w.request_refresh())
        self.assertIsNone(w.status()['activeCycle'])
        self.assertFalse(w.request_refresh())
        task=asyncio.create_task(w.cycle())
        try:
            await self.await_entered(e1)
            with patch.object(app.app.state,'mcp_refresh',w,create=True):
                client=TestClient(app.app)
                ledger=self.path.read_bytes()
                for _ in range(10):
                    data=client.get('/api/source-refresh?progress=true').json()
                    self.assertNotIn('diagnostics',data)
                    self.assertIsInstance(data['nextScheduledAt'],(int,float))
                    self.assertIsNone(data['lastCycle'])
                    self.assertTrue(data['running'])
                    self.assertEqual(data['activeCycle'],{'eligible':3,'processed':0})
                self.assertEqual(self.path.read_bytes(),ledger)
                self.assertEqual(self.calls,['first'])
                changed=w.status()['activeCycle']
                changed['processed']=99
                self.assertEqual(w.status()['activeCycle']['processed'],0)
                self.assertFalse(w.request_refresh())
                r1.set()
                await self.await_entered(e2)
                self.assertEqual(client.get('/api/source-refresh').json()['activeCycle'],{'eligible':3,'processed':1})
                self.assertEqual(self.calls,['first','second'])
                self.assertFalse(w.request_refresh())
                r2.set()
                self.assertEqual(await asyncio.wait_for(task,5),2)
                final=client.get('/api/source-refresh?diagnostics=true').json()
                self.assertIsNone(final['activeCycle'])
                self.assertFalse(final['running'])
                self.assertEqual(final['state'],'blocked')
                self.assertFalse(final['diagnostics']['cycles'][-1]['complete'])
                self.assertEqual(final['diagnostics']['cycles'][-1]['eligible'],3)
                self.assertEqual(final['lastCycle']['eligible'],3)
                self.assertFalse(final['lastCycle']['complete'])
                self.assertNotIn('jobs',final['lastCycle'])
        finally:
            r1.set();r2.set()
            if not task.done():await asyncio.wait_for(task,5)

    async def test_planning_and_finalization_are_not_fabricated_progress(self):
        plan_enter,plan_release=self.event()
        end_enter,end_release=self.event()
        def read():
            self.calls.append('one')
            return Outcome('empty')
        w=self.worker((RefreshJob('one',600,read),))
        begin=w._begin
        finish=w._finish_cycle_evidence
        def planning(*a):
            plan_enter.set()
            if not plan_release.wait(5):raise TimeoutError()
            return begin(*a)
        def finalizing(*a):
            end_enter.set()
            if not end_release.wait(5):raise TimeoutError()
            return finish(*a)
        with patch.object(w,'_begin',planning),patch.object(w,'_finish_cycle_evidence',finalizing):
            task=asyncio.create_task(w.cycle())
            try:
                await self.await_entered(plan_enter)
                self.assertEqual(w.status()['activeCycle'],{'eligible':None,'processed':0})
                self.assertEqual(self.calls,[])
                plan_release.set()
                await self.await_entered(end_enter)
                self.assertTrue(w.status()['running'])
                self.assertEqual(w.status()['activeCycle'],{'eligible':1,'processed':1})
                self.assertEqual(self.calls,['one'])
                end_release.set()
                self.assertEqual(await asyncio.wait_for(task,5),1)
                self.assertIsNone(w.status()['activeCycle'])
                self.assertTrue(w.diagnostics()['cycles'][-1]['complete'])
            finally:
                plan_release.set();end_release.set()
                if not task.done():await asyncio.wait_for(task,5)
        self.assertEqual(await w.cycle(),0)
        self.assertIsNone(w.status()['activeCycle'])

    async def test_guard_blocked_status_no_progress_no_source(self):
        w=self.worker((RefreshJob('one',600,lambda:self.fail('unexpected Garmin job')),),available=lambda:False)
        self.assertFalse(w.request_refresh())
        self.assertEqual(await w.cycle(),0)
        self.assertFalse(w.status()['running'])
        self.assertEqual(w.status()['state'],'blocked')
        self.assertIsNone(w.status()['activeCycle'])
        self.assertFalse(self.path.exists())

    async def test_hrv_deferred_midnight_keeps_other_due_jobs_running(self):
        from datetime import date
        from types import SimpleNamespace
        from contextlib import nullcontext
        from studio_analytics import mcp_health_metrics as health
        source_day='2026-12-26';owner=('a'*64,'b'*64);calls=[]
        raw_tool='get_studio_dated_hrv_raw'
        def read(tool,args,expected):
            self.assertEqual((tool,args,expected),(raw_tool,{'date':source_day},owner))
            calls.append('hrv')
            return {'requestedDate':source_day,'hrvAvailability':'deferred','reason':'missing_summary'}
        mcp=SimpleNamespace(tools={raw_tool},refresh_permission=lambda:nullcontext(),current_producer=lambda:owner,
            marker=lambda:'lease',marker_current=lambda mark:mark=='lease',_validate_explicit_owner=lambda *args:None,
            stamps=lambda:('2026-12-26T00:00:00+01:00','2026-12-26T00:00:01+01:00'),read_bound=read)
        core=SimpleNamespace(iso_today=lambda:date.fromisoformat(source_day))
        job=health.make_job(core,mcp,lambda:owner,'hrv_raw',raw_tool)
        following=RefreshJob('zz_after_hrv',600,lambda:(calls.append('after'),Outcome('received'))[1])
        worker=self.worker((job,following))
        with patch.object(health,'capture_bound',side_effect=AssertionError('No archive write for undated value')):
            self.assertEqual(await worker.cycle(),2)
        self.assertEqual(calls,['hrv','after'])
        cycle=worker.diagnostics()['cycles'][-1]
        self.assertTrue(cycle['complete'])
        self.assertEqual((cycle['deferred'],cycle['received'],cycle['failed'],cycle['blocked']),(1,1,0,0))
