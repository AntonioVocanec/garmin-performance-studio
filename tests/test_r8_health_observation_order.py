from contextlib import contextmanager,closing
from datetime import date,datetime,timedelta,timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import sqlite3,unittest
from threading import Event,Thread
from studio_analytics import health
from unittest.mock import patch
from fastapi.testclient import TestClient
import app as web
import server as core
from studio_analytics.health import store_results,store_observations

DAY=date(2025,1,1)
D=str(DAY)
SEED='2025-01-03T10:00:00Z'

class HealthOrder(unittest.TestCase):
 def setUp(self):
  tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup);self.path=Path(tmp.name)/'synthetic.sqlite3'
  with self.connection() as db:
   db.executescript('''CREATE TABLE health_observations (observation_date TEXT NOT NULL,metric TEXT NOT NULL,value REAL NOT NULL,source TEXT NOT NULL,fetched_at TEXT NOT NULL,PRIMARY KEY(observation_date,metric));
   CREATE TABLE health_fetches (observation_date TEXT NOT NULL,source TEXT NOT NULL,status TEXT NOT NULL,attempted_at TEXT NOT NULL,message TEXT,PRIMARY KEY(observation_date,source));''')
  p=patch.object(core,'archive_connection',self.connection);p.start();self.addCleanup(p.stop)
  p=patch.object(core,'iso_today',return_value=date(2025,1,5));p.start();self.addCleanup(p.stop)
 @contextmanager
 def connection(self):
  with closing(sqlite3.connect(self.path)) as db:
   with db:yield db
 def write(self,stamp,value=None,ok=True,partial=False,message=None,**kwargs):
  store_results(core,{'stress':dict(ok=ok,partial=partial,_fetchedAt=stamp,message=message,**kwargs)},
                DAY,DAY,rows=[dict(date=D,stress=value)])
 def scalar(self):
  with self.connection() as db:
   return db.execute('SELECT value,source,fetched_at FROM health_observations WHERE observation_date=?',(D,)).fetchone()
 def attempt(self):
  with self.connection() as db:
   return db.execute('SELECT status,attempted_at,message FROM health_fetches WHERE observation_date=?',(D,)).fetchone()
 def route(self):
  response=TestClient(web.app).get('/api/analytics/health',params=dict(start=D,end=D,metrics='stress'))
  self.assertEqual(response.status_code,200);return response.json()
 def test_older_offset_response_never_replaces_observation_or_success_coverage(self):
  self.write(SEED,35)
  self.write('2025-01-03T10:30:00+01:00',99)
  self.write('2025-01-03T10:59:59+01:00',None,ok=False,message='synthetic connection failure')
  public=self.route()
  self.assertEqual(public['rows'][0]['stress'],35)
  self.assertEqual(public['rows'][0]['observations']['stress']['fetchedAt'],SEED)
  self.assertEqual(public['coverage']['stress']['fetchedDays'],1)
  self.assertEqual(self.attempt(),('available',SEED,None))
 def test_newer_offset_with_earlier_lexical_text_accepts_measured_zero_not_null(self):
  newer='2025-01-03T09:30:00-01:00'
  self.write(SEED,35)
  self.write(newer,0)
  self.write('2025-01-03T11:00:00+00:00',None)
  public=self.route()
  self.assertEqual(public['rows'][0]['stress'],0)
  self.assertEqual(public['coverage']['stress']['days'],1)
  self.assertEqual(self.scalar(),(0,'stress',newer))
  self.assertEqual(self.attempt()[1],'2025-01-03T11:00:00+00:00')
 def test_equal_utc_instant_retains_unchanged_bytes_and_allows_existing_renormalization(self):
  self.write(SEED,35)
  equivalent='2025-01-03T09:00:00-01:00'
  self.write(equivalent,35)
  self.assertEqual(self.scalar(),(35,'stress',SEED))
  self.assertEqual(self.attempt(),('available',SEED,None))
  self.write(equivalent,36,partial=True,message='synthetic partial')
  self.assertEqual(self.scalar(),(36,'stress',equivalent))
  self.assertEqual(self.attempt(),('partial',equivalent,'synthetic partial'))
  # The identical instant and different normalization still follow the existing contract.
  self.write(equivalent,37)
  self.assertEqual(self.scalar(),(37,'stress',equivalent))
  self.assertEqual(self.attempt(),('available',equivalent,None))
 def test_microsecond_order_not_rounded_to_sqlite_milliseconds(self):
  initial='2025-01-03T10:00:00.000006Z'
  self.write(initial,35)
  self.write('2025-01-03T11:00:00.000005+01:00',99,partial=True)
  self.assertEqual(self.scalar(),(35,'stress',initial))
  self.assertEqual(self.attempt(),('available',initial,None))
  newer='2025-01-03T09:00:00.000007-01:00'
  self.write(newer,0)
  self.assertEqual(self.scalar(),(0,'stress',newer))
  self.assertEqual(self.attempt(),('available',newer,None))
 def test_legacy_invalid_or_future_stamp_repaired_by_valid_observation_not_future_replay(self):
  for legacy in ('2999-01-03T10:00:00Z','2025-01-04T10:00:00','not an instant'):
   with self.subTest(legacy=legacy):
    with self.connection() as db:
     db.execute('DELETE FROM health_observations')
     db.execute('DELETE FROM health_fetches')
     db.execute('INSERT INTO health_observations VALUES (?,?,?,?,?)',(D,'stress',99,'stress',legacy))
     db.execute('INSERT INTO health_fetches VALUES (?,?,?,?,?)',(D,'stress','failed',legacy,'synthetic bad stamp'))
    self.write(SEED,35)
    self.write('2999-01-04T10:00:00Z',99,partial=True)
    self.assertEqual(self.scalar(),(35,'stress',SEED))
    self.assertEqual(self.attempt(),('available',SEED,None))
 def test_standalone_observations_same_order_and_invalid_fetched_at_never_measure(self):
  store_observations(core,D,{'stress':0},'stress',SEED)
  store_observations(core,D,{'stress':99},'stress','2025-01-03T11:00:00+02:00')
  for stamp in ('2999-01-04T10:00:00Z','2025-01-04T10:00:00','bad',None):
   store_observations(core,D,{'stress':88},'stress',stamp)
  store_observations(core,D,{'stress':None},'stress','2025-01-04T10:00:00Z')
  self.assertEqual(self.scalar(),(0,'stress',SEED))
  self.assertEqual(self.route()['rows'][0]['stress'],0)
 def test_future_and_naive_observations_not_inserted_and_invalid_attempt_remains_unknown(self):
  self.write('2999-01-04T10:00:00Z',99)
  self.assertIsNone(self.scalar());self.assertIsNone(self.attempt())
  self.write('2025-01-04T10:00:00',88)
  self.assertIsNone(self.scalar())
  self.assertEqual(self.attempt()[0],'unknown')
  data=self.route()
  self.assertIsNone(data['rows'][0]['stress'])
  self.assertEqual(data['coverage']['stress']['days'],0)

 def test_legacy_invalid_attempt_time_never_confirms_coverage_or_loses_real_zero(self):
  store_observations(core,D,{'stress':0},'stress',SEED)
  now=datetime.now(timezone.utc)
  naive=now.astimezone().replace(tzinfo=None).isoformat()
  cases=(naive,'bad','2999-01-03T10:00:00Z')
  for stamp in cases:
   with self.subTest(stamp=stamp):
    with self.connection() as db:
     db.execute('INSERT OR REPLACE INTO health_fetches VALUES (?,?,?,?,?)',(D,'stress','available',stamp,None))
    out=self.route()
    self.assertEqual(out['rows'][0]['stress'],0)
    self.assertEqual(out['coverage']['stress']['days'],1)
    self.assertTrue(out['coverage']['stress']['stale'])
    self.assertEqual(out['coverage']['stress']['missingDates'],[D])
    self.assertEqual(out['coverage']['stress']['fetchedDays'],0)
 def test_tz_aware_fresh_and_expired_coverage_remain_distinct_from_measurement_count(self):
  store_observations(core,D,{'stress':0},'stress',SEED)
  now=datetime.now(timezone.utc)-timedelta(seconds=5)
  for stamp,stale in [(now.astimezone(timezone(timedelta(hours=5))).isoformat(),False),((now-timedelta(days=2)).isoformat(),True)]:
   with self.connection() as db:
    db.execute('INSERT OR REPLACE INTO health_fetches VALUES (?,?,?,?,?)',(D,'stress','available',stamp,None))
   out=self.route()
   self.assertEqual(out['rows'][0]['stress'],0)
   self.assertEqual(out['coverage']['stress']['fetchedDays'],1)
   self.assertEqual(out['coverage']['stress']['stale'],stale)

 def test_waiting_older_writer_cannot_treat_concurrent_newer_stamp_as_future(self):
  for mode in ('batch','single'):
   with self.subTest(mode=mode):
    registered=Event();errors=[]
    original=health._health_time_order
    def from_waiter(db):
     original(db);registered.set()
    def delayed():
     try:
      if mode=='batch':self.write(SEED,12)
      else:store_observations(core,D,{'stress':12},'stress',SEED)
     except BaseException as e:errors.append(str(e))
    with self.connection() as db,patch.object(health,'_health_time_order',side_effect=from_waiter):
     db.execute('BEGIN IMMEDIATE')
     worker=Thread(target=delayed)
     worker.start()
     try:
      self.assertTrue(registered.wait(2))
      # A separate writer owns the lock, and this timestamp is not in the future
      # when the waiting writer is finally allowed to execute its SQL conflict.
      stamp=datetime.now(timezone.utc).isoformat()
      db.execute('INSERT OR REPLACE INTO health_observations VALUES (?,?,?,?,?)',(D,'stress',0,'stress',stamp))
      db.execute('INSERT OR REPLACE INTO health_fetches VALUES (?,?,?,?,?)',(D,'stress','available',stamp,None))
      db.commit()
     finally:
      db.commit()
      worker.join(5)
     self.assertFalse(worker.is_alive())
     self.assertEqual(errors,[])
    self.assertEqual(self.scalar(),(0,'stress',stamp))
    self.assertEqual(self.attempt(),('available',stamp,None))
