from datetime import date, datetime, timedelta
from unittest import TestCase

import server


class OverviewV13(TestCase):
    def test_calendar_boundaries_and_partial_history(self):
        day = date(2026, 12, 13)

        def item(n, key, amount, **more):
            return dict(activityId=key, startTimeLocal=str(day-timedelta(days=n))+" 23:40:00",
                        waterEstimated=amount, duration=2400, activityType="running", **more)

        rows = [item(0, 1, 884), item(0, 2, 745), item(1, 3, 0), item(1, 4, 600, parentId=3),
                item(89, 5, None), item(90, 6, 50), item(-1, 7, 100)]
        result = server.overview_sweat({"activities":dict(ok=True, data=rows, partial=True)}, day)
        self.assertEqual(result["ml"], 1629)
        self.assertEqual(result["entries"][1]["id"], "2")
        self.assertEqual(result["entries"][1]["seconds"], 2400)
        self.assertTrue(result["incomplete"])
        self.assertEqual([(h['date'],h['ml']) for h in result["history"]],
                         [(str(day-timedelta(days=89)), None), ("2026-12-12", 0)])

    def test_deduplicate_battery_by_local_day_and_ignore_today(self):
        day = date(2026, 12, 13)
        rows = []
        for n in (0, 1, 1, 2, 35, -1):
            d = day - timedelta(days=n)
            t = datetime(d.year,d.month,d.day,12,8,tzinfo=server.LOCAL_TZ).timestamp()*1000
            rows.append(dict(calendarDate=str(d),date=str(d),bodyBatteryValuesArray=[[t, 61], [t+240000, 63]]))
        results = {"bodyBattery":dict(ok=True,data=rows)}
        out = server.overview_battery_history(results, day)
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0]['levels'][48:51], [[728,61],[732,63],None])
        results['bodyBattery']['freshness']='stale'
        self.assertEqual(server.overview_battery_history(results,day), [])
