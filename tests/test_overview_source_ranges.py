import json
import sqlite3
import unittest
from datetime import date, timedelta
from unittest.mock import patch

import server as core
from garmin_reads import GarminReadPool
from studio_analytics.migrations import migration_12


DAY = date(2026, 3, 30)
TODAY = DAY.isoformat()
YESTERDAY = (DAY - timedelta(days=1)).isoformat()
OLDER_END = (DAY - timedelta(days=14)).isoformat()
FETCHED = TODAY + "T08:00:00+02:00"


class DashboardSourceRanges(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        for migrate in (core._migration_1, core._migration_2, migration_12):
            migrate(self.db)
        pool = GarminReadPool()
        self.addCleanup(pool.executor.shutdown)
        self.enterContext(patch.multiple(
            core, _archive_schema_ready=True, archive_connection=lambda: self.db,
            API_KEY="fixture", dashboard_reads=pool, SLEEP_TARGET_MINUTES=480,
            cached_runna_schedule=lambda *_: {"ok": True, "configured": False},
            safe_garmin_training_call=lambda *_: {"ok": True, "data": {}},
            fetch_activity_history=lambda *_: {"ok": True, "data": []},
        ))

    def dashboard(self, samples):
        def source(path, params, force_refresh=False):
            end = (params or {}).get("endDate") or path.split("/")[-1]
            for (endpoint, last), result in samples.items():
                if endpoint in path and end == last:
                    return {"ok": True, "_fetchedAt": FETCHED, **result}
            return {"ok": True, "data": [], "_fetchedAt": FETCHED}

        with patch.object(core, "safe_call", source):
            payload = core.build_dashboard(DAY)
        self.assertIsNone(payload["continuation"])
        return payload["normalized"]

    def test_stray_rows_cannot_borrow_the_next_ranges_fresh_timestamp(self):
        earlier = TODAY + "T05:30:00+02:00"
        with self.db:
            self.db.execute("INSERT INTO health_observations VALUES (?,?,?,?,?)",
                            (TODAY, "sleepSeconds", 25200, "sleepHistory", earlier))

        # A stale interval leaks a day the fresh response does not contain.
        stale = {"partial": True, "freshness": "stale", "_fetchedAt": earlier}
        sleep = {"calendarDate": YESTERDAY, "sleepTimeSeconds": 23400}
        result = self.dashboard({
            ("dailySleepSummariesByDate", OLDER_END): {
                **stale, "data": [{"calendarDate": TODAY, "sleepTimeSeconds": 21600}]},
            ("dailySleepSummariesByDate", TODAY): {"data": [sleep, sleep]},
            ("stats/stress/daily", OLDER_END): {
                **stale, "data": [{"calendarDate": TODAY, "overallStressLevel": 88}]},
            ("stats/stress/daily", TODAY): {
                "data": [{"calendarDate": YESTERDAY, "overallStressLevel": 0}]},
            ("stats/steps/daily", OLDER_END): {
                **stale, "data": [{"calendarDate": TODAY, "totalSteps": 9000}]},
        })

        observations = [tuple(row) for row in self.db.execute(
            "SELECT observation_date, metric, value, fetched_at FROM health_observations "
            "ORDER BY observation_date, metric")]
        self.assertEqual(observations, [
            (YESTERDAY, "sleepSeconds", 23400, FETCHED),
            (YESTERDAY, "stress", 0, FETCHED),
            (TODAY, "sleepSeconds", 25200, earlier),
        ])
        self.assertIsNone(result["recovery"]["steps"])
        self.assertIsNone(result["recovery"]["stressLevel"])
        self.assertEqual([r["date"] for r in result["sleep"]["history"]], [YESTERDAY])
        self.assertEqual(result["sleepDebt"]["debtSeconds"], 5400)

    def test_bad_energy_values_do_not_break_dashboard_serialization(self):
        result = self.dashboard({
            ("usersummary-service/v2/dailysummaries", TODAY): {"data": [
                {"calendarDate": YESTERDAY, "calories": {"burnedActive": 0, "burnedTotal": 2100}},
                {"calendarDate": TODAY, "calories": {"burnedActive": "NaN", "burnedTotal": "inf"}},
            ]},
        })
        json.dumps(result, allow_nan=False)
        self.assertIn({"date": YESTERDAY, "activeCalories": 0, "totalCalories": 2100},
                      result["energyHistory"])
        self.assertIsNone(result["dailySummary"]["activeCalories"])
        self.assertIsNone(result["dailySummary"]["totalCalories"])

    def test_energy_history_agrees_with_daily_values_for_split_rows(self):
        result = self.dashboard({
            ("usersummary-service/v2/dailysummaries", TODAY): {"data": [
                {"calendarDate": TODAY + "-bad", "calories": {"burnedActive": 500}},
                {"calendarDate": TODAY, "calories": "missing"},
                {"calendarDate": TODAY, "calories": {"burnedActive": 0}},
                {"calendarDate": TODAY, "calories": {"burnedTotal": 2100, "burnedActive": 450}},
                {"calendarDate": "2026-03-31", "calories": {"burnedActive": 300}},
            ]},
        })
        self.assertEqual(result["energyHistory"], [{"date": TODAY, "activeCalories": 0, "totalCalories": 2100}])
        self.assertEqual(result["dailySummary"]["activeCalories"], 0)
        self.assertEqual(result["dailySummary"]["totalCalories"], 2100)
