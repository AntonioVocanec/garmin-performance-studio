import re
import unittest
from datetime import date
from unittest.mock import patch

from fastapi.testclient import TestClient
import server
from app import app


class SyntheticConnect:
    def __init__(self):
        self.calls = 0
        self.error = None

    def query_garmin_graphql(self, body):
        self.calls += 1
        if self.error:
            raise self.error
        days = re.findall(r'calendarDate:"([0-9-]+)"', body["query"])
        assert len(days) == 7
        return {"data": {f"d{i}": {"calendarDate": day, "outliersCount": 1,
                         "metrics": [{"type": "HR", "value": 62, "status": "ABOVE",
                                      "baselineLowerLimit": 42, "baselineUpperLimit": 55}]}
                         for i, day in enumerate(days)}}


class HealthStatusAPI(unittest.TestCase):
    def setUp(self):
        self.api = SyntheticConnect()
        for name, value in [("_data_cache", {}), ("_source_limits", {}), ("_source_requests", {}),
                            ("_quota_probes", set()), ("_garmin_connect_api", self.api)]:
            self.enterContext(patch.object(server, name, value))
        self.enterContext(patch.object(server, "iso_today", return_value=date(2025,2,25)))
        self.client = TestClient(app)

    def test_window_cache_and_refresh(self):
        r = self.client.get("/api/health-status")
        self.assertIn("no-store", r.headers["cache-control"])
        self.assertEqual(self.api.calls, 8)
        payload = r.json()
        self.assertEqual(len(payload["days"]), 56)
        self.assertEqual(payload["days"][0]["date"], "2025-01-01")
        self.assertEqual(payload["days"][-1]["readings"]["heart"]["status"], "high")
        self.assertFalse(payload["stale"])
        self.assertEqual(self.client.get("/api/health-status").json(), payload)
        self.assertEqual(self.api.calls, 8)
        for _ in range(2):
            self.client.get("/api/health-status?force=true")
        self.assertEqual(self.api.calls, 9)

    def test_rate_limit_and_stale(self):
        self.client.get("/api/health-status")
        self.api.error = server.GarminError("private message", 429, 120)
        result = self.client.get("/api/health-status?force=true")
        self.assertTrue(result.json()["stale"])
        self.assertNotIn("private message", result.text)
        self.assertTrue(self.client.get("/api/health-status").json()["stale"])
        self.assertEqual(self.api.calls, 9)

    def test_no_session_and_no_data_leak(self):
        self.client.get("/api/health-status")
        self.api.error = server.GarminError("private message", 401)
        r = self.client.get("/api/health-status?force=true")
        self.assertFalse(r.json()["ok"])
        self.assertNotIn("private message", r.text)
        self.assertNotIn("days", r.json())
        self.assertIsNone(server._garmin_connect_api)
        with patch.object(server, "GARMIN_CONNECT_TOKEN_PATH", "tmp/no-such-session"):
            self.assertEqual(self.client.get("/api/health-status").json()["status"], 401)

    def test_no_future_or_bad_date(self):
        for day in ("2025-02-26", "0001-01-01", "oops"):
            self.assertIn(self.client.get("/api/health-status?date="+day).status_code, [400,422])
        self.assertEqual(self.api.calls, 0)
