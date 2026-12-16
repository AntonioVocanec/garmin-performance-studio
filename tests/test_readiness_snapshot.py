import unittest
from datetime import datetime, timedelta, timezone

from scripts.readiness_snapshot import fetch, snapshot


class ReadinessSnapshotTests(unittest.TestCase):
    captured = datetime(2026, 11, 1, 12, 0, tzinfo=timezone.utc)

    def test_calendar_batches(self):
        requests = []

        class Fake:
            def get_training_readiness_range(self, start, end):
                requests.append((start, end))
                return [{"calendarDate": start}, {"calendarDate": end}]

        self.assertEqual(len(fetch(Fake(), self.captured.date())), 6)
        start = self.captured.date() - timedelta(days=89)
        self.assertEqual(requests, [((start + timedelta(days=i)).isoformat(),
                                     (start + timedelta(days=i + 29)).isoformat())
                                    for i in (0, 30, 60)])

    def test_clock_change_preserves_chronology_and_missing_days(self):
        base = dict(calendarDate="2026-10-25", validSleep=False, sleepScore=80, score=61,
                    sleepScoreFactorFeedback="GOOD", sleepScoreFactorPercent=71,
                    inputContext="AFTER_WAKEUP_RESET", recoveryTime=112,
                    recoveryTimeChangePhrase="REACHED_ZERO", deviceId=99, userProfilePK=123)
        before = dict(base, timestamp="2026-10-25T00:50:00", timestampLocal="2026-10-25T02:50:00")
        after = dict(base, timestamp="2026-10-25T01:10:00", timestampLocal="2026-10-25T02:10:00",
                     recoveryTime=0, score=0, stressHistoryFactorFeedback="NONE", stressHistoryFactorPercent=0)
        data = snapshot([after, before], self.captured)
        self.assertEqual(len(data["days"]), 90)
        self.assertFalse(data["days"][-1]["readings"])
        a, b = data["days"][-8]["readings"]
        self.assertEqual((a["time"], b["time"]), ("02:50", "02:10"))
        self.assertTrue(a["conflict"])
        self.assertFalse(b["conflict"])
        self.assertIsNone(a["sleep"])
        self.assertIsNone(a["factors"][0]["percent"])
        self.assertIsNone(b["factors"][-1]["percent"])
        self.assertIsNone(b["score"])
        self.assertNotIn("deviceId", str(data))
        self.assertNotIn("userProfilePK", str(data))

    def test_empty_response_cannot_replace_existing_data(self):
        with self.assertRaises(ValueError):
            snapshot([], self.captured)
