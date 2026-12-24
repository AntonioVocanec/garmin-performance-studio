"""Retain storage-refusal coverage for the independent legacy archive."""
from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock, patch
import test_full_run_archive as legacy_fixture
from studio_analytics import full_run_archive as legacy, run_purpose
from studio_analytics.run_history_native_guard import NativeHold, UNBOUNDED_HOLD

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
            raise NativeHold(429,'http',7200)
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
