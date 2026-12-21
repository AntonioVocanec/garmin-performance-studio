import json
from datetime import date
from pathlib import Path
import tempfile
import unittest

from studio_analytics.chronic_snapshot import CONTRACT,SOURCE,MAX_BYTES,validate,view

TODAY=date(2026,12,19)
DAY='2026-11-29'
def record(day=DAY,value=542,**extras):
    return {'date':day,'sourceDate':day,'source':SOURCE,'primaryDeviceVerified':True,'chronicLoad':value,**extras}
def snapshot(*rows,**extras):
    return {'contract':CONTRACT,'startDate':'2026-11-22','endDate':'2026-12-19','observations':list(rows),**extras}

class TestChronicSnapshot(unittest.TestCase):
    def setUp(self):
        self.home=tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        self.file=Path(self.home.name)/'only-in-tests.json'
    def put(self,payload): self.file.write_text(json.dumps(payload),encoding='utf-8')
    def test_existing_file_is_read_only_scoped_and_strips_raw_fields(self):
        self.put(snapshot(record(garmin_device_id=123),record('2026-12-19',0)))
        before=self.file.read_bytes()
        out=view(TODAY,TODAY,self.file)
        self.assertEqual(out['chronicObservations'],[record(),record('2026-12-19',0)])
        self.assertEqual(out['chronicSnapshot'],{'state':'historical_snapshot','startDate':'2026-11-22','endDate':'2026-12-19','confirmedDays':2})
        self.assertEqual(self.file.read_bytes(),before)
        self.assertEqual(view(date(2026,11,28),TODAY,self.file)['chronicObservations'],[])
        self.assertEqual(view(date(2026,12,27),date(2026,12,28),self.file)['chronicObservations'],[record('2026-12-19',0)])
    def test_bad_evidence_does_not_pollute_any_route_fields(self):
        for bad in (record(sourceDate='2026-11-30'),record(primaryDeviceVerified=False),
                    record(source='garmin-ratio'),record(value=float('inf')),record(value=True),record(value='542'),record(value=-1)):
            self.put(snapshot(bad))
            self.assertEqual(view(TODAY,TODAY,self.file),{'chronicSnapshot':{'state':'unavailable'},'chronicObservations':[]})
    def test_missing_corrupt_future_duplicate_and_large_are_unavailable(self):
        expected={'chronicSnapshot':{'state':'unavailable'},'chronicObservations':[]}
        self.assertEqual(view(TODAY,TODAY,self.file),expected)
        self.file.write_bytes(b'{'*(MAX_BYTES+1))
        self.assertEqual(view(TODAY,TODAY,self.file),expected)
        self.put(snapshot(record(),record()))
        self.assertEqual(view(TODAY,TODAY,self.file),expected)
        self.put(snapshot(record()))
        self.assertEqual(view(TODAY,date(2026,12,18),self.file),expected)
    def test_malformed_header_rejected(self):
        for bad in (snapshot(record(),startDate='20261122'),snapshot(record(),endDate='2026-12-18'),
                    snapshot(record('2026-11-21')),snapshot(record(),contract='unknown')):
            with self.assertRaises(ValueError):validate(bad)
if __name__=='__main__':unittest.main()

