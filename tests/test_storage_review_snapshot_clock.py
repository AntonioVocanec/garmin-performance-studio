"""Documented storage-review entry point against isolated rolling backups only."""
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfoNotFoundError
from unittest.mock import patch
import os
import sqlite3
import tempfile
import unittest

import server
from scripts import storage_review


class StorageReviewTimes(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.backups = self.root / "backups"
        self.backups.mkdir()
        (self.root / "dist").mkdir()
        self.db = self.root / "garmin-dashboard.sqlite3"

    def report(self):
        return {r["file"]: r for r in storage_review.review(self.root, [])["periodic"]}

    def blank(self, name, changed=1800000000.0):
        self.db.touch(exist_ok=True)
        p = self.backups / name
        p.touch()
        os.utime(p, (changed, changed))
        return p

    def test_real_lab_delete_does_not_change_archive_date_or_daily_protection(self):
        now = datetime.now(server.LOCAL_TZ).replace(microsecond=0)
        with (patch.object(server, "ARCHIVE_PATH", self.db), patch.object(server, "BACKUP_DIR", self.backups),
              patch.object(server, "_archive_schema_ready", False)):
            server.initialize_archive()
            with closing(sqlite3.connect(self.db)) as db:
                db.execute("INSERT INTO blood_lab_reports(report_id,analysis_json,created_at) VALUES (?, '{}', ?)",
                           ("synthetic-r54-report", now.date().isoformat()))
                db.commit()
            expected = {}
            for days_ago in (8, 2):
                when = now - timedelta(days=days_ago)
                class Clock(datetime):
                    @classmethod
                    def now(cls, tz=None):
                        return when.astimezone(tz)
                with patch.object(server, "datetime", Clock):
                    backup = server.backup_archive()
                os.utime(backup, (when.timestamp(), when.timestamp()))
                expected[backup] = when.date().isoformat()
            before = self.report()
            self.assertTrue(server.delete_blood_lab_report("synthetic-r54-report"))
            after = self.report()
        for backup, day in expected.items():
            self.assertEqual(before[backup.name]["created"][:10], day)
            self.assertEqual(after[backup.name]["created"][:10], day)
            self.assertIn("daily", after[backup.name]["retain"])
            with closing(sqlite3.connect(backup.as_uri() + "?mode=ro", uri=True)) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM blood_lab_reports").fetchone(), (0,))
        self.assertIn("latest", after[backup.name]["retain"])

    def test_legacy_and_uuid_names_use_the_original_zagreb_instant(self):
        old = self.blank("garmin-dashboard-20260702-010807.sqlite3")
        micros = self.blank("garmin-dashboard-20260702-010808-000342.sqlite3")
        new = self.blank("garmin-dashboard-20260104-171344-123456-" + "c"*32 + ".sqlite3")
        rows = self.report()
        want = ((old, "2026-07-02T01:08:07"), (micros, "2026-07-02T01:08:08.000342"),
                (new, "2026-01-04T17:13:44.123456"))
        for p, stamp in want:
            wall=datetime.fromisoformat(stamp).replace(tzinfo=server.LOCAL_TZ)
            if getattr(server.LOCAL_TZ, "key", None) == "Europe/Zagreb":
                self.assertEqual(rows[p.name]["created"], wall.isoformat())
            else:
                self.assertEqual(rows[p.name]["created"], wall.replace(tzinfo=None).isoformat())
            self.assertIn("backup-name", rows[p.name]["createdSource"])
        self.assertIn("latest", rows[micros.name]["retain"])
        self.assertNotIn("latest", rows[new.name]["retain"])

    def test_bad_custom_and_impossible_dates_are_labelled_mtime_estimates(self):
        stamp = 1746371234
        bad = [self.blank("garmin-dashboard-" + s + ".sqlite3", stamp) for s in
               ("manual", "20260230-121212", "20260101-250000-000000", "20260101-121212-junk")]
        if getattr(server.LOCAL_TZ, "key", None) == "Europe/Zagreb":
            bad.append(self.blank("garmin-dashboard-20260329-023000-000000.sqlite3", stamp))
        rows = self.report()
        for p in bad:
            self.assertEqual(datetime.fromisoformat(rows[p.name]["created"]).timestamp(), stamp)
            self.assertEqual(rows[p.name]["createdSource"], "mtime-fallback")

    @unittest.skipUnless(getattr(server.LOCAL_TZ, "key", None) == "Europe/Zagreb", "IANA Zagreb data unavailable")
    def test_repeated_hour_is_not_given_a_false_offset_or_unique_latest(self):
        names = [self.blank("garmin-dashboard-20261025-" + hour + "-000000-" + token*32 + ".sqlite3")
                 for hour, token in (("025000", "a"), ("021000", "b"))]
        rows = self.report()
        for p in names:
            self.assertIsNone(datetime.fromisoformat(rows[p.name]["created"]).tzinfo)
            self.assertEqual(rows[p.name]["createdSource"], "backup-name-ambiguous-hour")
            self.assertIn("latest", rows[p.name]["retain"])

    def test_missing_iana_data_still_uses_the_host_clock_fallback(self):
        p = self.blank("garmin-dashboard-20260702-010807.sqlite3")
        # Compare with the host's fallback zone used by server on Windows.
        with patch.object(storage_review, "ZoneInfo", create=True,
                          side_effect=ZoneInfoNotFoundError("test fixture")):
            item = self.report()[p.name]
        self.assertEqual(datetime.fromisoformat(item["created"]).replace(tzinfo=None),
                         datetime(2026, 7, 2, 1, 8, 7))
        self.assertIsNone(datetime.fromisoformat(item["created"]).tzinfo)
        self.assertEqual(item["createdSource"], "backup-name-local-offset-unverified")
