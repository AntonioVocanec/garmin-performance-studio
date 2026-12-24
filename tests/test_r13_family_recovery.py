"""Two real local consumers of a family recovering from known quota refusal."""
from contextlib import ExitStack
from concurrent.futures import ThreadPoolExecutor
from datetime import date,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
import json,time

from fastapi import APIRouter,FastAPI
from fastapi.testclient import TestClient
import app
import server
import studio_diagnostics as diag
from nutrition import garmin_adapter
from garmin_reads import GarminReadPool
from studio_analytics.run_queue import register_history,save_state
from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_queue import History
from unittest.mock import Mock
from local_nutrition_evidence import LocalDays,SUMMARY
from studio_analytics import mcp_passive_daily


class FamilyRecovery(TestCase):
    def setUp(self):
        work=Path(self.enterContext(TemporaryDirectory()))
        self.day=date(2026,12,22);self.prior=self.day-timedelta(days=1)
        self.now=2000.
        self.wall=1797955200.
        self.mode='healthy';self.calls=[];self.lock=Lock()
        self.pool=GarminReadPool();self.addCleanup(self.pool.executor.shutdown)
        self.enterContext(patch.multiple(server,
            ARCHIVE_PATH=work/'synthetic.sqlite3',BACKUP_DIR=work/'backups',_archive_schema_ready=False,
            time=SimpleNamespace(monotonic=lambda:self.now, time=lambda:self.wall,perf_counter=time.perf_counter),
            iso_today=lambda:self.day,API_KEY='fixture',_data_cache={},_source_requests={},_source_limits={},
            _quota_probes=set(),_missing_intraday={},dashboard_reads=self.pool,
            cached_runna_schedule=lambda *_:dict(ok=True,configured=False),
            safe_garmin_training_call=lambda *_:dict(ok=True,data={}),
            fetch_activity_history=lambda *_a,**_k:dict(ok=True,data=[]), garmin_get=self.read))
        self.enterContext(patch.object(server.garmin_mcp_source,'read_compatible',return_value=None))
        # Bound local store substitutes for the retired Nutrition request
        # queue; provider-family tests below explicitly admit only their
        # synthetic maintenance reads through the original safe_call.
        self.local=LocalDays(SimpleNamespace(enter_context=self.enterContext), self.day,folder=work,deny=False)

        self.enterContext(patch.object(diag,'_sources',{}))
        server.initialize_archive()
        api=FastAPI();api.add_api_route('/api/dashboard',app.get_dashboard)
        garmin_adapter.attach_energy_routes(api.router,server,None,lambda work:work())
        store=LocalRuns(work/'retired.sqlite3'); self.reader=Mock()
        history=History(server,store,lambda:[],self.reader)
        retained=dict(enabled=False,used=97,day=str(self.day),until=0,page=0,items={})
        save_state(store.folder,'activity-sync-v2.json',retained)
        router=APIRouter(prefix='/api/analytics')
        register_history(router,history,lambda *_:None);api.include_router(router)
        self.a=self.enterContext(TestClient(api));self.b=self.enterContext(TestClient(api))
        self.ledger=store.folder/'activity-sync-v2.json';self.ledger0=self.ledger.read_bytes()

    def move(self,seconds):
        self.now+=seconds;self.wall+=seconds

    def read(self,path,params=None):
        params=params or {}
        with self.lock:
            self.calls.append((self.now,path,params.get('endDate')))
            mode=self.mode
        if path.startswith('usersummary-service/'):
            if mode=='quota':raise server.GarminError('synthetic quota refusal',429,'120')
            if mode=='offline':raise server.GarminError('synthetic temporary service unavailable',503)
            if mode=='timeout':raise TimeoutError('synthetic timeout')
            if 'dailysummaries' in path:
                key=params['endDate']
                return [dict(calendarDate=key,calories=dict(burnedTotal=2120 if key==str(self.day) else 2240,burnedActive=0))]
        return []

    def energy(self,client,day,force=True):
        response=client.get('/energy',params=dict(date=str(day),daily='true',force=str(force).lower()))
        self.assertEqual(response.status_code,200);return response.json()

    def dashboard(self,client,day):
        response=client.get('/api/dashboard',params=dict(date=str(day),force='true'))
        self.assertEqual(response.status_code,200)
        result=response.json()
        self.assertEqual(result['date'],str(day))
        if result.get('continuation'):
            response=client.get('/api/dashboard',params=dict(date=str(day),continuation=result['continuation']))
            self.assertEqual(response.status_code,200);result=response.json()
        return result

    def family_count(self):
        return sum(path.startswith('usersummary-service/') for _,path,_ in self.calls)

    def operator(self):
        response=self.a.get('/api/analytics/activity-sync/status')
        self.assertEqual(response.status_code,404)
        return response.status_code

    def source(self,day):
        # The permitted maintenance/source path still uses the real shared
        # cached_call/backoff; a passive Nutrition GET can no longer trigger it.
        with self.local.mcp.refresh_permission():
            return server.safe_call(SUMMARY,{'startDate':str(day-timedelta(days=1)),
                                           'endDate':str(day)},force_refresh=True)

    def commit_confirmed_fixture(self,day,result):
        # This fixture represents only the confirmed synthetic writer boundary.
        # It is not a claim that the Personal route's production persistence
        # is complete. A failed/stale probe must never update local evidence.
        self.assertTrue(result['ok'])
        self.assertNotEqual(result.get('freshness'),'stale')
        row=result['data'][0]
        self.assertEqual(row['calendarDate'],str(day))
        self.local.save(day,row['calories']['burnedTotal'],
                        row['calories']['burnedActive'],producer='personal')

    def test_expired_family_probe_with_transient_failure_is_bounded_across_actual_consumers(self):
        scope='garmin:usersummary-service'
        operator=self.operator()
        self.assertEqual(operator,404)
        self.commit_confirmed_fixture(self.day,self.source(self.day))
        self.assertEqual(self.energy(self.a,self.day)['totalCalories'],2120)
        self.move(40);self.mode='quota'
        self.source(self.day)
        limited=self.energy(self.a,self.day)
        self.assertEqual(limited['status'],'partial')
        self.assertEqual(limited['totalCalories'],2120)
        self.assertEqual(server._cooldown(scope),120)
        quota_count=self.family_count()
        other=self.energy(self.b,self.prior)
        self.assertEqual(other['status'],'unavailable')
        self.assertIsNone(other['totalCalories'])
        self.assertEqual(self.family_count(),quota_count)

        self.move(7200);self.mode='offline'
        initial_probe=self.source(self.prior)
        self.assertEqual(initial_probe['status'],503)
        initial=self.energy(self.b,self.prior)
        self.assertEqual(initial['status'],'unavailable')
        self.assertIsNone(initial['totalCalories'])
        self.assertEqual(self.family_count(),quota_count+1)
        source_wait=getattr(server,'_source_wait',lambda s:(server._cooldown(s),429))
        failed_probe_wait=source_wait(scope)[0]
        self.assertEqual(server._cooldown(scope),0,'local transient wait must not become a provider restriction')

        # Twelve compatible explicit requests after the failed probe must not
        # become twelve transport calls. Simultaneous passive Nutrition pages
        # must not join, retry, or extend that hold. The original source result
        # still feeds the same monitor, independently from local page status.
        def family_read(index):
            day=self.prior-timedelta(days=index)
            return self.source(day)
        with ThreadPoolExecutor(max_workers=8) as clients:
            probes=[clients.submit(family_read,i) for i in range(12)]
            e=clients.submit(self.energy,self.b,self.prior)
            held=[f.result(timeout=12) for f in probes]
            energy=e.result(timeout=12)
        failed=self.family_count()-quota_count
        with self.local.mcp.refresh_permission():
            healthy=server.safe_call('wellness-service/wellness/dailyHeartRate',{'date':str(self.day)},True)
        other_healthy=healthy['ok']
        held_code=held[0]['status']
        diag.observe_sources({'dailySummaries':held[0]},self.now)
        monitor=diag._sources['dailySummaries'][1]
        self.assertTrue(other_healthy)
        self.assertTrue(all(result['status']==503 and result.get('_noSourceRead') for result in held))
        self.assertEqual(energy['status'],'unavailable')
        self.assertIsNone(energy['totalCalories'])
        self.assertEqual(self.operator(),operator)
        self.assertEqual(self.ledger.read_bytes(),self.ledger0)
        self.reader.assert_not_called()

        self.mode='healthy'
        self.move(max(1,source_wait(scope)[0])+1)
        self.commit_confirmed_fixture(self.prior,self.source(self.prior))
        recovered=self.energy(self.b,self.prior)
        self.assertEqual(recovered['totalCalories'],2240)
        self.assertEqual(recovered['status'],'partial')
        left=self.energy(self.a,self.day)
        self.assertEqual(left['totalCalories'],2120)
        self.assertEqual(left['status'],'partial')
        count=self.family_count()
        self.assertEqual(self.energy(self.a,self.day)['totalCalories'],2120)
        self.assertEqual(self.energy(self.b,self.prior)['totalCalories'],2240)
        self.assertEqual(self.family_count(),count)
        self.assertEqual(source_wait(scope)[0],0)
        self.assertEqual(server._cooldown(scope),0)
        self.assertEqual(self.operator(),operator)
        self.assertEqual(self.ledger.read_bytes(),self.ledger0)
        print('family recovery:',json.dumps(dict(knownQuotaWait=120,
             initialOfflineProbe=1,offlineFamilyCalls=failed,failedProbeWait=failed_probe_wait,
             independentFamilyHealthy=other_healthy,reportedHeldSourceStatus=held_code,
             monitorState=monitor['state'],monitorWaitKnown=bool(monitor['retryAfterUtc']),
             noInventedEnergy=True,confirmedSeparateDates=[left['totalCalories'],recovered['totalCalories']],
             repeatedSuccessfulReadsAdditionalCalls=0,retiredV2RouteUnavailable=True,activitySlotsPreserved=97)))

        self.assertEqual(failed,1,'known quota recovery probe failed, but subsequent ordinary consumer reads burst immediately')
        self.assertGreaterEqual(failed_probe_wait,15)
        self.assertLessEqual(failed_probe_wait,20)
        self.assertEqual(held_code,503,'transient source unavailability is not a new provider quota refusal')
        self.assertEqual(monitor['state'],'error')
        self.assertTrue(monitor['retryAfterUtc'])

    def test_timeout_probe_reports_actual_504_and_genuine_rate_refusal_has_priority(self):
        from studio_analytics.run_history_native_guard import ExistingActivitySession,NativeHold
        scope='garmin:activity-service'
        path='activity-service/activity/151'
        calls=[]
        def read(*_a,**_k):
            calls.append(self.mode)
            if self.mode=='quota':raise server.GarminError('synthetic quota',429,'120')
            if self.mode=='timeout':raise TimeoutError('synthetic timeout')
            return {'synthetic':True}
        with patch.object(server,'garmin_get',side_effect=read):
            self.mode='quota'
            self.assertEqual(server.safe_call(path)['status'],429)
            self.move(121);self.mode='timeout'
            result=server.safe_call(path,force_refresh=True)
            self.assertEqual(result['status'],504)
            delay,status=server._source_wait(scope)
            self.assertEqual(status,504);self.assertGreaterEqual(delay,15)
            self.assertLessEqual(delay,20);self.assertEqual(server._cooldown(scope),0)
            for _ in range(8):
                hold=server.safe_call(path,force_refresh=True)
                self.assertEqual(hold['status'],504);self.assertTrue(hold['_noSourceRead'])
                self.assertEqual(hold['retryAfter'],delay)
            self.assertEqual(calls,['quota','timeout'])
            native=ExistingActivitySession(server)
            with patch.object(native,'_get',return_value={'synthetic':True}) as direct:
                # The actual saved-session guard is still controlled by genuine
                # shared provider refusal, not a local transient cached-read wait.
                self.assertEqual(native.read('summary','151'),{'synthetic':True})
                direct.assert_called_once()
                # A physically pre-admitted response from a different consumer
                # may arrive with a real rate refusal during that local hold.
                server._limit(scope,'7200')
                self.assertEqual(server._source_wait(scope),(7200,429))
                self.assertEqual(server._cooldown(scope),7200)
                server._limit(scope,60,status=503)
                server._limit(scope,None,status=504)
                self.assertEqual(server._source_wait(scope),(7200,429))
                with self.assertRaises(NativeHold) as blocked:native.read('summary','151')
                self.assertEqual((blocked.exception.status,blocked.exception.retry_after),(429,7200))
                direct.assert_called_once()
                self.assertEqual(server.safe_call(path,force_refresh=True)['status'],429)
                self.assertEqual(calls,['quota','timeout'])
                self.move(7199);self.assertEqual(server.safe_call(path,force_refresh=True)['retryAfter'],1)
                self.move(2);self.mode='healthy'
                self.assertTrue(server.safe_call(path,force_refresh=True)['ok'])
                self.assertEqual(server._source_wait(scope)[0],0)
                self.assertEqual(calls,['quota','timeout','healthy'])

    def test_initial_transient_without_previous_quota_does_not_change_existing_explicit_read_contract(self):
        scope='garmin:usersummary-service';self.mode='offline'
        for _ in range(2):
            self.assertEqual(self.source(self.day)['status'],503)
            result=self.energy(self.a,self.day)
            self.assertEqual(result['status'],'unavailable')
            self.assertIsNone(result['totalCalories'])
        self.assertEqual(self.family_count(),2)
        self.assertNotIn(scope,server._source_limits)


    def test_monitor_distinguishes_transient_wait_from_rate_refusal_and_legacy_no_status(self):
        for i,(payload,expected) in enumerate((
            (dict(ok=False,status=503,retryAfter=17),'error'),
            (dict(ok=True,status=504,partial=True,freshness='stale',retryAfter=20),'stale'),
            (dict(ok=False,status=429,retryAfter=7200),'limited'),
            (dict(ok=False,retryAfter=120),'limited'))):
            diag.observe_sources({'dailySummaries':payload},i)
            row=diag._sources['dailySummaries'][1]
            self.assertEqual(row['state'],expected)
            self.assertTrue(row['retryAfterUtc'])
