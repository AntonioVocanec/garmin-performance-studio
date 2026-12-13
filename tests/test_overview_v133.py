from contextlib import nullcontext
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import sqlite3
import server
from studio_analytics.health import store_activities
from studio_analytics import overview_archive as archive


class ArchiveBoundary(TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 14, 0, 15, tzinfo=server.LOCAL_TZ)
        self.core = SimpleNamespace(LOCAL_TZ=server.LOCAL_TZ, iso_today=lambda: self.now.date(),
                                    archive_connection=lambda: nullcontext(None))
        self.rows = [(str(self.now.date()-timedelta(days=i)), source, 'available',
                      self.now.astimezone(timezone.utc).isoformat()) for source in archive.FIELDS for i in range(1,91)]

    def inspect(self):
        with patch.object(archive, 'archived_rows', return_value=([], self.rows)):
            return archive.inspect(self.core, self.now)

    def test_daily_movement_shapes_and_zero(self):
        day = self.now.date()
        rows = [dict(calendarDate=str(day),movement=dict(steps=dict(value=0,goal=9000,distanceInMeters=400),
                     floorsAscended=dict(value=3),floorsDescended=dict(value=0)))]
        summary = server.normalize_daily_summary(rows,day)
        self.assertEqual([summary[k] for k in ('steps','stepGoal','floorsAscended','floorsDescended')],[0,9000,3,0])
        trends = server.daily_trends(dict(dailySummaries=dict(data=rows)),{})
        self.assertEqual(trends[0]['steps'],0)
        rows[0]['movement'] = dict(steps=1234,stepGoal=8000,floorsAscended=8)
        self.assertEqual(server.normalize_daily_summary(rows,day)['steps'],1234)
        rows[0]['movement'] = dict(steps=dict(value=-1,goal=True))
        self.assertIsNone(server.normalize_daily_summary(rows,day)['steps'])
        self.assertIsNone(server.normalize_daily_summary(rows,day)['stepGoal'])

    def test_failed_or_unseen_dates_cannot_erase_confirmed_activity_coverage(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.execute('CREATE TABLE analytics_activity_coverage(activity_date TEXT PRIMARY KEY,complete INTEGER,fetched_at TEXT)')
        db.execute('CREATE TABLE analytics_activity_snapshots(activity_id TEXT PRIMARY KEY,data_json TEXT,fetched_at TEXT)')
        self.core.archive_connection = lambda: nullcontext(db)
        start, end = date(2026,12,10), date(2026,12,12)
        store_activities(self.core,[],dict(ok=True,_fetchedAt='2026-12-13T00:00:00Z'),start,end)
        store_activities(self.core,[],dict(ok=False,_fetchedAt='2026-12-14T00:00:00Z'),start,end)
        def states():
            return [r[0] for r in db.execute('SELECT complete FROM analytics_activity_coverage ORDER BY activity_date')]
        self.assertEqual(states(),[1,1,1])
        store_activities(self.core,[dict(id='4',date='2026-12-11')],dict(ok=True,partial=True,_fetchedAt='2026-12-14T01:00:00Z'),start,end)
        self.assertEqual(states(),[1,0,0])

    def test_completed_day_zagreb_not_utc_and_per_source_counts(self):
        self.rows[0] = (*self.rows[0][:3], '2026-12-13T22:59:00Z')
        report, job = self.inspect()
        self.assertEqual(report['confirmed'], dict(sleepSeconds=89, hrv=90, restingHeartRate=90, stress=90))
        self.assertEqual(job, (date(2026,12,13), date(2026,12,13), ['sleepSeconds']))
        self.assertEqual(report['days'], 89)
        self.assertEqual(datetime.fromisoformat(report['latestSuccess']), self.now)
        self.rows[0] = (*self.rows[0][:3], '2026-12-13T23:00:00Z')
        self.assertEqual(self.inspect()[0]['days'], 90)

    def test_future_fetch_is_not_proof(self):
        self.rows[0] = (*self.rows[0][:3], '2027-01-01T22:59:00Z')
        report, _ = self.inspect()
        self.assertEqual(report['pending'], 1)
        self.assertEqual(report['empty']['sleepSeconds'], 89)

    def test_parallel_repair_does_not_repeat_fetch(self):
        self.rows.clear()
        with patch.object(archive,'archived_rows',return_value=([],[])), patch.object(archive,'fetch_chunk') as fetch:
            with archive._lock:
                self.assertEqual(archive.maintain(self.core,True)['state'],'busy')
            fetch.assert_not_called()

    def test_optional_404_short_cache_is_scoped_and_can_be_refreshed(self):
        path='wellness-service/wellness/dailyStress/2026-12-13'
        with patch.object(server,'_missing_intraday',{}), patch.object(server,'cached_call',return_value={'ok':False,'status':404}) as read:
            server.safe_call(path)
            self.assertTrue(server.safe_call(path)['_noSourceRead'])
            server.safe_call(path[:-1]+'2')
            server.safe_call(path, force_refresh=True)
            server.safe_call('wellness-service/wellness/bodyBattery/reports/daily')
            self.assertEqual(read.call_count,4)
