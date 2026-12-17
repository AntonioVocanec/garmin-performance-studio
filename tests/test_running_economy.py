from datetime import date, timedelta
import unittest

from server import _normalize_running_economy


class RunningEconomyTests(unittest.TestCase):
    def normalize(self, rows):
        return _normalize_running_economy(rows, date(2026, 12, 16))

    def test_calendar_gaps_do_not_count_as_daily_estimates(self):
        target = date(2026, 12, 16)
        scores = {120: 210, 40: 205, 0: 202}
        rows = [
            {"calendarDate": (target - timedelta(days=age)).isoformat(), "score": scores.get(age)}
            for age in range(365)
        ]
        result = _normalize_running_economy(rows, target)
        self.assertEqual([point["score"] for point in result["history"]], [210, 205, 202])
        self.assertEqual(result["sampleDays90d"], 2)
        self.assertEqual(result["change90d"], -3)
        self.assertEqual(result["windowStart"], rows[40]["calendarDate"])
        self.assertEqual(result["windowEnd"], target.isoformat())

        # Moving back one day excludes 202. The 90 days still end on the requested date.
        previous = _normalize_running_economy(rows, target - timedelta(days=1))
        self.assertEqual(previous["date"], rows[40]["calendarDate"])
        self.assertEqual(previous["score"], 205)
        self.assertEqual(previous["sampleDays90d"], 1)
        self.assertIsNone(previous["change90d"])

    def test_bad_rows_are_not_estimates(self):
        rows = [None, {}, {"calendarDate": "2026-02-31", "score": 200}]
        rows.extend({"calendarDate": "2026-12-16", "score": s} for s in (False, None, 0, -2, "NaN", "inf"))
        rows.extend({"calendarDate": d, "score": 200} for d in ("2026-12-17", "2025-12-16"))
        self.assertIsNone(self.normalize(rows))

    def test_unique_days_and_90_day_boundary(self):
        result = self.normalize([
            {"calendarDate": "2026-12-16", "score": 202, "classification": "WELL_TRAINED"},
            {"calendarDate": "2026-09-17", "score": 213},
            {"calendarDate": "2026-09-18", "score": 206},
            {"calendarDate": "2026-09-18", "score": "205,5"},
            {"calendarDate": "2026-12-16", "score": 202},
        ])
        self.assertEqual(len(result["history"]), 3)
        self.assertEqual(result["classification"], "WELL_TRAINED")
        self.assertEqual(result["sampleDays90d"], 2)
        self.assertEqual(result["change90d"], -3.5)

    def test_insufficient_data_is_not_stability(self):
        old = {"calendarDate": "2025-12-17", "score": 207}
        self.assertIsNone(self.normalize([old])["windowEnd"])
        single = self.normalize([old, {"calendarDate": "2026-12-16", "score": 207}])
        self.assertIsNone(single["change90d"])
        self.assertEqual(single["sampleDays90d"], 1)
        pair = [{"calendarDate": d, "score": 207} for d in ("2026-10-12", "2026-12-16")]
        self.assertEqual(self.normalize(pair)["change90d"], 0)
