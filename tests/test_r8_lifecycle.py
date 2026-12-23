"""R8: real local publication and owner shutdown, synthetic data and sources only."""
import asyncio
import json
import threading
import time
from pathlib import Path
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch, Mock
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from datetime import datetime, timezone

from garmin_reads import finish_local_thread
from studio_analytics import hill_sync, readiness_sync, period_archive_retention as retention
import test_hill_sync as hill_fixture
import test_readiness_sync as readiness_fixture


async def until(check,seconds=4):
    deadline=time.monotonic()+seconds
    while not check() and time.monotonic()<deadline:
        await asyncio.sleep(.005)
    if not check():raise AssertionError('synthetic event did not finish')


class LocalLifecycleTests(IsolatedAsyncioTestCase):
    async def test_repeated_cancellation_does_not_detach_local_write(self):
        entered=threading.Event()
        release=threading.Event()
        calls=[]
        def local():
            entered.set()
            if not release.wait(5):raise AssertionError('gate timeout')
            calls.append('written')
        task=asyncio.create_task(finish_local_thread(local))
        try:
            await until(entered.is_set)
            task.cancel()
            await asyncio.sleep(.02)
            task.cancel()
            await asyncio.sleep(.02)
            self.assertFalse(task.done())
            self.assertEqual(calls,[])
        finally:
            release.set()
            await asyncio.gather(task,return_exceptions=True)
        self.assertTrue(task.cancelled())
        self.assertEqual(calls,['written'])

    async def test_normal_result_and_exception_are_preserved(self):
        self.assertEqual(await finish_local_thread(lambda:42),42)
        def fail():raise PermissionError('synthetic file denied')
        with self.assertRaises(PermissionError):await finish_local_thread(fail)

    async def test_actual_diagnostics_loop_drains_one_admitted_write(self):
        import app
        entered=threading.Event();release=threading.Event()
        calls=[]
        def write():
            entered.set()
            if not release.wait(5):raise AssertionError('gate timeout')
            calls.append(1)
        with patch.object(app,'_write_diagnostics',side_effect=write):
            task=asyncio.create_task(app._report_diagnostics())
            try:
                await until(entered.is_set)
                task.cancel()
                await asyncio.sleep(.02)
                self.assertFalse(task.done())
            finally:
                release.set()
                await asyncio.gather(task,return_exceptions=True)
        self.assertEqual(calls,[1])

    async def test_actual_periodic_backup_does_not_launch_another_job_after_cancel(self):
        import app
        entered=threading.Event();release=threading.Event();calls=[]
        async def fake_sleep(delay):
            self.assertEqual(delay,24*60*60)
        def backup():
            entered.set()
            if not release.wait(5):raise AssertionError('gate timeout')
            calls.append(1)
            return Path('synthetic.sqlite3')
        with patch.object(app,'asyncio',SimpleNamespace(sleep=fake_sleep)),patch.object(app.core,'backup_archive',side_effect=backup):
            task=asyncio.create_task(app._periodic_backups())
            try:
                await until(entered.is_set)
                task.cancel()
                await asyncio.sleep(.02)
                self.assertFalse(task.done())
            finally:
                release.set()
                await asyncio.gather(task,return_exceptions=True)
        self.assertEqual(calls,[1])


class NativeLifecycleTests(IsolatedAsyncioTestCase):
    async def test_hill_observation_after_old_owner_close_cannot_overwrite_new_snapshot(self):
        f=hill_fixture.HillRefresh()
        f.setUp()
        self.addCleanup(f.doCleanups)
        old=f.sync
        entered=threading.Event()
        release=threading.Event()
        original=hill_sync.fetch_snapshot
        def delayed(*a,**kw):
            result=original(*a,**kw)
            if result['days'][-1]['score']==34:
                entered.set()
                if not release.wait(5):raise AssertionError('gate timeout')
            return result
        with patch.object(retention,'root',return_value=f.core.ARCHIVE_PATH.parent/'private-synthetic'),patch.object(hill_sync,'fetch_snapshot',side_effect=delayed):
            try:
                self.assertTrue(old.read(force=True)['refreshing'])
                await until(entered.is_set)
                # Bounded close returns even while the old acquisition is blocked.
                await asyncio.wait_for(old.close(),3)
                self.assertTrue(old.running)
                self.assertTrue(old.stopping.is_set())
                f.api.get_hill_score.return_value=dict(userProfilePK=301,hillScoreDTOList=[
                    dict(calendarDate=str(f.today),overallScore=77,primaryTrainingDevice=True,strengthScore=0)])
                new=hill_sync.HillSync(f.core)
                new._pause=lambda:None
                self.assertTrue(new.read(force=True)['refreshing'])
                await until(lambda:new.data is not None and not new.running)
                self.assertEqual(json.loads(new.path.read_bytes())['days'][-1]['score'],77)
                release.set()
                await until(lambda:not old.running)
                self.assertEqual(json.loads(new.path.read_bytes())['days'][-1]['score'],77)
                self.assertFalse(old.read(force=True)['refreshing'])
                await new.close()
            finally:
                release.set()

    async def test_readiness_close_drains_one_active_replace_for_both_callers_and_two_cancellations(self):
        f=readiness_fixture.ReadinessSyncTest()
        f.setUp()
        self.addCleanup(f.doCleanups)
        sync=f.sync
        entered=threading.Event();release=threading.Event()
        original=Path.replace
        writes=[]
        def blocked(path,target):
            if target==sync.path:
                entered.set()
                if not release.wait(5):raise AssertionError('gate timeout')
                writes.append(1)
            return original(path,target)
        with patch.object(readiness_sync,'build',return_value=readiness_fixture.archive()),patch.object(Path,'replace',blocked),patch.object(sync,'_drain_publication',wraps=sync._drain_publication) as drain:
            calls=[]
            try:
                self.assertTrue(sync.read(force=True)['refreshing'])
                await until(entered.is_set)
                calls=[asyncio.create_task(sync.close()),asyncio.create_task(sync.close())]
                await asyncio.sleep(.02)
                calls[0].cancel()
                await asyncio.sleep(.02)
                calls[0].cancel()
                await asyncio.sleep(.02)
                self.assertTrue(all(not task.done() for task in calls))
            finally:
                release.set()
                await asyncio.gather(*calls,return_exceptions=True)
            self.assertEqual(drain.call_count,1)
            self.assertEqual(writes,[1])
            self.assertTrue(sync.path.is_file())
            self.assertFalse(sync.running)
            self.assertFalse(sync.read(force=True)['refreshing'])
            await sync.close()
            self.assertEqual(drain.call_count,1)

    async def test_readiness_late_completed_fetch_after_stopping_does_not_publish(self):
        f=readiness_fixture.ReadinessSyncTest()
        f.setUp()
        self.addCleanup(f.doCleanups)
        sync=f.sync
        entered=threading.Event();release=threading.Event()
        def build(*_,**__):
            entered.set()
            if not release.wait(5):raise AssertionError('gate timeout')
            return readiness_fixture.archive()
        with patch.object(readiness_sync,'build',side_effect=build):
            try:
                sync.read(force=True)
                await until(entered.is_set)
                await asyncio.wait_for(sync.close(),3)
                self.assertTrue(sync.stopping.is_set())
            finally:
                release.set()
                await until(lambda:not sync.running)
        self.assertFalse(sync.path.exists())
        self.assertFalse(sync.read(force=True)['refreshing'])
