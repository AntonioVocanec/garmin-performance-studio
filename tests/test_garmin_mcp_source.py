import unittest
from unittest.mock import patch

import garmin_mcp_source as mcp
import server


class GarminSourceTests(unittest.TestCase):
    def setUp(self):
        self.day = "2026-03-10"
        self.path = "usersummary-service/stats/steps/daily/" + self.day + "/" + self.day
        self.addCleanup(server._data_cache.clear)

    def test_zero_steps_are_cached_and_force_fetches_again(self):
        rows = [{"calendarDate": self.day, "totalSteps": 0}]
        with patch.object(mcp.client, "read", return_value=rows) as read, patch.object(server, "garmin_get") as direct:
            self.assertEqual(server.safe_call(self.path, force_refresh=True)["data"], rows)
            self.assertTrue(server.safe_call(self.path)["_cacheHit"])
            server.safe_call(self.path, force_refresh=True)
            self.assertEqual(read.call_count, 2)
            direct.assert_not_called()

    def test_wrong_date_or_unavailable_session_falls_back(self):
        for result in (None, [], [{"calendarDate": "2026-03-12", "totalSteps": 5}]):
            with self.subTest(result=result), patch.object(mcp.client, "read", return_value=result), patch.object(server, "garmin_get", return_value=["direct"]) as direct:
                self.assertEqual(server.safe_call(self.path, force_refresh=True)["data"], ["direct"])
                direct.assert_called_once()

    def test_unmapped_routes_go_directly_to_garmin(self):
        with patch.object(mcp.client, "read") as read, patch.object(server, "garmin_get", return_value=[]):
            server.safe_call("biometric-service/heartRateZones/v2", force_refresh=True)
            read.assert_not_called()
