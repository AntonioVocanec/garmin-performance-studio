"""R6: storage denial, ambiguous provider outcomes and clock order. Entirely synthetic."""
from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock, patch

import test_activity_sync as fixture
import test_full_run_archive as legacy_fixture
from studio_analytics import activity_sync as sync, full_run_archive as legacy, run_purpose
from studio_analytics.run_queue import read_state, save_state
from studio_analytics.run_history_native_guard import UNBOUNDED_HOLD


class ActivityStorageTests(TestCase):
    def setUp(self):
        self.f=f=fixture.SyncTests()
        f.setUp()
        self.addCleanup(f.doCleanups)
        f.sync.state.update(day=f.sync.day(),used=96)
        f.sync.save()
        f.reader.saved_session_revision.return_value=7

    def saved(self):
        return read_state(self.f.store.folder,sync.STATE)

    def rejected(self):
        f=self.f
        original=run_purpose.os.replace
        def replace(src,dest,*args,**kw):
            if Path(dest).name==sync.STATE and f.reader.read.called:
                raise PermissionError('synthetic completed request write denied')
            return original(src,dest,*args,**kw)
        f.reader.read.side_effect=sync.NativeHold(429,'http',7200)
        with patch.object(run_purpose.os,'replace',side_effect=replace):
            with self.assertRaises(PermissionError):
                f.sync.tick()
        self.assertEqual(self.saved()['used'],97)
        self.assertIs(self.saved()['requestPending'],True)
        self.assertEqual(f.reader.read.call_count,1)
        self.assertEqual(f.sync.operator_status()['storageState'],'retrying')
        return f.sync.state['rateUntil']

    def test_denied_appointment_write_does_not_spend_a_slot(self):
        f=self.f
        with patch.object(run_purpose.os,'replace',side_effect=PermissionError('synthetic reserve write denied')):
            with self.assertRaises(PermissionError):
                f.sync.tick()
        self.assertEqual(f.sync.state['used'],self.saved()['used'])
        self.assertEqual(self.saved()['used'],96)
        self.assertNotIn('requestPending',self.saved())
        f.reader.read.assert_not_called()
        f.reader.read.return_value=f.page
        f.sync.tick()
        self.assertEqual(self.saved()['used'],97)
        self.assertNotIn('requestPending',self.saved())
        self.assertNotIn('storageState',f.sync.operator_status())

    def test_unknown_post_429_write_survives_reload_without_retry(self):
        f=self.f
        self.rejected()
        f.start()
        self.assertEqual(f.sync.operator_status()['storageState'],'uncertain')
        f.core._limit.assert_called_with('garmin:activity-service',UNBOUNDED_HOLD)
        with self.assertRaises(ValueError):
            f.sync.control('restart')
        f.now+=3600
        f.sync.tick()
        self.assertEqual(f.reader.read.call_count,1)
        self.assertEqual(self.saved()['used'],97)
        self.assertIs(self.saved()['requestPending'],True)

    def test_known_post_429_outcome_can_be_written_during_cooldown(self):
        f=self.f
        deadline=self.rejected()
        f.sync.flush_pending_completion()
        self.assertNotIn('requestPending',self.saved())
        self.assertNotIn('storageState',f.sync.operator_status())
        self.assertEqual(self.saved()['rateUntil'],deadline)
        self.assertEqual(self.saved()['used'],97)
        f.start()
        f.now+=3000
        f.sync.tick()
        self.assertEqual(f.reader.read.call_count,1)
        self.assertEqual(f.sync.state['until'],deadline)

    def test_denied_setting_update_does_not_report_changed_state(self):
        f=self.f
        with patch.object(run_purpose.os,'replace',side_effect=PermissionError('synthetic setting write denied')):
            with self.assertRaises(PermissionError):
                f.sync.control('pause')
        self.assertIs(f.sync.state['enabled'],True)
        self.assertIs(self.saved()['enabled'],True)
        self.assertEqual(f.sync.operator_status()['storageState'],'retrying')

    def test_session_sequence_orders_real_observations_despite_clock_correction(self):
        f=self.f
        self.assertNotIn('sequence',f.sync.operator_status()['session'])
        f.send(sync.NativeHold(403,'http'))
        den=f.sync.operator_status()['session']
        self.assertEqual(den['sequence'],1)
        f.now+=2200
        f.reader.saved_session_revision.return_value=8
        def later(*_):
            f.now-=2400
            return f.page
        f.reader.read.side_effect=later
        f.sync.tick()
        ver=f.sync.operator_status()['session']
        self.assertEqual(ver['state'],'verified')
        self.assertEqual(ver['sequence'],2)
        self.assertLess(ver['checkedAt'],den['checkedAt'])
        f.start()
        self.assertEqual(f.sync.operator_status()['session'],ver)
        f.sync.control('restart')
        self.assertEqual(f.sync.operator_status()['session'],ver)
        self.assertEqual(f.reader.read.call_count,2)

    def test_corrupt_missing_queue_does_not_reset_reservations(self):
        f=self.f
        malformed=self.saved()
        malformed.pop('items')
        save_state(f.store.folder,sync.STATE,malformed)
        with self.assertRaises(ValueError):
            f.start()
        self.assertEqual(self.saved(),malformed)
        f.core._limit.assert_called_with('garmin:activity-service',UNBOUNDED_HOLD)
        f.reader.read.assert_not_called()

    def test_idle_without_selected_job_does_not_copy_archive(self):
        f=self.f
        f.sync.bound=True
        f.sync.state['page']=f.now+10000
        with patch.object(sync,'deepcopy',side_effect=AssertionError('idle copy')):
            f.sync.tick()
        f.reader.read.assert_not_called()


class LegacyStorageTests(TestCase):
    def test_optional_archive_ambiguous_request_is_not_reset_or_resumed(self):
        f=legacy_fixture.FullArchiveTests()
        f.setUp()
        self.addCleanup(f.doCleanups)
        f.core._limit=Mock()
        f.batch.control('start')
        original=run_purpose.os.replace
        calls=[]
        def read(*_):
            calls.append(1)
            raise sync.NativeHold(429,'http',7200)
        def replace(src,dest,*args,**kw):
            if Path(dest).name==legacy.NAME and calls:
                raise PermissionError('synthetic completed legacy request write denied')
            return original(src,dest,*args,**kw)
        f.reader.read=read
        with patch.object(run_purpose.os,'replace',side_effect=replace):
            with self.assertRaises(PermissionError):
                f.batch.tick()
        f.now+=600
        f.batch=f.restart()
        self.assertEqual(f.batch.status()['state'],'held')
        self.assertEqual(f.batch.status()['reason'],'storage')
        self.assertEqual(f.batch.control('resume')['state'],'held')
        self.assertFalse(f.batch.tick())
        f.core._limit.assert_called_with('garmin:activity-service',UNBOUNDED_HOLD)
        self.assertEqual(len(calls),1)
        self.assertEqual(f.batch.status()['requestsToday'],1)
        self.assertIs(f.batch._read()['requestPending'],True)
