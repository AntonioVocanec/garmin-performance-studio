from contextlib import nullcontext
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from studio_analytics import overview_archive as archive

DAY = date(2026, 12, 13)
NOW = datetime(2026,12,13,12,tzinfo=timezone.utc)
CORE = SimpleNamespace(LOCAL_TZ=timezone.utc,iso_today=lambda: DAY,
                       archive_connection=lambda: nullcontext(None),_cooldown=lambda key: 0)


class ArchiveRepair(TestCase):
    def setUp(self):
        self.rows = [(str(DAY-timedelta(days=i)),source,'available',NOW.isoformat())
                     for i in range(1,91) for source in archive.FIELDS]

    def inspect(self):
        with patch.object(archive,'archived_rows',return_value=([],self.rows)):
            return archive.inspect(CORE,NOW)

    def test_confirmed_empty_is_not_a_gap(self):
        report, job = self.inspect()
        self.assertIsNone(job)
        self.assertEqual(report['days'],90)
        self.assertEqual(report['empty']['hrv'],90)

    def test_failed_or_unread_days_only_never_span_a_confirmed_day(self):
        self.rows = [r for r in self.rows if r[1]!='hrv' or r[0] not in ('2026-09-14','2026-09-15','2026-09-17')]
        report, job = self.inspect()
        self.assertEqual(job,(date(2026,9,14),date(2026,9,15),['hrv']))
        self.assertEqual(report['pending'],3)
        self.assertEqual(report['days'],87)

    def test_wait_before_retrying_failures_but_recheck_partial_days(self):
        self.rows[0]=(*self.rows[0][:2],'failed',(NOW-timedelta(seconds=60)).isoformat())
        self.assertEqual(self.inspect()[0]['state'],'waiting')
        self.rows[0]=(*self.rows[0][:2],'available','2026-12-12T09:00:00+00:00')
        self.assertEqual(self.inspect()[1][:2],(DAY-timedelta(days=1),)*2)

    def test_one_chunk_per_pass_and_stop_on_quota(self):
        with patch.object(archive,'archived_rows',return_value=([],[])),patch.object(archive,'_next',0), \
             patch.object(archive,'fetch_chunk',return_value={'rateLimited':True,'sources':{}}) as fetch:
            self.assertEqual(archive.maintain(CORE,True)['state'],'limited')
            self.assertEqual(archive.maintain(CORE,True)['state'],'waiting')
            fetch.assert_called_once_with(CORE,date(2026,9,14),date(2026,9,27),['sleepSeconds'])

    def test_unavailable_profile_never_uses_another_identity(self):
        profile=dict(ok=True,data=dict(displayName='sample'))
        scope=archive.profile_scope(profile,'archive')
        self.assertEqual(len(scope),64)
        self.assertNotEqual(scope,archive.profile_scope(profile,'another'))
        self.assertNotEqual(scope,archive.profile_scope(dict(ok=True,data=dict(displayName='other')),'archive'))
        self.assertIsNone(archive.profile_scope(dict(profile,freshness='stale'),'archive'))
