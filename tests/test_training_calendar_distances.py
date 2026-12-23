"""A missing distance is not a measured zero or a complete calendar total."""
import unittest
from datetime import date

import server


class TrainingCalendarDistances(unittest.TestCase):
    def calendar(self, *metres):
        day = date(2026, 12, 21)
        wire = [dict(activityId=str(i+1), activityType={"typeKey": "running"},
                     startTimeLocal=str(day)+"T08:30:00", distance=m) for i, m in enumerate(metres)]
        rows = []
        server.normalize_activities(wire, day, dashboard_rows=rows)
        data = server.summarize_training(rows, day)["trainingPatterns"]
        today = next(r for r in data["dailyRunCalendar"] if r["date"] == str(day))
        return today, data["last28Days"]

    def test_explicit_zero_is_preserved_in_day_and_longest_session(self):
        day, period = self.calendar(0)
        self.assertEqual((day["count"], day["distanceKm"], period["distanceKm"],
                          period["longestRunKm"], period["longestRunDate"]),
                         (1, 0, 0, 0, "2026-12-21"))

    def test_incomplete_measurement_cannot_claim_a_total_or_longest(self):
        for inputs in [(None,), (5000, None), (0, None), (5000, -1)]:
            with self.subTest(inputs=inputs):
                day, period = self.calendar(*inputs)
                self.assertEqual(day["count"], len(inputs))
                self.assertEqual((day["distanceKm"], period["distanceKm"],
                                  period["longestRunKm"], period["longestRunDate"]),
                                 (None, None, None, None))

    def test_complete_zero_or_positive_and_empty_day_are_not_confused(self):
        day, period = self.calendar(0, 5000, 2500)
        self.assertEqual((day["count"], day["distanceKm"], period["distanceKm"],
                          period["longestRunKm"]), (3, 7.5, 7.5, 5))
        day, period = self.calendar()
        self.assertEqual((day["count"], day["distanceKm"], period["distanceKm"],
                          period["longestRunKm"], period["longestRunDate"]),
                         (0, 0, 0, None, None))
