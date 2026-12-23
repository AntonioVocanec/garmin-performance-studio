import json,sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from contextlib import contextmanager,closing
from unittest import TestCase
from unittest.mock import patch
from fastapi.testclient import TestClient
import app


class LocalOnlyComparison(TestCase):
 def setUp(self):
  tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup)
  self.db=Path(tmp.name)/'offline-synthetic.sqlite3'
  with closing(sqlite3.connect(self.db)) as db:
   db.executescript('''CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT,sport TEXT,is_run INTEGER,
          distance_meters REAL,duration_seconds REAL,pace_seconds_per_km REAL,average_heart_rate REAL,training_load REAL,elevation_gain REAL);
       CREATE TABLE analytics_activity_snapshots(activity_id TEXT,data_json TEXT,fetched_at TEXT);''')
   db.executemany("INSERT INTO activities VALUES(?,?,?,?,?,?,?,?,?,?,?)",[
      ('141','2026-12-19','A test','running',1,6000,1800,300,142,50,0),
      ('142','2026-07-11','B test','running',1,6050,1810,299,140,51,10)])
   db.execute("INSERT INTO analytics_activity_snapshots VALUES(?,?,?)",
      ('141',json.dumps({'date':'2026-12-19T10:01:00','averageCadence':169}), '2026-12-19'))
   db.commit()
  self.app=TestClient(app.app)
 @contextmanager
 def archive(self):
  with closing(sqlite3.connect(self.db.as_uri()+'?mode=ro',uri=True)) as conn:
   conn.execute('PRAGMA query_only=ON'); yield conn
 def post(self,ids=None):
  return self.app.post('/api/analytics/running-comparison',json={'activityIds':ids or ['141','142']})
 def test_historical_anchor_normalizes_only_unmeasured_average_hr_and_pace(self):
  with closing(sqlite3.connect(self.db)) as db:
   db.execute('CREATE TABLE analytics_activity_coverage(activity_date TEXT PRIMARY KEY, complete INTEGER, fetched_at TEXT)')
   db.execute("UPDATE activities SET pace_seconds_per_km=0,average_heart_rate=0,elevation_gain=0 WHERE activity_id='142'")
   db.commit()
  never=AssertionError('Use the local archive only')
  with (patch.object(app.core,'archive_connection',self.archive),
        patch.object(app.core,'cached_activity_sources',return_value=None),
        patch.object(app.core,'safe_call',side_effect=never),
        patch.object(app.core,'_get_garmin_connect_client',side_effect=never)):
   for identifier,hr,pace in [('142',None,None),('141',142,300)]:
    result=self.app.get('/api/analytics/running-history/'+identifier)
    self.assertEqual(result.status_code,200);history=result.json();anchor=history['anchor']
    self.assertEqual((anchor['avgHeartRate'],anchor['paceSecondsPerKm'],anchor['elevationGain']),(hr,pace,0))
    self.assertEqual(history['missingAnchorFields'], ['avgHeartRate','paceSecondsPerKm'] if hr is None else [])
 def test_nonpositive_pulse_and_pace_do_not_create_impossible_differences(self):
  with closing(sqlite3.connect(self.db)) as db:
   db.execute("UPDATE activities SET pace_seconds_per_km=0,average_heart_rate=0,distance_meters=0,duration_seconds=0,elevation_gain=0 WHERE activity_id='142'")
   db.execute("UPDATE analytics_activity_snapshots SET data_json=? WHERE activity_id='141'",(json.dumps({'averagePower':0}),))
   db.commit()
  never=AssertionError('Use the local archive only')
  with (patch.object(app.core,'archive_connection',self.archive),
        patch.object(app.core,'cached_activity_sources',return_value=None),
        patch.object(app.core,'safe_call',side_effect=never),
        patch.object(app.core,'_get_garmin_connect_client',side_effect=never)):
   listed=self.app.get('/api/analytics/activities',params={'start':'2026-07-01','end':'2026-12-19'})
   self.assertEqual(listed.status_code,200)
   rows={r['id']:r for r in listed.json()['items']}
   self.assertIsNone(rows['142']['avgHeartRate'])
   self.assertIsNone(rows['142']['paceSecondsPerKm'])
   for ids in (['141','142'],['142','141']):
    response=self.post(ids);self.assertEqual(response.status_code,200)
    by_id={r['id']:r for r in response.json()['runs']}
    self.assertEqual([by_id['142'][k] for k in ('distanceMeters','durationSeconds','elevationGain')],[0,0,0])
    self.assertEqual(by_id['141']['averagePower'],0)
    for k in ('avgHeartRate','paceSecondsPerKm'):
     self.assertIsNone(by_id['142'][k]);self.assertIsNone(by_id['142']['differences'][k])
     self.assertIsNone(by_id[ids[1]]['differences'][k])
    self.assertEqual([by_id['141']['avgHeartRate'],by_id['141']['paceSecondsPerKm']],[142,300])
 def test_older_reference_with_no_measured_pulse_never_produces_a_suggested_pulse_difference(self):
  with closing(sqlite3.connect(self.db)) as db:
   db.execute('CREATE TABLE analytics_activity_coverage(activity_date TEXT PRIMARY KEY, complete INTEGER, fetched_at TEXT)')
   db.execute("UPDATE activities SET average_heart_rate=0,pace_seconds_per_km=0 WHERE activity_id='142'")
   db.commit()
  never=AssertionError('Use the local archive only')
  before=self.db.read_bytes()
  with (patch.object(app.core,'archive_connection',self.archive),
        patch.object(app.core,'cached_activity_sources',return_value=None),
        patch.object(app.core,'safe_call',side_effect=never),
        patch.object(app.core,'_get_garmin_connect_client',side_effect=never)):
   listed=self.app.get('/api/analytics/activities',params={'start':'2026-12-01','end':'2026-12-19','reference':'142'})
   self.assertEqual(listed.status_code,200)
   rows=listed.json()['suggestions'];self.assertEqual([x['id'] for x in rows],['141'])
   self.assertIsNone(rows[0]['heartRateDifference'])
   self.assertAlmostEqual(rows[0]['distanceDifferencePercent'],(6000/6050-1)*100)
  self.assertEqual(before,self.db.read_bytes())
 def test_actual_registered_default_uses_local_archive_without_fetch_or_write(self):
  before=self.db.read_bytes()
  never=AssertionError('Normal comparison must not make any calls to the provider or paid AI')
  with (patch.object(app.core,'archive_connection',self.archive),
        patch.object(app.core,'cached_activity_sources',return_value=None) as cache,
        patch.object(app.core,'safe_call',side_effect=never) as provider,
        patch.object(app.core,'_get_garmin_connect_client',side_effect=never) as sdk):
   result=self.post()
   self.assertEqual(result.status_code,200)
   self.assertEqual(result.headers['cache-control'],'private, no-store')
   data=result.json()
   self.assertEqual([r['id'] for r in data['runs']],['141','142'])
   self.assertEqual(data['runs'][0]['averageCadence'],169)
   self.assertEqual(data['runs'][0]['elevationGain'],0)
   self.assertIsNone(data['runs'][1].get('averageCadence'))
   self.assertTrue(all(r['detailSource']['kind']=='local-summary' and not r['trace'] for r in data['runs']))
   self.assertEqual(cache.call_count,2);provider.assert_not_called();sdk.assert_not_called()
   self.assertEqual(self.post(['141','141']).status_code,422)
  self.assertEqual(self.db.read_bytes(),before)
 def test_preserve_exact_existing_cached_trace_and_metrics_but_not_foreign_or_wrong_day(self):
  # All response data and persisted rows in this test are manufactured.
  def cached(paths):
   key=paths['summary'][0].split('/')[-1]
   day={'141':'2026-12-19','142':'2026-07-12'}[key] # deliberately not 11 July for B
   return {'summary':{'ok':True,'data':{'activityId':key,'summaryDTO':{'startTimeLocal':day+'T10:01:00'}}},
      'chart':{'ok':True,'data':{'activityId':key}}}
  def align(run,summary,chart,*args,trace_out):
   self.assertEqual(run['id'],'141')
   trace_out.extend([{'elapsedSeconds':21,'bpm':142}])
  never=AssertionError('No remote call while using authenticated existing cache')
  with (patch.object(app.core,'archive_connection',self.archive),
        patch.object(app.core,'cached_activity_sources',side_effect=cached),
        patch.object(app.core,'normalize_activity_details',return_value={'averageCadence':175,'averagePower':242}),
        patch.object(app.core,'safe_call',side_effect=never) as provider,
        patch('studio_analytics.pace_pulse.compare_session',side_effect=align) as normalized):
   response=self.post()
   self.assertEqual(response.status_code,200)
   a,b=response.json()['runs']
   self.assertEqual(a['averageCadence'],169) # don't replace already archived measurement
   self.assertEqual(a['averagePower'],242)
   self.assertEqual(a['detailSource']['kind'],'local-cache')
   self.assertEqual(len(a['trace']),1)
   self.assertEqual(b['detailSource']['kind'],'local-summary')
   self.assertEqual(b['trace'],[])
   self.assertIsNone(b.get('averagePower'))
   normalized.assert_called_once();provider.assert_not_called()

