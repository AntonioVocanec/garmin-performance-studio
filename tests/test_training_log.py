import sqlite3
import unittest
from contextlib import closing
from datetime import date

from studio_analytics.migrations import migration_12
from studio_analytics.training_log import training_log


class TrainingLogTest(unittest.TestCase):
    def test_calendar_boundaries_zero_missing_and_private_fields(self):
        with closing(sqlite3.connect(":memory:")) as db:
            migration_12(db)
            db.execute("""CREATE TABLE activities (activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL,
                pace_seconds_per_km REAL, average_heart_rate REAL, training_load REAL, elevation_gain REAL)""")
            db.executemany("INSERT INTO activities VALUES (?,?,?,NULL,0,NULL,NULL,NULL,NULL,?,NULL)", [
                ("0","2025-12-17","old",11), ("1","2025-12-18","a",None),
                ("2","2026-12-17","Sauna",0), ("3","2026-12-18","future",12)])
            db.execute("""INSERT INTO analytics_activity_snapshots VALUES
                ('2','{"date":"2026-12-17T10:00","secret":"private"}','2026-12-17')""")
            db.executemany("INSERT INTO analytics_activity_coverage VALUES (?,?,'')",
                           [("2026-12-15",0),("2026-12-16",1),("2026-12-18",1)])
            db.execute("PRAGMA query_only=ON")
            data = training_log(db, date(2026,12,17))
            self.assertEqual(data["coverage"], {"2026-12-15":False,"2026-12-16":True})
            self.assertEqual([a["id"] for a in data["activities"]], ["2","1"])
            sauna, first = data["activities"]
            self.assertTrue(sauna["isSauna"])
            self.assertEqual(sauna["trainingLoad"], 0)
            self.assertIsNone(first["trainingLoad"])
            self.assertNotIn("secret", sauna)
            self.assertEqual(data["history"], [])

    def test_use_only_measured_unambiguous_primary_load(self):
        from studio_analytics.training_log import _measured_load

        def row(day, *values):
            return dict(date=day, readings=[dict(primary=True, time="09:00", load=v) for v in values])
        data = {"days": [row("2026-01-01",180), row("2026-12-14",13,18),
                         row("2026-12-15",0), row("2026-12-16",None,-2),
                         row("2026-12-17", 154, 154), row("2026-12-18",56)]}
        data["days"][4]["readings"].append(dict(primary=False, time="12:00", load=56))
        self.assertEqual(list(_measured_load(data, date(2026,12,17))),
                         [{"date":"2026-12-15","acuteLoad":0},{"date":"2026-12-17","acuteLoad":154}])
