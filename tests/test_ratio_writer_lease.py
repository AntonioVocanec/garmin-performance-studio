from contextlib import contextmanager
from datetime import date
from pathlib import Path
import tempfile
import unittest

from studio_analytics.load_ratio_history import CONTRACT, LoadRatioHistory


class RatioProducer(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.path=Path(d.name)/'isolated.sqlite';self.day=date(2026,12,24)
        self.generation=1;self.scope=('a'*64,'b'*64);self.lease_active=False;self.break_on_enter=False
    @contextmanager
    def lease(self,scope):
        self.assertEqual(scope,self.scope); self.lease_active=True
        if self.break_on_enter:self.generation+=1
        try:yield
        finally:self.lease_active=False
    def service(self,read):
        queue=LoadRatioHistory(self.path,lambda:self.day,read,enabled=True,
            generation=lambda:self.generation,producer_lease=self.lease,
            marker_current=lambda marker:marker==(self.generation,self.scope))
        self.addAsyncCleanup(queue.close);return queue
    def data(self,marker=True):
        d=dict(load_ratio=.8,chronic_load=400,load_ratio_provenance=CONTRACT,
               source_calendar_date=str(self.day),source_primary_tracker_verified=True)
        if marker:d['_mcpProducer']=(1,self.scope)
        return d
    async def test_missing_producer_no_publication(self):
        async def read(_):return self.data(False)
        q=self.service(read);q.start_today();await q.task
        self.assertFalse(q.archive.path.exists());self.assertFalse(q.archive.chronic_path.exists())
    async def test_generation_changes_after_read(self):
        async def read(_):self.generation=2;return self.data()
        q=self.service(read);q.start_today();await q.task
        self.assertFalse(q.archive.path.exists());self.assertFalse(q.archive.chronic_path.exists())
    async def test_generation_rejected_inside_lease(self):
        self.break_on_enter=True
        async def read(_):return self.data()
        q=self.service(read);q.start_today();await q.task
        self.assertFalse(q.archive.path.exists());self.assertFalse(q.archive.chronic_path.exists())
    async def test_both_writes_share_lease_and_remain_readable_after_release(self):
        async def read(_):return self.data()
        q=self.service(read)
        orig_ratio=q.archive.add; orig_chronic=q.archive.add_chronic
        def ratio(*a,**kw):self.assertTrue(self.lease_active);return orig_ratio(*a,**kw)
        def chronic(*a,**kw):self.assertTrue(self.lease_active);return orig_chronic(*a,**kw)
        q.archive.add=ratio;q.archive.add_chronic=chronic;q.start_today();await q.task
        self.assertFalse(self.lease_active);self.assertEqual(q.archive.read()[str(self.day)]['ratio'],.8)
        self.assertEqual(q.archive.read_chronic(self.day)[0][self.day]['chronicLoad'],400)
