import unittest
from unittest.mock import patch

import garmin_mcp_source as mcp
import server


class GarminSourceTests(unittest.TestCase):
    def setUp(self):
        self.day = "2026-03-10"
        self.path = "usersummary-service/stats/steps/daily/" + self.day + "/" + self.day
        self.addCleanup(server._data_cache.clear)

    def test_zero_steps_are_cached_and_repeat_force_is_coalesced(self):
        rows = [{"calendarDate": self.day, "totalSteps": 0}]
        with patch.object(mcp.client, "read", return_value=rows) as read, patch.object(server, "garmin_get") as direct:
            self.assertEqual(server.safe_call(self.path, force_refresh=True)["data"], rows)
            self.assertTrue(server.safe_call(self.path)["_cacheHit"])
            server.safe_call(self.path, force_refresh=True)
            self.assertEqual(read.call_count, 1)
            direct.assert_not_called()

    def test_overlapping_reads_share_one_source_request(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event
        entered, release = Event(), Event()
        calls = []
        def read():
            calls.append(1)
            entered.set()
            release.wait(5)
            return {'ok': True, 'data': [0]}
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(server.cached_call, 'test-day', read)
            self.assertTrue(entered.wait(5))
            second = pool.submit(server.cached_call, 'test-day', read)
            release.set()
            self.assertEqual(first.result()['data'], second.result()['data'])
            self.assertEqual(len(calls), 1)

    def test_daily_energy_uses_selected_workouts_and_local_two_day_summaries_only(self):
        from datetime import date, timedelta
        from contextlib import ExitStack
        from local_nutrition_evidence import LocalDays

        day = date.fromisoformat(self.day)
        with ExitStack() as stack:
            local=LocalDays(stack,day+timedelta(days=1))
            local.save(day,2100,0)
            local.save(day-timedelta(days=1),987,33)
            local.save(day+timedelta(days=1),9999,400)
            local.activities(day,[{'activityId':5,'activityName':'Run',
                'startTimeLocal':self.day+' 10:00:00','calories':125},
                {'activityId':6,'activityName':'Yesterday',
                'startTimeLocal':str(day-timedelta(days=1))+' 10:00:00','calories':999}])
            result=local.energy(day,force='true')
            self.assertEqual(result['date'],self.day)
            self.assertEqual(result['totalCalories'],2100)
            self.assertEqual(result['activeCalories'],0)
            self.assertEqual(result['workoutStatus'],'available')
            self.assertEqual([row['name'] for row in result['workouts']],['Run'])
            self.assertEqual(result['fieldSources'],{'activeCalories':'mcp','totalCalories':'mcp'})
            local.verify_no_provider()

    def test_valid_missing_or_unavailable_session_falls_back(self):
        for result in (None, [], [{"calendarDate": self.day, "totalSteps":None}]):
            with self.subTest(result=result), patch.object(mcp.client, "read", return_value=result), patch.object(server, "garmin_get", return_value=["direct"]) as direct:
                server._data_cache.clear()
                self.assertEqual(server.safe_call(self.path, force_refresh=True)["data"], ["direct"])
                direct.assert_called_once()

    def test_wrong_date_must_not_fallback_after_dispatch(self):
        with patch.object(mcp.client,"read",return_value=[{"calendarDate":"2026-03-12","totalSteps":5}]), patch.object(server,"garmin_get") as direct:
            self.assertEqual(server.safe_call(self.path,force_refresh=True)["status"],422)
            direct.assert_not_called()

    def test_intraday_battery_uses_one_cached_mcp_read_and_preserves_a_quota_response(self):
        path = "wellness-service/wellness/dailyStress/"+self.day
        payload = {"calendarDate": self.day, "bodyBatteryValuesArray":[]}
        with patch.object(mcp.client,"read",return_value=payload) as read, patch.object(server,"garmin_get") as direct:
            self.assertEqual(server.safe_call(path)["data"],payload)
            server.safe_call(path)
            read.assert_called_once_with("get_stress_data",{"date":self.day})
            direct.assert_not_called()
        server._data_cache.clear()
        scope = server._source_scope(server.source_cache_key(path,None))
        self.addCleanup(server._source_limits.pop,scope,None)
        with patch.object(mcp.client,"read",side_effect=mcp.SourceLimited), patch.object(server,"garmin_get") as direct:
            self.assertEqual(server.safe_call(path)["status"],429)
            direct.assert_not_called()

    def test_unmapped_routes_go_directly_to_garmin(self):
        with patch.object(mcp.client, "read") as read, patch.object(server, "garmin_get", return_value=[]):
            server.safe_call("biometric-service/heartRateZones/v2", force_refresh=True)
            read.assert_not_called()
