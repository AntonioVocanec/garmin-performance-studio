from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from studio_history import HourlyHistory, review


class HourlyTest(unittest.TestCase):
    def test_restart_windows_and_bounded_slots(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            for hour in range(171):
                for ms in (10, 3000):
                    history = HourlyHistory(lambda: hour*3600)
                    history.observe('api /api/{id}', ms, False, ms>=1000)
                    history.flush(directory, {'running':2})
                    history.flush(directory, {})
            for hours in (24,168):
                report = review(directory,hours,170*3600)
                api = report['metrics']['api']
                self.assertEqual((hours*2,hours,10,3000),(api['count'],api['slow'],api['p50UpperMs'],api['p95UpperMs']))
                self.assertEqual(report['sampledMinutes'],hours)
                self.assertEqual(report['workerPeak']['running'],2)
            self.assertEqual(len(list(directory.glob('*.json'))),169)

    def test_failed_flush_can_retry(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            history = HourlyHistory(lambda: 169*3600)
            history.observe('source stale fallback',0,False,False)
            path = directory/'000.tmp'
            path.mkdir()
            with self.assertRaises(OSError):
                history.flush(directory,{})
            path.rmdir()
            history.flush(directory,{})
            self.assertEqual(review(directory,24,169*3600)['metrics']['source stale fallback']['count'],1)
