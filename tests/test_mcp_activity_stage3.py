import json
from pathlib import Path
from copy import deepcopy
from unittest import TestCase, IsolatedAsyncioTestCase
from unittest.mock import patch
from types import SimpleNamespace
import test_mcp_activity_refresh as baseline
import test_mcp_confirmed_empty as empty
import server as core
from garmin_mcp_source import GarminMcp, SourceBlocked
from studio_analytics.mcp_activity_details import fit_args, fit_trace, fit_chart, sets_for, FIT_CHART_PARAMS
from studio_analytics.mcp_activity_refresh import read_record, read_exact, covered_exact, _apply, _missing

FIXTURE=Path(__file__).parent/'fixtures'
FIT=json.loads((FIXTURE/'mcp-fit-installed.synthetic.json').read_text(encoding='utf-8'))
SETS=json.loads((FIXTURE/'mcp-sets-installed.synthetic.json').read_text(encoding='utf-8'))

class Stage3(TestCase):
    setUp=baseline.Activity.setUp
    job=baseline.Activity.job
    run_slot=baseline.Activity.run_slot
    row=baseline.Activity.row
    def enable_fit(self,raw=None):
        self.mcp.tools.add('get_activity_fit_messages');self.mcp.raw['get_activity_fit_messages']=deepcopy(FIT if raw is None else raw)
        old=self.mcp.read_bound
        def read(tool,args,scope):
            if tool!='get_activity_fit_messages':return old(tool,args,scope)
            self.assertTrue(self.mcp.permitted);self.assertEqual(scope,self.scope);self.assertEqual(args,fit_args('321'))
            self.mcp.calls.append(tool)
            if self.mcp.onread:self.mcp.onread(tool)
            return deepcopy(self.mcp.raw[tool])
        self.mcp.read_bound=read
    def run_fit(self,raw=None):
        self.enable_fit(raw)
        for _ in range(6):self.run_slot()
    def test_exact_installed_fit_persist_and_actual_passive_normal_detail(self):
        from fastapi.testclient import TestClient
        import app
        raw=deepcopy(FIT);raw['columns']['record']['power'][0]=0
        # Any extra unasked location keys are not written or exposed.
        raw['columns']['record']['position_lat']=[123]*901
        self.run_fit(raw)
        self.assertEqual(self.mcp.calls,['get_activities','get_activity','get_activity_splits','get_activities','get_activity_typed_splits','get_activity_fit_messages'])
        entry=read_record(core,'321',self.scope);trace=entry['fitTrace'];self.assertEqual(len(trace['samples']),901)
        self.assertEqual(trace['fields'],['distance','heartRate','speed','altitude','power']);self.assertEqual(trace['samples'][0][-1],0)
        self.assertNotIn('position_lat',self.store.path(self.row(),'metrics').read_text());self.assertNotIn('cadence',trace['fields'])
        path='activity-service/activity/321/details';self.assertTrue(covered_exact(core,path,FIT_CHART_PARAMS))
        self.assertIsNone(read_exact(core,path,{**FIT_CHART_PARAMS,'maxPolylineSize':500},self.scope))
        self.assertFalse(covered_exact(core,path,{**FIT_CHART_PARAMS,'maxPolylineSize':500}))
        actual=GarminMcp();owner=[self.scope]
        actual.configure(self.folder/'guard.json',lambda:owner[0],local_loader=lambda p,a,s:read_exact(core,p,a,s),
                         local_covered=lambda p,a:covered_exact(core,p,a))
        calls=len(self.mcp.calls);prior=core.safe_call
        def passive(p,args=None,force=False):
            if p.endswith('/workouts'):return {'ok':False,'status':503}  # intentionally uncovered fixture
            return prior(p,args,force)
        with patch.object(core.garmin_mcp_source,'client',actual),patch.object(core,'_cached_snapshot',return_value=None), \
                patch.object(core,'_get_garmin_connect_client',side_effect=AssertionError('Native not allowed')):
            dto=prior(path,FIT_CHART_PARAMS,True);self.assertTrue(dto['_noSourceRead']);self.assertTrue(dto['partial']);self.assertEqual(len(dto['data']['activityDetailMetrics']),901)
            self.assertEqual(dto['data']['source'],'garmin_original_fit')
            with patch.object(core,'safe_call',side_effect=passive),patch.object(core,'safe_garmin_activity_gear_call',return_value={'ok':False}):
                response=TestClient(app.app).get('/api/activities/321');self.assertEqual(response.status_code,200)
                detail=response.json()['detail'];self.assertEqual(len(detail['trace']),901)
                self.assertEqual(detail['trace'][0]['heartRate'],130);self.assertEqual(detail['trace'][0]['powerWatts'],0)
                self.assertEqual(detail['trace'][-1]['elapsedSeconds'],900);self.assertTrue(detail['traceAvailable'])
            owner[0]=(self.scope[0],'a'*64)
            missing=prior(path,FIT_CHART_PARAMS,True);self.assertFalse(missing['ok']);self.assertTrue(missing['_noSourceRead'])
        self.assertEqual(len(self.mcp.calls),calls)
        for _ in range(5):self.run_slot()
        self.assertEqual(self.mcp.calls.count('get_activity_fit_messages'),1)
    def test_truncated_fit_bounded_no_hidden_retry_or_fabricated_trace(self):
        raw=deepcopy(FIT);raw['pagination']['next_offset']=100
        self.run_fit(raw);entry=read_record(core,'321',self.scope)
        self.assertEqual(entry['attempts']['fit']['state'],'bounded');self.assertNotIn('fitTrace',entry)
        for _ in range(5):self.run_slot()
        self.assertEqual(self.mcp.calls.count('get_activity_fit_messages'),1)
        self.assertTrue(covered_exact(core,'activity-service/activity/321/details',FIT_CHART_PARAMS));self.assertIsNone(read_exact(core,'activity-service/activity/321/details',FIT_CHART_PARAMS,self.scope))
    def test_wrong_identity_scope_units_multisession_times_or_totals_no_trace(self):
        for _ in range(2):self.run_slot()
        row=self.row();summary=read_record(core,'321',self.scope)['summaryDTO']
        cases=[('resource',lambda r:r.update(fit_size_bytes=1000000000)),('identity',lambda r:r.update(activity_id=999)),('unit',lambda r:r['units']['record'].update(power='kW')),
            ('session',lambda r:r['message_counts'].update(session=2)),('clock',lambda r:r['columns']['record']['timestamp'].__setitem__(10,'2026-12-23T09:00:10')),
            ('totals',lambda r:r['columns']['session']['total_distance'].__setitem__(0,4000)),
            ('start',lambda r:r['columns']['session']['start_time'].__setitem__(0,'2026-12-24T08:00:00')),
            ('timezone',lambda r:r['columns']['record']['timestamp'].__setitem__(0,'2026-12-24T09:00:00+02:00')),
            ('distance-reset',lambda r:r['columns']['record']['distance'].__setitem__(100,0)),
            ('duplicate',lambda r:r['columns']['record']['timestamp'].__setitem__(100,r['columns']['record']['timestamp'][99]))]
        for name,edit in cases:
            with self.subTest(case=name):
                raw=deepcopy(FIT);edit(raw)
                with self.assertRaises(ValueError):fit_trace(row,summary,raw)
        missing=deepcopy(FIT)
        for k in ('heart_rate','speed','enhanced_speed','power'):
            missing['columns']['record'][k]=[None]*901
        with self.assertRaises(ValueError):fit_trace(row,summary,missing)
        self.assertNotIn('fitTrace',read_record(core,'321',self.scope))
        self.mcp.generation=2
        with self.assertRaises(ValueError):_apply(core,self.store,row,'fit',FIT,self.mcp,self.mcp.marker(),self.scope,self.clock.stamps()[1],lambda:self.clock.wall)
        self.assertNotIn('fitTrace',read_record(core,'321',self.scope))
    def test_legacy_trace_and_long_activity_skip_original_fit(self):
        for _ in range(2):self.run_slot()
        row=self.row();record=self.store.read(row)
        self.assertIn('fit',list(_missing(row,record,self.scope,self.clock.wall)))
        self.assertNotIn('fit',list(_missing({**row,'durationSeconds':6000},record,self.scope,self.clock.wall)))
        self.store.update(row,multisport={'track':{'bins':[{'fromSeconds':0,'metrics':{}}]}})
        self.assertNotIn('fit',list(_missing(row,self.store.read(row),self.scope,self.clock.wall)))
        self.enable_fit()
        for _ in range(5):self.run_slot()
        self.assertNotIn('get_activity_fit_messages',self.mcp.calls)
    def test_strength_sets_exact_scope_units_zero_unknown_and_actual_archive(self):
        import app
        from fastapi.testclient import TestClient
        self.mcp.raw['get_activities']['activities'][0].update(type='strength_training',distance_meters=0)
        self.mcp.raw['get_activity'].update(type='strength_training',distance_meters=0,has_splits=False,lap_count=0)
        self.mcp.tools.add('get_activity_exercise_sets');self.mcp.raw['get_activity_exercise_sets']=deepcopy(SETS)
        for _ in range(3):self.run_slot()
        self.assertEqual(self.mcp.calls,['get_activities','get_activity','get_activity_exercise_sets'])
        body=TestClient(app.app).get('/api/activities/321/archive').json();sets=body['sets']['recordedSets']
        self.assertEqual([x['type'] for x in sets],['ACTIVE','REST','ACTIVE']);self.assertEqual(sets[0]['weightKg'],45)
        self.assertNotIn('weightKg',sets[1]);self.assertEqual(sets[2]['weightKg'],0);self.assertEqual(sets[2]['repetitions'],0)
        self.assertEqual(sets[2]['exercises'],[{'category':'PULL_UP'}]);self.assertEqual(body['sets']['unparsedSets'],0)
        self.mcp.scope=(self.scope[0],'a'*64);self.assertIsNone(TestClient(app.app).get('/api/activities/321/archive').json()['sets'])
        self.mcp.scope=self.scope;row=self.row();entry=read_record(core,'321',self.scope);entry['sets']={'recordedSets':'corrupt','unparsedSets':0};self.store.update(row,mcpActivity=entry)
        self.assertIsNone(TestClient(app.app).get('/api/activities/321/archive').json()['sets'])
        self.assertEqual(len(self.mcp.calls),3)
    def test_sets_exact_empty_inapplicable_wrong_id_and_invalid_not_zero(self):
        row={'id':'321','type':'strength_training'}
        bad=deepcopy(SETS);bad['exerciseSets'][0].update(weight='45000',repetitionCount=False)
        result,verified=sets_for(row,bad);self.assertFalse(verified);self.assertNotIn('weightKg',result['recordedSets'][0]);self.assertNotIn('repetitions',result['recordedSets'][0])
        with self.assertRaises(ValueError):sets_for(row,{**SETS,'activityId':999})
        with self.assertRaises(ValueError):sets_for({**row,'type':'running'},SETS)
        self.mcp.raw['get_activities']['activities'][0].update(type='strength_training',distance_meters=0)
        self.mcp.raw['get_activity'].update(type='strength_training',distance_meters=0,has_splits=False,lap_count=0)
        self.mcp.tools.add('get_activity_exercise_sets');self.mcp.raw['get_activity_exercise_sets']={'_studioConfirmedEmpty':True,'emptyTool':'get_activity_exercise_sets','requestedActivityId':'321'}
        self.run_slot();self.run_slot();self.assertEqual(self.run_slot().state,'empty')
        self.assertNotIn('sets',read_record(core,'321',self.scope));self.assertEqual(read_record(core,'321',self.scope)['attempts']['sets']['state'],'confirmed-absent')

    def test_exact_local_trace_backup_and_preceding_reader_preserve_old_bytes(self):
        from studio_analytics.run_queue import backup_runs
        from studio_analytics.run_archive import LocalRuns
        from zipfile import ZipFile
        self.run_fit();row=self.row();path=self.store.path(row,'metrics');raw=path.read_bytes()
        original=self.store.read(row);destination=self.folder/'isolated.sqlite';backup_runs(self.db,destination,verify_snapshot=True)
        with ZipFile(destination.with_suffix('.run-data.zip')) as archive:
            self.assertIsNone(archive.testzip());self.assertEqual(archive.read(path.name),raw)
        # Stage2 uses this exact unchanged LocalRuns schema/version; new nested
        # fitTrace is optional and old summary/splits remain byte-compatible.
        reopened=LocalRuns(self.db).read(row)
        self.assertEqual(reopened['mcpActivity']['summaryDTO'],original['mcpActivity']['summaryDTO'])
        self.assertEqual(reopened['mcpActivity']['splitDTOs'],original['mcpActivity']['splitDTOs']);self.assertEqual(path.read_bytes(),raw)


class Stage3Empty(IsolatedAsyncioTestCase):
    invoke=empty.ConfirmedEmpty.invoke
    async def test_exact_fit_only_narrow_actual_request_and_sets(self):
        for tool,args,raw in [('get_activity_fit_messages',fit_args('321'),'No FIT data returned for activity 321'),
                ('get_activity_exercise_sets',{'activity_id':'321'},'No exercise sets found for activity with ID 321')]:
            value=await self.invoke(tool,args,raw,structured={'result':raw})
            self.assertEqual(value,{'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedActivityId':'321'});self.assertEqual(self.client.guard.phase,'clear')
        for args,raw in [(fit_args('321'),'No FIT data returned for activity 322'),({**fit_args('321'),'every_n':2},'No FIT data returned for activity 321'),
                  ({**fit_args('321'),'fields':['position_lat']},'No FIT data returned for activity 321'),(fit_args('321'),'Error downloading FIT data for activity 321: No FIT data returned for activity 321')]:
            with self.assertRaises(SourceBlocked):await self.invoke('get_activity_fit_messages',args,raw)
            self.assertNotEqual(self.client.guard.phase,'clear')
        for status in (401,403,429):
            with self.assertRaises(SourceBlocked) as exc:await self.invoke('get_activity_fit_messages',fit_args('321'),f'Error downloading FIT data for activity 321: HTTP {status}')
            self.assertEqual(exc.exception.status,status);self.assertNotEqual(self.client.guard.phase,'clear')
