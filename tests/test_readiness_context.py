"""Time and plan contracts for the offline readiness views."""
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import server as core
from scripts.readiness_intelligence import build
from studio_analytics.health import METRICS
from studio_analytics.overview_calendar import observe_plans
from studio_analytics.readiness_sync import validate


def reading(day, hour, score, sleep, context="AFTER_WAKEUP_RESET"):
    local = datetime(2026, 12, day, hour, tzinfo=core.LOCAL_TZ)
    return dict(calendarDate=str(local.date()), timestamp=local.astimezone(timezone.utc).isoformat(),
                timestampLocal=local.isoformat(), score=score, inputContext=context, sleepScore=sleep)


class FixtureGarmin:
    def get_training_readiness_range(self, start, end):
        # Return newest first to exercise the actual snapshot ordering.
        rows = [reading(15, 17, 49, 65, "UPDATE_REALTIME_VARIABLES"), reading(15, 7, 77, 84),
                reading(14, 16, 34, 63), reading(14, 6, 81, 92)]
        return [r for r in rows if start <= r["calendarDate"] <= end]


class ReadinessContextTests(unittest.TestCase):
    captured = datetime(2026, 12, 16, 11, 45, tzinfo=core.LOCAL_TZ)

    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as tmp, patch.multiple(
            core, ARCHIVE_PATH=Path(tmp)/"archive.sqlite3", BACKUP_DIR=Path(tmp)/"backups",
            _archive_schema_ready=False,
        ):
            core.initialize_archive()
            with core.archive_connection() as db:
                plans = [dict(date=day, start=day+"T08:30:00+01:00", isRun=True,
                              title=title, distanceKm=km)
                         for day, title, km in [("2026-12-16", "Easy Run", 7),
                                                ("2026-12-17", "Long Run", 16)]]
                stamp = cls.captured.isoformat()
                observe_plans(db, plans, stamp, snapshot=True, complete=True)
                db.executemany("INSERT INTO health_observations VALUES (?, 'sleepScore', ?, ?, ?)",
                               [(day, score, METRICS["sleepScore"][0], stamp)
                                for day, score in [("2026-12-14", 63), ("2026-12-15", 84)]])
            cls.archive = build(core.ARCHIVE_PATH, FixtureGarmin(), cls.captured, research=True)

    def test_latest_reading_precedes_empty_final_day(self):
        self.assertEqual(validate(self.archive), self.captured)
        measured, empty = self.archive["days"][-2:]
        self.assertEqual(empty["date"], "2026-12-16")
        self.assertEqual(empty["readings"], [])
        self.assertEqual([(r["time"], r["moment"], r["score"]) for r in measured["readings"]],
                         [("07:00", "Buđenje", 77), ("17:00", "Ažuriranje", 49)])
        self.assertFalse(measured["study"]["sleepMismatch"])

    def test_sleep_research_checks_first_wake_even_when_last_matches_archive(self):
        day = self.archive["days"][-3]
        self.assertEqual([(r["time"], r["moment"], r["sleep"]) for r in day["readings"]],
                         [("06:00", "Buđenje", 92), ("16:00", "Buđenje", 63)])
        self.assertTrue(day["study"]["sleepMismatch"])

    def test_unperformed_and_upcoming_plans_have_no_execution_or_score(self):
        day = self.archive["days"][-1]
        current, = day["work"]["plans"]
        self.assertEqual((current["title"], current["match"], current["activity"]), ("Easy Run", "none", None))
        self.assertEqual(day["work"]["activities"], [])
        self.assertEqual(day["study"]["runs"], [])
        upcoming, = self.archive["runna"]["upcoming"]
        self.assertEqual((upcoming["date"], upcoming["title"], upcoming["match"], upcoming["activity"]),
                         ("2026-12-17", "Long Run", "upcoming", None))
        self.assertNotIn("score", upcoming)
        self.assertNotIn("readings", upcoming)
