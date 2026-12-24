import asyncio
from contextlib import contextmanager, nullcontext
from datetime import date
from pathlib import Path
import tempfile
import threading
import unittest
from studio_analytics import mcp_training_refresh as refresh
from studio_analytics.load_ratio_history import LoadRatioHistory
from garmin_mcp_source import SourceLimited

D=date(2026,12,24)
OWNER=('a'*64,'b'*64)


def payload():
    return {'load_ratio_provenance':'garmin-primary-load-ratio-v1','source_calendar_date':str(D),
            'source_primary_tracker_verified':True,'load_ratio':0,'chronic_load':5,
            'training_contract':'studio-dated-training-v1','source_account':OWNER[1],
            'training_status':{'date':str(D),'acuteLoad':0},'load_focus':None}

class MockMcp:
    tools={refresh.TOOL};training_capability=True
    def __init__(self):self.calls=[];self.errors=None;self.permission=False;self.thread=None;self.retired=False;self.value=payload()
    def current_producer(self):return OWNER if not self.retired else None
    def marker(self):return (1,OWNER) if threading.get_ident()==self.thread else None
    def marker_current(self,marker):return marker==(1,OWNER) and not self.retired
    @contextmanager
    def refresh_permission(self):
        self.permission=True
        try:yield
        finally:self.permission=False
    def read_bound(self,tool,args,owner):
        assert self.permission and owner==OWNER
        self.thread=threading.get_ident();self.calls.append((tool,args))
        if self.errors:raise self.errors
        return self.value

class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.p=Path(self.tmp.name)/'db';self.m=MockMcp();self.captured=[];self.now=1000
    def service(self,read=None):
        async def old(day):raise AssertionError('Do not dispatch old async reader from periodic scheduler')
        return LoadRatioHistory(self.p,lambda:D,read or old,enabled=True,clock=lambda:self.now,generation=lambda:1,
                producer_lease=lambda owner:nullcontext(),marker_current=self.m.marker_current,
                capture_training=lambda data,day,today,owner:self.captured.append((data,day,today,owner)))
    def job(self,w):return refresh.make_job(None,self.m,lambda:OWNER,w)
    def test_one_today_same_thread_and_interval(self):
        w=self.service();job=self.job(w)
        self.assertEqual(job.interval,600);self.assertEqual(job.run().state,'received')
        self.assertEqual(self.m.calls,[(refresh.TOOL,{'date':str(D)})]);self.assertEqual(w.archive.read()[str(D)]['ratio'],0);self.assertEqual(len(self.captured),1)
        self.assertEqual(job.run().state,'deferred');self.assertEqual(len(self.m.calls),1)
        self.now+=600;self.assertEqual(job.run().state,'received');self.assertEqual(len(self.m.calls),2)
        self.assertTrue(all(call[1]['date']==str(D) for call in self.m.calls))
    def test_capability_old_and_missing_contract(self):
        w=self.service();job=self.job(w);self.m.training_capability=False
        self.assertEqual(job.run().state,'deferred');self.assertEqual(self.m.calls,[])
        self.m.training_capability=True;self.m.value.pop('training_contract')
        self.assertEqual(job.run().state,'deferred');self.assertEqual(w.archive.read(),{});self.assertEqual(self.captured,[])
    def test_rate_limit_and_hold(self):
        w=self.service();job=self.job(w);self.m.errors=SourceLimited()
        self.assertEqual(job.run().state,'blocked');self.assertEqual(w.state,'rate_limited')
        self.m.errors=None;self.now+=5;self.assertEqual(job.run().state,'deferred');self.assertEqual(len(self.m.calls),1)
        self.assertEqual(w.archive.read(),{})
    def test_no_account_or_marker_change_writes(self):
        w=self.service();job=self.job(w);self.m.value['source_account']='c'*64
        self.assertEqual(job.run().state,'blocked');self.assertEqual(w.archive.read(),{});self.assertEqual(self.captured,[])
    def test_manual_active_prevents_scheduled_admission(self):
        async def scenario():
            began=asyncio.Event();done=asyncio.Event()
            async def manual(day):
                began.set();await done.wait();return {**payload(),'_mcpProducer':(1,OWNER)}
            w=self.service(manual);w._start([D]);await began.wait()
            self.assertEqual(self.job(w).run().state,'deferred');self.assertEqual(self.m.calls,[])
            done.set();await w.task;self.assertEqual(w.archive.read()[str(D)]['ratio'],0)
        asyncio.run(scenario())
    def test_scheduled_active_prevents_manual_admission(self):
        began=threading.Event();done=threading.Event();out=[];w=self.service();job=self.job(w)
        original=self.m.read_bound
        def hold(*args):began.set();self.assertTrue(done.wait(5));return original(*args)
        self.m.read_bound=hold
        worker=threading.Thread(target=lambda:out.append(job.run()));worker.start()
        try:
            self.assertTrue(began.wait(5));self.assertTrue(w.running())
            async def manual():self.assertEqual(w.start(D)['state'],'running');self.assertIsNone(w.task)
            asyncio.run(manual())
        finally:done.set();worker.join(5)
        self.assertEqual(out[0].state,'received');self.assertEqual(len(self.m.calls),1)

if __name__=='__main__':unittest.main()
