"""Synthetic watch uploads, admission and morning reconciliation, no live provider."""
from contextlib import nullcontext
from datetime import datetime, timezone, timedelta
from hashlib import sha256
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

from studio_analytics import mcp_refresh_jobs as jobs, mcp_watch_sync as sync
from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome, Observation

ZONE = ZoneInfo('Europe/Zagreb')
OWNER = ('a' * 64, sha256(b'101').hexdigest())
NOW = datetime(2026, 11, 6, 5, 5, tzinfo=ZONE)
DAY = NOW.date()
PRIOR = str(DAY-timedelta(days=1))


def fields(stamp, **data):
    return {key:dict(value=value,requestedAt=stamp.isoformat(),fetchedAt=stamp.isoformat())
            for key,value in data.items()}


def device(stamp):
    return {'device_key':'private-key','user_profile_id':101,'last_upload_time':stamp.isoformat()}


def slept(end):
    return fields(end+timedelta(seconds=30), totalSeconds=23400, interval=dict(
        startAt=int((end-timedelta(hours=7)).timestamp()*1000), endAt=int(end.timestamp()*1000)))


def fixture():
    client=Mock(tools={sync.TOOL,'get_user_summary'})
    client.refresh_permission.return_value = client.producer_lease.return_value = nullcontext()
    client.current_scope.return_value = client.current_producer.return_value = OWNER
    client.marker.return_value = (1,OWNER)
    client.marker_current.side_effect = lambda marker:marker==client.marker.return_value
    client.stamps.return_value = (NOW.isoformat(),)*2
    core=SimpleNamespace(LOCAL_TZ=ZONE,iso_today=lambda:DAY,ARCHIVE_PATH=Path('fixture.sqlite'))
    return core,client


class WakeCheck(unittest.TestCase):
    def setUp(self):
        self.core,self.client=fixture()
        self.watch=sync.WatchSync(self.core,self.client)
        self.job=jobs.daily_job(self.core,self.client,lambda:OWNER,'prior_summary','get_user_summary',
                                prior=True,watch=self.watch)
        self.candidates={PRIOR:{'mcp':fields(NOW.replace(hour=0),restingCalories=1700,
            activeCalories=310,totalCalories=2010)}}
        self.enterContext(patch.object(jobs,'_prior_candidates',return_value=self.candidates))
        self.wake=self.enterContext(patch.object(sync,'recorded_wake',return_value=None))
        self.clock=self.enterContext(patch.object(jobs,'datetime'))
        self.clock.now.return_value=NOW
        self.client.read_bound.return_value=dict(calendarDate=PRIOR,userProfileId=101,activeKilocalories=460,
                                                 bmrKilocalories=1700,totalKilocalories=2160)
        self.persist=self.enterContext(patch('studio_analytics.daily_source_api.capture_mcp_observation',return_value=1))
        self.sqlite=self.enterContext(patch('studio_analytics.health.store_mcp_day',return_value=True))
        self.enterContext(patch.object(jobs,'_daily_snapshot',return_value=None))

    def test_wait_then_reopen_nightly_total_only_once_after_five(self):
        self.assertEqual(self.job.run().evidence.coverage,'provisional')
        self.client.read_bound.assert_not_called()
        self.wake.return_value=NOW.replace(minute=0)
        self.assertEqual(self.job.run().state,'received')
        self.client.read_bound.assert_called_once_with('get_user_summary',{'date':PRIOR},OWNER)
        self.persist.assert_called_once()
        self.sqlite.assert_called_once()
        self.candidates[PRIOR]['mcp']=fields(NOW,restingCalories=1700,activeCalories=460,totalCalories=2160)
        self.assertEqual(self.job.run().evidence.coverage,'current')
        self.assertEqual(self.client.read_bound.call_count,1)

    def test_missing_sleep_first_morning_upload_and_no_sleep_timeout(self):
        for hour,expected in [(1,'empty'),(5,'received')]:
            self.client.read_bound.return_value=device(NOW.replace(hour=hour))
            self.watch.read()
            self.client.read_bound.return_value=dict(calendarDate=PRIOR,userProfileId=101,
                activeKilocalories=460,bmrKilocalories=1700,totalKilocalories=2160)
            self.assertEqual(self.job.run().state,expected)
        self.watch.reset()
        self.clock.now.return_value=NOW.replace(hour=10)
        self.client.stamps.return_value=(self.clock.now.return_value.isoformat(),)*2
        self.assertEqual(self.job.run().state,'received')

    def test_sleep_after_an_earlier_background_upload_takes_priority(self):
        self.candidates[PRIOR]['mcp']=fields(NOW.replace(hour=4),restingCalories=1700,activeCalories=310,totalCalories=2010)
        self.wake.return_value=NOW.replace(minute=0)
        self.assertEqual(self.job.run().state,'received')
        self.client.read_bound.return_value['totalKilocalories']=1
        self.assertEqual(self.job.run().state,'deferred')
        self.assertEqual(self.persist.call_count,1)

    def test_no_sleep_requires_confirmation_after_first_upload_only(self):
        calories=dict(restingCalories=1700,activeCalories=460,totalCalories=2160)
        self.candidates[PRIOR]['mcp']=fields(NOW.replace(hour=4),**calories)
        for minute,expected in [(1,'received'),(4,'empty')]:
            self.client.read_bound.return_value=device(NOW.replace(minute=minute))
            self.watch.read()
            self.client.read_bound.return_value=dict(calendarDate=PRIOR,userProfileId=101,
                activeKilocalories=460,bmrKilocalories=1700,totalKilocalories=2160)
            self.assertEqual(self.job.run().state,expected)
            self.candidates[PRIOR]['mcp']=fields(NOW.replace(minute=2),**calories)
        self.assertEqual(self.persist.call_count,1)

    def test_unrelated_future_and_fragmented_intervals_do_not_trigger(self):
        for stop in (NOW-timedelta(days=1),NOW+timedelta(minutes=1)):
            self.assertIsNone(sync.wake_end(slept(stop),DAY,ZONE,NOW))
        stop=NOW-timedelta(minutes=2)
        valid=slept(stop)
        self.assertEqual(sync.wake_end(valid,DAY,ZONE,NOW),stop)
        valid['totalSeconds']['requestedAt']=NOW.isoformat()
        self.assertIsNone(sync.wake_end(valid,DAY,ZONE,NOW))

    def test_positive_account_and_absolute_time_only(self):
        good=device(NOW)
        self.assertEqual(sync.upload_time(good,OWNER,NOW.isoformat()),NOW)
        for changes in (dict(user_profile_id=102),dict(user_profile_id=None),dict(device_key=''),
                        dict(last_upload_time='2026-11-06T04:20'),dict(last_upload_time='no'),
                        device(NOW+timedelta(seconds=30)),device(NOW-timedelta(days=2))):
            self.assertIsNone(sync.upload_time({**good,**changes},OWNER,NOW.isoformat()))

    def test_awaiting_confirmation_ends_with_the_valid_morning_total(self):
        from nutrition.mcp_daily_energy import awaiting_confirmation
        self.wake.return_value=NOW.replace(minute=0)
        values=self.candidates[PRIOR]['mcp']
        self.assertTrue(awaiting_confirmation(self.core,OWNER,PRIOR,values,self.candidates))
        current=fields(NOW,restingCalories=1700,activeCalories=460,totalCalories=2160)
        self.assertFalse(awaiting_confirmation(self.core,OWNER,PRIOR,current,self.candidates))
        current['activeCalories']=values['activeCalories']
        self.assertTrue(awaiting_confirmation(self.core,OWNER,PRIOR,current,self.candidates))


class WatchAdmission(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.core,self.client=fixture()
        self.watch=sync.WatchSync(self.core,self.client)
        self.now=NOW.timestamp()
        self.upload=device(NOW-timedelta(seconds=30))
        self.calls=[]
        self.partial=False
        self.activity=False
        self.retry=False
        self.delay=0
        self.folder=Path(self.enterContext(tempfile.TemporaryDirectory()))
        def get(tool,args,owner):
            self.calls.append(tool)
            return self.upload
        self.client.read_bound.side_effect=get
        self.client.stamps.side_effect=lambda:(datetime.fromtimestamp(self.now,timezone.utc).isoformat(),)*2
        async def advance(s):
            self.now+=s
        def reader(key):
            def run():
                self.calls.append(key)
                if self.retry and key=='steps':
                    return Outcome('deferred',3600)
                return Outcome('received',self.delay if key=='sleep' else 0,evidence=Observation(
                    coverage='partial' if self.partial and key=='heart_rate' else 'current',
                    event='activity' if self.activity and key=='recent_activity' else None,source_day=str(DAY)))
            return RefreshJob(key,600,run)
        ordinary=sorted(sync.WATCH_DATA|{'prior_summary','recent_activity','weight'})
        self.worker=ServerRefresh(self.folder/'schedule.json',(self.watch.job,*(reader(k) for k in ordinary)),
            enabled=True,available=lambda:True,initial_delay=0,clock=lambda:self.now,monotonic=lambda:self.now,
            sleep=advance,watch=self.watch)
        self.expected=set(ordinary)|{sync.TOOL}

    async def run_cycle(self,manual=False):
        self.calls.clear()
        if manual:
            self.now+=61
            self.assertTrue(self.worker.request_refresh())
        else:
            self.now=max(self.worker._next_local,self.now)
        count=await self.worker.cycle()
        self.assertEqual(count,len(self.calls))
        self.assertEqual(self.calls[0],sync.TOOL)
        self.assertEqual(len(self.calls),len(set(self.calls)))
        self.assertTrue(self.worker.status()['lastCycle']['complete'])
        return set(self.calls)

    async def test_changed_unchanged_new_manual_and_no_id_retention(self):
        self.assertEqual(await self.run_cycle(),self.expected)
        self.assertLess(self.calls.index('sleep'),self.calls.index('prior_summary'))
        initial=json.loads(self.worker.path.read_bytes())['jobs']['steps']
        self.assertEqual(await self.run_cycle(),{sync.TOOL,'prior_summary','recent_activity','weight'})
        self.assertEqual(initial,json.loads(self.worker.path.read_bytes())['jobs']['steps'])
        self.upload=device(datetime.fromtimestamp(self.now,ZONE))
        self.assertEqual(await self.run_cycle(),self.expected)
        self.assertEqual(await self.run_cycle(manual=True),self.expected)
        for p in self.folder.glob('*.json'):
            self.assertNotIn('private-key',p.read_text())

    async def test_partial_refresh_and_missing_or_regressing_upload_never_mute(self):
        self.partial=True
        await self.run_cycle()
        self.assertIn('heart_rate',await self.run_cycle())
        self.upload=device(NOW-timedelta(minutes=2))
        self.assertEqual(await self.run_cycle(),self.expected)
        self.upload={}
        self.assertEqual(await self.run_cycle(),self.expected)
        self.client.marker.return_value=(2,OWNER)
        self.upload=device(NOW)
        self.assertEqual(await self.run_cycle(),self.expected)

    async def test_regular_safety_check_even_with_unchanged_time(self):
        calls=[len(await self.run_cycle()) for _ in range(12)]
        self.assertLess(sum(calls),12*(len(self.expected)-1))
        self.assertEqual(calls, [len(self.expected),4,4]*4)

    async def test_new_activity_without_upload_stamp_still_drains_watch_readers(self):
        await self.run_cycle()
        self.activity=True
        self.assertEqual(await self.run_cycle(),self.expected)

    async def test_late_catalogue_allows_other_work_then_reinstates_skipped_readers_once(self):
        await self.run_cycle()
        state=json.loads(self.worker.path.read_bytes())
        catalogue=state['jobs']['recent_activity']
        for field in ('dueAt','manualAfter'):
            catalogue[field]=self.worker._next_local+480-(540 if field=='manualAfter' else 0)
        self.worker._write(state)
        self.activity=True
        self.assertEqual(await self.run_cycle(),self.expected)
        self.assertLess(self.calls.index('weight'),self.calls.index('recent_activity'))
        self.assertLess(self.calls.index('recent_activity'),self.calls.index('heart_rate'))

    async def test_changed_upload_wakes_adaptive_sleep_but_preserves_retry(self):
        self.delay=1800
        self.retry=True
        await self.run_cycle()
        self.upload=device(datetime.fromtimestamp(self.now,ZONE))
        self.assertEqual(await self.run_cycle(),self.expected-{'steps'})
        self.assertLess(self.calls.index('sleep'),self.calls.index('prior_summary'))
