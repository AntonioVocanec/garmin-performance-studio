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

    def dashboard(self, samples, *, full=False):
        def source(path, params=None, force_refresh=False):
            end = (params or {}).get("endDate") or path.split("/")[-1]
            for (endpoint, last), result in samples.items():
                if endpoint in path and end == last:
                    return {"ok": True, "_fetchedAt": FETCHED, **result}
            return {"ok": True, "data": [], "_fetchedAt": FETCHED}

        with patch.object(core, "safe_call", source):
            payload = core.build_dashboard(DAY)
        self.assertIsNone(payload["continuation"])
        return payload if full else payload["normalized"]

    def test_fitness_age_source_date_is_not_the_selected_dashboard_date(self):
        endpoint=("fitnessage-service/fitnessage/v2/", TODAY)
        for raw, expected in (({"calendarDate": YESTERDAY, "fitnessAge": 25.25}, YESTERDAY),
                              ({"calendarDate": TODAY, "fitnessAge": 25.25}, TODAY),
                              ({"fitnessAge": 25.25}, None),
                              ({"calendarDate": "not-a-date", "fitnessAge": 25.25}, None),
                              ({"calendarDate": "2026-03-31", "fitnessAge": 25.25}, None)):
            with self.subTest(raw=raw):
                payload=self.dashboard({endpoint:{"data":raw}}, full=True)
                self.assertEqual(payload["sources"]["fitnessAge"].get("date"), expected)
                self.assertEqual(payload["normalized"]["fitnessAge"]["fitnessAge"], 25.25)
        missing=self.dashboard({endpoint:{"ok":False}}, full=True)
        self.assertNotIn("date",missing["sources"]["fitnessAge"])

    def test_activity_wire_projection_preserves_identity_and_zero_without_changing_archive(self):
        key = 2**53 + 1
        raw = dict(activityId=key, activityType={"typeKey": "running"}, activityName="QA",
                   startTimeLocal=TODAY + "T10:00:00", duration=90, distance=0)
        absent = {**raw, "activityId": 801, "startTimeLocal": TODAY + "T08:00:00"}
        del absent["distance"]
        with patch.object(core, "fetch_activity_history", return_value={"ok": True, "data": [absent, raw]}):
            day = self.dashboard({})
        self.assertEqual((day["activity"]["id"], day["activity"]["distanceMeters"]), (str(key), 0))
        for name in ("activities", "activitiesOnDate"):
            self.assertEqual([(v["id"], v["distanceMeters"]) for v in day[name]],
                             [(str(key), 0), (801, None)])
        # Only the response changed: preserve existing SQLite values, archive identities and behavior.
        with self.db:
            archived = dict(self.db.execute("SELECT activity_id, distance_meters FROM activities"))
        self.assertEqual(archived, {str(key): None, "801": None})

    def test_timeline_preserves_explicit_same_day_start_when_calendar_key_comes_first(self):
        day_only = dict(activityId=103, activityDate=TODAY, activityName="Day only")
        explicit = dict(activityId=101, activityDate=TODAY, startTimeLocal=TODAY + "T15:22:18",
                        activityName="Actual later run")
        other_order = dict(activityId=107, startTimeLocal=TODAY + " 12:15:03", activityDate=TODAY)
        invalid = dict(activityId=104, activityDate=TODAY, startTimeLocal=TODAY + "T88:88:00")
        conflict = dict(activityId=105, activityDate=TODAY, startTimeLocal=YESTERDAY + "T23:59:00")
        null_alias = dict(activityId=109, activityDate=None, startTimeLocal=TODAY + "T13:40:00")
        future_clock = dict(activityId=111, activityDate=None, startTimeLocal="2026-03-31T12:15:00")
        inputs = [dict(x, activityType={"typeKey": "running"}, distance=5000, duration=1200)
                  for x in (explicit, other_order, day_only, invalid, conflict, null_alias, future_clock)]
        with patch.object(core, "fetch_activity_history", return_value={"ok": True, "data": inputs}):
            day = self.dashboard({
                ("activity-service/activity/101", "101"): {"data": {"activityId": 101, "summaryDTO": {"averageHR": 149}}},
                ("activity-service/activity/107", "107"): {"data": {"activityId": 107, "summaryDTO": {"averageHR": 112}}},
            })
        self.assertEqual((day["activity"]["id"], day["activity"]["date"]), (101, TODAY + "T15:22:18"))
        expected = {101: TODAY + "T15:22:18", 107: TODAY + " 12:15:03", 103: TODAY, 104: TODAY,
                    105: TODAY, 109: TODAY + "T13:40:00"}
        for name in ("activities", "activitiesOnDate"):
            self.assertEqual({a["id"]: a["date"] for a in day[name]}, expected)
        self.assertEqual(day["activityDetail"]["averageHeartRate"], 149)
        self.assertEqual(day["training"]["runCount7d"], len(expected))
        # No change to the separately supplied rows for archive/sync.
        legacy = {a["id"]: a["date"] for a in core.normalize_activities(inputs, DAY)}
        self.assertEqual(legacy[101], TODAY)
        self.assertNotIn(109, legacy)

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
