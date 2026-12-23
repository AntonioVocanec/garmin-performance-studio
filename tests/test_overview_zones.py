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

    def test_paginated_same_run_picks_first_valid_time_for_each_zone(self):
        a = run(5811, hrTimeInZone1=120, hrTimeInZone4=-1)
        b = run("5811", hrTimeInZone2=90, hrTimeInZone3=0, hrTimeInZone4=12)
        for first, last in ((a, b), (b, a)):
            pages = iter([dict(ok=True, data=[first, *[run(6000+i, "2026-03-01") for i in range(99)]]),
                          dict(ok=True, data=[last, first])])
            from unittest.mock import patch
            with patch.object(core, '_data_cache', {}):
                data = core._activity_pages(DAY, None, lambda *_: next(pages))
            result = core.overview_running_zones(data['data'], DAY)
            self.assertEqual((result['runs'],result['dayRuns']), (1,1))
            self.assertEqual([(z['daySeconds'], z['seconds'], z['covered'], z['dayCovered']) for z in result['zones']],
                             [(v,v,1,1) if v is not None else (None,None,0,0) for v in (120,90,0,12,None)])

    def test_duplicate_zone_conflicts_keep_first_known_and_do_not_mix_dates(self):
        rows = [run(5811, hrTimeInZone1=0, hrTimeInZone3=42),
                run("5811", hrTimeInZone1=180, hrTimeInZone3=20),
                run(5811, "2026-03-29", hrTimeInZone2=90),
                run(5812, "2026-03-29", hrTimeInZone1=13)]
        r = core.overview_running_zones(rows, DAY)
        self.assertEqual((r['dayRuns'],r['runs']),(1,2))
        self.assertEqual([(z['daySeconds'],z['seconds'],z['covered']) for z in r['zones']],
                         [(0,13,2),(None,None,0),(42,42,1),(None,None,0),(None,None,0)])

    def test_unknown_ids_are_never_combined_as_one_activity(self):
        r = core.overview_running_zones([run(None,hrTimeInZone1=0),run(None,hrTimeInZone1=12)], DAY)
        self.assertEqual((r['dayRuns'],r['runs'],r['zones'][0]['daySeconds'],r['zones'][0]['covered']),(2,2,12,2))
