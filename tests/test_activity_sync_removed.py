"""Retired activity worker cannot recreate jobs, including requests from old tabs."""
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock
from unittest.mock import patch
import importlib.util
import asyncio
import json

import app
from fastapi.testclient import TestClient
from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_queue import History, save_state
from studio_analytics.run_history_native_guard import UNBOUNDED_HOLD

class RetiredWorkerTests(TestCase):
    def setUp(self):
        self.temp=self.enterContext(TemporaryDirectory())
        self.store=LocalRuns(Path(self.temp)/'fixture.sqlite3')
        self.folder=self.store.folder
        self.core=SimpleNamespace(_limit=Mock())
        self.load=Mock()
        self.history=History(self.core,self.store,Mock(),self.load)
        self.wall,self.elapsed=2000.,1000.
        self.state=dict(enabled=True,used=97,day='2026-12-22',until=0,page=0,items={})

    def guard(self):
        with patch('studio_analytics.run_queue.time',return_value=self.wall),patch('studio_analytics.run_queue.monotonic',return_value=self.elapsed):
            self.history.restore_retired_activity_holds()

    def retained(self,**changes):
        path=self.folder/'activity-sync-v2.json'
        save_state(self.folder,path.name,dict(self.state,**changes))
        return path,path.read_bytes()

    def test_retired_source_module_and_routes_gone_even_old_clients(self):
        self.assertIsNone(importlib.util.find_spec("studio_analytics.activity_sync"))
        self.assertFalse(hasattr(self.history,'sync'))
        self.assertFalse(hasattr(self.history,'request_activity_recovery'))
        c=TestClient(app.app)
        self.assertEqual(c.get('/api/analytics/activity-sync/status').status_code,404)
        for action in ('resume','check','restart','pause'):
            self.assertIn(c.post('/api/analytics/activity-sync',json={'action':action}).status_code,(404,405))
        paths=app.app.openapi()['paths']
        self.assertNotIn('/api/analytics/activity-sync',paths)
        self.assertIn('/api/analytics/run-history',paths)
        self.assertIn('/api/analytics/run-history-full',paths)
        self.assertIn('/api/activities/{activity_id}/archive', paths)

    def test_no_v2_activation_from_enabled_retired_ledger(self):
        path,before=self.retained()
        self.guard()
        self.core._limit.assert_not_called()
        self.assertEqual(path.read_bytes(),before)
        self.load.assert_not_called()

    def test_reserved_unknown_outcome_retained_unchanged(self):
        path,before=self.retained(requestPending=True)
        self.guard()
        self.core._limit.assert_called_once_with('garmin:activity-service',UNBOUNDED_HOLD)
        self.assertEqual(path.read_bytes(),before)
        self.load.assert_not_called()

    def test_known_refusal_retained_unchanged(self):
        path,before=self.retained(reason='limited',rateUntil=9200,rateElapsed=8200,rateDelay=7200)
        self.guard()
        self.core._limit.assert_called_once_with('garmin:activity-service',7200)
        self.assertEqual(path.read_bytes(),before)

    def test_clean_expired_or_missing_ledger_does_not_hold(self):
        self.guard()
        self.core._limit.assert_not_called()
        path,before=self.retained(reason='limited',rateUntil=1900,rateElapsed=900,rateDelay=7200)
        self.guard();self.core._limit.assert_not_called();self.assertEqual(path.read_bytes(),before)

    def test_malformed_ledger_fail_closed_and_preserved(self):
        path,before=self.retained(items={'key':False})
        self.guard();self.core._limit.assert_called_once_with('garmin:activity-service',UNBOUNDED_HOLD)
        self.assertEqual(path.read_bytes(),before)
        self.load.assert_not_called()

    def test_corrupt_old_metric_or_observation_count_never_clears_hold(self):
        for changes in (dict(vo2Used=4),dict(sessionObservation=True),dict(sessionObservation=2**53)):
            with self.subTest(changes=changes):
                self.core._limit.reset_mock()
                path,before=self.retained(**changes)
                self.guard()
                self.core._limit.assert_called_once_with('garmin:activity-service',UNBOUNDED_HOLD)
                self.assertEqual(path.read_bytes(),before)
    def test_legacy_refusal_is_also_restored(self):
        path,before=self.retained()
        self.history.full_archive=SimpleNamespace(_read=Mock(return_value=dict(reason='rate_limit',notBefore=9200,rateElapsed=8200,rateDelay=7200)))
        self.guard();self.core._limit.assert_called_once_with('garmin:activity-service',7200)
        self.assertEqual(path.read_bytes(),before)

    def test_legacy_ambiguous_request_is_not_reset(self):
        self.history.full_archive=SimpleNamespace(_read=Mock(return_value=dict(reason=None,requestPending=True)))
        self.guard();self.core._limit.assert_called_once_with('garmin:activity-service',UNBOUNDED_HOLD)

    def test_historical_detail_sidecar_is_still_available(self):
        row=dict(id='11',date='2026-12-22',type='running',distanceMeters=10000,durationSeconds=3600)
        self.store.update(row,multisport={'summary':{'watchRpe':8},'splits':[{'lap':1,'distanceMeters':1000}]})
        f=self.store.path(row,'metrics');before=f.read_bytes()
        self.retained();self.guard()
        self.assertEqual(self.store.read(row)['multisport']['summary']['watchRpe'],8)
        self.assertEqual(f.read_bytes(),before)


    def test_actual_lifespan_starts_only_existing_workers_after_guard(self):
        from contextlib import ExitStack
        from unittest.mock import AsyncMock, MagicMock
        observed=[]
        history=self.history
        history.restore_retired_activity_holds=Mock(side_effect=lambda:observed.append('guard'))
        async def running(label):
            observed.append(label)
            await asyncio.Event().wait()
        history.serve=Mock(side_effect=lambda:running('ordinary'))
        hill=SimpleNamespace(stopping=Mock(),serve=lambda:running('hill'),close=AsyncMock())
        readiness=SimpleNamespace(stopping=Mock(),serve=lambda:running('readiness'),close=AsyncMock())
        ratio=SimpleNamespace(serve=lambda:running('ratio'),close=AsyncMock())
        mcp=SimpleNamespace(configure=Mock(),detach_archive=Mock(),ratio_status=Mock(),session=None,ratio_capability=False,ratio_generation=0,
                            producer_lease=Mock(),marker_current=Mock(),current_scope=Mock(return_value=None),
                            serve=lambda *a,**k:running('mcp'))
        instance=SimpleNamespace(state=SimpleNamespace())
        async def exercise():
            with ExitStack() as stack:
                stack.enter_context(patch.object(app.core,'initialize_archive'))
                stack.enter_context(patch.object(app.core,'archive_connection',return_value=MagicMock()))
                stack.enter_context(patch.object(app.core,'backup_archive',return_value=Path('fixture.sqlite3')))
                stack.enter_context(patch.object(app.core,'GARMIN_MCP_EXECUTABLE','fixture'))
                stack.enter_context(patch.object(app.core,'GARMIN_MCP_RATIO_HISTORY',True))
                stack.enter_context(patch.object(app.core,'GARMIN_MCP_RATIO_COMPANION',None))
                stack.enter_context(patch.object(app.core.garmin_mcp_source,'client',mcp))
                stack.enter_context(patch.object(app,'HillSync',return_value=hill))
                stack.enter_context(patch.object(app,'ReadinessSync',return_value=readiness))
                stack.enter_context(patch('studio_analytics.load_ratio_history.LoadRatioHistory',return_value=ratio))
                stack.enter_context(patch.object(app._analytics_router,'run_history',history))
                stack.enter_context(patch.object(app,'_periodic_backups',lambda:running('backup')))
                stack.enter_context(patch.object(app,'_report_diagnostics',lambda:running('diagnostics')))
                stack.enter_context(patch.object(app.core.diag.history,'flush'))
                async with app.lifespan(instance):
                    await asyncio.sleep(.01)
                    self.assertFalse(hasattr(instance.state,'activity_sync'))
                    self.assertTrue(instance.state.mcp_refresh.enabled)
                    self.assertEqual(instance.state.mcp_refresh.status()['registered'],19)
                    self.assertEqual(set(instance.state.mcp_refresh.jobs),{'device_upload','daily_summary','heart_rate','sleep','steps','stress_battery','prior_summary','vo2max','weight','hill_score','pulse_ox','readiness_scores','recent_activity','running_tolerance','running_hr_zones','endurance_score','settings_profile','profile_race','profile_body'})
                    self.assertTrue(mcp.configure.call_args.kwargs['local_only'])
                    self.assertEqual(observed[0],'guard')
                    self.assertCountEqual(observed[1:],['ordinary','hill','readiness','mcp','backup','diagnostics'])
                    self.assertNotIn('ratio',observed)  # MCP-13 explicit history is central-tail only
                    self.assertFalse(any('studio-v2' in t.get_name() for t in asyncio.all_tasks()))
                hill.close.assert_awaited_once()
                readiness.close.assert_awaited_once()
                ratio.close.assert_awaited_once()
        asyncio.run(exercise())
