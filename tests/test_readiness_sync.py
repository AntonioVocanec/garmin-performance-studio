import json
import tempfile
import threading
import unittest
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from studio_analytics.readiness_sync import ReadinessSync


def archive():
    now = datetime.now(timezone.utc)
    return dict(syncedAt=now.isoformat(), runna=dict(upcoming=[]), days=[
        dict(date=str(now.date() + timedelta(days=n)), work=dict(plans=[], activities=[]),
             study=dict(food={}, runs=[]), readings=[dict(score=55)]) for n in range(-89, 1)
    ])


class ReadinessSyncTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.core = SimpleNamespace(ARCHIVE_PATH=Path(temp.name) / "test.sqlite3", LOCAL_TZ=timezone.utc,
                                    _cooldown=lambda _: 0, iso_today=lambda: datetime.now(timezone.utc).date())
        self.sync = ReadinessSync(self.core)

    def test_persistence_and_partial_failure(self):
        data = archive()
        with patch("studio_analytics.readiness_sync.build", return_value=data):
            self.sync._run()
        reset = ReadinessSync(self.core)
        self.assertEqual(reset.read()["snapshot"], data)
        partial = deepcopy(data)
        partial["days"][5]["readings"] = []
        with patch("studio_analytics.readiness_sync.build", return_value=partial):
            reset._run()
        status = reset.read()
        self.assertTrue(status["stale"])
        self.assertTrue(status["message"])
        self.assertFalse(status["refreshing"])
        self.assertEqual(status["snapshot"], data)
        self.assertEqual(json.loads(reset.path.read_bytes()), data)

    def test_cold_start_and_cooldown(self):
        self.core._cooldown = lambda _: 120
        self.assertFalse(self.sync.read(force=True)["refreshing"])
        self.assertEqual(self.sync.read()["retryAfter"], 120)
        self.core._cooldown = lambda _: 0
        with patch.object(threading.Thread, "start") as start:
            self.assertTrue(self.sync.read()["refreshing"])
            self.sync.read(force=True)
            start.assert_called_once()
            self.sync.running = False
            self.assertFalse(self.sync.read(force=True)["refreshing"])

    def test_periodic_refresh_and_failure(self):
        self.sync.data = archive()
        with patch.object(threading.Thread, "start") as start:
            self.assertFalse(self.sync.read()["refreshing"])
            with patch("studio_analytics.readiness_sync.time.time", return_value=datetime.now().timestamp()+1801):
                self.assertTrue(self.sync.read()["refreshing"])
            start.assert_called_once()
        with patch("studio_analytics.readiness_sync.build", side_effect=ValueError("private")):
            self.sync._run()
        self.assertNotIn("private", self.sync.read()["message"])
        self.assertFalse(self.sync.read()["refreshing"])

    def test_broken_cache_and_shutdown(self):
        self.sync.path.write_text("{}", encoding="utf-8")
        sync = ReadinessSync(self.core)
        sync.stopping.set()
        self.assertIsNone(sync.read()["snapshot"])
        self.assertFalse(sync.read(True)["refreshing"])
