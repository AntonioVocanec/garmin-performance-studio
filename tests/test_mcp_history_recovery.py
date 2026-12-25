"""MCP-13 historical planner: no real provider or user data in these tests."""
from contextlib import contextmanager, closing
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import sqlite3
import unittest
from unittest.mock import patch

from studio_analytics import mcp_history_recovery as recovery, period_archive_retention as retention
from studio_analytics import daily_source_archive as archive

TODAY=date(2026,11,1)
OWNER_ID='a'*64
SOURCES={s.tool for s in recovery.SOURCES.values()}


def day(n):return str(TODAY-timedelta(days=n))


def ev():return {'bound':{},'legacy':{},'running':set(),'active':set(),'checks':{},'unavailable':set(),'special':{}}


class FakeMcp:
    def __init__(self,owner,raw):
        self.owner=owner;self.raw=raw;self.tools=SOURCES;self.calls=[];self.hold=None;self.permission=False
        self.guard=SimpleNamespace(blocked=lambda:self.hold)
    def current_scope(self):return self.owner
    def current_producer(self):return self.owner
    def marker(self):return 1,self.owner
    def marker_current(self,m):return m==(1,self.owner)
    def stamps(self):return ('2026-11-01T10:00:00+00:00','2026-11-01T10:00:01+00:00')
    @contextmanager
    def refresh_permission(self):
        assert not self.permission;self.permission=True
        try:yield
        finally:self.permission=False
    @contextmanager
    def producer_lease(self,owner):
        assert owner==self.owner;yield
    def _validate_explicit_owner(self,*args):pass
    def read_bound(self,tool,args,owner):
        assert self.permission and not self.hold and owner==self.owner
        self.calls.append((tool,args))
        if isinstance(self.raw,Exception):raise self.raw
        return self.raw


@contextmanager
def idle(*args):yield True


class HistoryRecoveryTests(unittest.TestCase):
    def test_exact_windows_and_missing_dates_not_daily_assumption(self):
        data=ev(); data['bound']['sleep']={day(1):{'totalSeconds','score'},day(5):{'totalSeconds','score'}}
        data['bound']['weight']={day(1):{'rangeChecked','samples'},day(3):{'rangeChecked'}}
        data['bound']['vo2']={day(8):{'value'},day(3):{'value'}};data['running']={day(5),day(10)}
        for count in (7,28,90,365):
            plan=recovery.classify(data,TODAY,days=count,tools=SOURCES)
            self.assertEqual(len(plan['days']),count); self.assertEqual(plan['days'][-1],str(TODAY))
            self.assertEqual(set(plan['jobs']['sleep']),{day(2),day(3),day(4)})
            self.assertNotIn('weight',plan['jobs']) # recent regular coverage, no daily weigh-ins inferred
            self.assertEqual(plan['sources']['weight'][day(3)],'range_checked')
            if count!=7:
                self.assertEqual(set(plan['jobs']['vo2max']),{day(5)})
                self.assertEqual(plan['sources']['vo2max'][day(10)],'never_checked')
            self.assertNotIn('ecg',plan['jobs'])
        with self.assertRaises(ValueError):recovery.classify(data,TODAY,days=366)

    def test_legacy_presence_prevents_duplication_and_unknowns_not_absence(self):
        data=ev(); data['legacy']['sleep']={day(1):{'totalSeconds','score'},day(2):{'totalSeconds'},day(3):{'totalSeconds','score'}}
        data['checks']={'sleep':{day(4):'available',day(5):'error'}}
        report=recovery.classify(data,TODAY,days=7,tools=SOURCES)
        self.assertEqual(report['sources']['sleep'][day(1)],'legacy_or_combined_display')
        self.assertEqual(report['sources']['sleep'][day(2)],'partial')
        self.assertEqual(report['sources']['sleep'][day(4)],'legacy_checked_unknown')
        self.assertEqual(report['sources']['sleep'][day(5)],'temporary_error')
        self.assertEqual(set(report['jobs']['sleep']),{day(2)})
        self.assertNotIn(day(3),report['jobs']['sleep'])
        report=recovery.classify(data,TODAY,days=7,tools=set())
        self.assertEqual(report['sources']['sleep'][day(2)],'unsupported')
        self.assertNotIn('sleep',report['jobs'])

    def test_proven_contiguous_range_does_not_span_existing_date(self):
        data=ev(); data['bound']['hill']={day(4):{'score'},day(7):{'score'},day(10):{'score'}}
        state={'owner':[OWNER_ID,OWNER_ID],'anchor':None,'jobs':{}}
        report=recovery.classify(data,TODAY,days=28,tools=SOURCES)
        recovery.reconcile(state,report,TODAY)
        self.assertEqual(recovery.select(state,SOURCES,TODAY,100),('hill_score',(day(6),day(5))))
        self.assertNotIn(day(7),state['jobs']['hill_score'])

    def test_related_source_receipt_precedes_specific_duplicates(self):
        data=ev(); data['bound']['dailySummaries']={d:{'totalCalories','bodyBatteryLatest','summaryRestingHeartRate','daySpO2'} for d in (day(2),day(4))}
        data['bound']['stress']={d:{'stressLevel'} for d in (day(2),day(4))}
        report=recovery.classify(data,TODAY,days=7,tools={'get_user_summary','get_stress_data'})
        state={'owner':[OWNER_ID,OWNER_ID],'anchor':None,'jobs':{}};recovery.reconcile(state,report,TODAY)
        self.assertEqual(recovery.select(state,SOURCES,TODAY,100)[0],'daily_summary')
        state['jobs']['daily_summary'][day(3)].update(state='received',attempts=1)
        self.assertEqual(recovery.select(state,SOURCES,TODAY,100)[0],'stress_battery')

    def test_health_original_coverage_is_distinct_from_legacy_measured_night(self):
        data=ev(); data['legacy']['sleep']={day(8):{'totalSeconds','score'},day(9):{'totalSeconds','score'},day(10):{'totalSeconds','score'}}
        data['bound']['profileHealthStatus']={day(8):{'record'},day(9):{'partial'}}
        data['special']['health_status']={day(8):'current',day(9):'partial',day(11):'confirmed_empty'}
        report=recovery.classify(data,TODAY,days=28,tools=SOURCES)
        self.assertEqual(report['sources']['health_status'][day(8)],'measured')
        self.assertEqual(report['sources']['health_status'][day(9)],'partial')
        self.assertEqual(report['sources']['health_status'][day(10)],'gap_unverified')
        self.assertEqual(report['sources']['health_status'][day(11)],'confirmed_empty')
        self.assertEqual(set(report['jobs']['health_status']),{day(9),day(10)})
        self.assertNotIn('fitness_age_history',report['jobs'])

    def test_initial_priority_separates_dense_local_hole_from_sparse_unknown(self):
        data=ev(); data['bound']['hill']={day(n):{'score'} for n in range(3,40) if n!=10}
        data['legacy']['dailySummaries']={day(5):{'bodyBatteryLatest','summaryRestingHeartRate'}}
        data['bound']['vo2']={day(3):{'value'},day(20):{'value'}};data['running']={day(8)}
        plan=recovery.classify(data,TODAY,days=90,tools=SOURCES)
        initial=recovery.initial_only(plan)
        self.assertEqual(plan['sources']['hill_score'][day(10)],'local_chart_gap')
        self.assertEqual(set(initial['jobs']['hill_score']),{day(10)})
        self.assertEqual(set(initial['jobs']['daily_summary']),{day(5)})
        self.assertEqual(set(plan['jobs']['vo2max']),{day(8)})
        self.assertNotIn('vo2max',initial['jobs'])
        state={'owner':[OWNER_ID,OWNER_ID],'anchor':None,'jobs':{}};recovery.reconcile(state,plan,TODAY)
        self.assertEqual(recovery.select(state,SOURCES,TODAY,0),('daily_summary',(day(5),)))
        self.assertEqual(recovery.select(state,SOURCES,TODAY,0,initial_allowed={'hill_score':[day(10)]}),('hill_score',(day(10),)))
        self.assertIsNone(recovery.select(state,SOURCES,TODAY,0,initial_allowed={'vo2max':[day(8)]}))

    def test_confirmed_empty_and_uncertain_never_replay(self):
        data=ev(); data['bound']['hill']={day(4):{'score'},day(10):{'score'}}
        report=recovery.classify(data,TODAY,days=28,tools=SOURCES)
        state={'owner':[OWNER_ID,OWNER_ID],'anchor':None,'jobs':{}};recovery.reconcile(state,report,TODAY)
        state['jobs']['hill_score'][day(5)].update(state='admitted',attempts=1)
        state['jobs']['hill_score'][day(6)].update(state='confirmed_empty',attempts=1)
        newer_report=recovery.classify(data,TODAY,days=28,tools=SOURCES,receipts=state['jobs'])
        recovery.reconcile(state,newer_report,TODAY)
        self.assertEqual(state['jobs']['hill_score'][day(5)]['state'],'uncertain')
        self.assertEqual(state['jobs']['hill_score'][day(6)]['state'],'confirmed_empty')
        self.assertEqual(recovery.select(state,SOURCES,TODAY,9999),('hill_score',(day(9),day(8),day(7))))

    def _fixture(self,root):
        db=root/'test.sqlite3'; owner=(retention._ref(db),OWNER_ID)
        (root/retention.BIND).write_bytes(retention._binding(db,OWNER_ID))
        with closing(sqlite3.connect(db)) as conn:
            conn.executescript('''CREATE TABLE health_observations(observation_date TEXT,metric TEXT,value REAL,source TEXT,fetched_at TEXT);
              CREATE TABLE health_fetches(observation_date TEXT,source TEXT,status TEXT,attempted_at TEXT);
              CREATE TABLE activities(activity_date TEXT,is_run INTEGER);''');conn.commit()
        core=SimpleNamespace(ARCHIVE_PATH=db,LOCAL_TZ=timezone.utc,ROOT=root,iso_today=lambda:TODAY, ENV={})
        return core,owner

    def test_real_private_archive_metadata_read_no_values_in_plan(self):
        with TemporaryDirectory() as directory:
            p=Path(directory);core,owner=self._fixture(p)
            with closing(sqlite3.connect(core.ARCHIVE_PATH)) as conn:
                conn.execute('insert into health_observations values(?,?,?,?,?)',(day(3),'sleepSeconds',0,'sleepHistory','2026-10-30T12:00:00+00:00'))
                conn.execute('insert into health_observations values(?,?,?,?,?)',(day(3),'sleepScore',0,'sleepHistory','2026-10-30T12:00:00+00:00'));conn.commit()
            archive.save_day(p,core.ARCHIVE_PATH,owner,day=day(1),source_date=day(1),source='sleep',producer='mcp',values={'totalSeconds':0,'score':0},requested_at='2026-11-01T10:00:00+00:00',fetched_at='2026-11-01T10:00:01+00:00',zone=timezone.utc)
            report=recovery.inspect(core,owner,days=7,tools=SOURCES,directory=p)
            self.assertEqual(report['sources']['sleep'][day(1)],'measured')
            self.assertEqual(report['sources']['sleep'][day(3)],'legacy_or_combined_display')
            self.assertEqual(set(report['jobs']['sleep']),{day(2)})
            self.assertNotIn('value',str(report))
            self.assertFalse((p/recovery.NAME).exists())

    def _run_fixture(self,raw,*,gate=idle,deadline=1000,writer_action='complete'):
        temp=TemporaryDirectory();self.addCleanup(temp.cleanup);p=Path(temp.name);core,owner=self._fixture(p);mcp=FakeMcp(owner,raw)
        data=ev(); data['bound']['sleep']={day(1):{'totalSeconds','score'},day(3):{'totalSeconds','score'}}
        def discover(*args,**kwargs):return deepcopy(data)
        def write(core,mcp,key,dates,raw,owner,marker,stamps,folder):
            self.assertEqual(key,'sleep'); self.assertEqual(dates,(day(2),));self.assertEqual(folder,p)
            if writer_action=='complete':data['bound']['sleep'][day(2)]={'totalSeconds','score'}
            elif writer_action=='partial':data['bound']['sleep'].setdefault(day(2),set()).add('totalSeconds')
            elif writer_action=='fail':raise ValueError('Synthetic write failure')
            return 1
        mcp.tools={'get_sleep_data'}
        def run(clock=100):
            with patch.object(retention,'root',return_value=p):return recovery.run(core,mcp,None,deadline,monotonic=lambda:0,clock=lambda:clock,gate=gate,discover=discover,writer=write)
        return p,core,owner,mcp,data,run

    def test_one_call_and_restart_receipt(self):
        p,core,owner,mcp,data,run=self._run_fixture({'dailySleepDTO':{'calendarDate':day(2)}})
        receipt=run();self.assertEqual(receipt['publishedKeys'],['sleep']);self.assertEqual(receipt['filled'],1)
        state=recovery.load(p/recovery.NAME,owner,TODAY)
        self.assertEqual(state['jobs']['sleep'][day(2)]['state'],'received');self.assertEqual(len(mcp.calls),1)
        self.assertIsNone(run()); self.assertEqual(len(mcp.calls),1)
        self.assertEqual(mcp.calls[0][1],{'date':day(2)})

    def test_confirmed_empty_scope_prevents_replay(self):
        raw={'_studioConfirmedEmpty':True,'emptyTool':'get_sleep_data','requestedDate':day(2)}
        p,core,owner,mcp,data,run=self._run_fixture(raw)
        self.assertEqual(run()['state'],'empty');self.assertEqual(recovery.load(p/recovery.NAME,owner,TODAY)['jobs']['sleep'][day(2)]['state'],'confirmed_empty')
        self.assertIsNone(run());self.assertEqual(len(mcp.calls),1)
        p,core,owner,mcp,data,run=self._run_fixture({**raw,'requestedDate':day(3)})
        self.assertEqual(run()['state'],'failed');self.assertEqual(recovery.load(p/recovery.NAME,owner,TODAY)['jobs']['sleep'][day(2)]['state'],'uncertain')
        self.assertIsNone(run());self.assertEqual(len(mcp.calls),1)

    def test_failure_after_possible_dispatch_stays_uncertain(self):
        p,core,owner,mcp,data,run=self._run_fixture(TimeoutError())
        self.assertEqual(run()['state'],'failed');self.assertEqual(recovery.load(p/recovery.NAME,owner,TODAY)['jobs']['sleep'][day(2)]['state'],'uncertain')
        self.assertIsNone(run());self.assertEqual(len(mcp.calls),1)

    def test_no_dispatch_during_guard_deadline_or_busy(self):
        p,core,owner,mcp,data,run=self._run_fixture({},deadline=recovery.IDLE_MARGIN-1)
        self.assertIsNone(run());self.assertFalse(mcp.calls)
        @contextmanager
        def busy(*args):yield False
        p,core,owner,mcp,data,run=self._run_fixture({},gate=busy)
        self.assertIsNone(run());self.assertFalse(mcp.calls)
        p,core,owner,mcp,data,run=self._run_fixture({});mcp.hold='rate'
        self.assertIsNone(run());self.assertFalse(mcp.calls)

    def test_partial_retry_bounded_and_only_after_deadline(self):
        p,core,owner,mcp,data,run=self._run_fixture({},writer_action='partial')
        self.assertEqual(run()['filled'],0)
        self.assertEqual(recovery.load(p/recovery.NAME,owner,TODAY)['jobs']['sleep'][day(2)]['state'],'partial')
        self.assertIsNone(run(101));self.assertEqual(len(mcp.calls),1)
        run(100+recovery.PARTIAL_RETRY);self.assertEqual(len(mcp.calls),2)
        self.assertIsNone(run(100+2*recovery.PARTIAL_RETRY));self.assertEqual(len(mcp.calls),2)

    def test_local_complete_skip_before_source_call(self):
        p,core,owner,mcp,data,run=self._run_fixture({})
        report=recovery.classify(data,TODAY,tools=mcp.tools)
        state={'owner':list(owner),'anchor':None,'jobs':{}};recovery.reconcile(state,report,TODAY)
        recovery._save(p/recovery.NAME,state);data['bound']['sleep'][day(2)]={'totalSeconds','score'}
        self.assertEqual(run()['state'],'empty');self.assertEqual(mcp.calls,[])
        self.assertEqual(recovery.load(p/recovery.NAME,owner,TODAY)['jobs']['sleep'][day(2)]['state'],'skipped')

    def test_owner_bound_ledger_different_owner_rejected(self):
        p,core,owner,mcp,data,run=self._run_fixture({});run()
        with self.assertRaises(ValueError):recovery.load(p/recovery.NAME,('b'*64,'c'*64),TODAY)

    def test_real_capture_weight_exact_range_no_invented_weighing(self):
        with TemporaryDirectory() as directory:
            p=Path(directory);core,owner=self._fixture(p);mcp=FakeMcp(owner,{})
            lo,hi=day(20),day(19); raw={'date_range':{'start':lo,'end':hi},'measurements':[{'date':hi,'weight_grams':70000,'timestamp_gmt':None}],'measurement_count':1,'days_with_data':1}
            with patch.object(retention,'root',return_value=p):
                result=recovery.capture(core,mcp,'weight',(lo,hi),raw,owner,mcp.marker(),mcp.stamps(),p)
            self.assertGreater(result,0)
            first=archive.read_day(p,core.ARCHIVE_PATH,owner,day=lo,source='weight',zone=timezone.utc)['mcp']
            second=archive.read_day(p,core.ARCHIVE_PATH,owner,day=hi,source='weight',zone=timezone.utc)['mcp']
            self.assertIn('rangeChecked',first);self.assertNotIn('samples',first);self.assertIn('samples',second)

    def test_real_companion_range_capture_and_sparse_date_coverage(self):
        from studio_analytics import mcp_profile_extra as profile,mcp_profile_companion_contract as contract
        with TemporaryDirectory() as directory:
            p=Path(directory);core,owner=self._fixture(p);mcp=FakeMcp(owner,{})
            core.garmin_mcp_source=SimpleNamespace(client=mcp)
            lo,hi=day(10),day(9);key='health_status';args={'start_date':lo,'end_date':hi}
            # Exact source example, only one returned day; must not synthesize
            # a record for the other date of this range.
            metrics=[dict(type=t,status='IN_RANGE',value=v,baselineLowerLimit=l,baselineUpperLimit=h) for t,v,l,h in (
                ('HR',48,45,56),('HRV',83.125,79,99),('RESPIRATION',13.125,11,15),('SKIN_TEMP_C',-.125,-.35,.35),('SPO2',96.875,94,100))]
            projected=contract.project_range([dict(calendarDate=hi,outliersCount=0,metrics=metrics)],**args,kind=key)
            raw={**args,**projected,'contract':contract.CONTRACTS[key]}
            result=recovery.capture(core,mcp,key,(lo,hi),raw,owner,mcp.marker(),mcp.stamps(),p)
            self.assertTrue(result['saved']);self.assertFalse(result['empty'])
            self.assertEqual(profile.recorded_dates(core,owner,key,lo,hi,directory=p),{hi:'current'})
            empty=contract.project_range([],**args,kind=key)
            result=recovery.capture(core,mcp,key,(lo,hi),{**args,**empty,'contract':contract.CONTRACTS[key]},owner,mcp.marker(),mcp.stamps(),p)
            self.assertTrue(result['empty']);self.assertEqual(profile.recorded_dates(core,owner,key,lo,hi,directory=p),{hi:'current'})


if __name__=='__main__':unittest.main()
