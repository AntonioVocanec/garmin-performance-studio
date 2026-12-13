from datetime import date, timedelta
from unittest import TestCase

import server
from studio_analytics.baseline import reference
from studio_analytics.overview_sweat import day_sweat


D = date(2026, 12, 13)


def item(key, ml=None, **extra):
    return dict(activityId=key, startTimeLocal=str(D)+" 07:15:00", waterEstimated=ml, **extra)


class SweatLossTests(TestCase):
    def test_all_sports_and_unique_records(self):
        rows = [item(1, 150.25, activityType="running"), item("1", 150.25),
                item(2, 201.25, activityType="cycling"), item(3, 0), item(4, activityName="Sauna"),
                dict(item(5, 800), startTimeLocal="2026-12-12 23:59:00")]
        result = server.overview_sweat({"activities":dict(ok=True, data=rows)}, D)
        self.assertEqual((result["ml"],result["covered"],len(result["entries"])), (352,3,4))
        self.assertTrue(result["entries"][-1]["sauna"])

    def test_incomplete_measurements(self):
        for v in (None, -1, True, "17", float("nan"), float("inf")):
            self.assertIsNone(day_sweat(str(D), [item(1,v)])["ml"])
        self.assertIsNone(day_sweat(str(D), [])["ml"])
        self.assertEqual(day_sweat(str(D), [item(1,0)])["ml"],0)
        self.assertIsNone(server.overview_sweat({"activities":dict(ok=False,data=[item(1,120)])}, D)["ml"])

    def test_detail_identity_and_multisport(self):
        detail = {"activityId":"3","summaryDTO":{"waterEstimated":440}}
        self.assertEqual(day_sweat(str(D),[item(3)],detail)["ml"],440)
        self.assertIsNone(day_sweat(str(D),[item(1)],detail)["ml"])
        self.assertEqual(day_sweat(str(D),[item(3,400),item(4,100,parentId=3)],detail)["ml"],400)
        self.assertEqual(day_sweat(str(D),[item(i,101) for i in range(18)])["ml"],1818)

    def test_reference_boundaries(self):
        for key in ("sleepSeconds","restingHeartRate","hrv"):
            rows=[(str(D-timedelta(days=i+1)),10+2*i) for i in range(7)]
            self.assertIsNone(reference(key,D,10,rows[:6])["typical"])
            for x,position in ((12,"below"),(13,"within"),(19,"within"),(20,"above"),(None,None)):
                self.assertEqual(reference(key,D,x,rows+[rows[0]])["position"],position)
            self.assertEqual(reference(key,D,0,rows)["position"],"below" if key=="sleepSeconds" else None)
            self.assertEqual(reference(key,D,10,rows+[(rows[0][0],999)])["sampleDays"],6)
