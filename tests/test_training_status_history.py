import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from studio_analytics.status_history import _code, observe, window


class StatusHistoryTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name) / "isolated.sqlite3"
        self.today = date(2026, 10, 26)  # Zagreb clocks have just changed.
        self.file = Path(str(self.db) + "-training-status.json")

    def record(self, day, value, **extra):
        observe(self.db, day, dict(date=day.isoformat(), feedback=value, **extra), self.today)

    def test_strict_dates_late_rows_no_inference(self):
        old = self.today - timedelta(days=3)
        self.record(old, "PRODUCTIVE_IMPROVING", sinceDate="2026-01-01", secret="never-store")
        observe(self.db,self.today,dict(date=str(old),feedback="PEAKING"),self.today)
        observe(self.db,self.today,dict(feedback="PEAKING"),self.today)
        self.record(self.today, None)
        self.record(self.today + timedelta(days=1), "UNPRODUCTIVE")
        self.assertEqual(window(self.db,self.today,self.today),[dict(date=str(old),code="PRODUCTIVE")])
        self.assertEqual(json.loads(self.file.read_bytes()),{"version":1,"days":{str(old):"PRODUCTIVE"}})
        self.assertFalse(self.db.exists())

    def test_bounds_retention_and_updates(self):
        for age in (365,364,90,89,28,27,7,6,0):
            self.record(self.today - timedelta(days=age), "MAINTAINING")
        self.record(self.today, "PEAKING_TAPER")
        def ages(rows):
            return [(self.today-date.fromisoformat(r['date'])).days for r in rows]
        data=window(self.db,self.today,self.today)
        self.assertEqual(ages(data), [89,28,27,7,6,0])
        self.assertEqual(data[-1]['code'],'PEAKING')
        self.assertEqual(ages(window(self.db, self.today - timedelta(days=1), self.today)), [90,89,28,27,7,6])
        self.assertEqual(ages(window(self.db,self.today,self.today,365)), [364,90,89,28,27,7,6,0])
        self.assertEqual(len(json.loads(self.file.read_bytes())['days']),8)
        mtime=self.file.stat().st_mtime_ns
        self.record(self.today, "PEAKING_TAPER")
        self.assertEqual(mtime,self.file.stat().st_mtime_ns)

    def test_coverage_unknown_no_status_recovery_paused_and_load_only(self):
        for raw,expected in [('NO_STATUS','NO_STATUS'),('RECOVERING','RECOVERY'),('RECOVERY','RECOVERY'),
                             ('TRAINING_STATUS_PAUSED','PAUSED'),('novel','UNKNOWN')]:
            self.assertEqual(_code({'feedback':raw}),expected)
        self.assertEqual(_code({'trainingStatus':0}), 'UNKNOWN')
        self.assertIsNone(_code({'acuteLoad':12}))
        self.assertEqual(_code({'feedback':None,'trainingStatus':'PRODUCTIVE'}),'PRODUCTIVE')

    def test_concurrent_dates_and_corrupt_file_never_overwritten(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(lambda i:self.record(self.today-timedelta(days=i),'RECOVERY'),range(40)))
        self.assertEqual(len(window(self.db,self.today,self.today)),40)
        self.file.write_bytes(b'{')
        with self.assertRaises(ValueError):
            self.record(self.today,'PRODUCTIVE')
        self.assertEqual(self.file.read_bytes(),b'{')
        with self.assertRaises(ValueError):
            window(self.db,self.today,self.today)

    def test_real_route_and_existing_source_capture(self):
        from fastapi.testclient import TestClient
        from unittest.mock import Mock, patch
        import app
        import server
        api = Mock()
        api.get_training_status.return_value = {"mostRecentTrainingStatus":{"latestTrainingStatusData":{
            "device": {"primaryTrainingDevice":True, "calendarDate":str(self.today), "trainingStatusFeedbackPhrase":"PRODUCTIVE"}
        }}}
        api.get_running_tolerance.return_value = []
        api.get_endurance_score.return_value = {}
        api.get_max_metrics_range.return_value = []
        with patch.object(server,'ARCHIVE_PATH',self.db), patch.object(server,'iso_today',return_value=self.today), \
             patch.object(server,'_get_garmin_connect_client',return_value=api), \
             patch.object(server,'cached_call',side_effect=lambda key,fn,force: fn()):
            client=TestClient(app.app)
            path='/api/analytics/training-status-history?day='+str(self.today)
            self.assertEqual(client.get(path).json()['observations'],[])
            self.assertEqual(api.method_calls,[])
            self.assertTrue(server.safe_garmin_training_call(self.today)['ok'])
            response=client.get(path)
            self.assertEqual(response.headers['Cache-Control'],'private, no-store')
            self.assertEqual(response.json(),dict(ok=True,date=str(self.today),observations=[
                {'date':str(self.today),'code':'PRODUCTIVE'}]))
            self.assertEqual([x[0] for x in api.method_calls],['get_training_status','get_running_tolerance','get_endurance_score','get_max_metrics_range'])
            self.record(self.today-timedelta(days=364), 'PEAKING')
            self.assertEqual(len(client.get(path).json()['observations']),1)
            self.assertEqual(len(client.get(path+'&days=365').json()['observations']),2)
            self.assertEqual(client.get(path+'&days=366').status_code,422)
            self.assertEqual(client.get('/api/analytics/training-status-history?day=1600-01-01').status_code,422)

    def test_empty_read_does_not_create_storage(self):
        self.assertEqual(window(self.db,self.today,self.today), [])
        self.assertFalse(self.file.exists())
