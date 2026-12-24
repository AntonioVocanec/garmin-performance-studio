from contextlib import nullcontext
from threading import Lock
from datetime import date, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from studio_analytics import mcp_sleep_debt_once as once
from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome
from test_mcp_refresh_scheduler import Schedule

class SleepOnce(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup);self.folder=Path(tmp.name)
        self.today=date(2026,12,24);self.owner=('a'*64,'b'*64);self.calls=[];self.saved={};self.hold=None
        self.core=SimpleNamespace(ARCHIVE_PATH=self.folder/'synthetic.db',LOCAL_TZ=timezone.utc,iso_today=lambda:self.today)
        self.mcp=SimpleNamespace(current_scope=lambda:self.owner,current_producer=lambda:self.owner,tools={once.TOOL},guard=SimpleNamespace(blocked=lambda:self.hold),refresh_permission=nullcontext,read_bound=self.read,marker=lambda:1,marker_current=lambda m:m==1,stamps=lambda:('2026-12-24T11:00:00+00:00','2026-12-24T11:00:01+00:00'),producer_lease=lambda scope:nullcontext())
        for p in (patch.object(once.retention,'root',return_value=self.folder),patch.object(once.retention,'checked_bound_scope',return_value=self.owner),patch.object(once.archive,'read_day',side_effect=lambda *a,day,**k:{'mcp':self.saved.get(day,{})}),patch.object(once.archive,'save_day',side_effect=self.save),patch.object(once.adapter,'_projection',side_effect=lambda c,s,row,d:{'totalSeconds':row['sleepTimeSeconds'],'sleepTargetMinutes':row['sleepNeed']['actual'],'napSeconds':0})):
            p.start();self.addCleanup(p.stop)
    def read(self,t,args,owner):
        self.calls.append(args['date']);return {'dailySleepDTO':{'calendarDate':args['date'],'sleepTimeSeconds':21600,'sleepNeed':{'actual':480}}}
    def save(self,*a,day,values,**k):self.saved.setdefault(day,{}).update({k:{'value':v} for k,v in values.items()})
    def run_one(self,deadline=600,gate=True):once.run(self.core,self.mcp,None,deadline,monotonic=lambda:0,gate=lambda *a:nullcontext(gate))
    def provision(self):once.provision(self.core,self.owner,self.today)
    def receipts(self):return once.load(self.folder/once.NAME,self.owner,self.today)['receipts']
    def test_no_plan_no_calls(self):self.run_one();self.assertEqual(self.calls,[])
    def test_six_exact_once_and_no_replay(self):
        self.provision()
        for i in range(10):self.run_one()
        self.assertEqual(self.calls,list(once.days(self.today)));self.assertEqual(set(self.receipts().values()),{'received'});self.assertFalse(once.ready(self.core,self.mcp))
    def test_hold_margin_idle(self):
        self.provision();self.run_one(once.IDLE_MARGIN-1);self.run_one(gate=False);self.hold=100;self.run_one();self.assertEqual(self.calls,[])
    def test_sleep_can_use_free_serial_tail_after_recent_activity(self):
        self.provision()
        self.core._cooldown=lambda key:False
        history=SimpleNamespace(busy=Lock())
        once.run(self.core,self.mcp,history,100,monotonic=lambda:0)
        self.assertEqual(self.calls,[once.days(self.today)[0]])
        self.assertFalse(history.busy.locked())
    def test_real_gate_respects_running_activity_and_auth_hold(self):
        self.provision()
        self.core._cooldown=lambda key:False
        history=SimpleNamespace(busy=Lock())
        history.busy.acquire()
        once.run(self.core,self.mcp,history,600,monotonic=lambda:0)
        history.busy.release()
        self.core._cooldown=lambda key:key=='garmin-auth'
        once.run(self.core,self.mcp,history,600,monotonic=lambda:0)
        self.assertEqual(self.calls,[])
        self.assertFalse(history.busy.locked())
    def test_preserve_skip_complete(self):
        self.provision();d=once.days(self.today)[0];self.saved[d]={'totalSeconds':{'value':1},'sleepTargetMinutes':{'value':2}};self.run_one();self.assertEqual(self.receipts()[d],'skipped');self.assertEqual(self.saved[d]['totalSeconds']['value'],1);self.assertEqual(self.calls,[once.days(self.today)[1]])
    def test_partial_preserved(self):
        self.provision();d=once.days(self.today)[0];self.saved[d]={'totalSeconds':{'value':23000}};self.run_one();self.assertEqual(self.saved[d]['totalSeconds']['value'],23000);self.assertEqual(self.receipts()[d],'received')
    def test_wrong_date_stops(self):
        self.provision();self.mcp.read_bound=lambda *a:{'dailySleepDTO':{'calendarDate':'2026-12-01'}};self.run_one();self.assertEqual(set(self.receipts().values()),{'uncertain'});self.run_one();self.assertEqual(len(self.receipts()),1)
    def test_no_replay_after_admission(self):
        self.provision();p=self.folder/once.NAME;plan=once.load(p,self.owner,self.today);plan['receipts'][once.days(self.today)[0]]='admitted';once._save(p,plan);self.run_one();self.assertEqual(self.calls,[])
    def test_wrong_owner_and_next_day(self):
        self.provision();self.owner=('c'*64,'d'*64);self.run_one();self.today=date(2026,12,25);self.run_one();self.assertEqual(self.calls,[])

class TailSchedule(Schedule):
    async def test_tail_natural_only_and_ordinary_registry_preserved(self):
        q=self.service((RefreshJob('sleep',600,lambda:self.record('sleep')),),idle_tail=lambda deadline:self.calls.append(('tail',self.clock.mono)),idle_tail_ready=lambda:True)
        self.assertEqual(await q.cycle(),1);self.assertEqual(self.calls,[('sleep',0),('tail',30)]);self.assertEqual(q.status()['registered'],1)
        self.clock.advance(90);self.assertTrue(q.request_refresh());self.assertEqual(await q.cycle(),1);self.assertEqual(self.calls[-1][0],'sleep')

    async def test_realistic_full_cycle_has_serial_tail_without_changing_normal_jobs(self):
        jobs=tuple(RefreshJob(f'source_{i:02}',600,lambda i=i:self.record(i)) for i in range(12))
        q=self.service(jobs,idle_tail=lambda deadline:self.calls.append(('tail',self.clock.mono)),idle_tail_ready=lambda:True)
        self.assertEqual(await q.cycle(),12)
        self.assertEqual(self.calls,[(i,i*30) for i in range(12)]+[('tail',360)])
        self.assertEqual(q.status()['registered'],12)
        self.clock.advance(600-self.clock.mono)
        self.assertEqual(await q.cycle(),12)
        self.assertEqual(self.calls[-1],('tail',960))

class RealArchive(TestCase):
    def test_six_dated_calls_persist_and_passive_debt_reader(self):
        import server as core
        from datetime import datetime,timedelta
        from hashlib import sha256
        from zoneinfo import ZoneInfo
        from studio_analytics import daily_source_api as adapter
        with TemporaryDirectory() as tmp:
            folder=Path(tmp);db=folder/'synthetic.sqlite3';anchor=core.iso_today();owner=(once.retention._ref(db),sha256(b'synthetic-profile').hexdigest()); calls=[]
            (folder/once.retention.BIND).write_bytes(once.retention._binding(db,owner[1]))
            start=(datetime.now(timezone.utc)-timedelta(seconds=5)).isoformat();end=datetime.now(timezone.utc).isoformat()
            def read(tool,args,scope):
                self.assertEqual(scope,owner);calls.append(args['date']);return {'dailySleepDTO':{'calendarDate':args['date'],'sleepTimeSeconds':21600,'napTimeSeconds':0,'sleepNeed':{'actual':480}}}
            mcp=SimpleNamespace(current_scope=lambda:owner,current_producer=lambda:owner,tools={once.TOOL},guard=SimpleNamespace(blocked=lambda:None),refresh_permission=nullcontext,read_bound=read,marker=lambda:1,marker_current=lambda m:m==1,stamps=lambda:(start,end),producer_lease=lambda scope:nullcontext())
            with patch.multiple(core,ARCHIVE_PATH=db,LOCAL_TZ=ZoneInfo('Europe/Zagreb')),patch.object(core,'_json_request',side_effect=AssertionError('Network forbidden')),patch.object(once.retention,'root',return_value=folder):
                once.provision(core,owner,anchor)
                for _ in range(8):once.run(core,mcp,None,600,monotonic=lambda:0,gate=lambda *a:nullcontext(True))
                self.assertEqual(calls,list(once.days(anchor)))
                ledger=once.load(folder/once.NAME,owner,anchor);self.assertEqual(set(ledger['receipts'].values()),{'received'})
                reconstructed=adapter.read_local_api(core,'sleep-service/sleep/dailySleepSummariesByDate',{'startDate':str(anchor-timedelta(days=6)),'endDate':str(anchor-timedelta(days=1))},owner,directory=folder)
                self.assertIsNotNone(reconstructed)
                for day in once.days(anchor):
                    row=once.archive.read_day(folder,db,owner,day=day,source='sleep',zone=core.LOCAL_TZ)['mcp']
                    self.assertEqual(row['totalSeconds']['value'],21600);self.assertEqual(row['sleepTargetMinutes']['value'],480);self.assertEqual(row['napSeconds']['value'],0)
