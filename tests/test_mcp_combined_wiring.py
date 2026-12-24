"""Integrated app lifespan -> explicit scheduler -> real guarded MCP client
(fake transport only) -> private archive -> passive actual chart/dashboard routes.
"""
import asyncio
import json
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Lock
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import AsyncMock, Mock, patch
from contextlib import ExitStack

from fastapi.testclient import TestClient
import app as application
import server as core
import garmin_mcp_source as transport
from studio_analytics import period_archive_retention as retention, vo2_dated_archive as vo2
from studio_analytics import daily_source_archive as archive, daily_source_api as adapter, mcp_passive_daily

DAY='2026-03-19'
PRIOR='2026-03-18'
START='2026-03-17'
HEART='wellness-service/wellness/dailyHeartRate'
SUMMARY='usersummary-service/v2/dailysummaries'
STEPS='usersummary-service/stats/steps/daily/'


def reply(value):
    return SimpleNamespace(isError=False,content=[SimpleNamespace(text=json.dumps(value))])


class CombinedWiring(TestCase):
    def setUp(self):
        self.folder=Path(self.enterContext(TemporaryDirectory()))
        self.db=self.folder/'local.sqlite3'
        self.owner=sha256(b'301').hexdigest()
        self.scope=(retention._ref(self.db),self.owner)
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.pack=self.folder/'vo2-fixture.json'
        vo2.store(self.pack,[vo2._row(START,51.2,51,vo2.NATIVE)])
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.enterContext(patch.object(vo2,'private_destination',return_value=self.pack))
        self.enterContext(patch.multiple(core,ARCHIVE_PATH=self.db,_archive_schema_ready=False,
                                        BACKUP_DIR=self.folder/'backup',iso_today=lambda:date.fromisoformat(DAY),
                                        API_KEY='synthetic-key',_data_cache={},_source_limits={},_source_requests={},
                                        _quota_probes=set()))
        self.client=transport.GarminMcp()
        self.enterContext(patch.object(transport,'client',self.client))
        self.point=int(datetime(2026,3,19,10,tzinfo=timezone.utc).timestamp()*1000)

    def save(self,source,values,day=DAY):
        fetched=datetime.now(timezone.utc)-timedelta(seconds=1)
        return archive.save_day(self.folder,self.db,self.scope,day=day,source_date=day,source=source,
            producer='mcp',values=values,requested_at=(fetched-timedelta(seconds=1)).isoformat(),
            fetched_at=fetched.isoformat(),zone=core.LOCAL_TZ)

    def provision_hill(self):
        from studio_analytics import hill_dated_archive as hill
        end=date.fromisoformat(DAY);start=end-timedelta(days=89)
        snapshot=dict(account=self.owner,start=str(start),end=DAY,version=2,issues=[],days=[
            dict(date=str(start+timedelta(days=i)),score=40,strength=22,endurance=11,vo2=51.2) for i in range(90)])
        hill.store(self.folder/hill.private_destination().name,hill.from_cached_hill(snapshot))
        return snapshot

    def test_actual_backup_keeps_daily_manifest_and_explicit_same_owner_restore(self):
        from zipfile import ZipFile
        snapshot=self.provision_hill();core.initialize_archive()
        self.save('steps',{'steps':0,'stepGoal':10000})
        destination=core.backup_archive();bundle=destination.with_suffix('.run-data.zip')
        with ZipFile(bundle) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.namelist()[-1],archive.PREFIX+'manifest.json')
            self.assertIn(archive.PREFIX+DAY+'.json',z.namelist())
            self.assertIn(retention.PREFIX+retention.BIND,z.namelist())
        fresh=self.folder/'restored';newdb=self.folder/'different.sqlite3'
        self.assertEqual(retention.restore_entries(bundle,fresh,newdb,snapshot),3)
        scope=(retention._ref(newdb),self.owner)
        self.assertEqual(archive.restore_entries(bundle,fresh,newdb,scope,zone=core.LOCAL_TZ),1)
        self.assertEqual(archive.read_day(fresh,newdb,scope,day=DAY,source='steps',zone=core.LOCAL_TZ)['mcp']['steps']['value'],0)
        with self.assertRaises(ValueError):
            archive.restore_entries(bundle,fresh,newdb,scope,zone=core.LOCAL_TZ)

    def test_corrupt_daily_source_never_marks_partial_backup_complete(self):
        from zipfile import ZipFile
        self.provision_hill();core.initialize_archive()
        self.save('steps',{'steps':2,'stepGoal':10000},day=PRIOR)
        self.save('steps',{'steps':0,'stepGoal':10000})
        broken=archive._scope(self.folder,self.db,self.scope)/(DAY+'.json')
        broken.write_text('broken',encoding='utf8')
        with self.assertLogs('studio_analytics.run_queue',level='WARNING') as logs:
            destination=core.backup_archive()
        self.assertTrue(any('daily source history incomplete' in line for line in logs.output))
        bundle=destination.with_suffix('.run-data.zip')
        with ZipFile(bundle) as z:
            self.assertIsNone(z.testzip())
            self.assertIn(retention.PREFIX+retention.BIND,z.namelist())
            self.assertNotIn(archive.PREFIX+'manifest.json',z.namelist())
        self.assertEqual(broken.read_text(encoding='utf8'),'broken')

    def test_selective_complete_contract_not_partial_range_or_other_owner(self):
        self.save('dailySummaries',{'activeCalories':0,'restingCalories':80,'totalCalories':80})
        summary=adapter.read_local_api(core,SUMMARY,{'startDate':DAY,'endDate':DAY},self.scope)
        self.assertEqual(summary['data'][0]['calories']['burnedActive'],0)
        self.assertIsNone(mcp_passive_daily.read_exact(core,SUMMARY,{'startDate':DAY,'endDate':DAY},self.scope))
        self.assertTrue(mcp_passive_daily.registered(SUMMARY,{'startDate':DAY,'endDate':DAY}))
        self.save('steps',{'steps':0})
        self.assertIsNone(mcp_passive_daily.read_exact(core,STEPS+DAY+'/'+DAY,None,self.scope))
        self.save('steps',{'stepGoal':10000})
        self.assertEqual(mcp_passive_daily.read_exact(core,STEPS+DAY+'/'+DAY,None,self.scope)['data'][0]['totalSteps'],0)
        self.assertIsNone(mcp_passive_daily.read_exact(core,STEPS+PRIOR+'/'+DAY,None,self.scope))
        self.save('heartRate',{'restingHeartRate':42,'points':[{'timestamp':self.point,'value':58}]})
        self.assertIsNone(mcp_passive_daily.read_exact(core,HEART,{'date':DAY},self.scope))
        self.save('heartRate',{'restingHeartRate7d':43})
        dto=mcp_passive_daily.read_exact(core,HEART,{'date':DAY},self.scope)
        self.assertTrue(dto['_noSourceRead']);self.assertEqual(dto['data']['lastSevenDaysAvgRestingHeartRate'],43)
        self.assertEqual(dto['data']['heartRateValuesArray'],[[self.point,58]])
        with self.assertRaises(ValueError):
            mcp_passive_daily.read_exact(core,HEART,{'date':DAY},(self.scope[0],'a'*64))
        shard=archive._scope(self.folder,self.db,self.scope)/(DAY+'.json')
        shard.write_text('broken',encoding='utf8')
        self.assertTrue(mcp_passive_daily.corrupt_exact(core,HEART,{'date':DAY},self.scope))
        self.assertFalse(mcp_passive_daily.corrupt_exact(core,SUMMARY,{'startDate':DAY,'endDate':DAY},self.scope))

    def test_actual_lifespan_manual_cycle_persists_and_dashboard_vo2_passive(self):
        self._extended_cycle(False)

    def test_extended_companion_single_cycle_and_local_ecg(self):
        self._extended_cycle(True)

    def _extended_cycle(self,extended):
        from studio_analytics import hill_dated_archive as hill_archive
        from studio_analytics import mcp_health_metrics as special, mcp_running_tolerance as tolerance
        from nutrition import local_garmin as nutrition_local
        # Provide an existing same-owner Hill archive, not blank provision.
        hill_archive.store(self.folder/hill_archive.private_destination().name,[hill_archive._make('2026-03-16',dict(score=47,strength=39,endurance=35),hill_archive.CACHED)])
        activity=json.loads((Path(__file__).parent/'fixtures'/'mcp-activity-installed.synthetic.json').read_text(encoding='utf-8').replace('2026-12-24',DAY))['get_activities']
        mock_values={
            'get_activities':activity,
            'get_weigh_ins':{'date_range':{'start':'2026-03-06','end':DAY},'measurement_count':1,'days_with_data':1,'measurements':[{'date':PRIOR,'weight_grams':71333,'timestamp_gmt':int(datetime(2026,3,18,8,tzinfo=timezone.utc).timestamp()*1000)}]},
            'get_hill_score':{'start_date':START,'end_date':DAY,'daily_scores':[{'date':PRIOR,'overall':52,'strength':0,'endurance':None}]},
            'get_spo2_data':{'date':DAY,'avg_spo2_percent':96,'lowest_spo2_percent':90,'avg_sleep_spo2_percent':94},
            'get_training_readiness':[{'date':DAY,'timestamp':DAY+'T06:31:00','context':'AFTER_WAKEUP_RESET','score':59}],
            'get_endurance_score':{'start_date':START,'end_date':DAY,'current_date':DAY,'current_score':7123,'weekly_breakdown':[{'week_start':START,'avg_score':6999}]},
            'get_running_tolerance_trend':{'start_date':START,'end_date':DAY,'aggregation':'daily','data_points':1,'trend':[{'date':PRIOR,'tolerance_km':12.35,'acute_load_km':11.11,'distance_km':9.0}]},
            'get_user_profile':{'profileId':301},
            'get_user_summary':{'calendarDate':DAY,'userProfileId':301,'activeKilocalories':0,
                                'bmrKilocalories':1800,'totalKilocalories':1800},
            'get_sleep_data':{'dailySleepDTO':{'calendarDate':DAY,'sleepTimeSeconds':23000,
                                              'sleepScores':{'overall':{'value':90}}},'avgOvernightHrv':73.2},
            'get_heart_rates':{'calendarDate':DAY,'restingHeartRate':42,'lastSevenDaysAvgRestingHeartRate':43,
                               'heartRateValuesArray':[[self.point,58]]},
            'get_daily_steps':[{'calendarDate':DAY,'totalSteps':0,'stepGoal':10000}],
            'get_stress_data':{'calendarDate':DAY,'avgStressLevel':0,'stressValuesArray':[[self.point,0]],
                               'bodyBatteryValuesArray':[[self.point,0,'MEASURED']],
                               'bodyBatteryValueDescriptorsDTOList':[{'bodyBatteryValueDescriptorKey':k,
                                'bodyBatteryValueDescriptorIndex':i} for i,k in enumerate(('timestamp','bodyBatteryLevel','bodyBatteryStatus'))]},
            'get_vo2max_trend':{'start_date':START,'end_date':DAY,'sport':'running','request_errors':[],
                'trend':[{'date':PRIOR,'vo2_max':55.4,'source':'get_max_metrics','carried_forward':True,'source_date':START}]},
        }
        from studio_analytics import mcp_overview_settings as zone_settings
        config={'sport':'RUNNING','maxHeartRateUsed':185,'trainingMethod':'HR_MAX',
                'zone1Floor':100,'zone2Floor':120,'zone3Floor':140,'zone4Floor':160,'zone5Floor':175}
        mock_values[zone_settings.TOOL]=config
        if extended:
            from studio_analytics import mcp_running_economy, mcp_endurance, mcp_ecg
            summary={'detailId':'synthetic-ecg','startTimeLocal':DAY+'T06:00:00','userProfilePK':301}
            mock_values.update({
                'get_studio_dated_spo2_raw':{'calendarDate':DAY,'averageSpO2':96,'lowestSpO2':90,'avgSleepSpO2':94,
                    'spO2HourlyAveragesDescriptorList':[{'spo2ValueDescKey':key,'spo2ValueDescIndex':idx} for idx,key in enumerate(('spo2Level','timestamp'))],
                    'spO2HourlyAverages':[[96,self.point]]},
                'get_studio_dated_hrv_raw':{'hrvSummary':{'calendarDate':DAY,'lastNightAvg':73.2,'weeklyAvg':75,'status':'BALANCED','baseline':{'balancedLow':68,'balancedUpper':82}}},
                'get_studio_dated_hydration_raw':{'calendarDate':DAY,'valueInML':1000,'goalInML':2500},
                mcp_running_economy.TOOL:{'contract':mcp_running_economy.CONTRACT,'start_date':START,'end_date':DAY,'aggregation':'daily','rows':[{'calendarDate':DAY,'score':201,'classification':'WELL_TRAINED'}]},
                mcp_endurance.DAILY_TOOL:{'contract':mcp_endurance.DAILY_CONTRACT,'start_date':START,'end_date':DAY,'aggregation':'daily','rows':[{'date':DAY,'score':7123}],'current':{'date':DAY,'score':7130,'classification':5}},
                mcp_ecg.LIST_TOOL:{'content':[summary]},mcp_ecg.DETAIL_TOOL:{'summary':summary,'reading':{'samples':[42,None,0,-1],'sampleRate':100}},
                'get_studio_dated_load_ratio':{'training_contract':'studio-dated-training-v1','source_account':self.owner,'load_ratio_provenance':'garmin-primary-load-ratio-v1',
                    'source_calendar_date':DAY,'source_primary_tracker_verified':True,'load_ratio':1.1,'chronic_load':500,
                    'training_status':{'date':DAY,'acuteLoad':550,'chronicLoad':500,'loadRatio':1.1,'feedback':'PRODUCTIVE'},'load_focus':None},
                'get_studio_activity_gear_rich':{},
            })
        calls=[]
        async def wire(tool,args):
            calls.append(tool)
            if tool==zone_settings.TOOL:self.assertEqual(args,zone_settings.ARGS)
            if tool=='get_vo2max_trend':self.assertEqual(args,{'start_date':START,'end_date':DAY,'sport':'running'})
            if tool=='get_user_summary' and args.get('date')==PRIOR:
                return reply({'calendarDate':PRIOR,'userProfileId':301,'activeKilocalories':200,
                              'bmrKilocalories':1900,'totalKilocalories':2100})
            if tool=='get_daily_steps':
                self.assertEqual(args,{'start_date':PRIOR,'end_date':DAY})
                return reply([{'calendarDate':PRIOR,'totalSteps':500,'stepGoal':10000},*mock_values[tool]])
            return reply(mock_values[tool])
        ready=Event()
        async def no_worker(*args,**kwargs):
            await asyncio.Event().wait()
        async def fake_serve(*args,refresh=None,**kwargs):
            self.client.loop=asyncio.get_running_loop()
            self.client.ratio_generation=1
            self.client.tools=set(mock_values)
            self.client.training_capability=extended;self.client.ratio_capability=extended
            self.client.session=SimpleNamespace(call_tool=wire)
            self.assertIs(refresh,application.app.state.mcp_refresh)
            ready.set()
            await asyncio.Event().wait()
        hill=SimpleNamespace(data={'account':self.owner},stopping=Mock(),serve=no_worker,close=AsyncMock())
        readiness=SimpleNamespace(stopping=Mock(),serve=no_worker,close=AsyncMock())
        history=SimpleNamespace(restore_retired_activity_holds=Mock(),serve=no_worker,busy=Lock())
        with ExitStack() as stack:
            stack.enter_context(patch.object(core,'GARMIN_MCP_EXECUTABLE','synthetic'))
            stack.enter_context(patch.object(core,'GARMIN_MCP_RATIO_HISTORY',extended))
            stack.enter_context(patch.object(core,'GARMIN_MCP_RATIO_COMPANION',('synthetic-python','synthetic-launcher','studio-mcp-direct-v1') if extended else None))
            stack.enter_context(patch.object(core,'backup_archive',return_value=self.folder/'fixture.zip'))
            stack.enter_context(patch.object(application,'HillSync',return_value=hill))
            stack.enter_context(patch.object(application,'ReadinessSync',return_value=readiness))
            stack.enter_context(patch.object(application._analytics_router,'run_history',history))
            stack.enter_context(patch.object(application,'_periodic_backups',no_worker))
            stack.enter_context(patch.object(application,'_report_diagnostics',no_worker))
            stack.enter_context(patch.object(core.diag.history,'flush'))
            stack.enter_context(patch.object(self.client,'serve',fake_serve))
            direct=stack.enter_context(patch.object(core,'_raw_request',side_effect=AssertionError('No live source')))
            bearer=stack.enter_context(patch.object(core,'obtain_bearer_token',side_effect=AssertionError('No live authentication')))
            with TestClient(application.app) as http:
                self.assertTrue(ready.wait(3))
                service=application.app.state.mcp_refresh
                jobs={'daily_summary','heart_rate','sleep','steps','stress_battery','prior_summary','vo2max','weight','hill_score','pulse_ox','readiness_scores','recent_activity','running_tolerance','running_hr_zones','endurance_score'}
                if extended:jobs.update({'training_status_load','running_economy','hrv_raw','hydration_raw','ecg_listing','ecg_waveform'})
                self.assertTrue(service.enabled);self.assertEqual(service.status()['registered'],len(jobs))
                self.assertEqual(set(service.jobs),jobs)
                self.assertGreater(service._next_local-service.monotonic(),590)
                self.assertEqual(http.get('/api/source-refresh').json()['registered'],len(jobs))
                self.assertEqual(http.get('/api/source-refresh').headers['cache-control'],'private, no-store')
                self.assertEqual(calls,[])
                self.assertEqual(http.post('/api/source-refresh',headers={'Sec-Fetch-Site':'cross-site'},json={}).status_code,403)
                self.assertTrue(http.post('/api/source-refresh',json={}).json()['accepted'])
                self.assertFalse(http.post('/api/source-refresh',json={}).json()['accepted'])
                fake=[service.monotonic(),service.clock()]
                service.monotonic=lambda:fake[0];service.clock=lambda:fake[1]
                async def advance(wait):
                    fake[0]+=wait;fake[1]+=wait
                    await asyncio.sleep(0)
                service.sleep=advance
                count=asyncio.run_coroutine_threadsafe(service.cycle(),self.client.loop).result(12)
                self.assertEqual(count,len(jobs))
                expected=['get_user_profile','get_user_summary','get_endurance_score','get_heart_rates','get_hill_score','get_user_summary',
                          'get_spo2_data','get_training_readiness','get_activities','get_heart_rate_zones','get_running_tolerance_trend','get_sleep_data','get_daily_steps','get_stress_data','get_vo2max_trend','get_weigh_ins']
                if extended:
                    expected=['get_user_profile','get_user_summary',mcp_ecg.LIST_TOOL,mcp_ecg.DETAIL_TOOL,mcp_endurance.DAILY_TOOL,'get_heart_rates','get_hill_score',
                              'get_studio_dated_hrv_raw','get_studio_dated_hydration_raw','get_user_summary','get_studio_dated_spo2_raw','get_training_readiness','get_activities',mcp_running_economy.TOOL,'get_heart_rate_zones','get_running_tolerance_trend','get_sleep_data','get_daily_steps','get_stress_data','get_studio_dated_load_ratio','get_vo2max_trend','get_weigh_ins']
                self.assertEqual(calls,expected)
                self.assertEqual(hill_archive.read_window(self.folder/hill_archive.private_destination().name,DAY)['days'][-2]['score'],52)
                self.assertEqual(special.pulse_ox_daily(core,DAY,DAY,self.scope,self.client.current_scope)['data'][0]['average'],96)
                self.assertEqual(special.readiness_scores(core,DAY,DAY,self.scope,self.client.current_scope)['data'][0]['readings'][0]['score'],59)
                self.assertEqual(tolerance.read_reported(core,date.fromisoformat(DAY),self.scope,self.client.current_scope)['rows'][0]['acuteToleranceKm'],12.35)
                from studio_analytics import mcp_endurance
                self.assertEqual(mcp_endurance.read_reported(core,date.fromisoformat(DAY),self.scope,self.client.current_scope)['rows'][0]['score'],7123)
                if extended:
                    self.assertEqual(application.app.state.load_ratio_history.archive.read()[DAY]['ratio'],1.1)
                    self.assertEqual(mcp_running_economy.read_reported(core,date.fromisoformat(DAY),self.scope,self.client.current_scope)['rows'][0]['score'],201)
                    self.assertEqual(special.hrv_raw_report(core,DAY,DAY,self.scope,self.client.current_scope)['data'][0]['status'],'BALANCED')
                    self.assertEqual(special.pulse_ox_profiles(core,DAY,DAY,self.scope,self.client.current_scope)[0]['date'],DAY)
                    with patch.object(core,'safe_garmin_ecg_detail_call',side_effect=AssertionError('No native detail')):
                        ecg_detail=http.get('/api/ecg/synthetic-ecg').json()
                    self.assertEqual(ecg_detail['data']['waveform']['samples'],[42,None,0,-1])
                self.assertEqual(nutrition_local.weight_history(core,date.fromisoformat(PRIOR),date.fromisoformat(DAY))['data'][0]['weightKg'],71.333)
                self.assertEqual(http.get('/api/activities/321/archive').status_code,200)
                self.assertEqual(service.status()['completedCycles'],1)
                self.assertEqual(core.safe_call(HEART,{'date':DAY},True)['data']['restingHeartRate'],42)
                self.assertEqual(core.safe_call(STEPS+DAY+'/'+DAY,None,True)['data'][0]['totalSteps'],0)
                self.assertEqual(adapter.read_local_api(core,SUMMARY,{'startDate':DAY,'endDate':DAY},self.scope)['data'][0]['calories']['burnedActive'],0)
                self.assertEqual(adapter.read_local_api(core,'hrv-service/hrv/daily/'+DAY+'/'+DAY,None,self.scope)['data'][0]['lastNightAvg'],73.2)
                chart=http.get('/api/analytics/vo2-history',params={'day':DAY})
                self.assertEqual(chart.status_code,200);data=chart.json()
                self.assertEqual(data['date'],PRIOR);self.assertEqual(data['history'][-2]['value'],55.4)
                self.assertTrue(data['history'][-2]['carriedForward']);self.assertIsNone(data['history'][-1]['value'])
                # Simulate cold passive reads after session/RAM loss; all other
                # unimplemented dashboard families deliberately stay unavailable
                # in this fixture, not real provider calls.
                self.client.session=None
                real_safe=core.safe_call
                def isolated(path,params=None,force_refresh=False):
                    if mcp_passive_daily.registered(path,params) or zone_settings.covered_exact(path,params):return real_safe(path,params,force_refresh)
                    return {'ok':False,'status':503,'_noSourceRead':True,'freshness':'unavailable'}
                from garmin_reads import GarminReadPool
                pool=GarminReadPool();self.addCleanup(pool.executor.shutdown)
                with patch.multiple(core,safe_call=isolated,dashboard_reads=pool,_data_cache={},
                        safe_garmin_training_call=lambda *a,**k:dict(ok=False,status=503,_noSourceRead=True),
                        cached_runna_schedule=lambda *a,**k:dict(ok=True,configured=False)):
                    response=http.get('/api/dashboard',params={'date':DAY,'force':'true'})
                    self.assertEqual(response.status_code,200)
                    doc=response.json()
                    self.assertTrue(doc['sources']['heartRate']['ok'])
                    self.assertEqual(doc['normalized']['heartRateZones']['floors'],[100,120,140,160,175])
                    self.assertEqual(doc['normalized']['heartRateZones']['method'],'HR_MAX')
                    self.assertEqual(doc['normalized']['recovery']['restingHeartRate'],42)
                    self.assertEqual(doc['normalized']['recovery']['hrvLastNight'],73.2)
                    self.assertEqual(doc['normalized']['recovery']['bodyBattery'],0)
                    self.assertEqual(doc['normalized']['recovery']['stressLevel'],0)
                    self.assertEqual(doc['normalized']['sleep']['totalSeconds'],23000)
                    self.assertEqual(doc['normalized']['dailySummary']['previousDayRestingCalories'],1900)
                    self.assertEqual(doc['normalized']['dailySummary']['activeCalories'],0)
                    self.assertEqual(doc['sources']['sleep']['freshness'],'stale')
                    self.assertTrue(doc['sources']['dailySummaries']['partial'])
                    missing=http.get('/api/dashboard',params={'date':START,'force':'true'}).json()
                    self.assertIsNone(missing['normalized']['recovery']['hrvLastNight'])
                    self.assertIsNone(missing['normalized']['dailySummary']['activeCalories'])
                    # Current configuration cannot impersonate the historically
                    # configured thresholds for a selected older activity.
                    self.assertEqual(missing['normalized']['heartRateZones'],{})
                self.assertEqual(len(calls),len(expected))
                direct.assert_not_called();bearer.assert_not_called()
