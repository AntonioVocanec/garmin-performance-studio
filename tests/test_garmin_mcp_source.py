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

    def test_daily_energy_limits_sources_to_selected_workouts_and_two_summaries(self):
        from datetime import date
        from fastapi import APIRouter
        from nutrition.garmin_adapter import attach_energy_routes

        day = date.fromisoformat(self.day)
        router = APIRouter()
        attach_energy_routes(router, server, None, lambda work: work())
        energy = next(route.endpoint for route in router.routes if route.name == 'energy')
        def source(path, params, force_refresh=False):
            self.assertEqual(params['endDate'], self.day)
            if path.startswith('activitylist-service/'):
                self.assertEqual(params['startDate'], self.day)
                data = [{'activityId': 5, 'activityName': 'Run', 'startTimeLocal': self.day + ' 10:00:00',
                         'calories': 125}]
            else:
                self.assertEqual(params['startDate'], '2026-03-09')
                data = [{'calendarDate': self.day, 'calories': {'burnedTotal': 2100, 'burnedActive': 0}}]
            return {'ok': True, 'data': data}

        with patch.object(server, 'safe_call', side_effect=source) as read:
            result = energy(day, daily=True)
        self.assertEqual(read.call_count, 2)
        self.assertEqual(result['totalCalories'], 2100)
        self.assertEqual(result['activeCalories'], 0)
        self.assertEqual(result['workoutStatus'], 'available')
        self.assertEqual([row['name'] for row in result['workouts']], ['Run'])

    def test_wrong_date_or_unavailable_session_falls_back(self):
        for result in (None, [], [{"calendarDate": "2026-03-12", "totalSteps": 5}]):
            with self.subTest(result=result), patch.object(mcp.client, "read", return_value=result), patch.object(server, "garmin_get", return_value=["direct"]) as direct:
                server._data_cache.clear()
                self.assertEqual(server.safe_call(self.path, force_refresh=True)["data"], ["direct"])
                direct.assert_called_once()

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
