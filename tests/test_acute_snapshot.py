import json
import os
import sqlite3
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from studio_analytics.acute_snapshot import read_older_acute, SOURCE
from studio_analytics.training_log import training_log

DAY = date(2026, 12, 19)
ROWS = [
    {"date": "2026-09-20", "acuteLoad": 0},
    {"date": "2026-09-21", "acuteLoad": None},
    {"date": "2026-09-22", "acuteLoad": 42},
]

class AcuteSnapshotTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "acute.json"
        env = patch.dict(os.environ, {"GARMIN_STUDIO_ACUTE_SNAPSHOT_PATH": str(self.path)})
        env.start()
        self.addCleanup(env.stop)

    def write(self, rows=ROWS):
        self.path.write_text(json.dumps({"schema": 1, "source": SOURCE, "start": "2026-09-20",
                                         "end": "2026-09-22", "days": rows}), encoding="utf-8")

    def test_exact_slice_zero_and_unknown(self):
        self.write()
        first = date(2026, 9, 20)
        self.assertEqual(read_older_acute(first, first), {"2026-09-20": ROWS[0]})
        self.assertEqual(read_older_acute(first, DAY), {"2026-09-20": ROWS[0], "2026-09-22": ROWS[2]})

    def test_fail_closed_missing_duplicate_and_synthetic(self):
        first = date(2026, 9, 20)
        self.assertEqual(read_older_acute(first, DAY), {})
        for invalid in [ROWS[:2], ROWS[:2]+[ROWS[0]], ROWS[:2]+[dict(ROWS[2], acuteLoad=True)],
                        ROWS[:2]+[dict(ROWS[2], acuteLoad=-1)], ROWS[:2]+[dict(ROWS[2], acuteLoad=float("nan"))]]:
            self.write(invalid)
            self.assertEqual(read_older_acute(first, DAY), {})

    def test_existing_recent_values_win_and_api_cannot_invent_other_values(self):
        self.write()
        snapshot = {"days": [{"date": "2026-09-22", "readings": [{"primary": True, "time": "10:00", "load": 123}]}]}
        with sqlite3.connect(":memory:") as db:
            db.execute("CREATE TABLE analytics_activity_coverage (activity_date TEXT, complete INTEGER)")
            db.execute("PRAGMA query_only=ON")
            with patch("studio_analytics.training_log.read_activities", return_value=[]):
                result = training_log(db, DAY, snapshot)
        self.assertEqual(result["history"], [ROWS[0], {"date": "2026-09-22", "acuteLoad": 123}])
        self.assertEqual(result["coverage"], {})
    def test_exact_weekly_observations_fill_only_verified_missing_days(self):
        from studio_analytics.acute_snapshot import WEEKLY_SOURCE
        self.write()
        first = date(2025, 12, 21)
        weekly = self.path.with_name("garmin-acute-load-weekly-history.json")
        def row(day, load):
            return dict(date=day, sourceDate=day, primaryDeviceVerified=True, acuteLoad=load)
        rows = [row(str(first), 30), row("2026-09-20", 91), row("2026-09-21", 0)]
        doc = dict(schema=1, source=WEEKLY_SOURCE, start=str(first), end=str(DAY),
                   checkedAt="2026-12-19T13:00:00+00:00", observations=rows)
        weekly.write_text(json.dumps(doc), encoding="utf-8")
        before = weekly.read_bytes()
        result = read_older_acute(first, DAY)
        self.assertEqual(result[str(first)]["acuteLoad"], 30)
        self.assertEqual(result["2026-09-20"]["acuteLoad"], 0)  # Existing native readiness wins.
        self.assertEqual(result["2026-09-21"]["acuteLoad"], 0)  # Confirmed weekly zero fills the hole.
        self.assertNotIn("2026-09-23", result)
        self.assertEqual(weekly.read_bytes(), before)
        for override in (dict(sourceDate="2025-12-22"), dict(primaryDeviceVerified=False)):
            weekly.write_text(json.dumps(doc | {"observations": [rows[0] | override]}), encoding="utf-8")
            self.assertNotIn(str(first), read_older_acute(first, DAY))


if __name__ == "__main__":
    unittest.main()
