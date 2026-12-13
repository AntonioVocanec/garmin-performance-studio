from datetime import date, datetime
from unittest import TestCase
from unittest.mock import patch
import time
import server


class OverviewV131(TestCase):
    def setUp(self):
        self.target = date(2026, 12, 13)

    def sweat(self, rows):
        return server.overview_sweat({'activities': dict(ok=True, data=rows)}, self.target)

    def test_midnight_parent_and_unknown_environment(self):
        result = self.sweat([
            dict(activityId=10, startTimeLocal='2026-12-12 23:50', waterEstimated=450),
            dict(activityId=11, parentId=10, startTimeLocal='2026-12-13 00:01', waterEstimated=280),
            dict(activityId=12, activityType='running', startTimeLocal='2026-12-13 06:00',
                 averageHR=148, waterEstimated=0)])
        self.assertEqual(result['ml'], 0)
        self.assertEqual(result['history'][0]['ml'], 450)
        self.assertIsNone(result['entries'][0]['indoor'])
        self.assertEqual(result['entries'][0]['pulse'], 148)

    def test_details_by_identity_including_history_and_correction(self):
        rows = [dict(activityId=i, startTimeLocal='2026-12-'+d+' 10:00') for i,d in
                [(8,'12'),(9,'13'),(10,'13'),(11,'12')]]
        cache = {}
        for i in (8,9,10,11):
            key = server.source_cache_key('activity-service/activity/'+str(i), None)
            data = dict(activityId=i if i!=10 else 1, summaryDTO=dict(waterEstimated=400))
            cache[key] = (time.monotonic(),dict(ok=True, data=data, freshness='stale' if i==11 else 'fresh'),0)
        with patch.object(server,'_data_cache',cache):
            result = self.sweat(rows)
            self.assertEqual((result['ml'],result['history'][0]['ml']), (400,400))
            self.assertEqual(result['covered'],1)
            rows[1]['waterEstimated']=150
            self.assertEqual(self.sweat(rows)['ml'],150)
            self.assertIsNone(self.sweat(rows[2:])['ml'])

    def test_repeated_hour_never_creates_two_votes(self):
        day='2026-10-25'
        stamps=[datetime(2026,10,25,2,15,tzinfo=server.LOCAL_TZ,fold=i).timestamp()*1000 for i in range(2)]
        source=dict(ok=True,data=[dict(date=day,bodyBatteryValuesArray=[[stamps[0],60],[stamps[1],50]])])
        with patch.object(server,'sleep_interval',return_value={'endAt':stamps[0]-600000}):
            history=server.overview_battery_history({'bodyBattery':source,'sleepHistory':dict(ok=True,
                    data=[dict(calendarDate=day,sleepTimeSeconds=25000)])},date(2026,10,26))
        self.assertEqual(history[0]['samples'],[[None,60,10],[None,50,70]])
