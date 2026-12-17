"""Cross-check both sign conventions against one isolated six-run sample."""
from datetime import date, timedelta
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

import server
from studio_analytics.routes import create_router
from studio_analytics.run_evidence import _diaries, run_evidence
from studio_analytics.run_insights import intake_pairs
from studio_analytics.run_questions import extra_factors


class RunInterpretationTests(TestCase):
    today = date(2026, 3, 30)

    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.multiple(server, ARCHIVE_PATH=folder/'test.sqlite3',
                                         BACKUP_DIR=folder/'backups', _archive_schema_ready=False,
                                         iso_today=lambda: self.today, safe_call=self.forbid_calls))
        server.initialize_archive()
        seed = run_path(str(Path(__file__).parents[1]/'preview'/'run-analysis'/'seed.py'))['seed']
        seed(server, self.today)
        app = FastAPI()
        app.include_router(create_router(server))
        self.client = self.enterContext(TestClient(app))

    def forbid_calls(self, *args, **kwargs):
        self.fail('The local comparisons must not request Garmin data')

    def report(self, route, **params):
        response = self.client.get('/api/analytics/'+route, params=dict(day=str(self.today), **params))
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_same_six_dates_opposite_pulse_subtractions(self):
        with server.archive_connection() as db:
            report = run_evidence(db, self.today, '9101', 90, self.today)
            intake = intake_pairs(report, 1, 'pulse')
        first = self.report('run-outlook', activityId='9101')['lag']['windows'][0]
        self.assertEqual(first['days'], 1)
        retrospective = first['carbsPairs']
        self.assertEqual((len(intake['pairs']), intake['center']), (3, 5))
        self.assertEqual((retrospective['n'], retrospective['delta']), (3, -5))
        self.assertEqual(intake['skipped']['diary'], 1)
        low_first, high_first = set(), set()
        for pair in intake['pairs']:
            self.assertEqual((pair['low']['pulse'], pair['high']['pulse'], pair['delta']), (150, 145, 5))
            low_first.update((pair['low']['day'], pair['high']['day']))
        for pair in retrospective['pairs']:
            self.assertEqual((pair['lowPulse'], pair['highPulse'], pair['delta']), (150, 145, -5))
            high_first.update((pair['low'], pair['high']))
        self.assertEqual(len(low_first), 6)
        self.assertEqual(low_first, high_first)

    def test_deficit_and_signed_balance_inputs(self):
        yesterday = str(self.today - timedelta(days=1))
        period = self.report('run-outlook', activityId='9101')['lag']['windows'][0]
        with server.archive_connection() as db:
            diary = _diaries(db, self.today, self.today)
            spent, = db.execute("SELECT value FROM health_observations WHERE observation_date=? "
                                "AND metric='burnedTotal'", (yesterday,)).fetchone()
            rows = [dict(activityId='9101', diary=yesterday)]
            extra_factors(db, rows, [], diary, self.today, self.today)
            self.assertEqual((period['kcal'], spent), (2000, 2300))
            # The Svelte components compute this balance from the two independently delivered inputs.
            self.assertEqual(period['kcal'] - spent, -300)
            self.assertEqual(rows[0]['deficit'], 300)
            diary[yesterday]['complete'] = False
            extra_factors(db, rows, [], diary, self.today, self.today)
            self.assertIsNone(rows[0]['deficit'])

    def test_same_day_different_time_effort_and_coverage(self):
        response = self.report('training-nutrition', window='auto')
        runs = {w['run']['id']: w['run'] for w in response['workouts']}
        self.assertEqual(set(runs), {'9101', '9102'})
        self.assertEqual(runs['9101']['rpe'], 3)
        self.assertIsNone(runs['9102']['rpe'])
        self.assertLess(runs['9101']['startedAt'], runs['9102']['startedAt'])
        self.assertFalse(response['runDayFood']['complete'])
        result = self.report('run-outlook', activityId='9102')
        self.assertEqual(result['activityId'], '9102')
        pairs = result['lag']['windows'][0]['carbsPairs']
        self.assertEqual((pairs['n'], pairs['delta']), (0, None))
