import sqlite3
import unittest
from contextlib import closing
from datetime import date
from unittest.mock import patch
from studio_analytics.migrations import migration_12
from studio_analytics.training_log import training_log

class CalendarGoalStartTest(unittest.TestCase):
    @patch("studio_analytics.training_log.read_older_acute", return_value={})
    def test_supplement_never_expands_rolling_activity_coverage_or_load(self, acute):
        with closing(sqlite3.connect(":memory:")) as db:
            migration_12(db)
            db.execute("""CREATE TABLE activities (activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL, pace_seconds_per_km REAL,
                average_heart_rate REAL, training_load REAL, elevation_gain REAL)""")
            db.executemany("INSERT INTO activities VALUES(?,?,'QA','running',1,4200.25,2200,NULL,NULL,12,0)",
                           [("a","2024-01-01"),("b","2024-01-02"),("c","2024-12-31")])
            for gate, anchor in [(False,date(2024,12,31)),(True,date(2024,12,30)),
                                 (True,date(2023,12,31)),(True,date(2024,1,1))]:
                self.assertNotIn("calendarGoalStart",training_log(db,anchor,calendar_goal_start=gate))
            for state in (None,0,1):
                if state is not None:
                    db.execute("INSERT OR REPLACE INTO analytics_activity_coverage VALUES ('2024-01-01',?,'QA')",(state,))
                a=training_log(db,date(2024,12,31),calendar_goal_start=True)
                chart=training_log(db,date(2024,12,31),calendar_goal_start=True,include_older=False)
                self.assertEqual(chart,{k:v for k,v in a.items() if k!="olderActivities"})
                self.assertEqual([x["id"] for x in a["olderActivities"]],["a"])
                self.assertEqual([x["id"] for x in a["activities"]],["c","b"])
                self.assertNotIn("2024-01-01",a["coverage"])
                s=a["calendarGoalStart"]
                self.assertEqual((s["date"],s["verified"]),("2024-01-01",state==1))
                self.assertEqual([(x["id"],x["distanceMeters"]) for x in s["activities"]],[("a",4200.25)])
                self.assertEqual(a["history"],[])
                first,last=acute.call_args.args
                self.assertEqual((str(first),str(last)),("2024-01-02","2024-12-31"))
            db.execute("DELETE FROM activities WHERE activity_id='a'")
            s=training_log(db,date(2024,12,31),calendar_goal_start=True)["calendarGoalStart"]
            self.assertTrue(s["verified"]);self.assertEqual(s["activities"],[])
