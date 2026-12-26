from datetime import date
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio_analytics import mcp_profile_extra, mcp_rich_passive
from studio_analytics.mcp_profile_companion_contract import record_item
from studio_analytics.routes import create_router
from studio_analytics.run_archive import LocalRuns


def accepted(activity, value, day='2024-01-03', kind=3):
    return record_item(dict(id=activity * 100000 + value, activityId=activity,
                            typeId=kind, value=value, activityType='running', status='ACCEPTED',
                            activityName='Official', activityStartDateTimeLocal=day+'T09:00:00'))


class RunRecordTests(TestCase):
    def setUp(self):
        path = Path(self.enterContext(TemporaryDirectory())) / 'synthetic.sqlite3'
        self.store = LocalRuns(path)
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT, sport TEXT, is_run INTEGER,
              distance_meters REAL, duration_seconds REAL, pace_seconds_per_km REAL, average_heart_rate REAL,
              training_load REAL,elevation_gain REAL);
            CREATE TABLE analytics_activity_snapshots(activity_id TEXT,data_json TEXT,fetched_at TEXT);
        """)
        core = SimpleNamespace(archive_connection=lambda: self.db, ARCHIVE_PATH=path,
                               GARMIN_MCP_EXECUTABLE='mock', iso_today=lambda: date(2026, 12, 26))
        scope = ('test-archive', 'test-owner')
        self.context = self.enterContext(patch.object(mcp_rich_passive, 'context', return_value=(object(), scope)))
        self.verify = self.enterContext(patch.object(mcp_rich_passive, 'verified_scope', return_value=scope))
        self.records = self.enterContext(patch.object(mcp_profile_extra, '_safe_read', return_value=None))
        app = FastAPI()
        app.include_router(create_router(core))
        self.client = self.enterContext(TestClient(app))

    def add(self, key, day='2024-01-03', meters=6000, kind='running', is_run=True, name='Local', km=False):
        self.db.execute("INSERT INTO activities VALUES (?,?,?,?,?,?,1800,300,140,20,10)",
                        (str(key), day, name, kind, is_run, meters))
        if km:
            run = dict(id=str(key), date=day, type=kind, distanceMeters=meters, durationSeconds=1800)
            self.store.update(run, km=[dict(km=i, coverage=1, elapsed=i*300, pulse=140) for i in range(1, 7)])

    def get(self, kind=3, end='2026-12-25'):
        return self.client.get('/api/analytics/run-records', params=dict(typeId=kind, end=end))

    def test_exact_identity_current_over_history_and_local_estimate(self):
        self.add(11, kind='trail_running', km=True)
        self.add(12, day='2024-01-04')
        self.add(13, kind='virtual_run')
        self.add(14, km=True)
        self.records.return_value = dict(
            snapshot=dict(items=[accepted(11, 1300)]),
            history=[accepted(11, 1290), accepted(12, 1360), accepted(12, 1340),
                     accepted(13, 1350), accepted(15, 1370), accepted(16, 300, kind=1)])
        response = self.get()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['cache-control'], 'private, no-store')
        data = response.json()
        self.assertEqual((data['typeId'], data['meters'], data['end']), (3, 5000, '2026-12-25'))
        rows = data['rows']
        self.assertEqual([(r['id'], r['value'], r['type']) for r in rows], [
            ('11', 1300, 'trail_running'), ('12', 1340, None), ('13', 1350, None),
            ('15', 1370, None), ('14', 1500, 'running')])
        self.assertEqual([r['id'] for r in rows if r['current']], ['11'])
        self.assertEqual((rows[0]['name'], rows[1]['name']), ('Local', 'Official'))
        self.assertEqual([r['source'] for r in rows], ['garmin']*4 + ['km'])
        for row in rows:
            self.assertEqual(set(row), {'id', 'date', 'name', 'type', 'source', 'current', 'value'})
        self.assertNotIn('test-owner', response.text)

    def test_longest_descending_excludes_ineligible_and_future_activities(self):
        self.add(21, meters=18000)
        self.add(22, day='2026-12-25', meters=26000)
        self.add(23, day='2026-12-26', meters=30000)
        self.add(24, kind='cycling', is_run=False)
        self.add(25, name='Sauna')
        self.add(26, meters=0)
        for malformed in ('0', '01', '-1', 'bad', '9'*21):
            self.add(malformed)
        self.records.return_value = dict(snapshot=None, history=[
            accepted(27, 20000, kind=7), accepted(27, 21000, kind=7)])
        data = self.get(7).json()
        self.assertIsNone(data['meters'])
        self.assertEqual([(r['id'], r['value']) for r in data['rows']],
                         [('22', 26000), ('27', 21000), ('21', 18000)])

    def test_no_inferred_effort_from_summary_or_later_record(self):
        self.add(31)
        self.add(32, meters=4999, km=True)
        self.add(33, day='2026-12-26', km=True)
        self.records.return_value = dict(snapshot=dict(items=[accepted(33, 1240, '2026-12-26')]), history=[])
        self.assertEqual(self.get().json()['rows'], [])
        self.assertEqual(self.get(8).status_code, 422)
        self.assertEqual(self.get(end='2026-12-27').status_code, 422)

    def test_missing_or_changed_owner_never_returns_history(self):
        self.add(41, km=True)
        self.verify.return_value = ('test-archive', 'other-owner')
        self.assertEqual(self.get().status_code, 409)
        self.records.reset_mock()
        self.context.return_value = (None, None)
        self.assertEqual(self.get().status_code, 503)
        self.records.assert_not_called()
