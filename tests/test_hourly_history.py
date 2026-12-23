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

    def test_corrupt_previous_slot_does_not_stop_future_heartbeats(self):
        for broken in (b'{',b'{}',b'{"hour":0,"minutes":"x"}',b'[]'):
            with self.subTest(broken=broken), TemporaryDirectory() as tmp:
                directory=Path(tmp)
                (directory/'000.json').write_bytes(broken)
                now=[169*3000*3600.]
                history=HourlyHistory(lambda:now[0])
                for hour in (0,1,2):
                    now[0]=(169*3000+hour)*3600
                    history.observe('api /api/status',12,False,False)
                    history.flush(directory,{'running':1})
                self.assertEqual(review(directory,24,now[0])['metrics']['api']['count'],3)
                self.assertEqual(len(history.pending),0)

    def test_review_reports_damaged_slot_without_discarding_healthy_neighbour(self):
        with TemporaryDirectory() as tmp:
            directory=Path(tmp)
            now=(169*3000+1)*3600
            history=HourlyHistory(lambda:now)
            history.observe('api /api/status',10,False,False)
            history.flush(directory,{})
            (directory/'000.json').write_bytes(b'{}')
            report=review(directory,24,now)
            self.assertEqual(report['metrics']['api']['count'],1)
            self.assertEqual(report['unreadableSlots'],1)
            self.assertEqual((directory/'000.json').read_bytes(),b'{}')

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

    def test_histogram_requires_consistent_counts_and_bucket_width(self):
        import json
        from studio_history import BOUNDS, empty
        with TemporaryDirectory() as tmp:
            directory=Path(tmp)
            (directory/'000.json').write_text(json.dumps(empty(500000)),encoding='utf-8')
            bins=[0]*(len(BOUNDS)+1);bins[0]=1
            invalid=([1,0,0,10,[]],[2,0,0,10,bins],[1,2,0,10,bins],[1,0,2,10,bins],
                     [1,0,0,float('nan'),bins],[1,0,0,10,[True]+bins[1:]], [1,0,0,10,[1,1,-1]+bins[3:]])
            for row in invalid:
                with self.subTest(row=row):
                    raw=empty(500001);raw['metrics']['api']=row
                    (directory/'001.json').write_text(json.dumps(raw),encoding='utf-8')
                    report=review(directory,24,500001*3600)
                    self.assertEqual(report['unreadableSlots'],1)
                    self.assertNotIn('api',report['metrics'])
            good=empty(500001);good['metrics']['api']=[1,0,0,10,bins]
            (directory/'001.json').write_text(json.dumps(good),encoding='utf-8')
            report=review(directory,24,500001*3600)
            self.assertEqual(report['unreadableSlots'],0)
            self.assertIsNotNone(report['metrics']['api']['p95UpperMs'])
