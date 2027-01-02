import json
from datetime import date
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from contextlib import contextmanager
from tempfile import TemporaryDirectory
from pathlib import Path
from studio_analytics import period_archive_retention as r, hill_dated_archive as hill
from studio_analytics.mcp_hill_refresh import hill_job, hill_rows

class HillRefresh(TestCase):
    def setUp(self):
        d=TemporaryDirectory();self.addCleanup(d.cleanup)
        self.folder=Path(d.name); self.db=self.folder/'local.sqlite';self.owner='b'*64
        (self.folder/r.BIND).write_bytes(r._binding(self.db,self.owner))
        self.scope=(r._ref(self.db),self.owner)
        self.path=self.folder/hill.private_destination().name
        hill.store(self.path,[hill._make('2020-02-26',dict(score=47,strength=39,endurance=35),hill.CACHED)])
        self.core=SimpleNamespace(ARCHIVE_PATH=self.db,iso_today=lambda:date(2020,2,29))
        self.raw=dict(start_date='2020-02-27',end_date='2020-02-29',daily_scores=[
            dict(date='2020-02-28',overall=52,strength=0,endurance=None),dict(date='2020-02-27',overall=50,strength=42,endurance=38)],
            latest_date='2020-02-28',latest_overall_score=52,period_avg_score=51,max_score=52)
        outer=self
        class Fake:
            tools={'get_hill_score'}; permitted=False;leased=False;gen=1;stale=False;calls=0
            @contextmanager
            def refresh_permission(self):
                self.permitted=True
                try:yield
                finally:self.permitted=False
            def read_bound(self,tool,args,owner):
                outer.assertTrue(self.permitted);outer.assertEqual(owner,outer.scope);self.calls+=1
                outer.assertEqual(tool,'get_hill_score');outer.assertEqual(args,{'start_date':'2020-02-27','end_date':'2020-02-29'})
                return outer.raw
            def marker(self):return (1,outer.scope)
            def marker_current(self,mark):return mark==(self.gen,outer.scope)
            def current_producer(self):return outer.scope
            def stamps(self):return ('2020-02-29T08:00:00+00:00','2020-02-29T08:00:01+00:00')
            @contextmanager
            def producer_lease(self,owner):
                self.leased=True;outer.assertEqual(owner,outer.scope)
                if self.stale:self.gen+=1
                try:yield
                finally:self.leased=False
        self.mcp=Fake();self.job=hill_job(self.core,self.mcp,lambda:self.scope)
    def capture(self):
        with patch.object(r,'root',return_value=self.folder):return self.job.run().state
    def read(self):
        return {x['date']:x for x in hill.read_window(self.path,'2020-02-29')['days']}
    def test_exact_installed_contract_and_existing_reader(self):
        self.assertEqual(self.capture(),'received');self.assertEqual(self.mcp.calls,1)
        out=self.read();self.assertEqual(out['2020-02-28']['score'],52);self.assertEqual(out['2020-02-28']['strength'],0)
        self.assertIsNone(out['2020-02-28']['endurance']);self.assertIsNone(out['2020-02-29']['score']);self.assertEqual(out['2020-02-26']['score'],47)
        old=self.path.read_bytes();self.assertEqual(self.capture(),'received');self.assertEqual(self.path.read_bytes(),old)
    def test_generation_and_stamp_gate_preserve_bytes(self):
        old=self.path.read_bytes();self.mcp.stale=True
        self.assertEqual(self.capture(),'blocked');self.assertEqual(self.path.read_bytes(),old)
        self.mcp.gen=1;self.mcp.stale=False;self.mcp.stamps=lambda:('2020-02-29T08:00:02+00:00','2020-02-29T08:00:01+00:00')
        self.assertEqual(self.capture(),'blocked');self.assertEqual(self.path.read_bytes(),old)
    def test_unbound_storage_blocks_before_call(self):
        (self.folder/r.BIND).write_bytes(r._binding(self.db,'c'*64));old=self.path.read_bytes()
        self.assertEqual(self.capture(),'blocked');self.assertEqual(self.mcp.calls,0);self.assertEqual(self.path.read_bytes(),old)
    def test_missing_or_corrupt_optional_pack_does_not_starve_later_safe_slot(self):
        import asyncio
        from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome
        original=self.path.read_bytes();self.path.rename(self.folder/'kept-native.json')
        for malformed in (False,True):
            if malformed:self.path.write_text('{',encoding='utf-8')
            fake=[1800000000.,0.];later=[]
            async def sleep(seconds):fake[0]+=seconds;fake[1]+=seconds
            service=ServerRefresh(self.folder/f'queue-{malformed}.json',(self.job,RefreshJob('z_later',600,lambda:later.append(True) or Outcome('received'))),enabled=True,available=lambda:True,clock=lambda:fake[0],monotonic=lambda:fake[1],sleep=sleep,initial_delay=0)
            with patch.object(r,'root',return_value=self.folder):self.assertEqual(asyncio.run(service.cycle()),2)
            self.assertEqual(self.mcp.calls,0);self.assertEqual(later,[True]);self.assertEqual((self.folder/'kept-native.json').read_bytes(),original)
            if malformed:self.assertEqual(self.path.read_text(),'{')
            else:self.assertFalse(self.path.exists())

    def test_conflict_keeps_previous_native_but_imports_new_compatible(self):
        hill.store(self.path,[hill._make('2020-02-28',dict(score=55,strength=44,endurance=40),hill.CACHED)])
        self.assertEqual(self.capture(),'deferred');out=self.read()
        self.assertEqual(out['2020-02-28']['score'],55);self.assertEqual(out['2020-02-27']['score'],50)

    def test_complete_recalculation_of_yesterday_refreshes_once_without_weakening_history(self):
        self.raw['daily_scores'][0]['endurance']=45
        self.raw['daily_scores'].append(dict(date='2020-02-29',overall=53,strength=41,endurance=44))
        self.raw.update(latest_date='2020-02-29',latest_overall_score=53,latest_strength_score=41,latest_endurance_score=44)
        self.assertEqual(self.capture(),'received')
        before=self.read()
        self.raw['daily_scores'][0]['strength']=40
        newer=hill_rows(self.raw,'2020-02-27','2020-02-29')
        with self.assertRaises(ValueError):hill.store(self.path,newer)
        self.assertEqual(r._capture_one(hill,self.path,newer)['conflicts'],1)
        with patch.object(r,'root',return_value=self.folder):
            change=self.job.run()
            after=self.path.read_bytes()
            same=self.job.run()
        self.assertEqual(change.state,'received')
        self.assertTrue(change.evidence.changed)
        self.assertEqual((change.evidence.source_day,change.evidence.records,change.evidence.coverage),('2020-02-29',3,'current'))
        self.assertFalse(same.evidence.changed)
        self.assertEqual(self.path.read_bytes(),after)
        self.assertEqual(self.mcp.calls,3)
        before['2020-02-28']['strength']=40
        self.assertEqual(self.read(),before)

    def test_recalculation_does_not_replace_a_conflict_with_incomplete_or_contradictory_rows(self):
        self.raw['daily_scores'][0]['endurance']=45
        self.assertEqual(self.capture(),'received')
        old=self.path.read_bytes()
        self.raw['daily_scores'][0].update(strength=41,endurance=None)
        self.assertEqual(self.capture(),'deferred')
        self.assertEqual(self.path.read_bytes(),old)
        self.raw['daily_scores'][0]['endurance']=45
        self.raw['daily_scores'].append(dict(self.raw['daily_scores'][0],strength=42))
        self.assertEqual(self.capture(),'deferred')
        self.assertEqual(self.path.read_bytes(),old)

    def test_a_change_during_fetch_is_never_overwritten(self):
        self.assertEqual(self.capture(),'received')
        read=self.mcp.read_bound
        def race(*args):
            hill.store(self.path,[hill._make('2020-02-28',dict(score=52,strength=0,endurance=46),hill.MCP)])
            self.raw['daily_scores'][0].update(strength=44,endurance=45)
            return read(*args)
        self.mcp.read_bound=race
        self.assertEqual(self.capture(),'deferred')
        self.assertEqual(self.read()['2020-02-28']['endurance'],46)
    def test_rejects_malformed_and_empty_never_erases(self):
        old=self.path.read_bytes();self.raw['daily_scores']=[dict(date='2020-02-29',overall=52,source_date='2020-02-27')]
        self.assertEqual(self.capture(),'deferred');self.assertEqual(self.path.read_bytes(),old)
        self.raw['daily_scores']=[];self.assertEqual(self.capture(),'empty');self.assertEqual(self.path.read_bytes(),old)
        self.raw['request_errors']=['429'];self.assertEqual(self.capture(),'deferred');self.assertEqual(self.path.read_bytes(),old)
    def test_producer_refusal_propagates_no_alternative(self):
        from garmin_mcp_source import SourceBlocked
        def refused(*a):raise SourceBlocked(429,'rate_limit')
        self.mcp.read_bound=refused;old=self.path.read_bytes()
        with self.assertRaises(SourceBlocked):self.capture()
        self.assertEqual(self.path.read_bytes(),old)
    def test_existing_http_route_reads_retained_point_without_connector(self):
        import app as application
        from fastapi.testclient import TestClient
        from studio_analytics import vo2_dated_archive as vo2
        self.assertEqual(self.capture(),'received')
        with patch.object(r,'root',return_value=self.folder), patch.object(hill,'private_destination',return_value=self.path), patch.object(vo2,'private_destination',return_value=self.folder/'oxygen.json'), patch.object(application.core,'ARCHIVE_PATH',self.db), patch.object(application.core,'iso_today',return_value=date(2020,2,29)), patch.object(application.app.state,'hill',SimpleNamespace(data={'account':self.owner}),create=True):
            client=TestClient(application.app)  # No lifespan/background services.
            self.addCleanup(client.close)
            before=self.path.read_bytes()
            result=client.get('/api/analytics/hill-history',params={'day':'2020-02-29'})
            self.assertEqual(result.status_code,200)
            self.assertEqual(result.headers['cache-control'],'private, no-store')
            data=result.json();self.assertEqual(data['days'][-2]['score'],52);self.assertIsNone(data['days'][-1]['score'])
            self.assertNotIn(self.owner,result.text);self.assertEqual(self.path.read_bytes(),before);self.assertEqual(self.mcp.calls,1)
