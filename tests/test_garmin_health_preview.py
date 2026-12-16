"""Synthetic fixtures only. No account or network is needed."""
import unittest
from datetime import date, timedelta
from unittest.mock import patch

from scripts.garmin_health_preview import fetch, normalize


def window():
    return [dict(calendarDate=(date(2025, 1, 1) + timedelta(days=i)).isoformat(),
                 outliersCount=None, metrics=[]) for i in range(56)]


def metric(kind="HR", status="IN_RANGE", value=50, low=45, high=60):
    return dict(type=kind, status=status, value=value,
                baselineLowerLimit=low, baselineUpperLimit=high)


class GarminPreviewTests(unittest.TestCase):
    def test_native_ranges_and_absent_nights(self):
        records = window()
        records[2].update(outliersCount=0, metrics=[metric(value=60)])
        records[3].update(outliersCount=1, metrics=[metric(status="ABOVE", value=60, high=59)])
        result = normalize(records)
        self.assertIsNone(result[1]["outliers"])
        self.assertEqual(result[2]["readings"]["heart"]["status"], "within")
        self.assertEqual(result[3]["readings"]["heart"]["high"], 59)
        self.assertEqual(result[3]["readings"]["heart"]["status"], "high")

    def test_temperature_counted_once_and_missing_oxygen_keeps_range(self):
        records = window()
        records[0].update(outliersCount=1, metrics=[
            metric("SKIN_TEMP_C", "ABOVE", .8, -.3, .4),
            metric("SKIN_TEMP_F", "ABOVE", 1.4, -.5, .7),
            metric("SPO2", "UNKNOWN", None, 93, 100)])
        first = normalize(records)[0]
        self.assertEqual(len(first["readings"]), 5)
        self.assertEqual(first["readings"]["temperature"]["value"], .8)
        self.assertEqual(first["readings"]["oxygen"]["status"], "missing")
        self.assertEqual(first["readings"]["oxygen"]["low"], 93)

    def test_reject_inconsistent_export(self):
        for count, values in [(1,[metric()]), (0,[metric(),metric()]),
                              (0,[metric(value=80)]), (0,[metric(value=float("nan"))])]:
            records = window()
            records[0].update(outliersCount=count, metrics=values)
            with self.assertRaises(ValueError):
                normalize(records)

    @patch("scripts.garmin_health_preview.time.sleep")
    def test_batch_includes_explicit_nulls_and_checks_dates(self, _sleep):
        class Api:
            def query_garmin_graphql(self, body):
                return {"data": {f"d{i}": None for i in range(7)}}
        end = date(2025, 2, 25)
        self.assertEqual(fetch(Api(), end), window())
        class Incorrect(Api):
            def query_garmin_graphql(self, body):
                return {"data": {"d0": {"calendarDate": "2025-01-02"}}}
        with self.assertRaises(ValueError):
            fetch(Incorrect(), end)
