"""MCP-13 manual history is an owner-bound central tail, not an asyncio worker."""
from contextlib import nullcontext
from datetime import date,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event,Thread
from unittest import TestCase
from unittest.mock import patch
import time
from studio_analytics.load_ratio_history import LoadRatioHistory
from studio_analytics import mcp_training_refresh as training
from tests.test_mcp_training_refresh import MockMcp,OWNER,payload

TODAY=date(2026,12,25)
DAY=TODAY-timedelta(days=1)

class CentralRatioHistoryTests(TestCase):
    def setUp(self):
        self.directory=self.enterContext(TemporaryDirectory());self.path=Path(self.directory)/'db';self.owner=OWNER;self.now=1800000000
        self.mcp=MockMcp();self.mcp.guard=type('Guard',(),{'blocked':lambda _:None})()
        self.mcp.value={**payload(),'source_calendar_date':str(DAY),'training_status':{'date':str(DAY),'acuteLoad':0}}
        self.w=self.service()
    def service(self):
        async def forbidden(day):raise AssertionError('standalone provider dispatch')
        return LoadRatioHistory(self.path,lambda:TODAY,forbidden,enabled=True,clock=lambda:self.now,generation=lambda:1,
            producer_lease=lambda owner:nullcontext(),marker_current=self.mcp.marker_current,
            capture_training=lambda *args:None,central_scope=lambda:self.owner)
    def enqueue(self):
        self.assertEqual(self.w.start(DAY)['state'],'running');self.assertIsNone(self.w.task)
    def test_explicit_queue_one_tail_restart_no_repeat(self):
        self.enqueue();self.assertEqual(self.mcp.calls,[]);self.assertEqual(self.w.start(DAY)['state'],'running')
        self.assertTrue(training.history_ready(None,self.mcp,lambda:self.owner,self.w))
        self.assertEqual(training.run_history(None,self.mcp,lambda:self.owner,self.w,time.monotonic()+1)['state'],'deferred')
        self.assertEqual(self.mcp.calls,[])
        result=training.run_history(None,self.mcp,lambda:self.owner,self.w,time.monotonic()+90)
        self.assertEqual(result['state'],'received');self.assertEqual(len(self.mcp.calls),1);self.assertEqual(self.w.archive.read()[str(DAY)]['ratio'],0)
        recovered=self.service();self.assertEqual(recovered._central_load()['days'][str(DAY)],'received')
        self.assertTrue(recovered.history_ready_sync());self.assertEqual(recovered._central_load()['days'][str(DAY)],'received')
        self.assertIsNone(recovered.task)
    def test_admission_survives_restart_and_owner_mismatch(self):
        self.enqueue();env=self.w._central_load();env['days'][str(DAY)]='admitted';self.w._central_write(env)
        restarted=self.service();self.assertFalse(restarted.history_ready_sync());self.assertEqual(restarted.result(DAY)['state'],'backoff')
        self.assertEqual(training.run_history(None,self.mcp,lambda:self.owner,restarted,time.monotonic()+90)['state'],'deferred')
        self.owner=('c'*64,'d'*64);restarted=self.service();self.assertFalse(restarted.history_ready_sync());self.assertEqual(restarted.result(DAY)['state'],'archive_error');self.assertEqual(self.mcp.calls,[])
    def test_ui_read_does_not_wait_for_pending_provider(self):
        self.enqueue();started=Event();release=Event();done=Event();out=[];original=self.mcp.read_bound
        def hold(*args):started.set();self.assertTrue(release.wait(5));return original(*args)
        self.mcp.read_bound=hold
        worker=Thread(target=lambda:out.append(training.run_history(None,self.mcp,lambda:self.owner,self.w,time.monotonic()+90)))
        worker.start()
        try:
            self.assertTrue(started.wait(2));seen=[]
            observer=Thread(target=lambda:(seen.append(self.w.result(DAY)),done.set()));observer.start()
            self.assertTrue(done.wait(1));self.assertEqual(seen[0]['state'],'running');observer.join(1)
        finally:release.set();worker.join(5)
        self.assertEqual(out[0]['state'],'received')
