import json
import unittest
from datetime import date

import server as core


DAY = date(2026, 3, 30)
TODAY = DAY.isoformat()
YESTERDAY = "2026-03-29"


class ReadingIntegrity(unittest.TestCase):
    def test_numeric_fields_are_json_safe_even_for_nonfinite_strings_and_large_integers(self):
        for value in ("NaN", "inf", "-Infinity", float("nan"), 10 ** 400):
            with self.subTest(value=value):
                samples = {
                    "hrv": {"data": [{"calendarDate": TODAY, "lastNightAvg": value, "weeklyAvg": value}]},
                    "heartRate": {"data": {"calendarDate": TODAY, "restingHeartRate": value}},
                    "stress": {"data": [{"calendarDate": TODAY, "overallStressLevel": value}]},
                    "dailySummaries": {"data": [
                        {"calendarDate": YESTERDAY, "calories": {"burnedResting": value}},
                        {"calendarDate": TODAY, "respiration": {"avgValue": value},
                         "bodyBattery": {"latestValue": value}, "heartRate": {"restingValue": value}},
                    ]},
                }
                recovery = core.normalize_recovery(samples, TODAY)
                for key in ("hrvLastNight", "hrvWeeklyAvg", "restingHeartRate", "stressLevel"):
                    self.assertIsNone(recovery[key])
                summary = core.normalize_daily_summary(samples["dailySummaries"]["data"], DAY)
                self.assertIsNone(summary["previousDayRestingCalories"])
                json.dumps([recovery, summary, core.daily_trends(samples, {})], allow_nan=False)

    def test_duplicate_readings_agree_between_overview_and_archive(self):
        samples = {
            "hrv": {"data": [
                {"calendarDate": TODAY, "lastNightAvg": 65, "status": "BALANCED"},
                {"calendarDate": TODAY, "lastNightAvg": 32, "status": "LOW"},
            ]},
            "steps": {"data": [
                {"calendarDate": TODAY, "totalSteps": 0},
                {"calendarDate": TODAY, "totalSteps": 8100},
            ]},
            "dailySummaries": {"data": [
                {"calendarDate": TODAY, "heartRate": {"restingValue": 45}},
                {"calendarDate": TODAY, "heartRate": {"restingValue": 42}},
            ]},
        }
        recovery = core.normalize_recovery(samples, TODAY)
        summary = core.normalize_daily_summary(samples["dailySummaries"]["data"], DAY)
        self.assertEqual((recovery["hrvLastNight"], recovery["hrvStatus"]), (65, "BALANCED"))
        self.assertEqual(core.daily_trends(samples, {}), [
            {"date": TODAY, "hrv": 65, "steps": 0, "restingHeartRate": summary["summaryRestingHeartRate"]},
        ])

    def test_split_daily_rows_use_first_valid_value_per_field(self):
        rows = [
            {"calendarDate": TODAY, "calories": "missing", "intensityMinutes": {"moderate": 0}},
            {"calendarDate": TODAY, "movement": {"steps": 0}, "intensityMinutes": {"vigorous": 10, "goal": 150},
             "calories": {"burnedActive": 250}},
            {"calendarDate": TODAY, "movement": {"steps": 300}, "intensityMinutes": {"moderate": 10}},
        ]
        summary = core.normalize_daily_summary(rows, DAY)
        self.assertEqual((summary["steps"], summary["activeCalories"], summary["intensityGoalMinutes"]), (0, 250, 150))
        self.assertEqual((summary["moderateMinutes7d"], summary["vigorousMinutes7d"]), (0, 10))
        self.assertEqual((summary["intensityDays7d"], summary["intensityCompleteDays7d"]), (1, 1))

    def test_empty_hrv_and_step_rows_do_not_mask_valid_readings(self):
        samples = {
            "hrv": {"data": [
                {"calendarDate": TODAY, "lastNightAvg": "NaN", "status": "LOW"},
                {"calendarDate": TODAY, "lastNightAvg": 60, "status": "BALANCED"},
            ]},
            "steps": {"data": [
                {"calendarDate": TODAY, "stepGoal": 8000},
                {"calendarDate": TODAY, "totalSteps": 0},
            ]},
        }
        recovery = core.normalize_recovery(samples, TODAY)
        self.assertEqual((recovery["hrvLastNight"], recovery["hrvStatus"]), (60, "BALANCED"))
        self.assertEqual((recovery["steps"], recovery["stepGoal"]), (0, 8000))
        self.assertEqual(core.daily_trends(samples, {}), [{"date": TODAY, "steps": 0, "hrv": 60}])

    def test_sleep_debt_history_and_regularity_share_one_valid_night_per_day(self):
        rows = [{"date": YESTERDAY, "calendarDate": day, "sleepTimeSeconds": 21600,
                 "sleepStartTimestampLocal": 1774814400000, "sleepScore": 82}
                for day in (TODAY, TODAY, TODAY + "-bad", "2026-03-31")]
        debt = core.daily_sleep_debt(rows, 480, DAY)
        self.assertEqual((debt["debtSeconds"], debt["daysAvailable"]), (7200, 1))
        self.assertEqual(debt["sleepRegularity14d"]["bedtimeDays"], 1)
        sleep = core.normalize_sleep({}, rows, target=DAY)
        self.assertEqual([night["date"] for night in sleep["history"]], [TODAY])
        self.assertEqual(debt["history"][0]["date"], TODAY)

    def test_invalid_sleep_timestamps_do_not_discard_real_sleep_duration(self):
        for value in ("NaN", "inf", 1e308):
            with self.subTest(value=value):
                rows = [{"calendarDate": TODAY, "sleepTimeSeconds": 25200, "sleepStartTimestampLocal": value}]
                debt = core.daily_sleep_debt(rows, 480, DAY)
                self.assertEqual(debt["sleepRegularity14d"]["bedtimeDays"], 0)
                self.assertEqual(debt["debtSeconds"], 3600)

    def test_sleep_score_and_duration_cannot_leak_across_days(self):
        wrong = {"date": TODAY, "calendarDate": YESTERDAY, "sleepTimeSeconds": 21600, "sleepScore": 82}
        right = {"date": YESTERDAY, "calendarDate": TODAY, "sleepTimeSeconds": 25200, "sleepScore": 77}
        missing = core.normalize_sleep({"dailySleepDTO": wrong}, [], target=DAY)
        self.assertIsNone(missing["totalSeconds"])
        self.assertIsNone(missing["score"])
        sleep = core.normalize_sleep([wrong, right], [], target=DAY)
        self.assertEqual((sleep["date"], sleep["totalSeconds"], sleep["score"]), (TODAY, 25200, 77))

    def test_explicit_seconds_are_not_multiplied_as_hours(self):
        row = {"calendarDate": TODAY, "sleepTimeSeconds": 120, "remSleepSeconds": 55}
        sleep = core.normalize_sleep(row, [row])
        self.assertEqual((sleep["totalSeconds"], sleep["remSeconds"]), (120, 55))
        self.assertEqual(core.daily_sleep_debt([row], 480, DAY)["debtSeconds"], 28680)
        self.assertEqual(core.normalize_sleep({"sleepTime": "6,5"}, [])["totalSeconds"], 23400)
