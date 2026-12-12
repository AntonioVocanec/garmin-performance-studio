import unittest
from datetime import date, timedelta

import server as core


DAY = date(2026, 1, 2)


def day(offset=0):
    return (DAY + timedelta(days=offset)).isoformat()


class SelectedDayTests(unittest.TestCase):
    def test_calendar_date_precedes_other_dates_and_nested_hrv_is_read_per_day(self):
        source = {
            "hrv": {"data": {"data": {"hrvSummaries": [
                {"date": day(), "calendarDate": day(-1), "lastNightAvg": 50, "status": "LOW"},
                {"date": None, "calendarDate": day(), "lastNightAvg": 64, "status": "BALANCED"},
            ]}}},
            "steps": {"data": [
                {"date": day(), "calendarDate": day(-1), "totalSteps": 6200, "stepGoal": 5000},
                {"date": day(-1), "calendarDate": day(), "totalSteps": 0, "stepGoal": 7000},
            ]},
        }
        recovery = core.normalize_recovery(source, day())
        self.assertEqual((recovery["hrvLastNight"], recovery["hrvStatus"]), (64, "BALANCED"))
        self.assertEqual((recovery["steps"], recovery["stepGoal"]), (0, 7000))
        self.assertEqual(core.daily_trends(source, {}), [
            {"date": day(-1), "hrv": 50, "steps": 6200},
            {"date": day(), "hrv": 64, "steps": 0},
        ])

    def test_malformed_day_does_not_override_valid_readings_or_enter_trends(self):
        source = {
            "heartRate": {"data": {"calendarDate": day() + "-INVALID", "restingHeartRate": 45}},
            "hrv": {"data": [
                {"calendarDate": day() + "T33:00:00", "date": day(), "lastNightAvg": 35},
                {"calendarDate": day() + "T00:00:00+01:00", "lastNightAvg": 70},
            ]},
            "steps": {"data": [
                {"calendarDate": day() + "-INVALID", "totalSteps": 8500},
                {"calendarDate": "2026-02-31", "totalSteps": 9100},
                {"meta": {"calendarDate": day()}, "totalSteps": 500},
            ]},
        }
        recovery = core.normalize_recovery(source, day())
        self.assertEqual(recovery["hrvLastNight"], 70)
        self.assertIsNone(recovery["restingHeartRate"])
        self.assertIsNone(recovery["steps"])
        sleep = {"history": [{"date": day() + "-INVALID", "totalSeconds": 26500}]}
        self.assertEqual(core.daily_trends(source, sleep), [{"date": day(), "hrv": 70}])

    def test_no_other_day_is_used_when_the_last_chunk_is_missing(self):
        recovery = core.normalize_recovery({
            "steps": {"data": [{"calendarDate": day(-1), "totalSteps": 8100, "stepGoal": 9000}]},
            "hrv": {"data": {"hrvSummaries": [
                {"calendarDate": day(-1), "lastNightAvg": 60, "weeklyAvg": 55, "status": "BALANCED"},
                {"calendarDate": day(1), "lastNightAvg": 62, "status": "HIGH"},
            ]}},
            "heartRate": {"data": {"calendarDate": day(-1), "restingHeartRate": 45}},
            "stress": {"data": [{"date": day(-3), "overallStressLevel": 19, "restStressDuration": 3445}]},
        }, day())
        for field in ("steps", "stepGoal", "hrvLastNight", "hrvWeeklyAvg", "hrvStatus",
                      "restingHeartRate", "stressLevel", "restStressSeconds"):
            with self.subTest(field=field):
                self.assertIsNone(recovery[field])

    def test_dated_rows_win_and_zero_steps_are_real(self):
        recovery = core.normalize_recovery({
            "steps": {"data": [{"totalSteps": 300}, {"calendarDate": day(), "totalSteps": 0, "stepGoal": 9000}]},
            "hrv": {"data": {"hrvSummaries": [
                {"date": day(-2), "lastNightAvg": 31, "status": "LOW"},
                {"date": day(), "lastNightAvg": 63, "weeklyAvg": 59, "status": "BALANCED"},
            ]}},
        }, day())
        self.assertEqual((recovery["steps"], recovery["stepGoal"]), (0, 9000))
        self.assertEqual((recovery["hrvLastNight"], recovery["hrvWeeklyAvg"], recovery["hrvStatus"]),
                         (63, 59, "BALANCED"))

    def test_steps_and_goal_may_arrive_independently(self):
        recovery = core.normalize_recovery({"steps": {"data": [
            {"calendarDate": day(-1), "totalSteps": 234, "stepGoal": 8900},
            {"calendarDate": day(), "stepGoal": 9100},
        ]}}, day())
        self.assertIsNone(recovery["steps"])
        self.assertEqual(recovery["stepGoal"], 9100)
        summary = core.normalize_daily_summary([
            {"calendarDate": day(-1), "movement": {"steps": 500, "stepGoal": 7000}},
            {"calendarDate": day(), "movement": {"steps": 0}},
        ], DAY)
        self.assertEqual(summary["steps"], 0)
        self.assertIsNone(summary["stepGoal"])
        for fields in ({"movement": {"stepGoal": 9200}}, {"movement": {"stepsGoal": 9200}}, {"stepGoal": 9200}):
            with self.subTest(fields=fields):
                summary = core.normalize_daily_summary([{"calendarDate": day(), **fields}], DAY)
                self.assertEqual(summary["stepGoal"], 9200)

    def test_only_the_single_day_heart_rate_response_may_lack_a_date(self):
        recovery = core.normalize_recovery({
            "steps": {"data": [{"totalSteps": 10500}]},
            "hrv": {"data": {"status": "LOW", "lastNightAvg": 32}},
            "heartRate": {"data": {"restingHeartRate": 48}},
        }, day())
        self.assertEqual(recovery["restingHeartRate"], 48)
        self.assertIsNone(recovery["steps"])
        self.assertIsNone(recovery["hrvStatus"])
        self.assertIsNone(recovery["hrvLastNight"])
        wrapped = {"heartRate": {"data": {"data": {"calendarDate": day(-1), "restingHeartRate": 45}}}}
        self.assertIsNone(core.normalize_recovery(wrapped, day())["restingHeartRate"])

    def test_bad_values_do_not_override_the_selected_day_or_escape_as_non_json_numbers(self):
        source = {"steps": {"data": [
            {"calendarDate": day(-1), "totalSteps": 3758},
            {"calendarDate": day() + "T00:00:00", "totalSteps": "NaN", "stepGoal": 5000},
        ]}}
        recovery = core.normalize_recovery(source, day())
        self.assertIsNone(recovery["steps"])
        self.assertEqual(recovery["stepGoal"], 5000)
        self.assertNotIn("steps", core.daily_trends(source, {})[-1])
        summary = core.normalize_daily_summary([{
            "calendarDate": day(), "movement": {"steps": 750, "stepGoal": "inf"},
        }], DAY)
        self.assertEqual(summary["steps"], 750)
        self.assertIsNone(summary["stepGoal"])


class WeeklyIntensityTests(unittest.TestCase):
    def test_bad_date_suffix_never_enters_totals_daily_summary_or_trends(self):
        rows = [
            {"calendarDate": day(-1) + "-INVALID", "calories": {"burnedResting": 1600}},
            {"calendarDate": day() + "-INVALID", "movement": {"steps": 8500},
             "intensityMinutes": {"moderate": 50}, "heartRate": {"restingValue": 45}},
            {"calendarDate": day() + "T02:00:00Z", "movement": {"steps": 0},
             "intensityMinutes": {"moderate": 0, "vigorous": 2}},
        ]
        summary = core.normalize_daily_summary(rows, DAY)
        self.assertEqual((summary["steps"], summary["moderateMinutes7d"], summary["vigorousMinutes7d"]), (0, 0, 2))
        self.assertIsNone(summary["previousDayRestingCalories"])
        self.assertEqual(core.daily_trends({"dailySummaries": {"data": rows}}, {}), [{"date": day(), "steps": 0}])

    def test_no_measurement_is_not_zero(self):
        for rows in ([], [{"calendarDate": day()}], [{"calendarDate": day(), "intensityMinutes": {"goal": 150}}]):
            with self.subTest(rows=rows):
                summary = core.normalize_daily_summary(rows, DAY)
                self.assertIsNone(summary["moderateMinutes7d"])
                self.assertIsNone(summary["vigorousMinutes7d"])
                self.assertEqual((summary["intensityDays7d"], summary["intensityCompleteDays7d"]), (0, 0))

    def test_seven_recorded_zeroes_count_as_a_full_week(self):
        rows = [{"calendarDate": day(-i), "intensityMinutes": {"moderate": 0, "vigorous": 0}} for i in range(7)]
        summary = core.normalize_daily_summary(rows, DAY)
        self.assertEqual((summary["moderateMinutes7d"], summary["vigorousMinutes7d"]), (0, 0))
        self.assertEqual((summary["intensityDays7d"], summary["intensityCompleteDays7d"]), (7, 7))

    def test_weekly_totals_use_distinct_calendar_days_and_count_partial_measurements(self):
        rows = [
            {"calendarDate": day(-7), "intensityMinutes": {"moderate": 60}},
            {"calendarDate": day(-6), "intensityMinutes": {"moderate": 20, "vigorous": "5"}},
            {"calendarDate": day(-6), "intensityMinutes": {"moderate": 20, "vigorous": "5"}},
            {"calendarDate": day(-2), "intensityMinutes": {"moderate": 12, "vigorous": None}},
            {"calendarDate": day(), "intensityMinutes": {"vigorous": 0, "goal": 150}},
            {"calendarDate": day(1), "intensityMinutes": {"vigorous": 100}},
        ]
        summary = core.normalize_daily_summary({"summaries": rows}, DAY)
        self.assertEqual((summary["moderateMinutes7d"], summary["vigorousMinutes7d"]), (32, 5))
        self.assertEqual((summary["intensityDays7d"], summary["intensityCompleteDays7d"]), (3, 1))
        self.assertEqual(summary["intensityGoalMinutes"], 150)

    def test_invalid_or_absent_field_does_not_invent_a_second_total(self):
        summary = core.normalize_daily_summary([
            {"calendarDate": day(-4), "intensityMinutes": "invalid"},
            {"calendarDate": day(-3), "intensityMinutes": {"moderate": False, "vigorous": "NaN"}},
            {"calendarDate": day(-2), "intensityMinutes": {"moderate": -1, "vigorous": "inf"}},
            {"calendarDate": day(), "intensityMinutes": {"moderate": 0}},
        ], DAY)
        self.assertEqual(summary["moderateMinutes7d"], 0)
        self.assertIsNone(summary["vigorousMinutes7d"])
        self.assertEqual((summary["intensityDays7d"], summary["intensityCompleteDays7d"]), (1, 0))


if __name__ == "__main__":
    unittest.main()
