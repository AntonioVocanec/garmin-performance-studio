"""Simulated native worker. No server lifespan, login, user's files or network."""
from datetime import timedelta
from hashlib import sha256
from threading import RLock
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import server
import test_activity_sync as fixture
from studio_analytics import vo2_dated_archive as vo2, period_archive_retention as retention
from studio_analytics.activity_sync import ActivitySync


class RunDayTests(unittest.TestCase):
    db = fixture.SyncTests.db
    send = fixture.SyncTests.send

    def start(self):
        self.sync = ActivitySync(self.history, lambda: True, lambda: self.now, hill=self.hill)
        self.now += 91

    def setUp(self):
        self.hill = SimpleNamespace(data={'account': sha256(b'301').hexdigest()}, running=False)
        fixture.SyncTests.setUp(self)
        self.dest = self.path.parent / 'dated.json'
        self.day = '2026-03-10'
        self.api = Mock(profile_id=301)
        self.read = self.api.get_max_metrics_range
        self.core.ARCHIVE_PATH = self.path
        self.core._garmin_connect_api_lock = RLock()
        self.core._get_garmin_connect_client = lambda: self.api
        self.core._cooldown = lambda key: 0
        self.core._native_limit = server._native_limit
        self.core.GarminError = server.GarminError
        self.mock = patch.object(vo2, 'private_destination', return_value=self.dest)
        self.mock.start()
        self.addCleanup(self.mock.stop)
        (self.dest.parent / retention.BIND).write_bytes(retention._binding(self.path, self.hill.data['account']))
        vo2.store(self.dest, [vo2._row('2026-03-09', 51, 51, vo2.NATIVE)])
        self.point = {'generic': dict(calendarDate=self.day, vo2MaxValue=51, userProfilePK=301)}
        self.read.return_value = [self.point]

    def check(self):
        self.send(self.page)
        self.now+=23
        self.sync.tick()
        return self.sync.state['vo2Checks'][self.day]

    def test_two_runs_restart_and_same_rounded_measurement(self):
        self.page.append(dict(self.page[0], activityId=152))
        self.assertEqual(self.check()['status'], 'confirmed')
        self.read.assert_called_once_with(self.day, self.day, aggregation='daily', sport='running')
        self.assertEqual(len(vo2._load(self.dest)), 2)
        self.start()
        self.send(self.page)
        self.sync.scan()
        self.assertIsNone(self.sync._vo2_due(self.now+3600))
        self.read.assert_called_once()

    def test_separate_daily_metric_does_not_consume_or_reset_activity_quota(self):
        self.send(self.page)
        self.sync.state['used']=fixture.LIMIT
        self.send(None)
        self.read.assert_called_once()
        self.assertEqual(self.sync.state['used'],fixture.LIMIT)
        self.assertEqual(self.sync.state['vo2Used'],1)
        self.assertEqual(self.reader.read.call_count,1)

    def test_later_activity_same_day_does_not_request_again(self):
        self.read.return_value=[]
        self.check()
        self.sync.page([dict(self.page[0], activityId=152)],0)
        self.sync.scan()
        self.assertIsNone(self.sync._vo2_due(self.now+3600))
        self.read.assert_called_once()

    def test_non_running_activity(self):
        self.page[0]['activityType']['typeKey']='cycling'
        self.send(self.page)
        self.sync.scan()
        self.assertFalse(self.sync.state['vo2Checks'])
        self.read.assert_not_called()

    def test_unrelated_or_carried_values_do_not_fill_the_gap(self):
        self.read.return_value = [
            dict(generic=dict(calendarDate='2026-03-09', vo2MaxValue=51)),
            dict(generic=dict(self.point['generic'], carriedForward=True)),
            dict(generic=dict(self.point['generic'], sourceDate='2026-03-09')),
            dict(self.point, sport='cycling')]
        self.assertEqual(self.check()['status'], 'empty')
        self.assertEqual(list(vo2._load(self.dest)), ['2026-03-09'])
        self.assertIsNone(self.sync._vo2_due(self.now+3600))

    def test_empty_then_regular_worker(self):
        self.read.return_value = []
        self.assertEqual(self.check()['status'], 'empty')
        self.start()
        self.assertIsNone(self.sync._vo2_due(self.now))
        end = self.core.iso_today().replace(month=3,day=10)
        days = [dict(date=str(end-timedelta(days=i)),vo2=None) for i in reversed(range(90))]
        days[-1]['vo2'] = 51
        current = dict(self.hill.data, version=2, start=days[0]['date'], end=str(end),
                       days=days, issues=[], datedSourceVerified={'vo2':True})
        retention.observe(self.dest.parent, self.path, current, self.hill.data, today=end)
        self.assertEqual(vo2._load(self.dest)[self.day]['value'], 51)
        self.read.assert_called_once()

    def test_foreign_profile_is_rejected_before_fetch(self):
        self.api.profile_id = 302
        self.assertEqual(self.check()['status'], 'error')
        self.read.assert_not_called()

    def test_mixed_owner_is_not_an_empty_success(self):
        self.read.return_value = [dict(self.point, userProfilePK=303)]
        self.assertEqual(self.check()['status'], 'error')
        self.assertNotIn(self.day, vo2._load(self.dest))

    def test_network_failure_is_not_empty_and_retries_are_bounded(self):
        self.read.side_effect = TimeoutError()
        job = self.check()
        self.assertEqual(job['status'], 'error')
        self.assertNotIn('checked', job)
        for _ in range(2):
            self.now=job['after']
            self.sync.tick()
        self.assertEqual(self.read.call_count,3)
        self.assertIsNone(self.sync._vo2_due(self.now+3600))

    def test_live_periodic_fetch_covers_same_day_without_second_request(self):
        self.send(self.page)
        self.sync.scan()
        self.hill.running=True
        self.now+=24
        self.sync.quiet=lambda: not self.hill.running
        self.sync.tick()
        self.read.assert_not_called()
        self.hill.data.update(start=self.day,end=self.day,days=[dict(date=self.day,vo2=None)],
                              vo2Checked=self.now,datedSourceVerified={'vo2':True})
        self.hill.running=False
        self.sync.tick()
        self.read.assert_not_called()
        self.assertEqual(self.sync.state['vo2Checks'][self.day]['status'],'empty')
        self.assertEqual(self.sync.state['vo2Used'],0)

    def test_limit_survives_restart(self):
        error=Exception()
        error.response=SimpleNamespace(status_code=429,headers={'Retry-After':'1200'})
        self.read.side_effect=error
        self.core._cooldown=lambda key: 1200 if self.core._limit.called else 0
        job=self.check()
        self.assertEqual(job['status'],'limited')
        self.assertGreaterEqual(job['after'],self.now+1200)
        self.start()
        self.core._cooldown=lambda key: 0
        self.sync.tick()
        self.read.assert_called_once()
        self.assertIsNone(self.sync._vo2_due(self.now))
        self.now=job['after']
        self.read.side_effect=None
        self.sync.tick()
        self.assertEqual(self.read.call_count,2)
        self.assertIn(self.day,vo2._load(self.dest))
