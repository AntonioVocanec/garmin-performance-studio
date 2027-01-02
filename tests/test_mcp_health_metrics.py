from pathlib import Path
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from types import SimpleNamespace
from tempfile import TemporaryDirectory
from unittest.mock import patch, Mock
from zipfile import ZipFile
from zoneinfo import ZoneInfo
import json, socket, sqlite3, sys, unittest, importlib.util

# Candidate overlay only; unchanged dependencies from the sealed combined source.
HERE=Path(__file__).resolve().parents[1]
BASE=HERE if (HERE/'garmin_mcp_source.py').is_file() else HERE.parents[1]/'gps-mcp-combined/src'
sys.path.insert(0,str(BASE))
import studio_analytics
studio_analytics.__path__.insert(0,str(HERE/'studio_analytics'))
from studio_analytics import daily_source_archive as archive, mcp_health_metrics as health, period_archive_retention as retention
from garmin_mcp_source import GarminMcp, SourceBlocked, SourceLimited

DAY='2025-10-26'  # repeated DST local wall hour; no forced UTC offset
TODAY=date.fromisoformat(DAY)
TZ=ZoneInfo('Europe/Zagreb')
TOOL='get_spo2_data'; READY='get_training_readiness'
PULSE={'date':DAY,'avg_spo2_percent':96,'lowest_spo2_percent':90,'avg_sleep_spo2_percent':94,
       'latest_spo2_percent':97,'latest_reading_time':DAY+'T02:30:00',
       'hourly_averages':[[1761442200000,97,999]],'last_7_days_avg_spo2':93}
READINESS=[{'date':DAY,'timestamp':DAY+'T06:31:00','context':'AFTER_WAKEUP_RESET','score':59,
            'recovery_time_hours':0.0,'sleep_score':32,'sleep_factor_percent':0},
           {'date':DAY,'timestamp':DAY+'T08:30:00','context':'AFTER_POST_EXERCISE_RESET','score':31}]

class HealthArchiveTests(unittest.TestCase):
 def setUp(self):
  self.tmp=TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.folder=Path(self.tmp.name)
  isolated=patch.object(retention,'root',return_value=self.folder);isolated.start();self.addCleanup(isolated.stop)
  self.db=self.folder/'synth.sqlite3'
  with closing(sqlite3.connect(self.db)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
  self.scope=(retention._ref(self.db),sha256(b'666').hexdigest());self.expected=self.scope
  (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.scope[1]))
  self.core=SimpleNamespace(ARCHIVE_PATH=self.db,LOCAL_TZ=TZ,iso_today=lambda:TODAY)
  self.mcp=GarminMcp();self.mcp.configure(self.folder/'guard.json',lambda:self.expected);self.mcp.session=object();self.mcp.ratio_generation=1
  self.mcp._owner=(self.mcp.session,1,self.scope);self.marker=(1,self.scope)
  self.when=datetime.now(timezone.utc)-timedelta(minutes=30)
  self.no_net=Mock(side_effect=AssertionError('Network prohibited'))
  for target in ('socket.socket.connect','socket.socket.connect_ex','socket.create_connection'):
   x=patch(target,self.no_net);x.start();self.addCleanup(x.stop)
  self.addCleanup(self.no_net.assert_not_called)

 def stamps(self,n=0):
  a=self.when+timedelta(seconds=n);return a.isoformat(),(a+timedelta(milliseconds=5)).isoformat()
 def cap(self,tool,raw,offset=0):
  return health.capture_bound(self.core,self.mcp,tool,DAY,raw,self.scope,self.marker,self.stamps(offset),directory=self.folder)
 def read(self,source,day=DAY):
  return archive.read_day(self.folder,self.db,self.scope,day=day,source=source,zone=TZ)
 def local_pulse(self,first=DAY,last=DAY):
  return health.pulse_ox_daily(self.core,first,last,self.scope,self.mcp.current_scope,directory=self.folder)
 def local_readiness(self):
  return health.readiness_scores(self.core,DAY,DAY,self.scope,self.mcp.current_scope,directory=self.folder)
 def save_night(self,values):
  a,b=self.stamps();return archive.save_day(self.folder,self.db,self.scope,day=DAY,source_date=DAY,source='healthStatus',producer='mcp',values=values,requested_at=a,fetched_at=b,zone=TZ)
 def local_night(self,through=TODAY):
  return health.nightly_measurements(self.core,through,self.scope,self.mcp.current_scope,directory=self.folder)

 def test_latest_read_is_separate_from_the_date_range_coverage(self):
  prior=str(TODAY-timedelta(days=1))
  for day,delta in ((prior,0),(DAY,120)):
   start,end=self.stamps(delta)
   archive.save_day(self.folder,self.db,self.scope,day=day,source_date=day,source='healthStatus',
                    producer='mcp',values={'nightHeartRate':52},requested_at=start,fetched_at=end,zone=TZ)
  values=self.local_night()
  self.assertEqual(archive._instant(values['fetchedAt']),archive._instant(self.stamps(0)[1]))
  self.assertEqual(archive._instant(values['latestFetchedAt']),archive._instant(self.stamps(120)[1]))
  self.assertTrue(values['partial'])
  self.cap(READY,READINESS)
  ready=self.local_readiness()
  self.assertEqual(ready['through'],DAY)
  self.assertEqual(ready['fetchedAt'],ready['latestFetchedAt'])
  self.assertFalse(ready['fullFactorsAvailable'])

 def test_night_values_exact_no_baselines_nor_fabricated_missing(self):
  self.save_night({'nightHeartRate':52,'nightHrv':42,'nightRespiration':14.2,'nightSpO2':95,'skinTemperatureDeviationC':0})
  value=self.local_night();self.assertEqual(len(value['days']),56);self.assertEqual(value['days'][-1]['date'],DAY)
  self.assertTrue(value['measuredOnly']);self.assertFalse(value['baselinesAvailable']);self.assertTrue(value['_noSourceRead'])
  last=value['days'][-1]['readings'];self.assertEqual([last[key]['value'] for key in ('heart','hrv','respiration','temperature','oxygen')],[52,42,14.2,0,95])
  self.assertTrue(all(v['status']=='unknown' and v['low'] is None and v['high'] is None and v['count'] is None for v in last.values()))
  self.assertTrue(all(d['outliers'] is None for d in value['days']))
  self.assertTrue(all(v['value'] is None and v['status']=='missing' for v in value['days'][-2]['readings'].values()))

 def test_zero_oxygen_not_a_valid_night_measurement(self):
  self.save_night({'nightSpO2':0});self.assertIsNone(self.local_night())

 def test_pulse_retains_explicit_scalars_and_no_hourly_guess(self):
  res=self.cap(TOOL,PULSE);self.assertEqual(res,{'observed':True,'saved':4})
  value=self.local_pulse();row=value['data'][0];self.assertEqual(row['date'],DAY)
  self.assertEqual((row['average'],row['minimum'],row['sleepAverage']), (96,90,94))
  self.assertEqual(row['latest'],{'timestampLocal':DAY+'T02:30:00','value':97})
  self.assertFalse(value['hourlyAvailable']);self.assertFalse(value['altitudeAvailable']);self.assertTrue(value['_noSourceRead'])
  self.assertNotIn('hourly_averages',row);self.assertNotIn('elevation',row)

 def test_pulse_missing_daily_avg_not_filled_by_night_or_hours(self):
  res=self.cap(TOOL,{'date':DAY,'avg_sleep_spo2_percent':95,'hourly_averages':[[1,93]]});self.assertEqual(res['saved'],1)
  row=self.local_pulse()['data'][0];self.assertEqual(row['sleepAverage'],95);self.assertNotIn('average',row)

 def test_wrong_date_or_owner_has_no_write(self):
  for wrong in ({**PULSE,'date':'2025-10-25'},{**PULSE,'ownerId':777}):
   with self.assertRaises((ValueError,SourceBlocked)):self.cap(TOOL,wrong)
  self.assertEqual(self.read('pulseOxDaily'),{})

 def test_pulse_wrong_latest_day_omitted_and_out_of_bound_zero(self):
  raw={**PULSE,'latest_reading_time':'2025-10-25T02:30:00','lowest_spo2_percent':0}
  self.cap(TOOL,raw);row=self.local_pulse()['data'][0]
  self.assertNotIn('latest',row);self.assertNotIn('minimum',row);self.assertEqual(row['average'],96)

 def test_pulse_newer_request_older_latest_does_not_replace(self):
  self.cap(TOOL,PULSE);self.cap(TOOL,{**PULSE,'avg_spo2_percent':95,'latest_reading_time':DAY+'T01:30:00','latest_spo2_percent':99},offset=10)
  row=self.local_pulse()['data'][0];self.assertEqual(row['average'],95);self.assertEqual(row['latest']['value'],97)
  prior=self.read('pulseOxDaily')
  with self.assertRaises(ValueError):self.cap(TOOL,{**PULSE,'latest_spo2_percent':98},offset=20)
  self.assertEqual(self.read('pulseOxDaily'),prior)

 def test_post_exercise_hours_zero_absence_and_same_timestamp_conflict(self):
  self.cap(READY,READINESS)
  self.assertEqual(self.read('postExerciseRecovery'),{})
  example=dict(READINESS[1],recovery_time_hours=0)
  self.cap(READY,[example],10)
  self.cap(READY,[dict(example,recovery_time_hours=2.3)],20)
  self.cap(READY,[example],30)
  samples=self.read('postExerciseRecovery')['mcp']['readings']['value']
  self.assertEqual([x['recoveryHours'] for x in samples],[0,2.3])
  self.assertTrue(all(x['context']=='AFTER_POST_EXERCISE_RESET' for x in samples))
  self.assertNotIn('recoveryHours',str(self.read('readinessScores')))
  # Wake-up, realtime and invalid hour values do not erase the observations.
  self.cap(READY,[dict(example,context='UPDATE_REALTIME_VARIABLES'),READINESS[0]],40)
  for index,invalid in enumerate((True,-1,None,200,'8')):
   self.cap(READY,[dict(example,recovery_time_hours=invalid)],50+index)
  self.assertEqual(self.read('postExerciseRecovery')['mcp']['readings']['value'],samples)
  with self.assertRaises(ValueError):
   self.cap(READY,[dict(example,score=99,recovery_time_hours=4)],70)
  self.assertEqual([x['recoveryHours'] for x in self.read('postExerciseRecovery')['mcp']['readings']['value']],[0,2.3,4])

 def test_recovery_separate_pack_is_owner_bound_and_restorable(self):
  self.cap(READY,[dict(READINESS[1],recovery_time_hours=7.5)])
  zpath=self.folder/'recovery.zip'
  with ZipFile(zpath,'w') as bundle:
   for name,data in archive.iter_backup_entries(self.folder,self.db,self.scope,zone=TZ,
           namespace=archive.RECOVERY_FOLDER):bundle.writestr(name,data)
  dest=self.folder/'restored';dest.mkdir();db2=dest/'new.sqlite3'
  with closing(sqlite3.connect(db2)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
  scope2=(retention._ref(db2),self.scope[1])
  (dest/retention.BIND).write_bytes(retention._binding(db2,scope2[1]))
  self.assertEqual(archive.restore_recovery_entries(zpath,dest,db2,scope2,zone=TZ),1)
  self.assertEqual(archive.read_day(dest,db2,scope2,day=DAY,source='postExerciseRecovery',zone=TZ),
                   self.read('postExerciseRecovery'))
  with self.assertRaises(ValueError):
   archive.read_day(dest,db2,self.scope,day=DAY,source='postExerciseRecovery',zone=TZ)

 def test_readiness_scores_only_preserve_context_and_local_time(self):
  self.assertEqual(self.cap(READY,READINESS)['saved'],1)
  value=self.local_readiness();self.assertTrue(value['partial']);self.assertFalse(value['primaryTrackerKnown']);self.assertFalse(value['utcTimestampsKnown']);self.assertFalse(value['fullFactorsAvailable'])
  row=value['data'][0];self.assertEqual([v['score'] for v in row['readings']],[59,31]);self.assertEqual(row['readings'][0]['timestampLocal'],DAY+'T06:31:00')
  self.assertNotIn('recovery_time_hours',str(row));self.assertNotIn('sleep_score',str(row))

 def test_readiness_rejects_conflict_and_preserves_partial_old_scores(self):
  self.cap(READY,READINESS)
  self.cap(READY,[{'date':DAY,'timestamp':DAY+'T09:30:00','context':'UPDATE_REALTIME_VARIABLES','score':40}],offset=10)
  rows=self.local_readiness()['data'][0]['readings'];self.assertEqual([r['score'] for r in rows],[59,31,40])
  prior=self.read('readinessScores')
  with self.assertRaises(ValueError):self.cap(READY,[{**READINESS[0],'score':60}],offset=20)
  with self.assertRaises(ValueError):self.cap(READY,[READINESS[0],{**READINESS[0],'score':80}],offset=20)
  with self.assertRaises(ValueError):self.cap(READY,[{**READINESS[0],'timestamp':'2025-10-25T06:31:00'}],offset=20)
  self.assertEqual(self.read('readinessScores'),prior)

 def raw_pulse(self, points=None):
  first=int(datetime(2025,10,26,2,0,tzinfo=TZ,fold=0).timestamp()*1000)
  second=int(datetime(2025,10,26,2,0,tzinfo=TZ,fold=1).timestamp()*1000)
  return {'calendarDate':DAY,'userProfilePK':666,'averageSpO2':95,
          'spO2HourlyAveragesDescriptorList':[{'spo2ValueDescKey':key,'spo2ValueDescIndex':idx} for idx,key in enumerate(('spo2Level','timestamp','monitoringEnvironmentLevel'))],
          'spO2HourlyAverages':points if points is not None else [[95,first,30],[96,second,40]]}

 def test_raw_hourly_capture_dst_and_no_altitude_inference(self):
  raw=self.raw_pulse();self.assertEqual(self.cap('get_studio_dated_spo2_raw',raw)['saved'],2)
  profiles=health.pulse_ox_profiles(self.core,DAY,DAY,self.scope,self.mcp.current_scope,directory=self.folder)
  self.assertEqual(len(profiles[0]['hours']),25)
  matches=[(r['hour'],r.get('zone'),r['spo2'],r['elevation']) for r in profiles[0]['hours'] if r['spo2'] is not None]
  self.assertEqual(matches,[(2,'CEST',95,None),(2,'CET',96,None)])
  self.assertEqual(profiles[0]['average'],95)
  self.cap('get_studio_dated_spo2_raw',{**raw,'spO2HourlyAverages':[]},offset=10)
  self.assertEqual(health.pulse_ox_profiles(self.core,DAY,DAY,self.scope,self.mcp.current_scope,directory=self.folder),profiles)
  self.assertTrue(self.read('pulseOxHourly'))
  self.expected=None
  self.assertEqual(health.pulse_ox_profiles(self.core,DAY,DAY,self.scope,self.mcp.current_scope,directory=self.folder),[])

 def test_raw_hourly_requires_descriptor_and_refuses_conflict(self):
  raw=self.raw_pulse();self.cap('get_studio_dated_spo2_raw',{k:v for k,v in raw.items() if k!='spO2HourlyAveragesDescriptorList'})
  self.assertEqual(self.read('pulseOxHourly'),{})
  self.cap('get_studio_dated_spo2_raw',raw,offset=1);prior=self.read('pulseOxHourly')
  row=raw['spO2HourlyAverages'][0];bad={**raw,'spO2HourlyAverages':[row,[98,*row[1:]]]}
  with self.assertRaises(ValueError):self.cap('get_studio_dated_spo2_raw',bad,offset=2)
  self.assertEqual(self.read('pulseOxHourly'),prior)

 def test_raw_hrv_and_hydration_explicit_day_owner(self):
  hrv={'userProfilePk':666,'hrvSummary':{'calendarDate':DAY,'lastNightAvg':60,'weeklyAvg':50,
       'status':'BALANCED','baseline':{'balancedLow':40,'balancedUpper':55,'lowUpper':35}}}
  value=self.cap('get_studio_dated_hrv_raw',hrv)
  self.assertEqual(value['saved'],6)
  self.assertEqual(self.read('hrv')['mcp']['hrvWeeklyAvg']['value'],50)
  status=health.hrv_raw_report(self.core,DAY,DAY,self.scope,self.mcp.current_scope,directory=self.folder)
  self.assertEqual(status['data'][0]['status'],'BALANCED')
  self.assertEqual(status['data'][0]['baselineBalancedUpper'],55)
  self.cap('get_studio_dated_hrv_raw',{'hrvSummary':{'calendarDate':DAY,'baseline':{'balancedLow':70}}},offset=1)
  self.assertEqual(self.read('hrvRaw')['mcp']['baselineBalancedLow']['value'],40)
  with self.assertRaises(ValueError):self.cap('get_studio_dated_hrv_raw',{'hrvSummary':{'weeklyAvg':70}},offset=2)
  self.cap('get_studio_dated_hydration_raw',{'calendarDate':DAY,'valueInML':0,'goalInML':2500},offset=3)
  self.assertEqual(self.read('dailySummaries')['mcp']['hydrationMl']['value'],0)
  with self.assertRaises(ValueError):self.cap('get_studio_dated_hydration_raw',{'valueInML':1000,'goalInML':2500},offset=4)
  self.assertEqual(self.read('dailySummaries')['mcp']['hydrationMl']['value'],0)

 def test_hrv_deferred_observation_does_not_save_or_stop_on_valid_owner(self):
  raw_tool='get_studio_dated_hrv_raw';self.mcp.tools={raw_tool};self.mcp._local.marker=self.marker;self.mcp._local.stamps=self.stamps(1)
  self.cap(raw_tool,{'hrvSummary':{'calendarDate':DAY,'lastNightAvg':60,'weeklyAvg':50}})
  before=self.read('hrv');previous=self.read('hrvRaw')
  job=health.make_job(self.core,self.mcp,self.mcp.current_scope,'hrv_raw',raw_tool)
  deferred={'requestedDate':DAY,'hrvAvailability':'deferred','reason':'unverified_date','hrvSummary':{'ownerId':666}}
  with patch.object(self.mcp,'read_bound',return_value=deferred) as read:
   result=job.run();self.assertEqual(result.state,'deferred');self.assertEqual(result.evidence.coverage,'unknown');read.assert_called_once_with(raw_tool,{'date':DAY},self.scope)
  self.assertEqual(self.read('hrv'),before);self.assertEqual(self.read('hrvRaw'),previous)
  for bad in ({**deferred,'requestedDate':'2025-10-25'}, {**deferred,'hrvSummary':{'ownerId':777}}, {**deferred,'hrvSummary':{'weeklyAvg':70}}):
   with patch.object(self.mcp,'read_bound',return_value=bad):
    with self.assertRaises((ValueError,SourceBlocked)):job.run()
  with patch.object(self.mcp,'read_bound',side_effect=SourceLimited()) as read:
   with self.assertRaises(SourceLimited):job.run()
   read.assert_called_once_with(raw_tool,{'date':DAY},self.scope)

 def test_raw_pulse_replaces_stock_slot_no_fallback_after_dispatch(self):
  raw_tool='get_studio_dated_spo2_raw';self.mcp.tools={TOOL,raw_tool};self.mcp._local.marker=self.marker;self.mcp._local.stamps=self.stamps(1)
  job=health.make_job(self.core,self.mcp,self.mcp.current_scope,'pulse_ox',TOOL)
  with patch.object(self.mcp,'read_bound',return_value=self.raw_pulse()) as call:
   self.assertEqual(job.run().state,'received');call.assert_called_once_with(raw_tool,{'date':DAY},self.scope)
  with patch.object(self.mcp,'read_bound',side_effect=SourceLimited()) as call:
   with self.assertRaises(SourceLimited):job.run()
   call.assert_called_once_with(raw_tool,{'date':DAY},self.scope)

 def test_no_proven_score_not_zero_nor_morning_inference(self):
  result=self.cap(READY,[{**READINESS[0],'score':0},{**READINESS[1],'context':'UNKNOWN_CONTEXT'}]);self.assertEqual(result,{'observed':False,'saved':0})
  self.assertIsNone(self.local_readiness())

 def test_generation_and_scope_changed_fail_closed(self):
  self.cap(TOOL,PULSE);self.mcp.ratio_generation=2
  with self.assertRaises(ValueError):self.cap(TOOL,{**PULSE,'avg_spo2_percent':99},offset=10)
  self.assertEqual(self.local_pulse()['data'][0]['average'],96)  # verified retained old same-account data available offline
  self.expected=(self.scope[0],sha256(b'777').hexdigest());self.assertIsNone(self.local_pulse())

 def test_scope_switch_mid_passive_read_does_not_publish(self):
  self.cap(TOOL,PULSE);fake=Mock(side_effect=(self.scope,self.scope,(self.scope[0],sha256(b'777').hexdigest())))
  self.assertIsNone(health.pulse_ox_daily(self.core,DAY,DAY,self.scope,fake,directory=self.folder))

 def test_reopen_and_backup_restore_same_account(self):
  self.cap(TOOL,PULSE);self.cap(READY,READINESS);self.save_night({'skinTemperatureDeviationC':0})
  self.mcp=GarminMcp();self.mcp.configure(self.folder/'guard.json',lambda:self.scope)
  self.assertEqual(self.local_pulse()['data'][0]['average'],96);self.assertEqual(self.local_readiness()['data'][0]['readings'][0]['score'],59);self.assertEqual(self.local_night()['days'][-1]['readings']['temperature']['value'],0)
  zpath=self.folder/'shards.zip'
  with ZipFile(zpath,'w') as z:
   for name,data in archive.iter_backup_entries(self.folder,self.db,self.scope,zone=TZ):z.writestr(name,data)
  dest=self.folder/'restore';dest.mkdir();db2=dest/'new.sqlite3'
  with closing(sqlite3.connect(db2)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
  scope2=(retention._ref(db2),self.scope[1]);(dest/retention.BIND).write_bytes(retention._binding(db2,scope2[1]))
  archive.restore_entries(zpath,dest,db2,scope2,zone=TZ)
  archive.restore_special_entries(zpath,dest,db2,scope2,zone=TZ)
  rows=archive.read_day(dest,db2,scope2,day=DAY,source='pulseOxDaily',zone=TZ)
  self.assertEqual(rows['mcp']['average']['value'],96)

 def test_extended_health_pack_backup_restore_and_old_shards_separate(self):
  raw=self.raw_pulse();self.cap('get_studio_dated_spo2_raw',raw)
  self.cap('get_studio_dated_hrv_raw',{'hrvSummary':{'calendarDate':DAY,'weeklyAvg':50,'status':'BALANCED'}})
  bundle=self.folder/'extended.zip'
  with ZipFile(bundle,'w') as z:
   for name,data in archive.iter_backup_entries(self.folder,self.db,self.scope,zone=TZ):z.writestr(name,data)
  dest=self.folder/'extended-restore';dest.mkdir();db2=dest/'new.sqlite3'
  with closing(sqlite3.connect(db2)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
  scoped=(retention._ref(db2),self.scope[1]);(dest/retention.BIND).write_bytes(retention._binding(db2,scoped[1]))
  archive.restore_entries(bundle,dest,db2,scoped,zone=TZ)
  archive.restore_special_entries(bundle,dest,db2,scoped,zone=TZ)
  archive.restore_health_extended_entries(bundle,dest,db2,scoped,zone=TZ)
  self.assertEqual(archive.read_day(dest,db2,scoped,day=DAY,source='hrv',zone=TZ)['mcp']['hrvWeeklyAvg']['value'],50)
  self.assertEqual(archive.read_day(dest,db2,scoped,day=DAY,source='hrvRaw',zone=TZ)['mcp']['status']['value'],'BALANCED')
  self.assertEqual(len(archive.read_day(dest,db2,scoped,day=DAY,source='pulseOxHourly',zone=TZ)['mcp']['oxygen']['value']),2)

 def test_prior_strict_validator_reads_original_shard_on_rollback(self):
  self.save_night({'nightHeartRate':52})
  legacy=archive._scope(self.folder,self.db,self.scope)/(DAY+'.json');old=legacy.read_bytes()
  self.cap(TOOL,PULSE);self.cap(READY,READINESS)
  self.assertEqual(legacy.read_bytes(),old)
  special=archive._scope(self.folder,self.db,self.scope,archive.SPECIAL_FOLDER)/(DAY+'.json')
  self.assertTrue(special.is_file());self.assertNotEqual(special,legacy)
  # The donor test executes the exact prior module. In the integrated checkout
  # there is no second local worktree dependency; the original strict schema
  # is still used verbatim for the original shard.
  if BASE!=HERE:
   spec=importlib.util.spec_from_file_location('studio_analytics.prior_daily_source_archive',BASE/'studio_analytics/daily_source_archive.py')
   prior=importlib.util.module_from_spec(spec);spec.loader.exec_module(prior)
   original=prior.read_day(self.folder,self.db,self.scope,day=DAY,source='healthStatus',zone=TZ)
   with self.assertRaises(ValueError):prior.read_day(self.folder,self.db,self.scope,day=DAY,source='pulseOxDaily',zone=TZ)
  else:
   self.assertNotIn('pulseOxDaily',archive.FIELDS)
   self.assertNotIn('readinessScores',archive.FIELDS)
   archive._validate(json.loads(legacy.read_bytes()),TODAY,self.scope,TZ,datetime.now(timezone.utc),archive.FIELDS)
   original=self.read('healthStatus')
  self.assertEqual(original['mcp']['nightHeartRate']['value'],52)
  self.assertEqual(self.local_pulse()['data'][0]['average'],96)

 def test_optional_job_uses_same_read_bound_and_exact_empty_never_erases(self):
  self.cap(TOOL,PULSE);self.mcp.tools={TOOL};self.mcp._local.marker=self.marker;self.mcp._local.stamps=self.stamps(1)
  sentinel={'_studioConfirmedEmpty':True,'emptyTool':TOOL,'requestedDate':DAY}
  with patch.object(self.mcp,'read_bound',return_value=sentinel) as call:
   job=health.make_job(self.core,self.mcp,self.mcp.current_scope,'pulse_ox',TOOL)
   self.assertEqual(job.run().state,'empty');call.assert_called_once_with(TOOL,{'date':DAY},self.scope)
  self.assertEqual(self.local_pulse()['data'][0]['average'],96)
  with patch.object(self.mcp,'read_bound',return_value={**sentinel,'requestedDate':'2025-10-25'}):
   with self.assertRaises(ValueError):job.run()
  with patch.object(self.mcp,'read_bound',side_effect=SourceLimited()):
   with self.assertRaises(SourceLimited):job.run()
  with patch.object(self.mcp,'read_bound',return_value={'date':DAY,'hourly_averages':[[1,2]]}):
   self.assertEqual(job.run().state,'deferred')
  self.expected=None
  with patch.object(self.mcp,'read_bound') as call:self.assertEqual(job.run().state,'blocked');call.assert_not_called()

if __name__=='__main__':unittest.main(verbosity=2)
