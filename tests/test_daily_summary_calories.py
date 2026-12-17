import unittest
from datetime import date

import server as core
from nutrition.garmin_adapter import energy_context


class DailySummaryCaloriesTests(unittest.TestCase):
    def test_only_the_previous_calendar_day_supplies_the_full_day_estimate(self) -> None:
        def energy(day, rows):
            summary = core.normalize_daily_summary(rows, day)
            return energy_context({'date': str(day), 'normalized': {'dailySummary': summary}}, day)

        rows = [
            {'calendarDate': '2026-12-30', 'calories': {'burnedResting': 2087}},
            {'calendarDate': '2026-12-31', 'calories': {'burnedActive': 908, 'burnedResting': 1692}},
        ]
        current = energy(date(2026, 12, 31), rows)
        self.assertEqual(current['restingCalories'], 1692)
        self.assertEqual(current['localEstimate'], 2995)
        rows[1]['calories']['burnedResting'] = 2091
        rows.append({'calendarDate': '2027-01-01', 'calories': {'burnedActive': 0, 'burnedResting': 15}})
        tomorrow = date(2027, 1, 1)
        self.assertEqual(energy(tomorrow, rows)['localEstimate'], 2091)
        self.assertIsNone(energy(tomorrow, rows[::2])['localEstimate'])

    def test_returns_previous_day_resting_calories_separately_from_selected_day(self) -> None:
        target = date(2026, 11, 2)
        rows = [
            {
                "calendarDate": "2026-11-01",
                "calories": {"burnedActive": 510, "burnedResting": 2111, "burnedTotal": 2621},
            },
            {
                "calendarDate": "2026-11-02",
                "calories": {"burnedActive": 905, "burnedResting": 1994, "burnedTotal": 2664},
            },
        ]

        result = core.normalize_daily_summary(rows, target)

        self.assertEqual(result["activeCalories"], 905)
        self.assertEqual(result["restingCalories"], 1994)
        self.assertEqual(result["previousDayRestingCalories"], 2111)
        self.assertEqual(result["totalCalories"], 2664)

    def test_does_not_reuse_selected_day_when_previous_day_is_missing(self) -> None:
        target = date(2026, 11, 2)
        rows = [{
            "calendarDate": target.isoformat(),
            "calories": {"burnedActive": 905, "burnedResting": 1994},
        }]

        result = core.normalize_daily_summary(rows, target)

        self.assertIsNone(result["previousDayRestingCalories"])

    def test_missing_selected_day_does_not_fall_back_to_previous_active_calories(self) -> None:
        target = date(2026, 11, 2)
        rows = [{
            "calendarDate": "2026-11-01",
            "calories": {"burnedActive": 510, "burnedResting": 2111},
        }]

        result = core.normalize_daily_summary(rows, target)

        self.assertIsNone(result["activeCalories"])
        self.assertEqual(result["previousDayRestingCalories"], 2111)


if __name__ == "__main__":
    unittest.main()
