import unittest
from datetime import date

import server as core


DAY = date(2026, 3, 30)


def run(activity_id, day="2026-03-30", **extra):
    return {"activityId": activity_id, "activityType": {"typeKey": "running"},
            "startTimeLocal": day + " 08:15:00", **extra}


class OverviewZonesTests(unittest.TestCase):
    def test_selected_day_and_seven_days_preserve_coverage_per_zone(self):
        sessions = [
            run("a", hrTimeInZone1=0, hrTimeInZone3=230),
            run("b", hrTimeInZone1=12, hrTimeInZone3=3.5, hrTimeInZone4=-1),
            run("c", "2026-03-24", hrTimeInZone1=5, hrTimeInZone2=90, hrTimeInZone3="NaN"),
            run("d", "2026-03-29"),
        ]
        result = core.overview_running_zones({"activities": sessions}, DAY)
        self.assertEqual((result["date"], result["dayRuns"], result["runs"]), ("2026-03-30", 2, 4))
        self.assertEqual(result["zones"], [
            {"zone": 1, "seconds": 17, "covered": 3, "daySeconds": 12, "dayCovered": 2},
            {"zone": 2, "seconds": 90, "covered": 1, "daySeconds": None, "dayCovered": 0},
            {"zone": 3, "seconds": 233.5, "covered": 2, "daySeconds": 233.5, "dayCovered": 2},
            {"zone": 4, "seconds": None, "covered": 0, "daySeconds": None, "dayCovered": 0},
            {"zone": 5, "seconds": None, "covered": 0, "daySeconds": None, "dayCovered": 0},
        ])

    def test_only_unique_valid_runs_in_selected_week(self):
        sessions = [
            run(1, hrTimeInZone4=0),
            run("1", hrTimeInZone4=50),
            run(2, "2026-03-31", hrTimeInZone4=50),
            run(3, "2026-03-23", hrTimeInZone4=50),
            run(4, "2026-03-30-bad", hrTimeInZone4=50),
            run(5, activityName="Sauna", hrTimeInZone4=50),
            run(6, activityType="indoor_cycling", hrTimeInZone4=50),
            run(7, hrTimeInZone4=True, hrTimeInZone5="inf"),
        ]
        result = core.overview_running_zones(sessions, DAY)
        self.assertEqual(result["runs"], 2)
        self.assertEqual(result["zones"][3]["daySeconds"], 0)
        self.assertEqual(result["zones"][3]["dayCovered"], 1)
        self.assertIsNone(result["zones"][4]["daySeconds"])
        self.assertIsNone(core.overview_running_zones(None, DAY)["zones"][0]["seconds"])
