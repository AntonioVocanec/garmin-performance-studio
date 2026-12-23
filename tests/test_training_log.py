import sqlite3
import unittest
from unittest.mock import patch
from contextlib import closing
from datetime import date

from studio_analytics.migrations import migration_12
from studio_analytics.training_log import training_log


class TrainingLogTest(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("studio_analytics.training_log.read_older_acute", return_value={}))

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

    def test_explicit_zoned_start_matches_canonical_zagreb_day_before_showing_archive_time(self):
        import json
        from studio_analytics.training import read_activities
        from studio_analytics.training_nutrition import activity_start
        with closing(sqlite3.connect(':memory:')) as db:
            migration_12(db)
            db.execute('''CREATE TABLE activities (activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL,
                pace_seconds_per_km REAL, average_heart_rate REAL, training_load REAL, elevation_gain REAL)''')
            day='2026-03-29'
            for key, stamp in [('1','2026-03-28T23:30:07Z'),('2','2026-03-29T22:15:00Z'),
                               ('3','2026-03-29T01:15:00Z'),('4','2026-03-29T08:30:00'),
                               ('5','2026-03-28T08:30:00'),('6','2026-03-29')]:
                db.execute('INSERT INTO activities VALUES (?,?,?,NULL,0,NULL,600,NULL,NULL,12,NULL)',(key,day,'x'))
                db.execute('INSERT INTO analytics_activity_snapshots VALUES (?,?,?)',
                    (key,json.dumps({'date':stamp,'exampleDetail':1}),day))
            db.execute('PRAGMA query_only=ON')
            rows={v['id']:v for v in read_activities(db,day,day)}
            self.assertEqual(activity_start(rows['1']).isoformat(),'2026-03-28T23:30:07+00:00')
            self.assertEqual(rows['1']['startedAt'][:16],day+'T00:30')
            self.assertIsNone(rows['2']['startedAt'])
            self.assertNotIn('exampleDetail',rows['2'])
            self.assertEqual(rows['3']['startedAt'][:16],day+'T03:15')
            self.assertEqual(rows['4']['startedAt'],day+'T08:30:00')
            self.assertIsNone(rows['5']['startedAt'])
            self.assertIsNone(activity_start(rows['6']))

    def test_training_log_orders_the_two_autumn_occurrences_by_instant_in_both_lists(self):
        import json
        with closing(sqlite3.connect(':memory:')) as db:
            migration_12(db)
            db.execute('''CREATE TABLE activities (activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL,
                pace_seconds_per_km REAL, average_heart_rate REAL, training_load REAL, elevation_gain REAL)''')
            day='2026-10-25'
            for key, stamp in [('1',day+'T02:45:00+02:00'),('2',day+'T01:15:00Z'),('3',day+'T07:45:00'),('4',day)]:
                db.execute('INSERT INTO activities VALUES (?,?,?,NULL,0,NULL,600,NULL,NULL,12,NULL)',(key,day,'x'))
                db.execute('INSERT INTO analytics_activity_snapshots VALUES (?,?,?)',(key,json.dumps({'date':stamp}),day))
            db.execute('PRAGMA query_only=ON')
            for as_of, field in [(date.fromisoformat(day),'activities'),(date(2027,12,1),'olderActivities')]:
                self.assertEqual([r['id'] for r in training_log(db,as_of)[field]],['3','2','1','4'])
