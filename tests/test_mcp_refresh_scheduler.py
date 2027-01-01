import asyncio
from contextlib import contextmanager
from datetime import date
import json
from pathlib import Path
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome, CHECK_INTERVAL, DISPATCH_GAP


class Clock:
    def __init__(self):
        self.wall, self.mono = 1800000000., 0.
    def advance(self, interval):
        self.wall += interval
        self.mono += interval
    async def sleep(self, interval):
        self.advance(interval)
        await asyncio.sleep(0)


class Schedule(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup)
        self.path = Path(d.name)/'synthetic-refresh.json'
        self.clock = Clock(); self.calls=[]; self.available=True
    def service(self, jobs=None, **kw):
        if jobs is None:
            jobs = tuple(RefreshJob(k,600,lambda k=k:self.record(k)) for k in ('alpha','beta','gamma'))
        return ServerRefresh(self.path,jobs,enabled=kw.pop('enabled',True),available=lambda:self.available,
            clock=lambda:self.clock.wall,monotonic=lambda:self.clock.mono,sleep=self.clock.sleep,initial_delay=kw.pop('initial_delay',0),**kw)
    def record(self, name):
        self.calls.append((name,self.clock.mono))
        return Outcome('received')
    async def test_full_registry_paced_manual_reset_no_old_timer(self):
        jobs=tuple(RefreshJob(f'source_{i:02}',600,lambda i=i:self.record(i)) for i in range(7))
        refresh=self.service(jobs)
        self.assertEqual(await refresh.cycle(),7)
        self.assertEqual(self.calls,[(i,i*30) for i in range(7)])
        self.clock.advance(420-self.clock.mono)
        self.assertTrue(refresh.request_refresh())
        self.assertFalse(refresh.request_refresh())
        self.assertEqual(await refresh.cycle(),7)
        self.assertEqual(self.calls[7:],[(i,420+i*30) for i in range(7)])
        self.assertEqual(await refresh.cycle(),0) # old nominal 600s checkpoint
        self.clock.advance(1020-self.clock.mono)
        self.assertEqual(await refresh.cycle(),7)
        self.assertEqual(self.calls[14:],[(i,1020+i*30) for i in range(7)])
    async def test_nonzero_provider_runtime_no_empty_20_minute_cycle(self):
        def read(name):
            self.calls.append((name,self.clock.mono));self.clock.advance(5)
            return Outcome('received')
        jobs=tuple(RefreshJob(k,600,lambda k=k:read(k)) for k in ('alpha','beta','gamma'))
        refresh=self.service(jobs)
        self.assertEqual(await refresh.cycle(),3)
        self.clock.advance(600-self.clock.mono)
        # All three completion-based deadlines are slightly in the future at
        # this checkpoint; the same paced package must still run this cycle.
        self.assertEqual(await refresh.cycle(),3)
        self.assertEqual(self.calls,[('alpha',0),('beta',30),('gamma',60),
                                     ('alpha',605),('beta',635),('gamma',665)])
    async def test_no_browser_needed_passive_status_no_dispatch_disabled(self):
        refresh=self.service(enabled=False)
        for _ in range(15):
            self.assertFalse(refresh.status()['enabled']); self.assertFalse(refresh.request_refresh())
            self.assertEqual(await refresh.cycle(),0)
        self.assertFalse(self.path.exists()); self.assertEqual(self.calls,[])
        refresh=self.service()
        for _ in range(20):self.assertFalse(refresh.status()['running'])
        self.assertEqual(self.calls,[])
        self.assertEqual(await refresh.cycle(),3) # server tick, no page or POST
    async def test_restart_due_state_no_duplicate_and_no_catchup(self):
        await self.service().cycle()
        self.clock.advance(180)
        fresh=self.service()
        self.assertEqual(await fresh.cycle(),0); self.assertEqual(len(self.calls),3)
        self.clock.advance(5*86400)
        self.assertEqual(await fresh.cycle(),3); self.assertEqual(len(self.calls),6)
        self.assertEqual(await fresh.cycle(),0)
    async def test_backward_wall_rebase_persisted_forward_no_burst(self):
        await self.service().cycle()
        self.clock.wall-=3600
        fresh=self.service()
        self.assertEqual(await fresh.cycle(),0)
        self.clock.advance(600)
        self.assertEqual(await fresh.cycle(),3)
        self.clock.wall+=86400
        self.assertEqual(await fresh.cycle(),0) # monotonic minimum still protects
    async def test_refusal_stops_batch_and_manual_cannot_override_hold(self):
        def stop():
            self.calls.append(('first',self.clock.mono)); self.available=False
            return Outcome('blocked',7200)
        jobs=(RefreshJob('first',600,stop),RefreshJob('second',600,lambda:self.record('second')))
        refresh=self.service(jobs)
        self.assertEqual(await refresh.cycle(),1)
        self.clock.advance(420)
        self.assertFalse(refresh.request_refresh())
        self.clock.advance(600)
        self.assertEqual(await self.service(jobs).cycle(),0)
        self.assertEqual(len(self.calls),1)
        self.available=True
        fresh=self.service(jobs); self.assertTrue(fresh.request_refresh())
        self.assertEqual(await fresh.cycle(),1)
        self.assertEqual([x[0] for x in self.calls],['first','second'])
        row=json.loads(self.path.read_text())['jobs']['first']
        self.assertEqual(row['state'],'blocked'); self.assertEqual(row['dueAt'],1800007200)
    async def test_partial_failure_and_interrupted_admission_never_force(self):
        def fail():
            self.calls.append(('failed',self.clock.mono)); raise TimeoutError('must not leak')
        jobs=(RefreshJob('first',600,fail),)
        await self.service(jobs).cycle()
        self.clock.advance(420)
        fresh=self.service(jobs); self.assertTrue(fresh.request_refresh())
        self.assertEqual(await fresh.cycle(),0)
        state=json.loads(self.path.read_text());self.assertNotIn('must not leak',self.path.read_text())
        state['jobs']['first']['state']='admitted';self.path.write_text(json.dumps(state))
        self.clock.advance(120)
        fresh=self.service(jobs);fresh.request_refresh()
        self.assertEqual(await fresh.cycle(),0); self.assertEqual(len(self.calls),1)
    async def test_prior_hold_survives_restart_and_manual_refresh(self):
        from zoneinfo import ZoneInfo
        from studio_analytics.mcp_refresh_jobs import _defer_prior
        core = SimpleNamespace(LOCAL_TZ=ZoneInfo('Europe/Zagreb'))
        def partial():
            self.calls.append(self.clock.mono)
            return _defer_prior(core, '2025-03-29', '2025-03-30T00:00:00+01:00')
        jobs = (RefreshJob('prior_summary', 600, partial),)
        self.assertEqual(await self.service(jobs).cycle(), 1)
        self.clock.advance(3600)
        fresh = self.service(jobs)
        self.assertTrue(fresh.request_refresh())
        self.assertEqual(await fresh.cycle(), 0)
        self.clock.advance(4*3600)
        self.assertEqual(await fresh.cycle(), 1)
        self.assertEqual(self.calls, [0, 5*3600])

    async def test_invalid_or_unwritable_due_file_never_dispatch(self):
        self.path.write_text('{')
        refresh=self.service()
        self.assertEqual(await refresh.cycle(),0)
        self.assertEqual(refresh.status()['state'],'state_unavailable')
        self.assertEqual(self.path.read_text(),'{');self.assertEqual(self.calls,[])
        self.path=self.path.parent/'missing'/'state.json'
        self.assertEqual(await self.service().cycle(),0);self.assertEqual(self.calls,[])
    async def test_two_tabs_active_job_and_overlap_after_restart(self):
        entered=threading.Event(); release=threading.Event();self.addCleanup(release.set)
        def slow():
            self.calls.append(('slow',self.clock.mono));entered.set();release.wait(5);return Outcome('received')
        jobs=(RefreshJob('slow',600,slow),)
        refresh=self.service(jobs); task=asyncio.create_task(refresh.cycle())
        self.assertTrue(await asyncio.to_thread(entered.wait,3))
        self.assertTrue(refresh.status()['running'])
        self.assertFalse(refresh.request_refresh());self.assertFalse(refresh.request_refresh())
        self.assertEqual(await refresh.cycle(),0)
        self.assertEqual(await self.service(jobs).cycle(),0)
        release.set();self.assertEqual(await task,1);self.assertEqual(len(self.calls),1)
    async def test_shutdown_drains_admitted_thread(self):
        entered=threading.Event(); release=threading.Event();self.addCleanup(release.set)
        def slow():
            entered.set();release.wait(5);return Outcome('received')
        refresh=self.service((RefreshJob('slow',600,slow),));job=asyncio.create_task(refresh.cycle())
        self.assertTrue(await asyncio.to_thread(entered.wait,3));job.cancel();await asyncio.sleep(.03)
        self.assertFalse(job.done());release.set()
        with self.assertRaises(asyncio.CancelledError):await job
        self.assertEqual(json.loads(self.path.read_text())['jobs']['slow']['state'],'received')
    async def test_pause_idle_preserves_accepted_manual_and_disabled(self):
        refresh=self.service(initial_delay=600)
        self.assertTrue(refresh.request_refresh())
        self.assertTrue(refresh.request_pause());self.assertTrue(refresh.request_pause())
        self.assertTrue(refresh.status()['paused']);self.assertTrue(refresh.status()['pending'])
        self.assertFalse(refresh.request_refresh());self.assertEqual(await refresh.cycle(),0)
        self.assertFalse(self.path.exists());self.assertEqual(self.calls,[])
        refresh.resume();refresh.resume()
        self.assertFalse(refresh.status()['paused']);self.assertEqual(await refresh.cycle(),3)
        self.assertEqual(await refresh.cycle(),0)
        disabled=self.service(enabled=False)
        disabled.request_pause();disabled.resume()
        self.assertFalse(disabled.status()['enabled']);self.assertEqual(await disabled.cycle(),0)

    async def test_pause_drains_admitted_cycle_without_optional_history(self):
        entered=threading.Event();release=threading.Event();self.addCleanup(release.set)
        def slow():
            entered.set();release.wait(5);return self.record('slow')
        tail=[]
        jobs=(RefreshJob('a_slow',600,slow),RefreshJob('b_current',600,lambda:self.record('current')))
        refresh=self.service(jobs,idle_tail_ready=lambda:True,idle_tail=lambda deadline:tail.append(deadline))
        task=asyncio.create_task(refresh.cycle())
        self.assertTrue(await asyncio.to_thread(entered.wait,3))
        self.assertFalse(refresh.request_pause());self.assertTrue(refresh.status()['pauseRequested'])
        self.assertFalse(refresh.status()['paused']);self.assertFalse(refresh.request_refresh())
        release.set();self.assertEqual(await task,2)
        self.assertTrue(refresh.status()['paused']);self.assertEqual(tail,[])
        self.assertEqual([x[0] for x in self.calls],['slow','current'])
        before=self.path.read_bytes();self.clock.advance(1200)
        self.assertEqual(await refresh.cycle(),0);self.assertEqual(self.path.read_bytes(),before)
        refresh.resume();self.assertEqual(await refresh.cycle(),2)
        self.assertEqual(await refresh.cycle(),0) # no catch-up batch

    async def test_pause_resume_does_not_override_provider_hold(self):
        refresh=self.service((RefreshJob('held',600,lambda:(self.record('held'),Outcome('blocked',7200))[1]),))
        self.assertEqual(await refresh.cycle(),1);before=self.path.read_bytes()
        self.assertTrue(refresh.request_pause());self.clock.advance(600)
        self.assertEqual(await refresh.cycle(),0);self.assertEqual(self.path.read_bytes(),before)
        refresh.resume();self.assertTrue(refresh.request_refresh())
        self.assertEqual(await refresh.cycle(),0);self.assertEqual(len(self.calls),1)
        restarted=self.service((RefreshJob('held',600,lambda:self.record('held')),))
        self.assertTrue(restarted.request_refresh());self.assertEqual(await restarted.cycle(),0)
        self.assertEqual(len(self.calls),1)

    async def test_paused_lifecycle_waits_without_polling_and_resumes(self):
        ran=threading.Event();closed=asyncio.Event();refresh=self.service((RefreshJob('only',600,
            lambda:(ran.set(),Outcome('received'))[1]),))
        refresh.request_pause();task=asyncio.create_task(refresh.serve_until(closed))
        with patch.object(refresh,'cycle',wraps=refresh.cycle) as cycle:
            await asyncio.sleep(.06);self.assertLessEqual(cycle.await_count,1)
        self.assertFalse(ran.is_set());self.assertTrue(refresh.status()['paused'])
        refresh.resume();self.assertTrue(await asyncio.to_thread(ran.wait,3))
        closed.set();await asyncio.wait_for(task,2)
        self.assertFalse(refresh.status()['running'])

    async def test_initial_startup_waits_600_or_one_explicit_manual(self):
        refresh=self.service(initial_delay=600)
        self.assertEqual(await refresh.cycle(),0)
        self.clock.advance(599);self.assertEqual(await refresh.cycle(),0)
        self.clock.advance(1);self.assertEqual(await refresh.cycle(),3)
        other=self.path.parent/'new-release-state.json';self.path=other
        refresh=self.service(initial_delay=600)
        self.assertTrue(refresh.request_refresh());self.assertEqual(await refresh.cycle(),3)
    async def test_existing_mcp_lifecycle_runs_without_browser_and_stops(self):
        ran=threading.Event();closed=asyncio.Event();refresh=self.service((RefreshJob('only',600,
            lambda:(ran.set(),Outcome('received'))[1]),))
        task=asyncio.create_task(refresh.serve_until(closed))
        self.assertTrue(await asyncio.to_thread(ran.wait,3));closed.set()
        await asyncio.wait_for(task,2)
        self.assertFalse(refresh.status()['running'])


class Api(unittest.TestCase):
    def test_passive_get_never_admits_manual_post_same_origin_coalesced(self):
        from fastapi.testclient import TestClient
        import app
        with tempfile.TemporaryDirectory() as d:
            refresh=ServerRefresh(Path(d)/'state.json',(RefreshJob('one',600,lambda:self.fail('Unexpected source read')),),enabled=True,available=lambda:True)
            with patch.object(app.app.state,'mcp_refresh',refresh,create=True):
                client=TestClient(app.app)
                for _ in range(4):
                    getter=client.get('/api/source-refresh')
                    self.assertTrue(getter.json()['enabled']);self.assertFalse(getter.json()['pending'])
                    self.assertEqual(getter.headers['cache-control'],'private, no-store')
                self.assertEqual(client.post('/api/source-refresh',json={},headers={'sec-fetch-site':'cross-site'}).status_code,403)
                self.assertEqual(client.post('/api/source-refresh',data={}).status_code,403)
                self.assertTrue(client.post('/api/source-refresh',json={},headers={'sec-fetch-site':'same-origin'}).json()['accepted'])
                self.assertFalse(client.post('/api/source-refresh',json={}).json()['accepted'])
                self.assertTrue(client.get('/api/source-refresh').json()['pending'])
                self.assertFalse(refresh.path.exists())


class Vo2Registration(unittest.TestCase):
    def test_permission_and_same_generation_real_local_writer(self):
        from studio_analytics import period_archive_retention as r, vo2_dated_archive as v, vo2_reported as reported
        from studio_analytics.mcp_refresh_jobs import vo2_job
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d);db=folder/'test.sqlite';owner='b'*64
            (folder/r.BIND).write_bytes(r._binding(db,owner));scope=r.checked_bound_scope(folder,db,{'account':owner})
            v.store(folder/v.private_destination().name,[v._row('2026-12-22',52,52,v.NATIVE)])
            test=self
            class MCP:
                tools={'get_vo2max_trend'}; generation=1; permission=False; leased=False; stale=False; reads=0
                @contextmanager
                def refresh_permission(self):
                    self.permission=True
                    try:yield
                    finally:self.permission=False
                def read_bound(self,tool,args,expected):
                    test.assertTrue(self.permission);test.assertEqual(expected,scope);self.reads+=1
                    test.assertEqual(args,dict(start_date='2026-12-22',end_date='2026-12-24',sport='running'))
                    return dict(**args,trend=[dict(date='2026-12-23',vo2_max=52,source='get_max_metrics',
                        carried_forward=True,source_date='2026-12-22')])
                def marker(self):return (1,scope)
                def marker_current(self,marker):return marker==(self.generation,scope)
                @contextmanager
                def producer_lease(self,expected):
                    self.leased=True
                    if self.stale:self.generation=2
                    try:yield
                    finally:self.leased=False
                def current_producer(self):
                    return scope if self.generation==1 else None
            mcp=MCP();core=SimpleNamespace(ARCHIVE_PATH=db,iso_today=lambda:date(2026,12,24))
            with patch.object(r,'root',return_value=folder):
                job=vo2_job(core,mcp,lambda:scope)
                self.assertEqual(job.run().state,'received')
                data=reported.load(folder/reported.FILE,owner)
                self.assertEqual(set(data),{'2026-12-23'});self.assertTrue(data['2026-12-23']['carriedForward'])
                self.assertNotIn('2026-12-24',data);before=(folder/reported.FILE).read_bytes()
                mcp.stale=True; self.assertEqual(job.run().state,'blocked'); self.assertEqual((folder/reported.FILE).read_bytes(),before)
                mcp.tools=set();self.assertEqual(job.run().state,'deferred');self.assertEqual(mcp.reads,2)
                self.assertFalse(mcp.permission); self.assertFalse(mcp.leased)
                # Explicit same-owner current producer, not permission to repair an absent native file.
                mcp.tools={'get_vo2max_trend'};mcp.stale=False;mcp.generation=1
                native=folder/v.private_destination().name;original=native.read_bytes();native.rename(folder/'kept-native.json')
                self.assertEqual(job.run().state,'deferred');self.assertEqual(mcp.reads,2)
                native.write_text('{',encoding='utf-8')
                self.assertEqual(job.run().state,'deferred');self.assertEqual(native.read_text(),'{');self.assertEqual(mcp.reads,2)
                self.assertEqual((folder/'kept-native.json').read_bytes(),original)
                self.assertEqual((folder/reported.FILE).read_bytes(),before)
                (folder/r.BIND).write_bytes(r._binding(db,'a'*64))
                self.assertEqual(job.run().state,'blocked');self.assertEqual(mcp.reads,2)

class DailyRegistry(unittest.TestCase):
    def test_partial_prior_preserves_both_stores_until_one_coherent_response(self):
        from contextlib import nullcontext
        from hashlib import sha256
        from unittest.mock import Mock
        import server as core
        from studio_analytics import daily_source_archive as archive, health, mcp_refresh_jobs as jobs
        from studio_analytics import period_archive_retention as r

        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        db = folder/'energy.sqlite'
        owner = sha256(b'123').hexdigest()
        (folder/r.BIND).write_bytes(r._binding(db, owner))
        scope = r.checked_bound_scope(folder, db, {'account': owner})
        self.enterContext(patch.object(r, 'root', return_value=folder))
        self.enterContext(patch.multiple(core, ARCHIVE_PATH=db, iso_today=lambda: date(2025, 10, 26)))
        sqlite = self.enterContext(patch.object(health, 'store_mcp_day', return_value=True))
        day = '2025-10-25'

        def save(target, stamp, **values):
            archive.save_day(folder, db, scope, day=target, source_date=target, source='dailySummaries',
                             producer='mcp', values=values, requested_at=stamp, fetched_at=stamp, zone=core.LOCAL_TZ)

        for n in (18, 19, 20):
            save(f'2025-10-{n}', f'2025-10-{n+1}T08:00:00Z', restingCalories=1800)
        save(day, '2025-10-25T22:02:00Z', restingCalories=300, activeCalories=0, totalCalories=300)
        before = jobs._prior_candidates(core, scope, day)
        self.assertTrue(jobs._needs_prior_summary(core, scope, day))
        raw = dict(calendarDate=day, userProfileId=123, activeKilocalories=0, bmrKilocalories=1800,
                   totalKilocalories=1801)
        mcp = Mock(tools={'get_user_summary'})
        mcp.refresh_permission.return_value = mcp.producer_lease.return_value = nullcontext()
        mcp.current_producer.return_value = scope
        mcp.marker_current.return_value = True
        mcp.stamps.return_value = ('2025-10-26T09:14:00Z', '2025-10-26T09:15:00Z')
        job = jobs.daily_job(core, mcp, lambda: scope, 'prior_summary', 'get_user_summary', prior=True)
        for changes in (dict(activeKilocalories=None), dict(bmrKilocalories=0, totalKilocalories=0),
                        dict(totalKilocalories=2500), dict(bmrKilocalories=350, totalKilocalories=350),
                        dict(wellnessStartTimeLocal=day+'T00:00:00', wellnessEndTimeLocal=day+'T05:10:00')):
            with self.subTest(changes=changes):
                mcp.read_bound.return_value = {**raw, **changes}
                outcome = job.run()
                self.assertEqual((outcome.state, outcome.evidence.coverage), ('deferred', 'partial'))
                self.assertEqual(outcome.retry_after, 3600+45*60)  # 10:15 local until noon
                sqlite.assert_not_called()
                self.assertEqual(jobs._prior_candidates(core, scope, day), before)
        # A patchwork of individually plausible post-midnight fields is not a single response.
        save(day, '2025-10-25T22:10:00Z', restingCalories=1800, totalCalories=1800)
        self.assertTrue(jobs._needs_prior_summary(core, scope, day))
        mcp.read_bound.return_value = raw
        mcp.stamps.return_value = ('2025-10-26T11:00:00Z', '2025-10-26T11:00:01Z')
        self.assertEqual(job.run().state, 'received')
        sqlite.assert_called_once()
        mcp.read_bound.reset_mock()
        self.assertEqual(job.run().state, 'empty')
        mcp.read_bound.assert_not_called()

    def test_prior_checkpoints_and_optional_wellness_intervals(self):
        from zoneinfo import ZoneInfo
        from studio_analytics.mcp_refresh_jobs import _defer_prior, _short_wellness_interval
        core = SimpleNamespace(LOCAL_TZ=ZoneInfo('Europe/Zagreb'))
        for hour, delay in [('00:00:00+01:00', 5), ('09:00:00+02:00', 3),
                            ('12:00:00+02:00', 6), ('22:00:00+02:00', 2)]:
            outcome = _defer_prior(core, '2025-03-29', '2025-03-30T'+hour)
            self.assertEqual(outcome.retry_after, delay*3600)
        for end, short in [('03:15:00', True), ('22:59:59', False), ('23:59:59', False)]:
            self.assertEqual(_short_wellness_interval(dict(wellnessStartTimeGmt='2025-03-30T00:00:00Z',
                                                            wellnessEndTimeGmt='2025-03-30T'+end+'Z')), short)
        self.assertFalse(_short_wellness_interval({}))

    def test_exact_registry_and_five_roundtrip_daily_sources(self):
        from datetime import datetime, timedelta, timezone
        from hashlib import sha256
        from studio_analytics import period_archive_retention as r, daily_source_api as adapter
        from studio_analytics.mcp_refresh_jobs import create, DAILY_TOOLS, daily_job
        import server as core
        test=self
        day='2025-10-26';owner=sha256(b'123').hexdigest();stamp=datetime.now(timezone.utc)-timedelta(minutes=1)
        point=int(datetime(2025,10,26,10,tzinfo=timezone.utc).timestamp()*1000)
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d);db=folder/'test.sqlite';(folder/r.BIND).write_bytes(r._binding(db,owner))
            scope=r.checked_bound_scope(folder,db,{'account':owner})
            raw={
                'get_user_summary': {'calendarDate':day,'userProfileId':123,'activeKilocalories':0,'bmrKilocalories':1800,'totalKilocalories':1800},
                'get_sleep_data': {'dailySleepDTO':{'calendarDate':day,'sleepTimeSeconds':23000,'sleepScores':{'overall':{'value':90}}},'avgOvernightHrv':73.2},
                'get_heart_rates': {'calendarDate':day,'restingHeartRate':42,'heartRateValuesArray':[[point,58]]},
                'get_daily_steps':[{'calendarDate':day,'totalSteps':0,'stepGoal':10000}],
                'get_stress_data':{'calendarDate':day,'avgStressLevel':0,'stressValuesArray':[[point,0]],
                    'bodyBatteryValuesArray':[[point,0,'MEASURED']],
                    'bodyBatteryValueDescriptorsDTOList':[{'bodyBatteryValueDescriptorKey':k,'bodyBatteryValueDescriptorIndex':i}
                        for i,k in enumerate(('timestamp','bodyBatteryLevel','bodyBatteryStatus'))]},
            }
            class MCP:
                session=object(); tools=set(raw)|{'get_vo2max_trend'}; permission=False; leased=False; proven=False
                guard=SimpleNamespace(blocked=lambda:None)
                def __init__(self):self.calls=[];self.probes=0
                def current_scope(self):return scope
                def current_producer(self):return scope if self.proven else None
                @contextmanager
                def refresh_permission(self):
                    self.permission=True
                    try:yield
                    finally:self.permission=False
                def probe_binding(self,day):
                    test.assertTrue(self.permission);self.probes+=1;self.proven=True;return {'state':'verified'}
                def read_bound(self,tool,args,expected):
                    test.assertTrue(self.proven and self.permission);test.assertEqual(expected,scope)
                    self.calls.append(tool);return raw[tool]
                def marker(self):return (1,scope)
                def marker_current(self,mark):return self.proven and mark==(1,scope)
                def stamps(self):return stamp.isoformat(),(stamp+timedelta(seconds=.1)).isoformat()
                @contextmanager
                def producer_lease(self,expected):
                    test.assertEqual(expected,scope);self.leased=True
                    try:yield
                    finally:self.leased=False
            mcp=MCP()
            with patch.object(r,'root',return_value=folder),patch.object(core,'ARCHIVE_PATH',db),patch.object(core,'iso_today',return_value=date.fromisoformat(day)),patch.object(core.garmin_mcp_source,'client',mcp),patch.object(core,'_json_request',side_effect=AssertionError('Network forbidden')):
                core.initialize_archive()
                service=create(core,mcp,enabled=True)
                self.assertEqual(service.status()['registered'],19)
                self.assertEqual(set(service.jobs),{'device_upload','daily_summary','heart_rate','sleep','steps','stress_battery','prior_summary','vo2max','weight','hill_score','pulse_ox','readiness_scores','recent_activity','running_tolerance','running_hr_zones','endurance_score','settings_profile','profile_race','profile_body'})
                for key,tool in DAILY_TOOLS:
                    self.assertIn(daily_job(core,mcp,mcp.current_scope,key,tool).run().state,('received','empty'))
                self.assertEqual(mcp.probes,1);self.assertEqual(mcp.calls,[tool for key,tool in DAILY_TOOLS])
                queries=(('usersummary-service/v2/dailysummaries',{'startDate':day,'endDate':day}),
                    ('sleep-service/sleep/dailySleep',{'date':day}),('wellness-service/wellness/dailyHeartRate',{'date':day}),
                    ('usersummary-service/stats/steps/daily/'+day+'/'+day,None),('wellness-service/wellness/dailyStress/'+day,None))
                views=[adapter.read_local_api(core,path,params,scope) for path,params in queries]
                self.assertTrue(all(v and v['_noSourceRead'] and v['partial'] for v in views))
                self.assertEqual(views[0]['data'][0]['calories']['burnedActive'],0)
                self.assertEqual(views[0]['data'][0]['calories']['burnedResting'],1800)
                self.assertEqual(views[1]['data']['dailySleepDTO']['sleepTimeSeconds'],23000)
                night=adapter.read_local_api(core,'hrv-service/hrv/daily/'+day+'/'+day,None,scope)
                self.assertEqual(night['data'][0]['lastNightAvg'],73.2)
                self.assertNotIn('weeklyAvg',night['data'][0])
                self.assertEqual(views[2]['data']['restingHeartRate'],42)
                self.assertEqual(views[3]['data'][0]['totalSteps'],0)
                self.assertEqual(views[4]['data']['bodyBatteryValuesArray'][0][1],0)
                old=views[0];raw['get_user_summary']['calendarDate']='2025-10-25'
                self.assertEqual(daily_job(core,mcp,mcp.current_scope,'daily_summary','get_user_summary').run().state,'deferred')
                raw['get_user_summary']['calendarDate']=day;raw['get_user_summary']['userProfileId']=999
                self.assertEqual(daily_job(core,mcp,mcp.current_scope,'daily_summary','get_user_summary').run().state,'deferred')
                self.assertEqual(adapter.read_local_api(core,*queries[0],scope),old)
                raw['get_user_summary'].update(calendarDate='2025-10-25',userProfileId=123)
                prior=service.jobs['prior_summary']
                self.assertEqual(prior.run().state,'received')
                count=len(mcp.calls)
                self.assertEqual(prior.run().state,'empty')
                self.assertEqual(len(mcp.calls),count)
                previous=adapter.read_local_api(core,*('usersummary-service/v2/dailysummaries',
                    {'startDate':'2025-10-25','endDate':'2025-10-25'}),scope)
                self.assertEqual(previous['data'][0]['calories']['burnedResting'],1800)
