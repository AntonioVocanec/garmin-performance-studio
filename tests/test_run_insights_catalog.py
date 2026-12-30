"""Synthetic SQLite catalog and segmented route comparisons. Never open a live archive."""
from contextlib import contextmanager
import sqlite3
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from studio_analytics import run_insights_catalog as api


class RunCatalog(unittest.TestCase):
    ARCHIVE_PATH = ":memory:"

    @contextmanager
    def archive_connection(self):
        yield self.db

    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.execute("""CREATE TABLE activities(activity_id TEXT, activity_date TEXT, sport TEXT,
                         distance_meters REAL, is_run INTEGER)""")
        self.db.executemany("INSERT INTO activities VALUES(?,?,?,?,?)", [
            (str(i), f"2026-02-{i:02}", "running", 5000, 1) for i in range(1, 10)
        ] + [("10", "2026-02-08", "treadmill_running", 5000, 1),
             ("11", "2026-02-08", "cycling", 5000, 0), ("12", "2026-02-07", "running", 5000, 1)])
        self.request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(hill=SimpleNamespace(data={}))))
        self.enterContext(patch.object(api.details, "SQL", "SELECT a.* FROM activities a"))
        self.scope = self.enterContext(patch.object(api.details, "scope_for", return_value=("archive", "owner")))
        self.enterContext(patch.object(api.details, "one", side_effect=self.project))
        self.enterContext(patch.object(api.details, "selected", side_effect=self.selected))

    def selected(self, core, key, day, subtype):
        self.db.row_factory = sqlite3.Row
        return self.db.execute("SELECT * FROM activities WHERE activity_id=?", (key,)).fetchone()

    def project(self, row, *args):
        if row["activity_id"] == "2":
            return None
        km = [dict(km=n, pace=290 + n * 10, pulse=100 + n * 10, power=0, coverage=1, pulseCoverage=1)
              for n in range(1, 6)]
        if row["activity_id"] == "8":
            km[1]["coverage"] = .9
        return dict(id=row["activity_id"], name="Test", type=row["sport"], indoor=row["sport"]=="treadmill_running",
                    day=row["activity_date"], date=row["activity_date"]+(" 12:00" if row["activity_id"]=="7" else " 09:00"),
                    s=dict(distanceMeters=5000), bins=[], laps=[], km=km, hill={}, weather={})

    def test_separate_laps_count_for_watch_filter_without_exposing_samples(self):
        def watch(row, *args):
            run = self.project(row)
            if run:
                run['unalignedLaps'] = [{'distanceMeters': 870}, {'distanceMeters': 120}]
            return run
        with patch.object(api.details, 'one', side_effect=watch):
            items = api.catalog(self, self.request)['items']
        self.assertTrue(items)
        self.assertTrue(all(r['laps'] == 2 and 'unalignedLaps' not in r for r in items))

    def test_only_runs_and_no_gps_or_measurements_in_catalog(self):
        with patch.object(api.run_gps_view, "record", side_effect=AssertionError):
            data = api.catalog(self, self.request)
        self.assertEqual((len(data["items"]), data["skipped"]), (10, 1))
        self.assertEqual(data["items"][0]["id"], "9")
        self.assertTrue(all(r["km"] == 5 and not (set(r) & {"path", "points", "s", "fractions"}) for r in data["items"]))
        self.assertNotIn("11", [r["id"] for r in data["items"]])
        self.scope.assert_called_with(self, self.request, expected=("archive", "owner"))

    def test_gps_index_is_only_status_and_rechecks_scope(self):
        with patch.object(api.run_gps_view, "record", side_effect=lambda db,scope,r:
                          {"state":"no_gps"} if r["id"]=="10" else None):
            states = api.gps_index(self, self.request)["states"]
            self.assertEqual((states["10"], states["9"]), ("no_gps", "unavailable"))
            self.assertNotIn("11", states)
            self.scope.side_effect = [("archive","owner"), HTTPException(503)]
            with self.assertRaises(HTTPException):
                api.gps_index(self, self.request)

    def test_full_matching_kilometers_sorted_by_start_and_no_unobserved_pulse(self):
        result = api.kilometers(self, self.request, "9", "2026-02-09", "running", 1, 2)
        self.assertEqual([r["id"] for r in result["references"]], ["7","12","6","5","4"])
        self.assertFalse(result["routeVerified"])
        self.assertEqual((result["current"]["pace"], result["current"]["power"]), (305,0))
        self.assertAlmostEqual(result["current"]["pulse"], (300*110+310*120)/610)
        run = self.project(self.selected(self,"9",None,None))
        run["km"][0]["pulseCoverage"] = .94
        self.assertIsNone(api.kilometer_row(run,1,2)["pulse"])
        run["km"][0]["power"] = None
        self.assertIsNone(api.kilometer_row(run,1,2)["power"])
        run["km"].pop(0)
        self.assertIsNone(api.kilometer_row(run,1,2))

    def test_missing_range_or_mismatched_selection_does_not_compare(self):
        result = api.kilometers(self, self.request, "8", "2026-02-08", "running", 2, 4)
        self.assertIsNone(result["current"])
        self.assertEqual(result["references"], [])
        for day,sport,a,b,code in [("2026-02-08","running",2,1,422),
                                  ("2026-02-07","running",1,2,404),
                                  ("2026-02-08","treadmill_running",1,2,404)]:
            with self.assertRaises(HTTPException) as exc:
                api.kilometers(self, self.request,"8",day,sport,a,b)
            self.assertEqual(exc.exception.status_code,code)
