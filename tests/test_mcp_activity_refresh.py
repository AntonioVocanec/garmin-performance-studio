import datetime as dt
from contextlib import contextmanager, ExitStack
from copy import deepcopy
from pathlib import Path
from hashlib import sha256
import json, tempfile, threading, unittest
from types import SimpleNamespace
from unittest.mock import patch

import server as core
from studio_analytics import period_archive_retention as retention
from studio_analytics.mcp_activity_refresh import (ActivityCadence, activity_job, _current, _apply, _missing, read_record,
    read_exact, read_typed, typed_for, read_state, NAME, SPACING, LIMIT)
from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_purpose import _save

DAY=dt.date(2026,12,24)
FIXTURE=Path(__file__).parent/'fixtures'/'mcp-activity-installed.synthetic.json'

class FakeClock:
    def __init__(self):self.wall=dt.datetime(2026,12,24,12,tzinfo=dt.timezone.utc).timestamp();self.elapsed=1000.
    def advance(self,n):self.wall+=n;self.elapsed+=n
    def stamps(self):
        start=dt.datetime.fromtimestamp(self.wall,dt.timezone.utc)
        return start.isoformat(),(start+dt.timedelta(milliseconds=20)).isoformat()

class MCP:
    def __init__(self,scope,clock):self.scope=scope;self.clock=clock;self.calls=[];self.generation=1;self.permitted=False;self.leased=False;self.raw=json.loads(FIXTURE.read_text());self.tools=set(self.raw);self.onread=None
    def current_producer(self):return self.scope
    def current_scope(self):return self.scope
    @contextmanager
    def refresh_permission(self):
        self.permitted=True
        try:yield
        finally:self.permitted=False
    def read_bound(self,tool,args,scope):
        assert self.permitted and self.scope==scope
        assert args==({'start':0,'limit':20} if tool=='get_activities' else {'activity_id':'321'})
        self.calls.append(tool)
        if self.onread:self.onread(tool)
        return deepcopy(self.raw[tool])
    def marker(self):return (1,self.scope)
    def marker_current(self,marker):return self.generation==1 and marker==(1,self.scope)
    def stamps(self):return self.clock.stamps()
    @contextmanager
    def producer_lease(self,scope):
        assert self.scope==scope and not self.leased
        self.leased=True
        try:yield
        finally:self.leased=False

class Activity(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);self.folder=Path(d.name);self.db=self.folder/'isolated.sqlite'
        self.clock=FakeClock();self.scope=(retention._ref(self.db),sha256(b'synthetic owner').hexdigest());self.mcp=MCP(self.scope,self.clock)
        stack=ExitStack();self.addCleanup(stack.close)
        stack.enter_context(patch.object(core,'ARCHIVE_PATH',self.db));stack.enter_context(patch.object(core,'_archive_schema_ready',False))
        stack.enter_context(patch.object(core,'iso_today',return_value=DAY));stack.enter_context(patch.object(core,'_cooldown',return_value=0))
        stack.enter_context(patch.object(core,'_json_request',side_effect=AssertionError('Network prohibited')))
        stack.enter_context(patch.object(core.garmin_mcp_source,'client',self.mcp))
        core.initialize_archive();self.store=LocalRuns(self.db);self.store.folder.mkdir(exist_ok=True)
        self.history=SimpleNamespace(busy=threading.Lock())
    def job(self):return activity_job(core,self.mcp,self.mcp.current_scope,self.history,clock=lambda:self.clock.wall,monotonic=lambda:self.clock.elapsed)
    def run_slot(self):
        out=self.job().run();self.clock.advance(600);return out
    def row(self):
        with core.archive_connection() as db:return _current(db,'321')
    def test_new_catalogue_summary_laps_typed_gear_local_reopen(self):
        for _ in range(6):self.assertIn(self.run_slot().state,('received','deferred'))
        self.assertEqual(self.mcp.calls,['get_activities','get_activity','get_activity_splits','get_activities','get_activity_typed_splits','get_activity_gear'])
        entry=read_record(core,'321',self.scope)
        self.assertEqual(entry['summary']['watchRpe'],8);self.assertEqual(entry['summary']['watchFeel'],100)
        self.assertEqual(entry['summary']['trainingLoad'],0)
        self.assertEqual([x['distanceMeters'] for x in entry['splits']],[1000,1000,1000]);self.assertEqual(entry['splits'][1]['workoutStep'],1)
        self.assertEqual([x['kind'] for x in entry['actualBlocks']],['warmup','active','recovery'])
        self.assertEqual(entry['typedSplits'][1]['power'],250);self.assertEqual(entry['gear'],['Synthetic shoe'])
        self.assertEqual(set(entry['attempts']),{'summary','splits','typed','gear'})
        with core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT count(*),min(training_load) FROM activities').fetchone(),(1,0))
            self.assertIsNone(db.execute('SELECT watch_rpe,watch_feel FROM activity_reviews WHERE activity_id=?',('321',)).fetchone())
        response=read_exact(core,'activity-service/activity/321',None,self.scope)
        self.assertTrue(response['_noSourceRead']);self.assertEqual(response['data']['summaryDTO']['directWorkoutRpe'],80)
        self.assertEqual(len(response['data']['splitSummaries']),3)
        self.assertTrue(read_typed(core,'321',self.scope)['_noSourceRead'])
        self.assertEqual(read_record(core,'321',(self.scope[0],'a'*64)),{})
        # Same latest catalogue page does not duplicate or overwrite archived details.
        original=self.store.path(self.row(),'metrics').read_bytes();self.run_slot()
        self.assertEqual(self.store.path(self.row(),'metrics').read_bytes(),original)
    def test_gear_alone_is_not_completed_and_manual_rpe_is_not_rewritten(self):
        self.run_slot();row=self.row()
        self.store.update(row,multisport={'gear':['Existing shoe']})
        self.assertIn('summary',list(_missing(row,self.store.read(row),self.scope,self.clock.wall)))
        with core.archive_connection() as db:
            db.execute('INSERT INTO activity_reviews(activity_id,manual_rpe,watch_rpe,checked_at) VALUES(?,?,?,?)',('321',4,7,int(self.clock.wall)))
        self.run_slot();row=self.row()
        self.assertEqual(self.store.read(row)['multisport']['gear'],['Existing shoe'])
        with core.archive_connection() as db:self.assertEqual(db.execute('SELECT manual_rpe,watch_rpe,watch_feel FROM activity_reviews').fetchone(),(4,7,None))
        self.assertEqual(read_record(core,'321',self.scope)['summary']['watchFeel'],100)
    def test_wrong_activity_or_stale_generation_cannot_store_summary(self):
        self.run_slot();row=self.row();raw=deepcopy(self.mcp.raw['get_activity']);raw['id']=999
        with self.assertRaises(ValueError):_apply(core,self.store,row,'summary',raw,self.mcp,self.mcp.marker(),self.scope,self.clock.stamps()[1],lambda:self.clock.wall)
        self.assertFalse(self.store.path(row,'metrics').exists())
        raw['id']=321;self.mcp.generation=2
        with self.assertRaises(ValueError):_apply(core,self.store,row,'summary',raw,self.mcp,self.mcp.marker(),self.scope,self.clock.stamps()[1],lambda:self.clock.wall)
        self.assertFalse(self.store.path(row,'metrics').exists())
    def test_identity_change_during_provider_call_no_write(self):
        self.run_slot();old=self.row()
        def change(tool):
            if tool=='get_activity':
                with core.archive_connection() as db:db.execute('UPDATE activities SET duration_seconds=901 WHERE activity_id=?',('321',))
        self.mcp.onread=change
        self.assertEqual(self.run_slot().state,'deferred')
        self.assertFalse(self.store.path(old,'metrics').exists());self.assertEqual(self.row()['durationSeconds'],901)
    def continuous(self):
        lap={'type':'INTERVAL_ACTIVE','distance':3000,'duration':900,
             'startTimeGMT':DAY.isoformat()+'T09:00:00Z','endTimeGMT':DAY.isoformat()+'T09:15:00Z'}
        return {'activityId':321,'splits':[lap,dict(lap,type='RWD_RUN')]}

    def test_single_active_and_run_walk_layer_are_one_complete_run_not_intervals(self):
        from studio_analytics.mcp_activity_refresh import activity_completeness
        self.mcp.raw['get_activity_typed_splits']=self.continuous()
        for _ in range(4):self.run_slot()
        self.assertEqual(self.run_slot().state,'received')
        row=self.row();entry=read_record(core,'321',self.scope)
        self.assertEqual(entry['attempts']['typed']['state'],'verified')
        self.assertEqual(entry['actualBlocks'],[])
        self.assertEqual(len(entry['splits']),3)
        self.assertEqual(len(read_typed(core,'321',self.scope)['data']['splits']),2)
        self.assertEqual(activity_completeness(row,self.store.read(row),self.scope)['stages']['typed'],'verified')
        self.clock.advance(7*3600)
        for _ in range(4):self.run_slot()
        self.assertEqual(self.mcp.calls.count('get_activity_typed_splits'),1)

    def test_older_partial_rechecked_against_own_summary_without_new_download(self):
        from studio_analytics.mcp_activity_refresh import activity_completeness
        for _ in range(3):self.run_slot()
        row=self.row();entry=read_record(core,'321',self.scope)
        entry['typedSplits'],entry['typedDTO'],entry['actualBlocks']=typed_for(row,self.continuous())
        entry['attempts']['typed']={'state':'partial','retryAt':0,'fetchedAt':self.clock.stamps()[1]}
        self.store.update(row,mcpActivity=entry)
        saved=self.store.read(row)
        self.assertNotIn('typed',list(_missing(row,saved,self.scope,self.clock.wall)))
        self.assertEqual(activity_completeness(row,saved,self.scope)['stages']['typed'],'verified')
        self.assertTrue(read_typed(core,'321',self.scope)['ok'])
        self.assertEqual(self.store.read(row),saved)
        self.assertNotIn('get_activity_typed_splits',self.mcp.calls)
        self.assertFalse(read_typed(core,'321',(self.scope[0],'a'*64))['ok'])
        # A newer unsuccessful check must not promote a previously retained row.
        entry['attempts']['typed']['checkedAt']=self.clock.stamps()[1]
        self.store.update(row,mcpActivity=entry)
        self.assertIn('typed',list(_missing(row,self.store.read(row),self.scope,self.clock.wall)))
        self.assertTrue(read_typed(core,'321',self.scope)['partial'])
        for attempts in (['invalid'],{'typed':True},{'summary':True,'typed':{'state':'partial'}}):
            malformed=deepcopy(saved)
            malformed['mcpActivity']['attempts']=attempts
            self.assertNotEqual(activity_completeness(row,malformed,self.scope)['stages']['typed'],'verified')

    def test_single_unmatched_or_incomplete_typed_rows_remain_partial(self):
        for _ in range(3):self.run_slot()
        row=self.row()
        for edit in ({'type':'INTERVAL_WARMUP'},{'type':'INTERVAL_UNKNOWN'},{'duration':600},
                     {'distance':2000},{'startTimeGMT':None},{'endTimeGMT':'2026-12-24T11:15:00Z'},
                     {'startTimeGMT':'2026-12-24T09:05:00Z'},{'duration':None}):
            raw=self.continuous();raw['splits'][0].update(edit)
            with self.subTest(edit=edit):
                self.clock.advance(1)
                self.assertFalse(_apply(core,self.store,row,'typed',raw,self.mcp,self.mcp.marker(),self.scope,self.clock.stamps()[1],lambda:self.clock.wall))
                self.assertTrue(read_typed(core,'321',self.scope)['partial'])

    def test_unknown_typed_taxonomy_partial_no_invented_blocks(self):
        self.run_slot();row=self.row();raw=deepcopy(self.mcp.raw['get_activity_typed_splits']);raw['splits'][1]['type']='INTERVAL_UNKNOWN'
        projections,dto,blocks=typed_for(row,raw)
        self.assertEqual(projections[1]['kind'],'INTERVAL_UNKNOWN');self.assertEqual(blocks,[])
        self.assertFalse(_apply(core,self.store,row,'typed',raw,self.mcp,self.mcp.marker(),self.scope,self.clock.stamps()[1],lambda:self.clock.wall))
        self.assertEqual(read_record(core,'321',self.scope)['attempts']['typed']['state'],'partial');self.assertTrue(read_typed(core,'321',self.scope)['partial'])
    def test_exact_empty_details_preserve_previous_and_do_not_create_values(self):
        self.run_slot();self.run_slot();self.mcp.raw['get_activity_splits']={'_studioConfirmedEmpty':True,'emptyTool':'get_activity_splits','requestedActivityId':'321'}
        self.assertEqual(self.run_slot().state,'empty');entry=read_record(core,'321',self.scope)
        self.assertEqual(entry['attempts']['splits']['state'],'confirmed-absent');self.assertNotIn('splits',entry)
        self.assertEqual(entry['summary']['watchRpe'],8)
    def test_new_running_summary_without_metadata_still_gets_exact_laps_and_typed(self):
        # Installed MCP drops None metadata and its curated ordinary lap hint
        # fields may be absent. Exact successful empty transport replies are
        # now distinguished from error strings, so no need to skip this run.
        fixture=self.mcp.raw['get_activity']
        fixture.pop('has_splits',None);fixture.pop('lap_count',None)
        for lap in self.mcp.raw['get_activity_splits']['laps']:
            lap.pop('workout_step_index',None);lap.pop('intensity_type',None)
        for _ in range(6):self.run_slot()
        self.assertEqual(self.mcp.calls,['get_activities','get_activity','get_activity_splits','get_activities','get_activity_typed_splits','get_activity_gear'])
        self.assertEqual(read_record(core,'321',self.scope)['actualBlocks'][1]['kind'],'active')

    def test_exact_empty_laps_do_not_trigger_typed_or_immediate_retry(self):
        self.run_slot();self.run_slot()
        self.mcp.raw['get_activity_splits']={'_studioConfirmedEmpty':True,'emptyTool':'get_activity_splits','requestedActivityId':'321'}
        self.assertEqual(self.run_slot().state,'empty')
        for _ in range(3):self.run_slot()
        self.assertNotIn('get_activity_typed_splits',self.mcp.calls)
        self.assertEqual(self.mcp.calls.count('get_activity_splits'),1)
        self.assertEqual(read_record(core,'321',self.scope)['attempts']['splits']['state'],'confirmed-absent')
    def test_retired_budget_255_min_spacing_restart_and_utc_rollover(self):
        retired=self.store.folder/'activity-sync-v2.json';_save(retired,{'day':str(DAY),'used':255,'requestPending':False,
            'nextActivity':self.clock.wall+SPACING,'until':0})
        before=retired.read_bytes();c=ActivityCadence(self.store,lambda:self.clock.wall,lambda:self.clock.elapsed)
        self.assertFalse(c.reserve()[0]);self.clock.advance(SPACING);self.assertTrue(c.reserve()[0]);self.assertFalse(c.reserve()[0])
        # New instance and manual-like rapid admission cannot erase same-day budget.
        self.clock.advance(600);fresh=ActivityCadence(self.store,lambda:self.clock.wall,lambda:self.clock.elapsed)
        self.assertFalse(fresh.reserve()[0]);self.assertEqual(retired.read_bytes(),before)
        self.clock.advance(86400);self.assertTrue(fresh.reserve()[0])
        self.assertEqual(read_state(self.store.folder,NAME)['used'],1)
    def test_retired_unknown_or_corrupt_budget_never_calls(self):
        retired=self.store.folder/'activity-sync-v2.json';_save(retired,{'day':str(DAY),'used':0,'requestPending':True})
        self.assertEqual(self.job().run().state,'deferred');self.assertEqual(self.mcp.calls,[])
        retired.write_text('{')
        with self.assertRaises(ValueError):self.job().run()
        self.assertEqual(self.mcp.calls,[])
    def test_existing_history_busy_prevents_parallel_source_call(self):
        self.history.busy.acquire()
        try:self.assertEqual(self.job().run().state,'deferred');self.assertEqual(self.mcp.calls,[])
        finally:self.history.busy.release()

    def test_passive_archive_and_interval_use_retained_exact_activity(self):
        import app
        from fastapi.testclient import TestClient
        for _ in range(6):self.run_slot()
        original=self.store.path(self.row(),'metrics').read_bytes();self.mcp.calls.clear()
        with patch.object(core,'safe_call',side_effect=AssertionError('Provider not allowed')), patch.object(core,'garmin_get',side_effect=AssertionError('Provider not allowed')),patch.object(core,'_get_garmin_connect_client',side_effect=AssertionError('Native not allowed')):
            client=TestClient(app.app)
            result=client.get('/api/activities/321/archive')
            self.assertEqual(result.status_code,200);self.assertEqual(result.headers['cache-control'],'private, no-store');raw=result.json()
            self.assertEqual(raw['date'],str(DAY));self.assertEqual(raw['summary']['watchRpe'],8);self.assertEqual(raw['summary']['watchFeel'],100)
            self.assertEqual(raw['split'+'s'][1]['workoutStep'],1);self.assertEqual(raw['typedSplits'][1]['power'],250)
            self.assertEqual(raw['gear'],['Synthetic shoe']);self.assertEqual(raw['intervals'][1]['kind'],'active')
            self.assertNotIn('scope',str(raw));self.assertTrue(core.run_intervals('321',True)['_noSourceRead'])
            self.assertEqual(client.get('/api/activities/999/archive').status_code,404)
            self.mcp.scope=(self.scope[0],'a'*64)
            raw=client.get('/api/activities/321/archive').json()
            self.assertIsNone(raw['typedSplits']);self.assertIsNone(raw['intervals']);self.assertIsNone(raw['gear'])
            self.assertNotIn('watchRpe',raw['summary']);self.assertNotIn('watchFeel',raw['summary'])
            self.mcp.scope=None
            missing=client.get('/api/activities/321/archive').json()
            self.assertNotIn('watchRpe',missing['summary']);self.assertNotIn('watchFeel',missing['summary'])
            self.assertTrue(core.run_intervals('321',True)['partial']);self.assertEqual(self.mcp.calls,[])
        self.assertEqual(self.store.path(self.row(),'metrics').read_bytes(),original)

    def test_legacy_and_manual_rating_remain_when_new_bound_watch_owner_is_missing(self):
        import app
        from fastapi.testclient import TestClient
        self.run_slot()
        with core.archive_connection() as db:
            db.execute('INSERT INTO activity_reviews(activity_id,watch_rpe,checked_at) VALUES(?,?,?)',
                       ('321',7,int(self.clock.wall)))
        core.save_activity_rpe('321',{'rpe':4,'note':'synthetic old rating'})
        with core.archive_connection() as db:
            before=db.execute('SELECT manual_rpe,watch_rpe,watch_feel FROM activity_reviews WHERE activity_id=?',('321',)).fetchone()
        self.run_slot()
        self.assertEqual(read_record(core,'321',self.scope)['summary']['watchFeel'],100)
        client=TestClient(app.app)
        matched=client.get('/api/activities/321/archive').json()['summary']
        self.assertEqual(matched['watchRpe'],7)  # pre-existing legacy choice wins
        self.assertEqual(matched['watchFeel'],100)  # new bound field only
        for scope in (None,(self.scope[0],'a'*64)):
            self.mcp.scope=scope
            legacy=client.get('/api/activities/321/archive').json()['summary']
            self.assertEqual(legacy['watchRpe'],7)
            self.assertNotIn('watchFeel',legacy)
            self.assertEqual(client.get('/api/activities/321/rpe').json()['entry']['rpe'],4)
        with core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT manual_rpe,watch_rpe,watch_feel FROM activity_reviews WHERE activity_id=?',('321',)).fetchone(),before)

    def test_normal_detail_and_review_project_bound_watch_without_unbound_write_or_passive_fetch(self):
        import app
        from fastapi.testclient import TestClient
        from studio_analytics.activity_review import existing_detail_rating
        self.run_slot();self.run_slot()
        self.mcp.calls.clear()
        url='/api/analytics/activity-review/321?day='+str(DAY)
        client=TestClient(app.app)
        stale={'ok':True,'partial':True,'freshness':'stale'}
        with patch.object(core,'safe_call',side_effect=AssertionError('Provider not allowed')):
            self.assertEqual(existing_detail_rating(core,'321',DAY,stale),{'watchRpe':8,'watchFeel':100})
            view=client.get(url).json()
            self.assertEqual((view['watchRpe'],view['watchFeel'],view['manualRpe']),(8,100,None))
            saved=client.post(url,json={'rpe':4,'feel':75}).json()
            self.assertEqual((saved['watchRpe'],saved['watchFeel'],saved['manualRpe'],saved['manualFeel']),(8,100,4,75))
            self.assertEqual(client.get('/api/activities/321/rpe').json()['entry']['rpe'],4)
            foreign=(self.scope[0],'a'*64)
            for owner in (None,foreign):
                self.mcp.scope=owner
                self.assertEqual(existing_detail_rating(core,'321',DAY,stale),{'watchRpe':None,'watchFeel':None})
                view=client.get(url).json()
                self.assertEqual((view['watchRpe'],view['watchFeel'],view['manualRpe']),(None,None,4))
            self.mcp.scope=self.scope
            with patch.object(self.mcp,'current_scope',side_effect=(self.scope,foreign)):
                view=client.get(url).json()
            self.assertIsNone(view['watchRpe']);self.assertIsNone(view['watchFeel'])
            self.assertEqual(self.mcp.calls,[])
        with core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT manual_rpe,watch_rpe,watch_feel FROM activity_reviews WHERE activity_id=?',('321',)).fetchone(),(4,None,None))
        self.assertEqual(client.get(url).json()['watchFeel'],100)

    def test_passive_scope_flip_discards_new_bound_fields_and_never_uses_provider(self):
        import app
        from fastapi.testclient import TestClient
        for _ in range(6):self.run_slot()
        original=self.store.path(self.row(),'metrics').read_bytes()
        foreign=(self.scope[0],'a'*64);self.mcp.calls.clear()
        with patch.object(core,'safe_call',side_effect=AssertionError('Provider not allowed')), \
             patch.object(core,'garmin_get',side_effect=AssertionError('Provider not allowed')), \
             patch.object(core,'_get_garmin_connect_client',side_effect=AssertionError('Native not allowed')):
            with patch.object(self.mcp,'current_scope',side_effect=(self.scope,foreign)):
                raw=TestClient(app.app).get('/api/activities/321/archive').json()
            self.assertIsNone(raw['typedSplits']);self.assertIsNone(raw['gear']);self.assertIsNone(raw['intervals'])
            self.assertNotIn('watchRpe',raw['summary']);self.assertNotIn('watchFeel',raw['summary'])
            with patch.object(self.mcp,'current_scope',side_effect=(self.scope,foreign)):
                typed=core.run_intervals('321',True)
            self.assertEqual(typed,{'ok':False,'partial':True,'_noSourceRead':True})
            self.assertEqual(self.mcp.calls,[])
        self.assertEqual(self.store.path(self.row(),'metrics').read_bytes(),original)

    def test_cadence_backup_keeps_bytes(self):
        from studio_analytics.run_queue import backup_runs
        from zipfile import ZipFile
        self.run_slot(); expected=(self.store.folder/NAME).read_bytes()
        destination=self.folder/'isolated-backup.zip';backup_runs(self.db,destination)
        with ZipFile(destination.with_suffix('.run-data.zip')) as archive:
            self.assertIsNone(archive.testzip());self.assertEqual(archive.read(NAME),expected)

    def test_existing_legacy_geometry_and_cadence_remain_rollback_compatible(self):
        self.run_slot();row=self.row()
        original=[{'kind':'active','startMeters':0,'endMeters':3000,'seconds':900}]
        self.store.update(row,actualBlocks=original,multisport={'gear':['Legacy shoe']})
        self.run_slot();saved=LocalRuns(self.db).read(row)
        self.assertEqual(saved['actualBlocks'],original);self.assertEqual(saved['multisport']['gear'],['Legacy shoe'])
        # Same version1 archive reader used by the prior release returns all old
        # values unchanged; the new nested payload is an independent addition.
        self.assertEqual(saved['mcpActivity']['summary']['watchRpe'],8)
        self.assertIsNone(read_typed(core,'321',self.scope)) # legacy explicit review preserved, no synthetic timestamps
        self.assertTrue(read_typed(core,'321',(self.scope[0],'a'*64))['partial'])
        cadence=(self.store.folder/NAME).read_bytes()
        self.assertFalse(ActivityCadence(self.store,lambda:self.clock.wall-500,lambda:self.clock.elapsed-500).reserve()[0])
        self.assertEqual((self.store.folder/NAME).read_bytes(),cadence)
