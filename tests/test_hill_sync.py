from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import threading
import time
import unittest
from unittest.mock import Mock, patch

from studio_analytics.hill_sync import HillSync


class HillRefresh(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        # Bind dated retention to the synthetic installation, never a developer's private account.
        self.enterContext(patch('studio_analytics.period_archive_retention.root',return_value=Path(temp.name)))
        self.core = Mock(ARCHIVE_PATH=Path(temp.name)/"test.sqlite3", LOCAL_TZ=timezone.utc,
                         _garmin_connect_api_lock=threading.RLock())
        self.today = date(2026, 3, 29)
        self.core.iso_today.return_value = self.today
        self.core._cooldown.return_value = 0
        self.api = self.core._get_garmin_connect_client.return_value
        self.api.profile_id = 301
        self.api.get_hill_score.return_value = dict(userProfilePK=301, hillScoreDTOList=[
            dict(calendarDate="2026-03-29", overallScore=34, primaryTrainingDevice=True, strengthScore=0),
            dict(calendarDate="2026-03-29", overallScore=82),
            dict(calendarDate="2026-03-28", overallScore=0),
        ])
        self.api.get_max_metrics_range.return_value = [dict(generic=dict(calendarDate="2026-03-28",vo2MaxValue=48))]
        self.api.get_activities_by_date.return_value = [
            dict(activityId=i, startLatitude=1, startTimeLocal="2026-03-28", distance=d,
                 activityType=dict(typeKey="running")) for i,d in enumerate([200,200,30],1)]
        self.detail = dict(metricDescriptors=[dict(metricsIndex=i,key=k) for i,k in enumerate(
            ["sumDistance","sumElapsedDuration","directElevation","directHeartRate"])],
            activityDetailMetrics=[dict(metrics=[i,i/4,i/20,130]) for i in range(0,201,4)])
        self.api.get_activity_details.return_value = self.detail
        self.sync = HillSync(self.core)
        self.sync._pause = lambda: None

    def wait(self):
        for _ in range(500):
            if not self.sync.running:
                return
            time.sleep(.005)
        self.fail("Hill refresh did not finish")

    def test_routing_and_cache(self):
        self.sync.read()
        for _ in range(10):
            self.sync.read(True)
        self.wait()
        result = self.sync.read()
        self.api.get_hill_score.assert_called_once_with("2025-12-30", "2026-03-29")
        self.assertEqual(self.api.get_activity_details.call_count,2)
        self.assertFalse(result["issues"])
        days = result["snapshot"]["days"]
        self.assertEqual(len(days),90)
        self.assertEqual((days[-1]["score"],days[-1]["strength"],days[-1]["vo2"]),(34,0,None))
        self.assertEqual((days[-2]["score"],days[-2]["vo2"]),(0,48))
        self.assertNotRegex(json.dumps(result),r"userProfilePK|activityId|Latitude|metadata|\.json")
        self.assertEqual(HillSync(self.core).data,self.sync.data)
        self.sync.data["days"][13] = None
        self.sync.path.write_text(json.dumps(self.sync.data))
        self.assertIsNone(HillSync(self.core).data)

    def test_stale_and_retry(self):
        self.sync._run()
        self.api.get_hill_score.side_effect = TimeoutError("private")
        self.sync.read(True)
        self.wait()
        result = self.sync.read()
        self.assertTrue(result["stale"])
        self.assertNotIn("private",result["message"])
        self.assertIsNotNone(result["snapshot"])
        self.sync.attempt -= 310
        self.sync.retry -= 310
        self.api.get_hill_score.side_effect = None
        self.assertTrue(self.sync.read()["refreshing"])
        self.wait()
        self.assertFalse(self.sync.read()["stale"])
        self.assertEqual(self.api.get_activity_details.call_count,2)
        self.sync.data["updated"] = (datetime.now(timezone.utc)-timedelta(minutes=31)).isoformat()
        self.sync.attempt = 0
        self.assertTrue(self.sync.read()["refreshing"])
        self.wait()

    def test_partial_progress_and_no_cross_account_merge(self):
        self.api.get_activity_details.side_effect = [self.detail, TimeoutError()]
        self.sync._run()
        self.assertIn("visinski profili", self.sync.data["issues"])
        self.api.get_activity_details.side_effect = None
        self.api.get_max_metrics_range.return_value = [None]
        self.sync._run()
        self.assertEqual(self.api.get_activity_details.call_count,3)
        self.assertEqual(self.sync.data["issues"],["VO₂ max"])
        self.assertEqual(self.sync.data["days"][-2]["vo2"],48)
        before = self.sync.path.read_bytes()
        self.api.get_hill_score.return_value.pop("userProfilePK")
        self.sync._run()
        # Missing source ownership cannot evict or silently replace a confirmed snapshot.
        self.assertIsNotNone(self.sync.error)
        self.assertEqual(self.sync.path.read_bytes(), before)
        self.assertEqual(self.sync.data["days"][-2]["vo2"],48)
        self.assertEqual(self.api.get_activity_details.call_count,3)
