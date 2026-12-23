from contextlib import closing
from datetime import date
import json
import sqlite3
import unittest

import server
from studio_analytics.migrations import migration_12
from studio_analytics.training import daily_loads, read_activities


class TrainingSaunaSport(unittest.TestCase):
    def test_native_ride_keeps_its_category_in_training_balance(self):
        day = date(2026, 4, 17)
        rows = [server.normalize_activity_item({
            "activityId": i, "activityName": name, "activityType": {"typeKey": sport},
            "startTimeLocal": day.isoformat(), "distanceInMeters": metres, "duration": 1200,
        }) for i, name, sport, metres in [
            (1, "Ride to Sauna Road", "cycling", 8000),
            (2, "Walking past Saunaberg", "walking", 2000),
            (3, " Sauna ", "cycling", 0),
            (4, "Evening", "sauna", 0),
        ]]
        groups = {r["key"]: r for r in server.summarize_training_balance(rows, day)["current"]["sports"]}
        self.assertIn("cycling", groups, groups)
        self.assertEqual((groups["cycling"]["activityCount"], groups["cycling"]["distanceKm"]), (1, 8))
        self.assertEqual((groups["walking"]["activityCount"], groups["walking"]["distanceKm"]), (1, 2))
        self.assertEqual(groups["sauna"]["activityCount"], 2)

    def test_readonly_training_log_does_not_exclude_ride_with_legacy_sauna_flag(self):
        day = date(2026, 4, 17)
        with closing(sqlite3.connect(":memory:")) as db:
            migration_12(db)
            db.execute("""CREATE TABLE activities (activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL,
                pace_seconds_per_km REAL, average_heart_rate REAL, training_load REAL, elevation_gain REAL)""")
            db.executemany("INSERT INTO activities VALUES (?,?,?,?,0,?,1200,NULL,NULL,?,0)", [
                ("a", str(day), "Saunaberg loop", "road_biking", 7000, 40),
                ("b", str(day), " Sauna ", "indoor_cardio", None, 15),
                ("c", str(day), "Evening", "sauna", None, 16),
            ])
            db.execute("INSERT INTO analytics_activity_snapshots VALUES (?,?,?)",
                       ("a", json.dumps({"isSauna": True}), str(day)))
            db.execute("INSERT INTO analytics_activity_coverage VALUES (?,1,?)", (str(day), str(day)))
            db.execute("PRAGMA query_only=ON")
            actual = daily_loads(db, day, day)[str(day)]
            self.assertEqual((actual["activityCount"], actual["load"]), (1, 40), actual)
            self.assertEqual({i["id"]: i["isSauna"] for i in read_activities(db, day, day)},
                             {"a": False, "b": True, "c": True})
