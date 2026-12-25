"""Actual ASGI routes; isolated source shards, synthetic legacy data, no lifespan/network."""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from hashlib import sha256
from threading import RLock
from types import SimpleNamespace
from unittest.mock import patch, Mock
from contextlib import closing
from zoneinfo import ZoneInfo
import sqlite3, json, unittest, time, socket, sys

from fastapi.testclient import TestClient
import server
from app import app
from garmin_mcp_source import GarminMcp
from studio_analytics import daily_source_archive as archive, period_archive_retention as retention
from studio_analytics import native_performance_history as native

DAY=date(2025,10,26); TZ=ZoneInfo('Europe/Zagreb')

class RichPassiveTests(unittest.TestCase):
 def setUp(self):
  tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup);self.folder=Path(tmp.name)
  self.db=self.folder/'synth.sqlite3'
  with closing(sqlite3.connect(self.db)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
  self.scope=(retention._ref(self.db),sha256(b'666').hexdigest());self.expected=self.scope
  (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.scope[1]))
  self.mcp=GarminMcp();self.mcp.configure(self.folder/'guard.json',lambda:self.expected);self.mcp.session=object();self.mcp.ratio_generation=1
  self.mcp._owner=(self.mcp.session,1,self.scope);self.marker=(1,self.scope)
  self.no_net=Mock(side_effect=AssertionError('Network prohibited'))
  original_connect=socket.socket.connect
  def connect(sock,address):
   # Windows asyncio creates its private self-wake socketpair through
   # the fallback implementation. Permit only this exact local call site.
   if sys._getframe(1).f_code.co_name=='_fallback_socketpair' and isinstance(address,tuple) and address[0]=='127.0.0.1':
    return original_connect(sock,address)
   return self.no_net()
  self.enterContext(patch('socket.socket.connect',connect))
  for target in ('socket.socket.connect_ex','socket.create_connection','server._get_garmin_connect_client','server.garmin_get'):
   self.enterContext(patch(target,self.no_net))
  self.addCleanup(self.no_net.assert_not_called)
  for name,value in [('ARCHIVE_PATH',self.db),('LOCAL_TZ',TZ),('GARMIN_MCP_EXECUTABLE','synthetic'),('_data_cache',{}),('iso_today',lambda:DAY),('ENV',{})]:
   self.enterContext(patch.object(server,name,value))
  self.enterContext(patch.object(server.garmin_mcp_source,'client',self.mcp))
  self.enterContext(patch.object(retention,'root',return_value=self.folder))
  self.enterContext(patch.object(self.mcp,'read',self.no_net))
  self.enterContext(patch.object(self.mcp,'read_bound',self.no_net))
  self.readiness=SimpleNamespace(lock=RLock(),data=None,running=False,error=None,read=self.no_net)
  self.enterContext(patch.object(app.state,'readiness',self.readiness,create=True))
  self.client=TestClient(app)
  now=datetime.now(timezone.utc)-timedelta(minutes=30)
  self.when=now.isoformat();self.fetched=(now+timedelta(milliseconds=5)).isoformat()

 def save(self,source,values,day=DAY,producer='mcp'):
  archive.save_day(self.folder,self.db,self.scope,day=str(day),source_date=str(day),source=source,
                   producer=producer,values=values,requested_at=self.when,fetched_at=self.fetched,zone=TZ)

 def get(self,path,force=False):
  p=path+('&' if '?' in path else '?')+'force=true' if force else path
  r=self.client.get(p);self.assertEqual(r.status_code,200);self.assertIn('no-store',r.headers['cache-control'])
  return r.json()

 def test_night_and_skin_exact_foreign_and_force_0_transport(self):
  self.save('healthStatus',{'nightHeartRate':52,'nightHrv':42,'nightRespiration':14.2,'nightSpO2':95,'skinTemperatureDeviationC':0})
  self.save('healthStatus',{'skinTemperatureDeviationC':-0.4},DAY-timedelta(days=1))
  night=self.get('/api/health-status',True)
  self.assertTrue(night['measuredOnly']);self.assertEqual(len(night['days']),56)
  self.assertEqual(night['days'][-1]['readings']['temperature']['value'],0)
  self.assertIsNone(night['days'][-1]['readings']['heart']['low'])
  self.assertIsNone(night['days'][-3]['readings']['temperature']['value'])
  skin=self.get('/api/skin-temperature',True)
  self.assertTrue(skin['_noSourceRead']);self.assertEqual(skin['data']['currentDeviationC'],0)
  self.assertEqual(skin['data']['nightsAvailable'],2);self.assertEqual(skin['data']['medianDeviationC'],-0.2)
  self.assertIsNone(skin['data']['calibrationDays'])
  self.expected=(self.scope[0],sha256(b'other').hexdigest())
  for route in ('/api/health-status','/api/skin-temperature'):
   val=self.get(route,True);self.assertFalse(val['ok']);self.assertNotIn('days',val);self.assertNotIn('data',val)

 def test_missing_night_empty_is_explicit(self):
  for route in ('/api/health-status','/api/skin-temperature','/api/pulse-ox'):
   data=self.get(route,True); self.assertFalse(data['ok']);self.assertTrue(data['_noSourceRead'])
  self.expected=None
  for route in ('/api/health-status','/api/skin-temperature','/api/pulse-ox'):
   self.assertFalse(self.get(route,True)['scopeAvailable'])

 def test_personal_fallback_preserves_actual_source_label(self):
  self.save('healthStatus',{'nightHeartRate':53},producer='personal')
  owner_result=self.get('/api/health-status',True)
  self.assertEqual(owner_result['days'][-1]['producer'],'personal')
  self.assertEqual(owner_result['days'][-1]['readings']['heart']['value'],53)
  self.save('pulseOxDaily',{'average':96},producer='personal')
  self.assertEqual(self.get('/api/pulse-ox')['localMeasurements']['data'][0]['producer'],'personal')
  self.save('healthStatus',{'nightHeartRate':51},producer='mcp')
  self.assertEqual(self.get('/api/health-status')['days'][-1]['producer'],'mcp')
  self.assertEqual(self.get('/api/health-status')['days'][-1]['readings']['heart']['value'],51)

 def test_pulse_day_scalar_no_fabricated_hourly_altitude_or_latest_date(self):
  self.save('pulseOxDaily',{'sleepAverage':94,'latest':{'value':97,'timestampLocal':str(DAY)+'T02:30:00'}})
  payload=self.get('/api/pulse-ox',True);self.assertTrue(payload['measuredOnly']);self.assertEqual(payload['profiles'],[])
  self.assertIsNone(payload['analysis']);rows=payload['localMeasurements']['data']
  self.assertEqual(rows[0]['sleepAverage'],94);self.assertNotIn('average',rows[0]);self.assertEqual(rows[0]['latest']['timestampLocal'],str(DAY)+'T02:30:00')
  self.assertFalse(payload['localMeasurements']['hourlyAvailable']);self.assertFalse(payload['localMeasurements']['altitudeAvailable'])
  self.expected=None
  self.assertFalse(self.get('/api/pulse-ox')['ok'])

 def test_raw_hourly_passive_route_preserves_dst_without_analysis(self):
  first=int(datetime(2025,10,26,2,0,tzinfo=TZ,fold=0).timestamp()*1000)
  second=int(datetime(2025,10,26,2,0,tzinfo=TZ,fold=1).timestamp()*1000)
  self.save('pulseOxHourly',{'oxygen':[{'timestamp':first,'value':93},{'timestamp':second,'value':96}]})
  data=self.get('/api/pulse-ox',True)
  self.assertTrue(data['measuredOnly']);self.assertEqual(data['measuredThrough'],str(DAY));self.assertIsNone(data['analysis'])
  self.assertTrue(data['localMeasurements']['hourlyAvailable']);self.assertFalse(data['localMeasurements']['altitudeAvailable'])
  self.assertEqual(len(data['profiles'][0]['hours']),25)
  self.assertEqual([x['spo2'] for x in data['profiles'][0]['hours'] if x['spo2'] is not None],[93,96])
  self.assertIsNone(data['profiles'][0]['average']);self.assertTrue(all(x['elevation'] is None for x in data['profiles'][0]['hours']))
  self.expected=None
  self.assertFalse(self.get('/api/pulse-ox',True)['ok'])

 def test_cache_unbound_rejected_and_bound_rich_preserved_separately(self):
  self.save('pulseOxDaily',{'average':95})
  old=dict(ok=True,analysis={'end':str(DAY),'earlier':[],'native':{'date':str(DAY),'meters':123}},profiles=[{'date':str(DAY),'hours':[{'hour':2,'spo2':98}],'average':98}])
  key=f'pulse-ox:{DAY}';now=time.monotonic()
  server._data_cache[key]=(now,old,now)
  self.assertTrue(self.get('/api/pulse-ox')['measuredOnly'])  # RAM alone is not binding proof.
  server._data_cache[key]=(now,{**old,'_mcpProducer':self.marker},now)
  result=self.get('/api/pulse-ox',True)
  self.assertEqual(result['analysis'],old['analysis']);self.assertEqual(result['profiles'],old['profiles'])
  self.assertEqual(result['localMeasurements']['data'][0]['average'],95)
  self.assertNotIn('_mcpProducer',result)
  self.mcp.ratio_generation=2
  self.assertTrue(self.get('/api/pulse-ox')['measuredOnly'])

 def test_readiness_legacy_snapshot_preserved_no_native_get_and_no_cross_mix(self):
  legacy={'syncedAt':self.when,'days':[{'date':str(DAY),'readings':[{'score':77}]}],'runna':{'upcoming':[]}}
  self.readiness.data=legacy
  self.save('readinessScores',{'readings':[{'timestampLocal':str(DAY)+'T06:31:00','context':'AFTER_WAKEUP_RESET','score':59}]})
  payload=self.get('/api/analytics/training-readiness',True)
  self.assertEqual(payload['snapshot'],legacy);self.assertEqual(payload['snapshotSource'],'legacy-local');self.assertTrue(payload['scopeAvailable'])
  v=payload['localMeasurements'];self.assertFalse(v['utcTimestampsKnown']);self.assertFalse(v['primaryTrackerKnown'])
  self.assertEqual(v['data'][0]['readings'][0]['score'],59);self.assertNotIn('recovery',v['data'][0]['readings'][0])
  for scope in (None,(self.scope[0],sha256(b'other').hexdigest())):
   self.expected=scope
   other=self.get('/api/analytics/training-readiness',True)
   self.assertIsNone(other['snapshot']);self.assertIsNone(other['snapshotSource']);self.assertIsNone(other['localMeasurements'])
   self.assertFalse(other['scopeAvailable']);self.assertEqual(self.readiness.data,legacy)
  with patch.object(server,'GARMIN_MCP_EXECUTABLE',''),patch.object(self.readiness,'read',return_value={'snapshot':legacy}):
   self.assertEqual(self.get('/api/analytics/training-readiness',True)['snapshot'],legacy)

 def test_tolerance_richer_native_exact_and_reported_separate(self):
  self.save('runningToleranceReportedKm',{'acuteToleranceKm':12.35,'acuteImpactLoadKm':0,'acuteDistanceKm':9})
  # The private snapshot must live outside the simulated checkout even
  # when the test runner isolates all TEMP directories beneath the worktree.
  self.enterContext(patch.object(server,'ROOT',self.folder/'checkout'))
  private=self.folder/'native.json'
  private.write_text(json.dumps({'version':1,'source':native.SOURCE,'scope':'garmin-account','through':str(DAY),'metrics':{'endurance':{},'tolerance':{str(DAY):{'acuteTolerance':12345.678}}}}),encoding='utf-8')
  with patch.dict('os.environ',{'GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH':str(private),'GARMIN_STUDIO_NATIVE_PERFORMANCE_OBSERVE':'0'}):
   url='/api/analytics/native-performance-history?metric=tolerance&day='+str(DAY)
   original=private.read_bytes();data=self.get(url)
   self.assertEqual(data['rows'][0]['acuteToleranceKm'],12.345678)
   local=data['mcpReportedKm'];self.assertEqual(local['resolutionKm'],.01)
   self.assertEqual(local['rows'][0]['acuteToleranceKm'],12.35);self.assertEqual(local['rows'][0]['acuteImpactLoadKm'],0)
   self.assertNotIn('usedPercent',local['rows'][0]);self.assertEqual(private.read_bytes(),original)
   self.assertEqual(data['legacySource'],'legacy-local');self.assertTrue(data['scopeAvailable'])
   for scope in (None,(self.scope[0],sha256(b'other').hexdigest())):
    self.expected=scope;hidden=self.get(url)
    self.assertIsNone(hidden['mcpReportedKm']);self.assertEqual(hidden['rows'],[]);self.assertIsNone(hidden['snapshotThrough']);self.assertFalse(hidden['scopeAvailable']);self.assertEqual(private.read_bytes(),original)
   with patch.object(server,'GARMIN_MCP_EXECUTABLE',''):
    self.assertEqual(self.get(url)['rows'],data['rows'])

 def test_legacy_night_hrv_separate_current_pin_only_and_no_day_conflation(self):
  with closing(sqlite3.connect(self.db)) as db:
   db.execute('CREATE TABLE health_observations(observation_date TEXT,metric TEXT,value REAL,source TEXT,fetched_at TEXT)')
   db.execute('CREATE TABLE health_fetches(observation_date TEXT,source TEXT,status TEXT,attempted_at TEXT,message TEXT)')
   previous=str(DAY-timedelta(days=1));older=str(DAY-timedelta(days=90))
   db.executemany('INSERT INTO health_observations VALUES (?,?,?,?,?)',[
    (previous,'hrv',71,'hrv',self.fetched),(older,'hrv',69,'hrv',self.fetched),
    (previous,'restingHeartRate',39,'dailySummaries',self.fetched),
    (previous,'dayRespiration',12.1,'dailySummaries',self.fetched),
    (previous,'daySpO2',98,'dailySummaries',self.fetched),
    (str(DAY),'hrv',88,'unknown-source',self.fetched)])
   db.commit()
  self.save('healthStatus',{'nightHeartRate':52,'nightRespiration':13.0,'nightHrv':42})
  data=self.get('/api/health-status',True)
  self.assertTrue(data['measuredOnly']);self.assertFalse(data['baselinesAvailable'])
  self.assertEqual(data['days'][-1]['readings']['respiration']['value'],13)
  self.assertEqual(data['days'][-1]['readings']['hrv']['value'],42)
  self.assertTrue(all(v['value'] is None for v in data['days'][-2]['readings'].values()))
  earlier=data['legacyNightHrv'];self.assertEqual(earlier['source'],'legacy-local');self.assertFalse(earlier['profileBound'])
  self.assertEqual([r['date'] for r in earlier['rows']],[older,previous])
  self.assertEqual([r['value'] for r in earlier['rows']],[69,71])
  older_only=self.get('/api/health-status?date='+previous)
  self.assertFalse(older_only['ok']);self.assertTrue(older_only['scopeAvailable'])
  self.assertEqual(len(older_only['legacyNightHrv']['rows']),2)
  before=self.db.read_bytes()
  for scope in (None,(self.scope[0],sha256(b'other').hexdigest())):
   self.expected=scope
   hidden=self.get('/api/health-status',True)
   self.assertNotIn('legacyNightHrv',hidden);self.assertNotIn('days',hidden);self.assertFalse(hidden['scopeAvailable'])
  self.assertEqual(self.db.read_bytes(),before)

 def test_daily_spo2_mixed_bound_legacy_preserves_7_28_90_365_and_foreign_gate(self):
  with closing(sqlite3.connect(self.db)) as db:
   db.execute('CREATE TABLE health_observations(observation_date TEXT,metric TEXT,value REAL,source TEXT,fetched_at TEXT)')
   db.execute('CREATE TABLE health_fetches(observation_date TEXT,source TEXT,status TEXT,attempted_at TEXT,message TEXT)')
   db.executemany('INSERT INTO health_observations VALUES (?,?,?,?,?)',[
    (str(DAY-timedelta(days=i)),'daySpO2',96,'dailySummaries',self.fetched) for i in range(205)])
   db.commit()
  self.save('dailySummaries',{'daySpO2':97},DAY)
  self.save('dailySummaries',{'daySpO2':95},DAY-timedelta(days=1),producer='personal')
  def read(n):
   result=self.client.get('/api/analytics/health',params={'start':str(DAY-timedelta(days=n-1)),'end':str(DAY),'metrics':'daySpO2'})
   self.assertEqual(result.status_code,200);return result.json()
  for n,want in ((7,7),(28,28),(90,90),(365,205)):
   data=read(n)
   self.assertEqual(data['coverage']['daySpO2']['days'],want)
   self.assertTrue(data['coverage']['daySpO2']['scopeAvailable'])
   self.assertEqual(data['rows'][-1]['observations']['daySpO2']['source'],'mcp:dailySummaries')
   self.assertEqual(data['rows'][-2]['observations']['daySpO2']['source'],'personal:dailySummaries')
   self.assertFalse(data['rows'][-3]['observations']['daySpO2']['profileBound'])
  before=self.db.read_bytes()
  for scope in (None,(self.scope[0],sha256(b'other').hexdigest())):
   self.expected=scope
   data=read(365);self.assertFalse(data['coverage']['daySpO2']['scopeAvailable'])
   self.assertEqual(data['coverage']['daySpO2']['days'],0);self.assertTrue(all(r['daySpO2'] is None for r in data['rows']))
  self.assertEqual(self.db.read_bytes(),before)

if __name__=='__main__':unittest.main(verbosity=2)
