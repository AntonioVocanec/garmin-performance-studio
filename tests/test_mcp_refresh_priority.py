"""Synthetic scheduler, local receipts and bounded hints. No installed client."""
import asyncio
import json
from pathlib import Path
import tempfile
import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome
from studio_analytics.mcp_tool_freshness import ToolFreshness, TOOLS


class Orders(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def registry(self, name, keys, *, blocked=None, binding=None, hint=None):
        calls = []
        self.now = 1800000000
        async def wait(seconds):
            self.now += seconds
            await asyncio.sleep(0)
        def run(key):
            calls.append((key, self.now-1800000000))
            if hint:
                hint(worker, len(calls))
            return Outcome('blocked' if key == blocked else 'received')
        worker = ServerRefresh(self.root/name, [RefreshJob(k,600,lambda k=k: run(k)) for k in keys],
                enabled=True, initial_delay=0, available=lambda:True,
                binding_ready=(lambda:bool(calls)) if binding else None,
                binding_keys={'daily_summary'} if binding else (),
                clock=lambda:self.now, monotonic=lambda:self.now-1800000000, sleep=wait)
        return worker,calls

    async def test_passive_dependencies_publish_without_adding_hints_or_admitting_work(self):
        # A late readiness reading can supply Recovery Time without changing a FIT row.
        dependencies = {
            'activity': ('readiness_scores', 'profile_body', 'hill_score', 'sleep', 'hrv_raw', 'daily_summary'),
            'overview': ('training_status_load', 'vo2max'),
            'training': ('sleep', 'hrv_raw', 'daily_summary', 'endurance_score', 'running_tolerance'),
            'hill': ('vo2max',),
        }
        keys = sorted({key for group in TOOLS.values() for key in group})
        worker, calls = self.registry('observations', keys)
        app = FastAPI()
        app.state.mcp_refresh = worker
        app.add_middleware(ToolFreshness)

        @app.get('/api/source-refresh')
        def status():
            return worker.status()

        with TestClient(app) as client:
            for tool, extra in dependencies.items():
                worker._interest.clear()
                def status_for_tool(mode='revision'):
                    response = client.get('/api/source-refresh', headers={
                        'X-Studio-Tool': tool, 'X-Studio-Tool-Mode': mode, 'Sec-Fetch-Site': 'same-origin'})
                    return int(response.headers['X-Studio-Revision'].split('/')[0])
                previous = status_for_tool()
                self.assertFalse(worker._interest)
                for key in extra:
                    worker._publish((key,))
                    latest = status_for_tool()
                    self.assertGreater(latest, previous, (tool, key))
                    previous = latest
                worker._publish(('ecg_listing',))
                self.assertEqual(status_for_tool('hint'), previous)
                self.assertEqual(set(worker._interest), set(TOOLS[tool]))
        self.assertFalse(worker.status()['pending'])
        self.assertEqual(calls, [])
        self.assertFalse(worker.path.exists())

    async def test_same_jobs_same_spacing_quicker_requested_result(self):
        keys = sorted({key for group in TOOLS.values() for key in group})
        self.assertEqual(len(keys),29)
        times=[]
        for name in ('baseline','priority'):
            worker,calls = self.registry(name, keys)
            if name == 'priority':
                for _ in range(100):
                    original=worker.observe(TOOLS['vo2'])
                self.assertEqual(len(worker._interest),2)
                self.assertFalse(worker.status()['pending'])
                self.assertFalse(worker.path.exists())
            self.assertEqual(await worker.cycle(),29)
            self.assertEqual(sorted(k for k,t in calls),keys)
            self.assertEqual([t for k,t in calls],list(range(0,29*30,30)))
            times.append(dict(calls)['vo2max'])
            if name == 'priority':
                self.assertNotEqual(original[0],worker.observe(TOOLS['vo2'])[0])
            self.assertEqual(len(json.loads(worker.path.read_text())['jobs']),29)
        self.assertEqual(times,[keys.index('vo2max')*30,0])

    async def test_demand_during_cycle_is_bounded_and_preserves_oldest(self):
        keys=['alpha','beta','gamma','heart_rate','sleep','steps','stress_battery']
        worker,calls=self.registry('active',keys,hint=lambda w,n:w.observe(TOOLS['overview']))
        self.assertEqual(await worker.cycle(),7)
        self.assertEqual([k for k,t in calls],['alpha','sleep','heart_rate','beta','stress_battery','steps','gamma'])

    async def test_never_advances_future_or_retry_even_with_interest(self):
        worker,calls=self.registry('holds',['alpha','beta','vo2max','hill_score'])
        t=self.now
        seed={'schema':1,'savedAt':t,'nextAt':t,'manualAfter':t,'jobs':{
            'vo2max':dict(dueAt=t+120,manualAfter=t+60,state='received'),
            'hill_score':dict(dueAt=t+900,manualAfter=t+900,state='failed')}}
        worker.path.write_text(json.dumps(seed))
        worker.observe(('vo2max','hill_score'))
        self.assertEqual(await worker.cycle(),3)
        self.assertEqual(calls,[('alpha',0),('beta',30),('vo2max',120)])
        self.assertEqual(json.loads(worker.path.read_text())['jobs']['hill_score'],seed['jobs']['hill_score'])

    async def test_cold_binding_first_and_guard_stops(self):
        worker,calls=self.registry('cold',['daily_summary','heart_rate','hill_score'],binding=True,blocked='hill_score')
        stamp=worker.observe(TOOLS['hill'])[0]
        self.assertEqual(await worker.cycle(),2)
        self.assertEqual(calls,[('daily_summary',0),('hill_score',30)])
        self.assertEqual(stamp,worker.observe(TOOLS['hill'])[0])

    async def test_priority_does_not_break_ecg_dependency(self):
        worker,calls=self.registry('ecg',['alpha','ecg_listing','ecg_waveform'])
        worker.observe(TOOLS['ecg'])
        await worker.cycle()
        self.assertEqual([k for k,t in calls],['ecg_listing','ecg_waveform','alpha'])

    async def test_local_get_is_passive_bounded_and_pause_safe(self):
        worker,calls=self.registry('http',['hill_score','heart_rate'])
        app=FastAPI()
        app.state.mcp_refresh=worker
        app.add_middleware(ToolFreshness)
        @app.get('/api/source-refresh')
        def status():
            return worker.status()
        with TestClient(app) as client:
            def get(tool,site='same-origin'):
                return client.get('/api/source-refresh',headers={'X-Studio-Tool':tool,'Sec-Fetch-Site':site})
            for bad in (get('unknown'), get('hill','cross-site'),get('vo2')):
                self.assertNotIn('X-Studio-Revision',bad.headers)
            self.assertEqual(worker._interest,{})
            worker.request_pause()
            self.assertIn('X-Studio-Revision',get('hill').headers)
            self.assertEqual(worker._interest,{})
            self.assertEqual(await worker.cycle(),0)
            worker.resume()
            self.assertFalse(get('hill').json()['pending'])
            self.assertEqual(calls,[])
            await worker.cycle()
            self.assertEqual(calls[0],('hill_score',0))
            self.assertTrue(worker.request_pause())
            self.now+=601
            worker.resume()
            await worker.cycle()
            self.assertEqual(len(calls),4)

    async def test_only_durable_empty_changes_advance_the_tool_stamp(self):
        for key in ('running_hr_zones','recent_activity','ecg_waveform','prior_summary'):
            worker, _ = self.registry('empty-'+key,[key])
            worker.jobs[key] = RefreshJob(key,600,lambda:Outcome('empty'))
            start=worker.observe((key,))
            self.assertEqual(await worker.cycle(),1)
            end=worker.observe((key,))
            self.assertEqual(start[0],start[2])
            self.assertEqual(end[0],end[2])
            self.assertEqual(end[0] != start[0],key in ('running_hr_zones','recent_activity'))

    async def test_stamps_tell_a_shared_profile_read_from_a_later_ecg_publication(self):
        worker, _=self.registry('receipt',['weight','ecg_listing'],hint=None)
        before=worker.observe(TOOLS['profile'])
        await worker.cycle()
        after=worker.observe(TOOLS['ecg'])
        self.assertGreater(after[0],before[2])
        self.assertEqual(after[0],after[2])
        self.assertLess(worker.observe(TOOLS['profile'])[0],after[0])

    async def test_expired_interest_cannot_displace_the_oldest_job(self):
        worker, calls=self.registry('expired',['alpha','vo2max'])
        worker.observe(TOOLS['vo2'])
        self.now+=601
        await worker.cycle()
        self.assertEqual(calls,[('alpha',601),('vo2max',631)])


    async def test_oldest_slot_respects_a_ready_list_before_its_detail(self):
        keys = ['ecg_listing','ecg_waveform','daily_summary','prior_summary','sleep','heart_rate']
        worker, calls = self.registry('dependencies',keys)
        now = self.now
        seed = {'schema':1,'savedAt':now,'nextAt':now,'manualAfter':now,'jobs':{
            key:dict(dueAt=now-age,manualAfter=now-age,state='received')
            for key, age in zip(keys,(5,50,6,40,4,3))}}
        worker.path.write_text(json.dumps(seed))
        worker.observe(('sleep','heart_rate'))
        await worker.cycle()
        self.assertEqual([k for k,t in calls],
            ['sleep','heart_rate','ecg_listing','ecg_waveform','daily_summary','prior_summary'])
        self.assertEqual([t for k,t in calls],list(range(0,180,30)))

    async def test_future_list_cannot_displace_a_ready_job(self):
        worker, calls = self.registry('future-dependency',['ecg_listing','ecg_waveform','alpha'])
        t = self.now
        worker.path.write_text(json.dumps({'schema':1,'savedAt':t,'nextAt':t,'manualAfter':t,'jobs':{
            'ecg_listing':dict(dueAt=t+240,manualAfter=t+240,state='received')}}))
        worker.observe(TOOLS['ecg'])
        await worker.cycle()
        self.assertEqual(calls,[('ecg_waveform',0),('alpha',30),('ecg_listing',240)])
