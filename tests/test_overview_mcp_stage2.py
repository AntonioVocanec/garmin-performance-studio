"""Source-stage 2: synthetic dated payloads only; no physical provider."""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from hashlib import sha256
from unittest import TestCase
from unittest.mock import patch, Mock
from contextlib import nullcontext

import server as core
from studio_analytics import daily_source_archive as archive, daily_source_api as adapter
from studio_analytics import period_archive_retention as retention, mcp_refresh_jobs as jobs
from studio_analytics import mcp_passive_daily as passive
from studio_analytics import health
from nutrition.garmin_adapter import _daily_goal

DAY='2025-10-26'
PRIOR='2025-10-25'
SUMMARY='usersummary-service/v2/dailysummaries'
SLEEP='sleep-service/sleep/dailySleep'
HRV='hrv-service/hrv/daily/'
BODY='wellness-service/wellness/bodyBattery/reports/daily'
DETAIL='wellness-service/wellness/dailyStress/'
STRESS='usersummary-service/stats/stress/daily/'

class OverviewMcpStage2(TestCase):
    def setUp(self):
        self.folder=Path(self.enterContext(TemporaryDirectory()))
        self.db=self.folder/'local.sqlite'
        self.owner=sha256(b'301').hexdigest()
        self.scope=(retention._ref(self.db),self.owner)
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.enterContext(patch.multiple(core,ARCHIVE_PATH=self.db,_archive_schema_ready=False,
            iso_today=lambda:date.fromisoformat(DAY),_data_cache={},_source_requests={}))
        self.raw=self.enterContext(patch.object(core,'garmin_get',side_effect=AssertionError('No real provider')))
        self.utc=datetime(2025,10,26,10,tzinfo=timezone.utc)
        self.point=int(self.utc.timestamp()*1000)
        self.stamps=((self.utc-timedelta(minutes=1)).isoformat(),self.utc.isoformat())

    def capture(self,tool,raw,day=DAY,stamps=None):
        stamps=stamps or self.stamps
        path,params,data=jobs._daily_contract(tool,day,raw,self.scope)
        if hasattr(adapter,'capture_mcp_observation'):
            return adapter.capture_mcp_observation(core,tool,day,path,params,data,raw,self.scope,*stamps)
        return adapter.capture(core,path,params,data,'mcp',self.scope,*stamps)

    def range(self,path,first=PRIOR,last=DAY):
        return adapter.read_local_api(core,path,{'startDate':first,'endDate':last},self.scope)

    def test_summary_exact_source_projection_reuses_request_and_zero(self):
        raw={'calendarDate':DAY,'userProfileId':301,'activeKilocalories':0,'bmrKilocalories':800,
            'totalKilocalories':800,'totalSteps':0,'dailyStepGoal':10000,'floorsAscended':0,
            'moderateIntensityMinutes':0,'vigorousIntensityMinutes':12,'intensityMinutesGoal':150,
            'minHeartRate':37,'maxHeartRate':125,'restingHeartRate':42,
            'averageStressLevel':0,'bodyBatteryMostRecentValue':0,'bodyBatteryHighestValue':79,
            'bodyBatteryLowestValue':0,'bodyBatteryChargedValue':45,'bodyBatteryDrainedValue':0,
            'averageSpo2':96,'avgWakingRespirationValue':14.3,'unknownPrivate':'do not retain'}
        self.assertGreater(self.capture('get_user_summary',raw),15)
        local=self.range(SUMMARY)
        values=core.normalize_daily_summary(local['data'],date.fromisoformat(DAY))
        for key,want in {'activeCalories':0,'steps':0,'stepGoal':10000,'moderateMinutes':0,'vigorousMinutes':12,
            'summaryRestingHeartRate':42,'bodyBatteryLatest':0,'minHeartRate':37,'daySpO2':96,'totalCalories':800}.items():
            self.assertEqual(values[key],want,key)
        self.assertEqual(values['intensityCompleteDays7d'],1)
        self.assertEqual(self.range(BODY)['data'][0]['charged'],45)
        self.assertEqual(adapter.read_local_api(core,STRESS+PRIOR+'/'+DAY,None,self.scope)['data'][0]['overallStressLevel'],0)
        self.assertNotIn('unknownPrivate',str(local))

    def test_health_fields_existing_calls_save_exact_date_and_keep_history(self):
        raw={'calendarDate':DAY,'userProfileId':301,
             'hydration':{'consumedInMl':0,'goalInMl':2200},
             'respiration':{'avgValue':13.5},'restStressDuration':600}
        self.capture('get_user_summary',raw)
        values=core.normalize_daily_summary(self.range(SUMMARY)['data'],date.fromisoformat(DAY))
        self.assertEqual((values['hydrationMl'],values['hydrationGoalMl'],values['dayRespiration']),(0,2200,13.5))
        stress=adapter.read_local_api(core,STRESS+PRIOR+'/'+DAY,None,self.scope)
        self.assertEqual(stress['data'][0]['restStressDuration'],600)
        later=tuple((datetime.fromisoformat(x)+timedelta(minutes=1)).isoformat() for x in self.stamps)
        self.capture('get_user_summary',{'calendarDate':DAY,'userProfileId':301,
                     'avgWakingRespirationValue':19,'hydration':{'calendarDate':PRIOR,'consumedInMl':300}},stamps=later)
        self.capture('get_stress_data',{'calendarDate':DAY,'avgStressLevel':18},stamps=later)
        values=core.normalize_daily_summary(self.range(SUMMARY)['data'],date.fromisoformat(DAY))
        self.assertEqual((values['hydrationMl'],values['hydrationGoalMl'],values['dayRespiration']),(0,2200,13.5))
        stress=adapter.read_local_api(core,STRESS+PRIOR+'/'+DAY,None,self.scope)
        self.assertEqual(stress['data'][0]['restStressDuration'],600)

    def test_original_dated_hrv_summary_only_when_present_in_sleep_response(self):
        raw={'dailySleepDTO':{'calendarDate':DAY,'sleepTimeSeconds':23000},
             'avgOvernightHrv':60, 'hrvSummary':{'calendarDate':DAY,'weeklyAvg':50,'lastNightAvg':70}}
        self.capture('get_sleep_data',raw)
        dto=adapter.read_local_api(core,HRV+PRIOR+'/'+DAY,None,self.scope)
        self.assertEqual(dto['data'][0],{'calendarDate':DAY,'lastNightAvg':60,'weeklyAvg':50})
        later=tuple((datetime.fromisoformat(x)+timedelta(minutes=1)).isoformat() for x in self.stamps)
        self.capture('get_sleep_data',{**raw,'hrvSummary':{'calendarDate':PRIOR,'weeklyAvg':80}},stamps=later)
        dto=adapter.read_local_api(core,HRV+PRIOR+'/'+DAY,None,self.scope)
        self.assertEqual(dto['data'][0]['weeklyAvg'],50)

    def test_sleep_real_fields_and_known_night_extras(self):
        raw={'dailySleepDTO':{'calendarDate':DAY,'sleepTimeSeconds':23000,'awakeSleepSeconds':0,
            'sleepScores':{'overall':{'value':90}},'averageRespirationValue':14.2},
            'wellnessSpO2SleepSummaryDTO':{'averageSPO2':97},'avgOvernightHrv':73.2,
            'avgSkinTempDeviationC':0,'restingHeartRate':41}
        self.capture('get_sleep_data',raw)
        dto=adapter.read_local_api(core,SLEEP,{'date':DAY},self.scope)
        model=core.normalize_sleep(dto['data'],[],target=date.fromisoformat(DAY))
        self.assertEqual((model['awakeSeconds'],model['averageRespiration'],model['averageSpO2']),(0,14.2,97))
        vals=archive.choose_producer(archive.read_day(self.folder,self.db,self.scope,day=DAY,source='healthStatus',zone=core.LOCAL_TZ))['fields']
        self.assertEqual(vals,{'nightHrv':73.2,'nightRespiration':14.2,'nightSpO2':97,'skinTemperatureDeviationC':0})
        self.assertEqual(adapter.read_local_api(core,HRV+PRIOR+'/'+DAY,None,self.scope)['data'][0]['lastNightAvg'],73.2)

    def test_stress_battery_persist_exact_descriptor_and_history(self):
        row={'calendarDate':DAY,'avgStressLevel':0,
            'stressValuesArray':[[self.point,0]],
            'bodyBatteryValuesArray':[[18,'ESTIMATED',self.point],[0,'MEASURED',self.point]],
            'bodyBatteryValueDescriptorsDTOList':[{'bodyBatteryValueDescriptorKey':k,'bodyBatteryValueDescriptorIndex':i}
                for i,k in enumerate(('bodyBatteryLevel','bodyBatteryStatus','timestamp'))]}
        self.capture('get_stress_data',row)
        self.assertEqual(adapter.read_local_api(core,STRESS+PRIOR+'/'+DAY,None,self.scope)['data'][0]['overallStressLevel'],0)
        historical=self.range(BODY)['data'][0]
        self.assertEqual(core.body_battery_day_series(historical,DAY)['latestLevel'],0)
        self.assertEqual(core.body_battery_day_series(historical,DAY)['sampleCount'],1)

    def test_registered_missing_or_partial_stays_local(self):
        self.assertTrue(passive.registered(SUMMARY,{'startDate':PRIOR,'endDate':DAY}))
        self.assertTrue(passive.registered(HRV+PRIOR+'/'+DAY,None))
        self.assertIsNone(passive.read_registered(core,SLEEP,{'date':DAY},self.scope))
        self.capture('get_sleep_data',{'dailySleepDTO':{'calendarDate':PRIOR,'sleepTimeSeconds':123}},day=PRIOR)
        self.assertIsNone(passive.read_registered(core,SLEEP,{'date':DAY},self.scope))
        hist=passive.read_registered(core,'sleep-service/sleep/dailySleepSummariesByDate',
            {'startDate':PRIOR,'endDate':DAY},self.scope)
        self.assertEqual(hist['data'],[{'calendarDate':PRIOR,'sleepTimeSeconds':123.0}])
        self.assertTrue(hist['_noSourceRead']);self.assertTrue(hist['partial'])
        self.assertEqual(hist['freshness'],'stale')
        self.assertFalse(passive.registered('unknown',None))

    def test_prior_summary_only_needed_until_post_midnight_complete(self):
        # A previous-day intraday observation is not a finalized baseline.
        raw={'calendarDate':PRIOR,'userProfileId':301,'activeKilocalories':0,
            'bmrKilocalories':100,'totalKilocalories':100}
        prior_stamp=(datetime(2025,10,25,10,tzinfo=timezone.utc).isoformat(),
                     datetime(2025,10,25,11,tzinfo=timezone.utc).isoformat())
        self.capture('get_user_summary',raw,day=PRIOR,stamps=prior_stamp)
        self.assertTrue(jobs._needs_prior_summary(core,self.scope,PRIOR))
        self.capture('get_user_summary',raw,day=PRIOR)
        self.assertFalse(jobs._needs_prior_summary(core,self.scope,PRIOR))

    def test_wrong_date_or_owner_yields_no_archive_and_preserves_known_value(self):
        baseline={'calendarDate':DAY,'userProfileId':301,'activeKilocalories':0}
        self.capture('get_user_summary',baseline)
        with self.assertRaises(ValueError):
            self.capture('get_user_summary',{**baseline,'userProfileId':302,'activeKilocalories':99})
        with self.assertRaises(ValueError):
            self.capture('get_sleep_data',{'calendarDate':PRIOR,'dailySleepDTO':{'calendarDate':DAY,'sleepTimeSeconds':999}})
        self.assertEqual(self.range(SUMMARY)['data'][0]['calories']['burnedActive'],0)
        self.raw.assert_not_called()

    def test_scoped_history_prefers_real_mcp_and_preserves_legacy_other_date(self):
        core.initialize_archive()
        health.store_observations(core,PRIOR,{'hrv':61},'hrv',self.stamps[1])
        health.store_observations(core,DAY,{'hrv':55},'hrv',self.stamps[1])
        self.capture('get_sleep_data',{'dailySleepDTO':{'calendarDate':DAY,'sleepTimeSeconds':23100},
                                    'avgOvernightHrv':73.2})
        client=Mock();client.current_scope.return_value=self.scope
        with patch.object(core.garmin_mcp_source,'client',client),patch.object(archive,'_load',wraps=archive._load) as loads:
            result=health.read_history(core,date.fromisoformat(PRIOR),date.fromisoformat(DAY),['hrv','sleepSeconds'])
            self.assertEqual(loads.call_count,2)
        self.assertEqual(result['rows'][0]['hrv'],61)
        self.assertEqual(result['rows'][0]['observations']['hrv']['source'],'hrv')
        self.assertFalse(result['rows'][0]['observations']['hrv']['profileBound'])
        self.assertEqual(result['rows'][1]['hrv'],73.2)
        self.assertEqual(result['rows'][1]['observations']['hrv']['source'],'mcp:hrv')
        self.assertTrue(result['rows'][1]['observations']['hrv']['profileBound'])
        self.assertEqual(result['rows'][1]['sleepSeconds'],23100)
        self.assertIsNone(result['rows'][0]['sleepSeconds'])
        self.raw.assert_not_called()

    def test_range_steps_exact_bound_days_duplicate_and_owner(self):
        raw=[{'calendarDate':PRIOR,'totalSteps':500},{'calendarDate':DAY,'totalSteps':0}]
        path,params,rows=jobs._daily_contract('get_daily_steps',DAY,raw,self.scope,range_start=PRIOR)
        self.assertEqual(adapter.capture_mcp_observation(core,'get_daily_steps',DAY,path,params,
            rows,raw,self.scope,*self.stamps),2)
        self.assertEqual([x['totalSteps'] for x in adapter.read_local_api(core,path,None,self.scope)['data']],[500,0])
        for bad in ([raw[0],raw[0]],[{'calendarDate':DAY,'userProfileId':302}],[{'calendarDate':'2025-10-24'}]):
            with self.assertRaises(ValueError):
                jobs._daily_contract('get_daily_steps',DAY,bad,self.scope,range_start=PRIOR)
