import unittest
from datetime import date, datetime

import server as core


DAY = "2026-03-30"
PRIOR = "2026-03-29"


class RecoveryDates(unittest.TestCase):
    def test_hrv_measurement_owns_its_calendar_day_and_status(self):
        source = {"hrv": {"data": {"data": {"hrvSummaries": [
            {"date": DAY, "status": "SUCCESS", "hrvSummary": {
                "calendarDate": PRIOR, "lastNightAvg": 35, "status": "LOW"}},
            {"date": PRIOR, "status": "SUCCESS", "hrvSummary": {
                "calendarDate": DAY, "lastNightAvg": 66, "weeklyAvg": 65, "status": "BALANCED"}},
        ]}}}}
        recovery = core.normalize_recovery(source, DAY)
        self.assertEqual((recovery["hrvLastNight"], recovery["hrvWeeklyAvg"], recovery["hrvStatus"]),
                         (66, 65, "BALANCED"))
        self.assertEqual(core.daily_trends(source, {}), [{"date": PRIOR, "hrv": 35}, {"date": DAY, "hrv": 66}])

    def test_singular_hrv_summary_survives_nested_envelopes(self):
        summary = {"calendarDate": DAY, "date": PRIOR, "lastNightAvg": 61, "status": "BALANCED"}
        for data in ({"data": {"hrvSummary": summary}}, {"data": {"data": {"hrvSummaries": [summary]}}},
                     [{"data": {"hrvSummaries": [summary]}}]):
            with self.subTest(data=data):
                source = {"hrv": {"data": data}}
                self.assertEqual(core.normalize_recovery(source, DAY)["hrvLastNight"], 61)
                self.assertIsNone(core.normalize_recovery(source, PRIOR)["hrvStatus"])
                self.assertEqual(core.daily_trends(source, {}), [{"date": DAY, "hrv": 61}])

    def test_invalid_calendar_date_never_falls_back_to_another_date(self):
        for invalid in ("", None, DAY + "T06:00:00+05:99", DAY + "T06:00-0060", DAY + "T24:00"):
            with self.subTest(invalid=invalid):
                source = {"hrv": {"data": {"date": DAY, "hrvSummary": {
                    "calendarDate": invalid, "date": DAY, "lastNightAvg": 80}}}}
                self.assertIsNone(core.normalize_recovery(source, DAY)["hrvLastNight"])
                self.assertEqual(core.daily_trends(source, {}), [])
                self.assertEqual(core.record_for_date({"calendarDate": invalid, "date": DAY}, DAY), {})

    def test_explicit_day_is_retained_when_data_contains_only_values_or_metadata(self):
        for row in ({"calendarDate": DAY, "data": {"source": "device"}, "totalSteps": 0},
                    {"calendarDate": DAY, "data": {"totalSteps": 0}}):
            with self.subTest(row=row):
                source = {"steps": {"data": row}}
                self.assertEqual(core.normalize_recovery(source, DAY)["steps"], 0)
                self.assertEqual(core.daily_trends(source, {}), [{"date": DAY, "steps": 0}])

    def test_sleep_aliases_use_the_same_day_as_their_measurement(self):
        for key in ("sleep", "summary", "dailySleepDTO"):
            with self.subTest(key=key):
                single = {"date": PRIOR, key: {"calendarDate": DAY, "sleepTimeSeconds": 23000}}
                sleep = core.normalize_sleep(single, [], target=date.fromisoformat(DAY))
                self.assertEqual((sleep["date"], sleep["totalSeconds"]), (DAY, 23000))
                self.assertIsNone(core.normalize_sleep(single, [], target=date.fromisoformat(PRIOR))["totalSeconds"])

    def test_battery_preserves_local_calendar_date_and_validates_actual_sample_day(self):
        point = int(datetime.fromisoformat(DAY + "T09:00:00+02:00").timestamp() * 1000)
        report = {"date": PRIOR, "calendarDate": DAY + "T00:00:00+02:00", "charged": 40,
                  "bodyBatteryValuesArray": [[point, 49], [point + 86400000, 70]]}
        detail = {"calendarDate": DAY + "T12:15:00Z", "bodyBatteryValuesArray": [[point + 60000, "MEASURED", 47]],
                  "bodyBatteryValueDescriptorsDTOList": [
                      {"bodyBatteryValueDescriptorIndex": i, "bodyBatteryValueDescriptorKey": key}
                      for i, key in enumerate(("timestamp", "bodyBatteryStatus", "bodyBatteryLevel"))]}
        source = {"bodyBattery": {"data": report}, "bodyBatteryIntraday": {"data": detail}}
        recovery = core.normalize_recovery(source, DAY)
        self.assertEqual((recovery["bodyBattery"], recovery["bodyBatteryCharged"]), (47, 40))
        history = recovery["bodyBatteryHistory"]
        self.assertEqual([p["level"] for p in history["points"]], [49, 47])
        self.assertEqual(history["latestSource"], "bodyBatteryIntraday")
        self.assertIsNone(core.body_battery_day_series(report, PRIOR)["date"])


if __name__ == "__main__":
    unittest.main()
