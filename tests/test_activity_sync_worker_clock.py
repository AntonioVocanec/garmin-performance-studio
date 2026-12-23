"""Synthetic user controls and the real asyncio worker; no Garmin and no server lifespan."""
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from threading import Lock
from unittest import TestCase
from unittest.mock import patch

from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient
import test_activity_sync as fixture
from studio_analytics.run_queue import History, register_history
from studio_analytics.activity_sync import ActivitySync, LIMIT, SPACING


class QueueEntryTests(TestCase):
    def setUp(self):
        self.f = fixture.SyncTests('test_spacing_pause_restart_budget')
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)

    def test_real_serve_precise_backlog_without_other_work(self):
        f=self.f
        f.now=1797897600+86400  # 00:00 UTC
        f.sync.started=f.now-91
        f.sync.scan_due=float('inf')
        # Continuously backlogged synthetic catalogue, with the current
        # producer contract (completed native read carries its UTC observation).
        received=[]
        f.sync.page=lambda raw,offset,stamp:received.append(stamp)
        starts=[]
        class SimulatedDatetime(datetime):
            @classmethod
            def now(cls,tz=None):
                return cls.fromtimestamp(f.now,tz)
        f.reader.read.side_effect=lambda *unused:starts.append(f.now)
        history=SimpleNamespace(sync=f.sync,monitor=None,predict=None,busy=Lock(),foreground=0,
                                resume_at=0,cooldown=lambda:0,full_archive=None,
                                state=lambda:{'enabled':False})
        history.tick=lambda:History.tick(history)
        finish=f.now+86400
        async def inline(fn):return fn()
        async def wait(awaitable,timeout):
            awaitable.close()
            self.assertGreater(timeout,0)
            f.now+=timeout
            if f.now>=finish:raise asyncio.CancelledError
            raise TimeoutError
        with patch('studio_analytics.run_queue.time',side_effect=lambda:f.now),patch(
                'asyncio.to_thread',new=inline),patch('asyncio.wait_for',new=wait),patch(
                'studio_analytics.activity_sync.datetime',new=SimulatedDatetime):
            with self.assertRaises(asyncio.CancelledError):asyncio.run(History.serve(history))
        self.assertEqual(len(starts),LIMIT)
        self.assertEqual(set(b-a for a,b in zip(starts,starts[1:])),{SPACING})
        self.assertEqual((starts[0],starts[-1]),(finish-86400,finish-SPACING))
        self.assertEqual(received,[datetime.fromtimestamp(t,timezone.utc).isoformat(timespec="microseconds")
                                   for t in starts])

    def test_ui_routes_97_slots_restart_two_tabs_and_one_dispatch(self):
        f=self.f
        f.send(f.page)
        f.sync.state['used']=97
        f.sync.save()
        deadline=f.sync.state['nextActivity']
        f.start()
        self.assertEqual(f.sync.state['nextActivity'],deadline)
        self.assertEqual(f.sync.status()['used'],97)
        history=f.history
        history.status=lambda now:{'ok':True}
        history.sync=f.sync
        app=FastAPI()
        router=APIRouter(prefix='/api/analytics')
        register_history(router,history,lambda *_:None)  # Auth/origin has separate route tests.
        app.include_router(router)
        for tab in (TestClient(app),TestClient(app)):
            for action in ('resume','check'):
                r=tab.post('/api/analytics/activity-sync',json={'action':action})
                self.assertEqual(r.json()['activitySync']['used'],97)
            self.assertEqual(tab.get('/api/analytics/run-history').json()['activitySync']['used'],97)
        f.reader.read.assert_called_once()
        f.now=deadline-.01
        f.sync.tick()
        f.reader.read.assert_called_once()
        f.now=deadline
        f.sync.tick()
        f.sync.tick()
        self.assertEqual((f.reader.read.call_count,f.sync.status()['used']),(2,98))

    def test_bad_elapsed_preserves_wall_and_count_waits_full_elapsed_spacing(self):
        f=self.f
        f.send(f.page)
        for marker in ('broken',False,float('nan'),float('inf'),-5,10**40):
            with self.subTest(marker=type(marker).__name__):
                f.sync.state.update(used=97,nextActivity=f.now+50,nextActivityElapsed=marker)
                f.sync.save(); oldwall=f.sync.state['nextActivity']
                elapsed=[50000.]
                with patch('studio_analytics.activity_sync.monotonic',side_effect=lambda:elapsed[0]), patch(
                        'studio_analytics.activity_sync.time',side_effect=lambda:f.now):
                    f.sync=ActivitySync(f.history,lambda:True)
                    self.assertEqual((f.sync.state['nextActivity'],f.sync.state['used']),(oldwall,97))
                    before=f.reader.read.call_count
                    f.now+=500
                    elapsed[0]+=SPACING-.001
                    f.sync.tick()
                    self.assertEqual(f.reader.read.call_count,before)
                    elapsed[0]+=.001
                    f.sync.tick()
                    self.assertEqual(f.reader.read.call_count,before+1)

    def test_os_monotonic_reset_keeps_wall_and_waits_at_most_one_extra_spacing(self):
        f=self.f
        f.send(f.page)
        f.sync.state.update(used=97,nextActivityElapsed=1000000+SPACING)
        f.sync.save()
        oldwall=f.sync.state['nextActivity']
        elapsed=[2.]
        with patch('studio_analytics.activity_sync.monotonic',side_effect=lambda:elapsed[0]), patch(
                'studio_analytics.activity_sync.time',side_effect=lambda:f.now):
            f.now+=10000
            f.sync=ActivitySync(f.history,lambda:True)
            self.assertEqual((f.sync.state['nextActivity'],f.sync.state['used']),(oldwall,97))
            elapsed[0]+=SPACING-.125
            f.sync.tick()
            self.assertEqual(f.reader.read.call_count,1)
            elapsed[0]+=.125
            f.sync.tick()
            self.assertEqual((f.reader.read.call_count,f.sync.state['used']),(2,98))

    def test_optional_corrupt_ledger_refuses_source_without_blocking_start_or_altering_queue(self):
        import server
        f=self.f; f.send(f.page)
        f.sync.state['used']=97; f.sync.save(); saved=f.sync.state['nextActivity']
        f.history.full_archive._path().write_text('{','utf-8')
        with patch.dict(server._source_limits,{},clear=True):
            f.core._limit=server._limit
            f.history.cooldown=lambda:server._cooldown('garmin:activity-service')
            with self.assertLogs('studio_analytics.activity_sync',level='WARNING'): f.start()
            self.assertEqual((f.sync.status()['used'],f.sync.state['nextActivity']),(97,saved))
            self.assertGreater(f.history.cooldown(),86400)
            f.now+=7200; f.sync.control('resume');f.sync.control('check');f.sync.tick()
            self.assertEqual(f.reader.read.call_count,1)
            self.assertEqual(f.history.full_archive._path().read_text('utf-8'),'{')

    def test_extreme_rate_wait_survives_real_core_restart_and_does_not_wrap(self):
        import server
        from garmin_reads import UNBOUNDED_HOLD
        from studio_analytics.run_history_native_guard import NativeHold,_rate_wait
        f=self.f; f.core._limit=server._limit
        for header in ['9'*311,'9'*4500,10**400]:
            self.assertEqual(_rate_wait(header),UNBOUNDED_HOLD)
        for header in ('-1','NaN',float('nan'),float('inf'),-5,True):
            self.assertEqual(_rate_wait(header),1800)
        self.assertEqual(_rate_wait('0'*400+'3601'),3601)
        with patch.dict(server._source_limits,{},clear=True):
            f.send(NativeHold(429,'http', '9'*311))
            self.assertGreater(server._cooldown('garmin:activity-service'),86400)
            self.assertEqual(f.sync.state['until'],f.now+UNBOUNDED_HOLD)
            server._source_limits.clear()
            f.start()
            self.assertGreater(server._cooldown('garmin:activity-service'),86400)
            f.now+=86400; f.sync.control('check'); f.sync.tick()
            self.assertEqual(f.reader.read.call_count,1)

    def test_stronger_second_source_wait_extends_but_shorter_cannot_shorten(self):
        import server
        with patch.dict(server._source_limits,{},clear=True),patch.object(server.time,'monotonic',return_value=10):
            server._limit('test',1800);server._limit('test','86400')
            self.assertEqual(server._cooldown('test'),86400)
            server._limit('test',1800);server._limit('test',None)
            self.assertEqual(server._cooldown('test'),86400)
            server._limit('test','9'*4500)
            self.assertGreater(server._cooldown('test'),86400)

    def test_explicit_restriction_outlives_wall_correction_and_budget_reason_across_restart(self):
        import server
        from studio_analytics.run_history_native_guard import NativeHold
        f=self.f
        wall=[f.now]; elapsed=[50000.]
        with patch.dict(server._source_limits,{},clear=True),patch(
                'studio_analytics.activity_sync.monotonic',side_effect=lambda:elapsed[0]),patch(
                    'studio_analytics.activity_sync.time',side_effect=lambda:wall[0]),patch.object(
                        server.time,'monotonic',side_effect=lambda:elapsed[0]):
            f.core._limit=server._limit
            f.history.cooldown=lambda:server._cooldown('garmin:activity-service')
            f.sync=ActivitySync(f.history,lambda:True)
            f.sync.state.update(used=255,day=f.sync.day())
            wall[0]+=91;elapsed[0]+=91
            f.reader.read.side_effect=NativeHold(429,'http',7200)
            f.sync.tick()
            self.assertEqual((f.reader.read.call_count,f.sync.state['used']),(1,256))
            wall[0]+=8000;elapsed[0]+=100
            f.sync.tick()  # May now show budget; independent source wait must survive.
            f.sync.save(); server._source_limits.clear()
            f.sync=ActivitySync(f.history,lambda:True)
            self.assertEqual(f.history.cooldown(),7100)
            f.sync.control('resume');f.sync.control('check');f.sync.tick()
            self.assertEqual(f.reader.read.call_count,1)

    def test_legacy_rate_hold_cannot_resume_after_wall_jump_alone(self):
        from test_full_run_archive import FullArchiveTests
        from studio_analytics.run_history_native_guard import NativeHold
        h=FullArchiveTests('test_auth_and_rate_stop_no_retry_on_restart');h.setUp()
        self.addCleanup(h.doCleanups)
        h.batch.control('start')
        elapsed=[50000.]
        h.batch.elapsed=lambda:elapsed[0]
        with patch.object(h.reader,'read',side_effect=NativeHold(429,'http',7200)) as read:
            h.batch.tick()
            h.now+=7201;elapsed[0]+=100
            h.batch=h.restart();h.batch.elapsed=lambda:elapsed[0]
            self.assertEqual(h.batch.control('resume')['state'],'held')
            self.assertFalse(h.batch.tick())
            self.assertEqual(read.call_count,1)
            elapsed[0]+=7100
            self.assertEqual(h.batch.control('resume')['state'],'running')
