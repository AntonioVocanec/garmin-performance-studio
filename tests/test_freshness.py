from datetime import date, datetime, timezone
import json
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import studio_diagnostics as diag
from studio_analytics.load_ratio_history import LoadRatioHistory

TODAY = date(2026, 12, 23)
STAMP = '2026-12-23T09:30:00+00:00'


class FreshnessTests(unittest.TestCase):
    def setUp(self):
        cache = patch.object(diag, '_sources', {})
        cache.start()
        self.addCleanup(cache.stop)
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / 'studio.sqlite3'
        self.core = SimpleNamespace(ARCHIVE_PATH=path, ROOT=path.parent, ENV={}, LOCAL_TZ=timezone.utc,
                                    iso_today=lambda: TODAY, _cooldown=lambda key: 0)
        self.job = LoadRatioHistory(path, self.core.iso_today, self.fail, enabled=True,
                                    clock=lambda: datetime.fromisoformat(STAMP).timestamp())
        self.state = SimpleNamespace(load_ratio_history=self.job, readiness=self.sync(), hill=self.sync())
        for target, result in [('period_archive_retention.account_ok', False),
                               ('native_performance_history.read_snapshot', (None, None)),
                               ('chronic_snapshot.view', {'chronicObservations': []})]:
            mock = patch('studio_analytics.'+target, return_value=result)
            mock.start()
            self.addCleanup(mock.stop)

    def sync(self):
        return SimpleNamespace(data=None, retry=0, error=None, running=False, read=self.fail)

    def test_bounded_verified_gaps_and_optional_measurements(self):
        days = ['2026-11-01', '2026-12-20', '2026-12-22', '2026-12-24']
        self.assertEqual(diag._series(TODAY, days)['gaps'], ['2026-12-16', '2026-12-17', '2026-12-18',
                                                          '2026-12-19', '2026-12-21'])
        optional = diag._series(TODAY, days, daily=False)
        self.assertEqual((optional['state'], optional['lastReading'], optional['gaps']),
                         ('no_reading', '2026-12-22', []))

    def test_transport_independent_of_measurement_and_anonymous(self):
        diag.observe_sources({'hrv': dict(ok=True, count=2, fetchedAt=STAMP, cacheHit=True),
                              'secret': {'message': 'secret'}}, 3,
                             {'hrv': ['2026-12-21']}, TODAY)
        row = diag.freshness(self.core, self.state)['hrv']
        self.assertEqual((row['state'], row['coverage'], row['lastReading']), ('ok', 'late', '2026-12-21'))
        diag.observe_sources({'hrv': dict(ok=False, message='secret', retryAfter=120)}, 5)
        diag.observe_sources({'hrv': dict(ok=True, count=2)}, 4)
        result = diag.freshness(self.core, self.state)
        self.assertEqual(result['hrv']['state'], 'limited')
        self.assertEqual(result['hrv']['lastSuccess'], STAMP)
        self.assertTrue(result['hrv']['retryAfterUtc'])
        self.assertEqual(result['hrv']['lastReading'], '2026-12-21')
        self.assertNotRegex(json.dumps(result), '12345|secret')
        self.assertFalse(self.core.ARCHIVE_PATH.exists())

    def test_source_dates_are_recorded_before_daily_merge(self):
        import server
        readings={}
        trends=server.daily_trends({
            'steps':{'data':[dict(date='2026-12-21',steps=0)]},
            'dailySummaries':{'data':[dict(date=str(TODAY),movement={'steps':12})]}},
            {},readings=readings)
        self.assertEqual([r['steps'] for r in trends],[0,12])
        self.assertEqual(readings,{'steps':{'2026-12-21'},'dailySummaries':{str(TODAY)}})
        readings={}
        server.daily_trends({'dailySummaries':{'data':[dict(date=str(TODAY),movement={'steps':0})]}},
                            {},readings=readings)
        diag.observe_sources(dict(steps=dict(ok=True,count=0,fetchedAt=STAMP),
                                  dailySummaries=dict(ok=True,count=1,fetchedAt=STAMP)),1,readings,TODAY)
        rows=diag.freshness(self.core,self.state)
        self.assertEqual(rows['steps']['coverage'],'no_reading')
        self.assertEqual(rows['dailySummaries']['coverage'],'current')

    def test_optional_journal_and_batch_timestamp(self):
        diag.observe_sources({'garminTraining':dict(ok=True,fetchedAt=STAMP)},1)
        seed={'through':str(TODAY)}
        with patch('studio_analytics.native_performance_history.read_snapshot',return_value=(seed,'stamp')), \
             patch('studio_analytics.native_performance_observations.with_observations',side_effect=ValueError), \
             patch('studio_analytics.native_performance_history.window',return_value={'rows':[dict(date=str(TODAY))]}), \
             patch('studio_analytics.status_history.window',return_value=[dict(date=str(TODAY),code='OK')]):
            rows=diag.freshness(self.core,self.state)
            for name in ('endurance','tolerance','status'):
                self.assertEqual(rows[name]['state'],'current')
                self.assertIsNone(rows[name]['lastSuccess'])
            self.assertEqual(rows['tolerance']['journal'],'unavailable')
            self.assertEqual(rows['garminTraining']['lastSuccess'],STAMP)
        self.assertEqual(diag.freshness(self.core,self.state)['endurance']['state'],'unavailable')

    def test_rate_limit_deadlines_and_local_midnight(self):
        for i,wait in enumerate([1,86400,86401,172800,10**18,'invalid']):
            diag.observe_sources({'steps':dict(ok=False,status=429,retryAfter=wait)},i)
            row=diag._sources['steps'][1]
            self.assertEqual(row['state'],'limited')
            if i<4:
                delta=datetime.fromisoformat(row['retryAfterUtc'])-datetime.now(timezone.utc)
                self.assertAlmostEqual(delta.total_seconds(),wait,delta=2)
            else:
                self.assertIsNone(row['retryAfterUtc'])
        diag.observe_sources({'runnaArchive':dict(ok=True,count=1)},1)
        local=diag._sources['runnaArchive'][1]
        self.assertIsNone(local['lastSuccess'])
        self.assertTrue(local['lastChecked'])
        local['lastChecked']='2026-12-22T23:59:59+00:00'
        self.assertEqual(diag.freshness(self.core,self.state)['runnaArchive']['state'],'stale')

    def test_private_api_cache_policy(self):
        from fastapi.testclient import TestClient
        import app
        client=TestClient(app.app)
        with patch.object(app.core,'read_blood_lab_reports',return_value=[]), \
             patch.object(app,'_read_lab_ai_status',return_value={}), \
             patch.object(app.core,'build_dashboard',return_value={'ok':True}):
            for url,expected in [('/api/dashboard',200),('/api/lab-reports',200),
                                 ('/api/dashboard?force=invalid',422),('/api/unknown-route',404)]:
                response=client.get(url)
                self.assertEqual(response.status_code,expected)
                self.assertEqual(response.headers['cache-control'],'private, no-store')

    def test_missed_day_is_independent_for_both_load_sources(self):
        for d in (date(2026, 12, 21), TODAY):
            self.job.archive.add(d, 1, TODAY, self.job.clock())
        self.job.archive.add_chronic(date(2026, 12, 21), 330, TODAY)
        rows = diag.freshness(self.core, self.state)
        self.assertEqual(rows['ratio']['gaps'], ['2026-12-22'])
        self.assertEqual(rows['ratio']['state'], 'current')
        self.assertEqual(rows['chronic']['state'], 'no_reading')
        self.assertIsNone(rows['chronic']['lastSuccess'])
        self.assertEqual(rows['ratio']['retryAfterUtc'], '2026-12-23T10:30:00+00:00')

    def test_chronic_success_does_not_borrow_ratio_check(self):
        archive = self.job.archive
        now = self.job.clock()
        archive.add(TODAY, .9, TODAY, now)
        with patch('studio_analytics.chronic_snapshot.view', return_value={'chronicObservations':[{'date':str(TODAY)}]}):
            sealed = diag.freshness(self.core, self.state)['chronic']
        self.assertEqual(sealed['lastReading'], str(TODAY))
        self.assertIsNone(sealed['lastSuccess'])
        self.assertEqual(sealed['lastChecked'], STAMP)
        archive.add_chronic(TODAY, 330, TODAY, now)
        self.assertEqual(diag.freshness(self.core, self.state)['chronic']['lastSuccess'], STAMP)
        archive.add(TODAY, .95, TODAY, now+60)
        archive.add_chronic(TODAY, None, TODAY, now+60)
        self.job.archive = type(archive)(self.core.ARCHIVE_PATH)  # restart after ratio-only refresh
        rows = diag.freshness(self.core, self.state)
        self.assertEqual(rows['chronic']['lastReading'], str(TODAY))
        self.assertEqual(rows['chronic']['lastSuccess'], STAMP)
        self.assertEqual(rows['chronic']['lastChecked'], '2026-12-23T09:31:00+00:00')
        self.assertEqual(rows['ratio']['lastSuccess'], rows['chronic']['lastChecked'])
        archive.add(TODAY, None, TODAY, now+120)
        archive.add_chronic(TODAY, 0, TODAY, now+120)
        rows = diag.freshness(self.core, self.state)
        self.assertEqual(rows['chronic']['lastSuccess'], '2026-12-23T09:32:00+00:00')
        self.assertEqual(rows['ratio']['lastChecked'], rows['chronic']['lastSuccess'])
        self.assertEqual(rows['ratio']['lastSuccess'], '2026-12-23T09:31:00+00:00')
        self.assertEqual(archive.read()[str(TODAY)]['ratio'], .95)

    def test_local_failures_are_isolated_and_manual_days_do_not_raise_alerts(self):
        db = sqlite3.connect(self.core.ARCHIVE_PATH)
        db.executescript("""CREATE TABLE nutrition_food_log_entries(entry_date TEXT, voided INTEGER);
          INSERT INTO nutrition_food_log_entries VALUES ('2026-11-01',0),('2026-12-23',1);""")
        db.close()
        self.state.readiness.error = 'secret'
        self.job.archive.path.write_text('broken')
        rows = diag.freshness(self.core, self.state)
        self.assertEqual(rows['lab']['state'], 'unavailable')
        self.assertEqual(rows['ratio']['state'], 'unavailable')
        self.assertEqual(rows['acute']['state'], 'error')
        self.assertEqual(rows['food']['lastReading'], '2026-11-01')
        self.assertEqual(rows['food']['state'], 'manual')
        self.assertNotIn('secret', json.dumps(rows))

    def test_running_vo2_source_timestamp_is_not_hill_snapshot_timestamp(self):
        # A complete Hill read can coexist with a failed optional VO2 sub-request.
        self.state.hill.data = {'updated': STAMP, 'days': [], 'issues': ['VO2 max'], 'vo2Checked': None}
        with patch('studio_analytics.period_archive_retention.account_ok', return_value=True), \
             patch('studio_analytics.vo2_dated_archive.read_window', return_value={'history': [{'date': '2026-12-22', 'value': 51}]}):
            rows = diag.freshness(self.core, self.state)
            self.assertEqual(rows['vo2']['lastReading'], '2026-12-22')
            self.assertIsNone(rows['vo2']['lastSuccess'])
            self.assertEqual(rows['hill']['lastSuccess'], STAMP)
            # Even a successful VO2 response arrived before the Hill batch finished.
            self.state.hill.data.update(issues=[], vo2Checked=datetime.fromisoformat('2026-12-23T09:10:00+00:00').timestamp())
            rows = diag.freshness(self.core, self.state)
            self.assertEqual(rows['vo2']['lastSuccess'], '2026-12-23T09:10:00+00:00')
            for label in ('VO2 max', 'VO\u2082 max'):
                self.state.hill.data.update(issues=[label], vo2Checked=None,
                    vo2Outcome='unavailable', vo2LastAttempt=datetime.fromisoformat(STAMP).timestamp(),
                    vo2LastSuccess=datetime.fromisoformat('2026-12-23T09:10:00+00:00').timestamp())
                failed = diag.freshness(self.core, self.state)['vo2']
                self.assertEqual((failed['state'], failed['sourceOutcome'], failed['lastChecked'], failed['lastSuccess']),
                    ('partial', 'unavailable', STAMP, '2026-12-23T09:10:00+00:00'))
                self.state.hill.data.update(vo2Outcome='empty', vo2LastSuccess=datetime.fromisoformat(STAMP).timestamp())
                empty = diag.freshness(self.core, self.state)['vo2']
                self.assertEqual((empty['sourceOutcome'], empty['lastSuccess'], empty['lastReading']),
                    ('empty', STAMP, '2026-12-22'))
                self.assertNotEqual(empty['state'], 'partial')
            self.state.hill.data.update(issues=['visinski profili'])
            self.assertNotEqual(diag.freshness(self.core, self.state)['vo2']['state'], 'partial')
            self.assertEqual(rows['hill']['lastSuccess'], STAMP)


    def test_dashboard_source_registry_matches_named_sources(self):
        dashboard = Path(__file__).resolve().parents[1] / 'frontend/src/legacy/dashboard.ts'
        names = dashboard.read_text(encoding='utf8').split('const sourceNames={', 1)[1].split('}', 1)[0]
        self.assertEqual(set(re.findall(r'(\w+)\s*:', names)), diag.DASHBOARD)

    def test_run_records_reuse_existing_profile_and_activity_sources(self):
        from studio_analytics.mcp_tool_freshness import TOOLS
        # History is an on-demand projection, a new PR is not expected each day.
        self.assertTrue({'profile_records', 'recent_activity'} <= set(TOOLS['profile']))
        tools = Path(__file__).resolve().parents[1] / 'frontend/src/lib/toolFreshness.ts'
        self.assertRegex(tools.read_text(encoding='utf8'), r"'training-trends'\s*:\s*'profile'")

    def test_optional_gps_uses_activity_freshness_and_only_the_complete_contract(self):
        from studio_analytics.mcp_activity_refresh import tool_for
        from studio_analytics.mcp_gps_companion_contract import CATALOGUE, TRACK
        from studio_analytics.mcp_tool_freshness import TOOLS
        # A track is optional per activity. Neither MCP operation is a daily job.
        self.assertIn('recent_activity', TOOLS['activity'])
        self.assertTrue({CATALOGUE, TRACK}.isdisjoint(set().union(*TOOLS.values())))
        self.assertEqual(tool_for('catalogue', {CATALOGUE, 'get_activities'}), 'get_activities')
        self.assertEqual(tool_for('catalogue', {CATALOGUE, TRACK}), CATALOGUE)
        self.assertEqual(tool_for('gps', {CATALOGUE, TRACK}), TRACK)

    def test_sleep_reuses_passive_revisions_without_adding_a_new_worker_job(self):
        from studio_analytics.mcp_tool_freshness import TOOLS, REVISION_ONLY
        self.assertEqual(TOOLS['sleep'], ())
        self.assertEqual(REVISION_ONLY['sleep'], ('sleep',))
        tools = Path(__file__).resolve().parents[1] / 'frontend/src/lib/toolFreshness.ts'
        self.assertRegex(tools.read_text(encoding='utf8'), r"'sleep-analysis'\s*:\s*'sleep'")

    def test_every_navigation_entry_has_a_source_or_explicit_on_demand_policy(self):
        root = Path(__file__).resolve().parents[1] / 'frontend/src/lib'
        views = (root / 'dashboardViews.ts').read_text(encoding='utf8').split('const views:')[1].split('];')[0]
        nutrition = (root / 'nutritionViews.ts').read_text(encoding='utf8')
        entries = set(re.findall(r"""\bid:\s*["']([\w-]+)["']""", views + nutrition))
        policies = {
            'dailySummaries': 'overview overview-today activity-goals',
            'hrv': 'health-overview overview-details', 'sleep': 'sleep-analysis',
            'runnaCalendar': 'training-plan performance-plan',
            'activities': 'performance training-load activity-details run-analysis my-performance running-comparison training-trends',
            'status': 'training-status', 'vo2': 'vo2-max', 'endurance': 'endurance-score',
            'tolerance': 'running-tolerance', 'ratio chronic acute': 'load-focus',
            'hill': 'hill-score', 'readiness': 'training-readiness', 'spo2': 'pulse-ox-acclimation',
            'on-demand': 'ecg-exams gear-overview running-economy health-status profile user-profile',
            'food': 'nutrition nutrition-overview nutrition-trends', 'lab': 'lab blood-labs',
            'recipes': 'nutrition-recipes nutrition-ai-recipes', 'catalog stock': 'nutrition-catalog nutrition-catalog-supplements',
            'inventory': 'nutrition-consumption nutrition-inventory-history',
        }
        self.assertEqual(entries, {k for links in policies.values() for k in links.split()})
        rows = diag.freshness(self.core, self.state)
        self.assertFalse({k for keys in policies for k in keys.split()} - set(rows) - {'on-demand'})
