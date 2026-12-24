"""Cold local dashboard evidence, no personal data or provider network."""
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import server as core
import garmin_mcp_source as transport
from garmin_reads import GarminReadPool
from studio_analytics import health, period_archive_retention as retention, mcp_passive_daily as passive

DAY=date(2025,10,26)
PRIOR=DAY-timedelta(days=1)
OLDER=DAY-timedelta(days=2)
STAMP=datetime(2025,10,26,10,tzinfo=timezone.utc).isoformat()


class LegacyColdStart(TestCase):
    def setUp(self):
        self.folder=Path(self.enterContext(TemporaryDirectory()))
        self.db=self.folder/'local.sqlite'
        self.owner=sha256(b'legacy-owner-fixture').hexdigest()
        self.scope=(retention._ref(self.db),self.owner)
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.enterContext(patch.multiple(core,ARCHIVE_PATH=self.db,_archive_schema_ready=False,
            iso_today=lambda:DAY,GARMIN_MCP_EXECUTABLE='fixture',API_KEY=None,
            _data_cache={},_source_requests={},_source_limits={}))
        self.client=transport.GarminMcp()
        self.expected=self.scope
        self.client.configure(self.folder/'fixture-guard.json',lambda:self.expected,
            local_loader=lambda path,params,scope:passive.read_registered(core,path,params,scope),
            local_covered=passive.registered)
        self.enterContext(patch.object(transport,'client',self.client))
        self.enterContext(patch.object(core,'garmin_get',side_effect=AssertionError('Provider not allowed')))
        self.enterContext(patch.object(core,'_raw_request',side_effect=AssertionError('Provider not allowed')))
        self.enterContext(patch.object(core,'obtain_bearer_token',side_effect=AssertionError('Provider not allowed')))
        core.initialize_archive()
        health.store_observations(core,str(PRIOR),{'hrv':61},'hrv',STAMP)
        health.store_observations(core,str(PRIOR),{'sleepSeconds':23000},'sleepHistory',STAMP)
        health.store_observations(core,str(OLDER),{'bodyBattery':0,'restingHeartRate':41},'dailySummaries',STAMP)
        health.store_observations(core,str(PRIOR),{'stress':33},'stress',STAMP)  # not a chart contract
        # Invalid archive rows cannot create a point.
        with core.archive_connection() as db:
            db.execute("INSERT INTO health_observations VALUES (?,?,?,?,?)",
                (str(DAY),'hrv',99,'hrv','2099-01-01T10:00:00+00:00'))

    def dashboard(self,day):
        real=core.safe_call
        def isolated(path,params=None,force_refresh=False):
            if passive.registered(path,params):
                return real(path,params,force_refresh)
            return {'ok':False,'status':503,'_noSourceRead':True}
        pool=GarminReadPool();self.addCleanup(pool.executor.shutdown)
        with patch.multiple(core,safe_call=isolated,dashboard_reads=pool,
                fetch_activity_history=lambda *a,**k:dict(ok=False,status=503,_noSourceRead=True),
                safe_garmin_training_call=lambda *a,**k:dict(ok=False,status=503,_noSourceRead=True),
                cached_runna_schedule=lambda *a,**k:dict(ok=True,configured=False)):
            return core.build_dashboard(day,force_refresh=True)

    def test_existing_chart_points_survive_cold_local_without_current_data_or_calculations(self):
        doc=self.dashboard(DAY)
        self.assertTrue(doc['ok'])
        n=doc['normalized']
        self.assertIsNone(n['recovery']['hrvLastNight'])
        self.assertIsNone(n['dailySummary']['activeCalories'])
        self.assertIsNone(n['sleep']['totalSeconds'])
        self.assertEqual(n['recoveryTrends'],[])
        self.assertIs(n['legacyChartReadAllowed'],True)
        rows=n['legacyRecoveryTrends'];self.assertEqual([r['date'] for r in rows],[str(OLDER),str(PRIOR)])
        self.assertEqual(rows[0]['bodyBattery'],0);self.assertEqual(rows[0]['restingHeartRate'],41)
        self.assertEqual(rows[1]['hrv'],61);self.assertEqual(rows[1]['sleepSeconds'],23000)
        self.assertEqual(rows[1]['observations']['hrv'],{'source':'hrv','fetchedAt':STAMP,'profileBound':False})
        self.assertNotIn('stress',rows[1])
        self.assertEqual(n['personalRecoveryBaseline']['hrv']['sampleDays'],0)
        self.assertIsNone(n['sleepDebt']['debtSeconds'])
        core.garmin_get.assert_not_called();core._raw_request.assert_not_called()

    def test_unavailable_or_wrong_archive_scope_no_overlay_and_no_provider(self):
        self.expected=None
        n=self.dashboard(DAY)['normalized']
        self.assertEqual(n['legacyRecoveryTrends'],[])
        self.assertIs(n['legacyChartReadAllowed'],False)
        self.expected=(self.scope[0],sha256(b'different-account').hexdigest())
        n=self.dashboard(DAY)['normalized']
        self.assertEqual(n['legacyRecoveryTrends'],[])
        self.assertIs(n['legacyChartReadAllowed'],False)
        core.garmin_get.assert_not_called();core._raw_request.assert_not_called()

    def test_previous_day_selection_never_promotes_legacy_to_fresh_source(self):
        n=self.dashboard(PRIOR)['normalized']
        self.assertEqual(n['legacyRecoveryTrends'][-1]['hrv'],61)
        self.assertIsNone(n['recovery']['hrvLastNight'])
        self.assertIsNone(n['sleep']['totalSeconds'])
        core.garmin_get.assert_not_called()
