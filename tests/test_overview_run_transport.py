"""Raw Garmin to dashboard transport. Missing distances and large identities stay distinct."""
import json
import unittest
from datetime import date

from server import normalize_activities


class OverviewRunTransport(unittest.TestCase):
    def row(self, identity, sport="running", **fields):
        raw = dict(activityId=identity, activityType={"typeKey": sport}, activityName="QA activity",
                   startTimeLocal="2026-12-22T11:25:00", duration=90, **fields)
        wire = []
        archive = normalize_activities([raw], date(2026, 12, 22), dashboard_rows=wire)
        legacy = normalize_activities([raw], date(2026, 12, 22))
        self.assertEqual(archive, legacy)
        self.assertEqual(archive[0]["id"], identity)
        if fields.get("distance") == 0:
            self.assertIsNone(archive[0]["distanceMeters"])
        return wire[0]

    def test_numeric_id_above_javascript_safe_integer_survives_json_exactly(self):
        for identity in (2**53, 2**53 + 1, 10**19 + 7):
            with self.subTest(identity=identity):
                self.assertEqual(json.loads(json.dumps(self.row(identity)))["id"], str(identity))
        self.assertEqual(self.row("009007199254740993")["id"], "009007199254740993")
        self.assertEqual(self.row(1004)["id"], 1004)

    def test_actual_zero_running_distance_is_not_an_absent_distance(self):
        for sport in ("running", "trail_running", "treadmill_running", "track_running"):
            with self.subTest(sport=sport):
                actual = self.row(815, sport, distance=0)
                self.assertEqual(actual["distanceMeters"], 0)
                self.assertIsNone(actual["paceSecondsPerKm"])
        for raw in ({}, {"distance": None}, {"distance": -1}):
            self.assertIsNone(self.row(815, **raw)["distanceMeters"])
        self.assertEqual(self.row(815, distance=2500)["distanceMeters"], 2500)
        self.assertIsNone(self.row(815, "indoor_cardio", distance=0)["distanceMeters"])
        self.assertIsNone(self.row(815, "cycling", distance=0)["distanceMeters"])
