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
                             {'recoveryTrends': [{'date': '2026-12-21', 'hrv': 12345},
                              {'date': '2026-12-22', 'hrv': None}]}, TODAY)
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

    def test_missed_day_is_independent_for_both_load_sources(self):
        for d in (date(2026, 12, 21), TODAY):
            self.job.archive.add(d, 1, TODAY, self.job.clock())
        with patch.object(self.job.archive, 'chronic_rows', return_value=[{'date': '2026-12-21'}]):
            rows = diag.freshness(self.core, self.state)
        self.assertEqual(rows['ratio']['gaps'], ['2026-12-22'])
        self.assertEqual(rows['ratio']['state'], 'current')
        self.assertEqual(rows['chronic']['state'], 'no_reading')
        self.assertIsNone(rows['chronic']['lastSuccess'])
        self.assertEqual(rows['ratio']['retryAfterUtc'], '2026-12-23T10:30:00+00:00')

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

    def test_dashboard_source_registry_matches_named_sources(self):
        dashboard = Path(__file__).resolve().parents[1] / 'frontend/src/legacy/dashboard.ts'
        names = dashboard.read_text(encoding='utf8').split('const sourceNames={', 1)[1].split('}', 1)[0]
        self.assertEqual(set(re.findall(r'(\w+)\s*:', names)), diag.DASHBOARD)

    def test_every_navigation_entry_has_a_source_or_explicit_on_demand_policy(self):
        root = Path(__file__).resolve().parents[1] / 'frontend/src/lib'
        views = (root / 'dashboardViews.ts').read_text(encoding='utf8').split('const views:')[1].split('];')[0]
        nutrition = (root / 'nutritionViews.ts').read_text(encoding='utf8')
        entries = set(re.findall(r"""\bid:\s*["']([\w-]+)["']""", views + nutrition))
        policies = {
            'dailySummaries': 'overview overview-today activity-goals',
            'hrv': 'health-overview overview-details',
            'runnaCalendar': 'training-plan performance-plan',
            'activities': 'performance training-load activity-details run-analysis my-performance running-comparison training-trends',
            'status': 'training-status', 'vo2': 'vo2-max', 'endurance': 'endurance-score',
            'tolerance': 'running-tolerance', 'ratio chronic acute': 'load-focus',
            'hill': 'hill-score', 'readiness': 'training-readiness', 'spo2': 'pulse-ox-acclimation',
            'on-demand': 'ecg-exams gear-overview running-economy health-status',
            'food': 'nutrition nutrition-overview nutrition-trends', 'lab': 'lab blood-labs',
            'recipes': 'nutrition-recipes nutrition-ai-recipes', 'catalog stock': 'nutrition-catalog nutrition-catalog-supplements',
            'inventory': 'nutrition-consumption nutrition-inventory-history',
        }
        self.assertEqual(entries, {k for links in policies.values() for k in links.split()})
        rows = diag.freshness(self.core, self.state)
        self.assertFalse({k for keys in policies for k in keys.split()} - set(rows) - {'on-demand'})
