"""Synthetic tests of the optional chart read; never provision a real account."""
from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import app as application
from studio_analytics import period_archive_retention as retention, vo2_dated_archive as archive


class LocalArchiveFixture:
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = self.root / "fixture.sqlite3"
        self.pack = self.root / "fixture-vo2.json"
        self.pin = self.root / retention.BIND
        self.owner = "a" * 64
        self.pin.write_bytes(retention._binding(self.db, self.owner))
        self.bind = json.loads(self.pin.read_bytes())
        self.rec = archive._row("2026-03-26", 58.5, 59, archive.NATIVE)
        self.put([self.rec])
        self.client = TestClient(application.app)  # No lifespan/background services.
        self.addCleanup(self.client.close)
        for obj, attr, val in [
            (archive, "private_destination", lambda: self.pack),
            (application.core, "ARCHIVE_PATH", self.db),
            (application.core, "iso_today", lambda: date(2026, 3, 29)),
            (application.app.state, "hill", SimpleNamespace(data={"account": self.owner})),
        ]:
            patcher = patch.object(obj, attr, val, create=True)
            patcher.start()
            self.addCleanup(patcher.stop)

    def put(self, rows):
        self.pack.write_text(json.dumps(dict(contract=archive.CONTRACT, observations=rows)), encoding="utf-8")


class LocalVo2ReadTest(LocalArchiveFixture, unittest.TestCase):
    def get(self, day="2026-03-29"):
        return self.client.get("/api/analytics/vo2-history", params={"day": day})

    def test_scoped_http_read_has_exact_calendar_gaps_and_no_writes(self):
        original = {f.name: f.read_bytes() for f in self.root.iterdir()}
        response = self.get()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        data = response.json()
        self.assertTrue(data["initialized"])
        self.assertEqual((len(data["history"]), data["dataDays"], data["watchValue"]), (365, 1, 59))
        self.assertEqual(data["history"][-4:], [
            {"date": "2026-03-26", "value": 58.5}, {"date": "2026-03-27", "value": None},
            {"date": "2026-03-28", "value": None}, {"date": "2026-03-29", "value": None},
        ])
        self.assertEqual(original, {f.name: f.read_bytes() for f in self.root.iterdir()})
        self.assertNotIn(self.owner, response.text)

    def test_revision_invalidated_by_later_point_and_scoped_to_account(self):
        url = "/api/analytics/vo2-history?day=2026-03-29"
        headers = {"If-None-Match": self.get().headers["etag"]}
        self.assertEqual(self.client.get(url, headers=headers).status_code,304)
        self.put([self.rec, archive._row("2026-03-29",58.5,59,archive.NATIVE)])
        response = self.client.get(url, headers=headers)
        self.assertEqual(response.json()["dataDays"],2)
        self.assertNotEqual(response.headers['etag'],headers['If-None-Match'])
        self.pin.unlink()
        self.assertEqual(self.client.get(url, headers=headers).status_code,503)

    def test_missing_or_different_studio_or_account_never_exposes_measurements(self):
        for patch_pin in [{"archive": "b" * 64}, {"account": "c" * 64}, {"kind": "other"}]:
            with self.subTest(patch_pin=tuple(patch_pin)):
                self.pin.write_text(json.dumps(self.bind | patch_pin), encoding="utf-8")
                response = self.get()
                self.assertEqual(response.status_code, 503)
                self.assertNotIn("58.5", response.text)
        self.pin.unlink()
        self.assertEqual(self.get().status_code, 503)
        self.assertFalse(self.pin.exists())

    def test_wrong_sport_conflicting_value_and_future_date_are_rejected(self):
        self.put([self.rec | {"sport": "cycling"}])
        self.assertEqual(self.get().status_code, 503)
        self.put([self.rec, self.rec | {"value": 59.5}])
        self.assertEqual(self.get().status_code, 503)
        self.assertEqual(self.get("2026-03-30").status_code, 422)

    def test_absent_pack_is_not_initialized_or_created(self):
        self.pack.unlink()
        data = self.get().json()
        self.assertFalse(data["initialized"])
        self.assertEqual(data["dataDays"], 0)
        self.assertFalse(self.pack.exists())
