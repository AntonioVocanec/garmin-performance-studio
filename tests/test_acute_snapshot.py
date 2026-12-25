import json
import os
import sqlite3
from contextlib import closing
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
        with closing(sqlite3.connect(":memory:")) as db:
            db.execute("CREATE TABLE analytics_activity_coverage (activity_date TEXT, complete INTEGER)")
            db.execute("CREATE TABLE activities (activity_id TEXT PRIMARY KEY, activity_date TEXT)")
            db.execute("PRAGMA query_only=ON")
            with patch("studio_analytics.training_log.read_activities", return_value=[]):
                result = training_log(db, DAY, snapshot)
                snapshot["days"][0]["readings"].append({"primary": True, "time": "10:00", "load": 127})
                ambiguous = training_log(db, DAY, snapshot)
                self.assertEqual(ambiguous["history"], [ROWS[0], ROWS[2]])
                self.assertEqual(db.total_changes, 0)
        self.assertEqual(result["history"], [ROWS[0], {"date": "2026-09-22", "acuteLoad": 123}])
        self.assertEqual(result["coverage"], {})

if __name__ == "__main__":
    unittest.main()
