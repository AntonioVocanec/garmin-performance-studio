from contextlib import contextmanager,closing
from datetime import date,datetime,timezone
from pathlib import Path
import json,os,sqlite3,unittest
from unittest.mock import patch,Mock
from fastapi.testclient import TestClient
import app as web
from studio_analytics import period_archive_retention as r, vo2_dated_archive as v, hill_dated_archive as h
from studio_analytics.load_ratio_history import LoadRatioHistory
from tests.test_vo2_dated_read_only import LocalArchiveFixture
import test_r6_vo2_identity as donor

D='2026-03-29'
V='/api/analytics/vo2-history?day='
H='/api/analytics/hill-history?day='

class ScopedConditional(LocalArchiveFixture,unittest.TestCase):
 def setUp(self):
  super().setUp()
  self.hp=self.root/'fixture-hill.json'
  h.store(self.hp,[dict(date='2026-03-26',sourceDate='2026-03-26',scope='account',source=h.MCP,score=61,strength=59,endurance=63)])
  p=patch.object(h,'private_destination',return_value=self.hp);p.start();self.addCleanup(p.stop)
 def no_store(self,resp,code):
  self.assertEqual(resp.status_code,code)
  self.assertEqual(resp.headers['Cache-Control'],'private, no-store')
 def changed_binding(self,owner='b'*64,db=None):
  self.pin.write_bytes(r._binding(db or self.db,owner))
  web.app.state.hill.data={'account':owner}
 def test_exact_conditional_is_date_scoped_private_and_unbound_never_304(self):
  first=self.client.get(V+D);self.no_store(first,200)
  tag=first.headers['etag']
  self.assertNotIn(self.owner,tag)
  with patch.object(v,'read_window',side_effect=AssertionError('304 must not read the annual body')):
   reply=self.client.get(V+D,headers={'If-None-Match':tag});self.no_store(reply,304)
  self.assertEqual(reply.content,b'')
  other=self.client.get(V+'2026-03-28',headers={'If-None-Match':tag})
  self.no_store(other,200);self.assertEqual(other.json()['windowEnd'],'2026-03-28')
  self.assertNotEqual(other.headers['etag'],tag)
  for tag_form in ('W/'+tag,'*',tag+', "other"'):
   self.no_store(self.client.get(V+D,headers={'If-None-Match':tag_form}),200)
  web.app.state.hill.data={'account':'b'*64}
  no=self.client.get(V+D,headers={'If-None-Match':tag});self.no_store(no,503)
  self.assertNotIn('58.5',no.text);self.assertNotIn('etag',no.headers)
 def test_profile_reprovision_same_file_metadata_must_not_accept_old_tag(self):
  first=self.client.get(V+D);tag=first.headers['etag']
  before=self.pack.stat()
  # Fault injection of an offline replacement preserving media file metadata.
  # The same inode now contains new synthetic owner B's DIFFERENT point.
  self.put([v._row("2026-03-26",61.5,62,v.NATIVE)])
  os.utime(self.pack,ns=(before.st_atime_ns,before.st_mtime_ns))
  after=self.pack.stat()
  self.assertEqual((after.st_ino,after.st_mtime_ns,after.st_size),(before.st_ino,before.st_mtime_ns,before.st_size))
  self.changed_binding()
  got=self.client.get(V+D,headers={'If-None-Match':tag})
  self.no_store(got,200);self.assertEqual(got.json()['value'],61.5)
  self.assertNotEqual(got.headers['etag'],tag)
  self.assertNotIn('58.5',got.text)
  anew=self.client.get(V+D,headers={'If-None-Match':got.headers['etag']});self.no_store(anew,304)
 def test_same_account_different_studio_binding_does_not_inherit_same_file_tag(self):
  first=self.client.get(V+D);tag=first.headers['etag']
  second_db=self.root/'other-synthetic.sqlite3'
  web.core.ARCHIVE_PATH=second_db
  self.changed_binding(self.owner,second_db)
  got=self.client.get(V+D,headers={'If-None-Match':tag});self.no_store(got,200)
  self.assertNotEqual(got.headers['etag'],tag)
  self.assertEqual(got.json()['value'],58.5)
 def test_binding_switch_between_validation_and_conditional_reply_never_returns_old_304(self):
  tag=self.client.get(V+D).headers['etag']
  original=Path.stat
  once=[]
  def stat(path,*a,**k):
   out=original(path,*a,**k)
   if path==self.pack and not once:
    once.append(True);self.changed_binding()
   return out
  with patch.object(Path,'stat',stat):
   got=self.client.get(V+D,headers={'If-None-Match':tag})
  self.assertEqual(once,[True]);self.no_store(got,503)
  self.assertNotIn('58.5',got.text)
 def test_binding_switch_during_read_does_not_publish_body_from_old_scope(self):
  original=v.read_window
  def read(*a,**k):
   result=original(*a,**k)
   self.changed_binding()
   return result
  with patch.object(v,'read_window',read):
   got=self.client.get(V+D)
  self.no_store(got,503)
  self.assertNotIn('58.5',got.text)
 def test_hill_invalid_pack_and_date_private_and_no_conditional_response(self):
  first=self.client.get(H+D,headers={'If-None-Match':'"foreign"'})
  self.no_store(first,200);self.assertEqual(first.json()['days'][-4]['score'],61)
  self.hp.write_text('{bad',encoding='utf8')
  self.no_store(self.client.get(H+D),503)
  self.no_store(self.client.get(H+'2999-01-01'),422)
  self.no_store(self.client.get(V+'bad'),422)
  self.no_store(self.client.get(V+'2999-01-01'),422)
 def test_hill_binding_switch_during_read_does_not_publish_body_from_old_scope(self):
  original=h.read_window
  def read(*a,**k):
   data=original(*a,**k);self.changed_binding();return data
  with patch.object(h,'read_window',read):
   got=self.client.get(H+D)
  self.no_store(got,503)
  self.assertNotIn('"score":61',got.text)

class OtherPrivateGets(LocalArchiveFixture,unittest.TestCase):
 @contextmanager
 def connection(self):
  with closing(sqlite3.connect(self.db)) as db:
   with db:yield db
 def setUp(self):
  super().setUp()
  p=patch.object(web.core,'archive_connection',self.connection);p.start();self.addCleanup(p.stop)
  with self.connection() as db:
   db.executescript('''CREATE TABLE health_observations(observation_date TEXT,metric TEXT,value REAL,source TEXT,fetched_at TEXT,PRIMARY KEY(observation_date,metric));CREATE TABLE health_fetches(observation_date TEXT,source TEXT,status TEXT,attempted_at TEXT,message TEXT,PRIMARY KEY(observation_date,source));''')
   stamp=datetime.now(timezone.utc).isoformat()
   db.execute('INSERT INTO health_observations VALUES (?,?,?,?,?)',(D,'stress',0,'stress',stamp))
   db.execute('INSERT INTO health_fetches VALUES (?,?,?,?,?)',(D,'stress','available',stamp,None))
  self.upstream=Mock(side_effect=AssertionError('passive GET cannot contact provider'))
  self.ratio=LoadRatioHistory(self.db,lambda:date.fromisoformat(D),self.upstream)
  self.ratio.archive.add(date.fromisoformat(D),0,date.fromisoformat(D),1770000000)
  p=patch.object(web.app.state,'load_ratio_history',self.ratio,create=True);p.start();self.addCleanup(p.stop)
 def test_actual_health_and_ratio_private_until_validation_and_storage_error(self):
  urls=[('/api/analytics/health?start='+D+'&end='+D+'&metrics=stress',200),
        ('/api/analytics/health?start='+D+'&end=2999-01-01&metrics=stress',422),
        ('/api/analytics/health?start=bad&end='+D+'&metrics=stress',422),
        ('/api/analytics/garmin-load-ratio-history?day='+D,200),
        ('/api/analytics/garmin-load-ratio-history?day='+D+'&selected_only=true',200),
        ('/api/analytics/garmin-load-ratio-history?day=2999-01-01',422)]
  for url,code in urls:
   reply=self.client.get(url,headers={'If-None-Match':'"foreign"'})
   self.assertEqual(reply.status_code,code)
   self.assertEqual(reply.headers['cache-control'],'private, no-store')
   if code==200:
    self.assertNotIn('etag',reply.headers)
    if 'metrics=stress' in url:self.assertEqual(reply.json()['rows'][0]['stress'],0)
    else:self.assertEqual(reply.json()['observations'][0]['ratio'],0)
  self.ratio.archive.path.write_text('{bad',encoding='utf8')
  for selected in ('','&selected_only=true'):
   reply=self.client.get('/api/analytics/garmin-load-ratio-history?day='+D+selected)
   self.assertEqual(reply.json()['state'],'archive_error')
   self.assertEqual(reply.headers['cache-control'],'private, no-store')
  with patch.object(web.core,'health_status',return_value={'ok':True,'date':D}):
   ok=self.client.get('/api/health-status?date='+D)
  self.assertEqual(ok.headers['cache-control'],'private, no-store')
  self.upstream.assert_not_called()
 def test_outer_uncaught_500_has_no_private_payload(self):
  # Generic server error emitted outside RequestTiming is not a cacheable
  # personalized representation. Retain the existing generic error contract.
  with patch.object(web.core,'archive_connection',side_effect=sqlite3.OperationalError('PRIVATE_SYNTHETIC_SENTINEL')):
   client=TestClient(web.app,raise_server_exceptions=False)
   try:reply=client.get('/api/analytics/health?start='+D+'&end='+D)
   finally:client.close()
  self.assertEqual(reply.status_code,500)
  self.assertNotIn('PRIVATE_SYNTHETIC_SENTINEL',reply.text)

class HillScorePrivate(unittest.TestCase):
 setUp=donor.HillIdentity.setUp;hillraw=donor.HillIdentity.hillraw;point=donor.HillIdentity.point
 def test_actual_hill_snapshot_and_status_never_store_and_wrong_binding_hides_snapshot(self):
  self.worker.attempt=__import__('time').monotonic()
  with patch.object(web.app.state,'hill',self.worker,create=True):
   client=TestClient(web.app);self.addCleanup(client.close)
   before=self.worker.path.read_bytes()
   for url in ('/api/analytics/hill-score','/api/analytics/hill-score?status_only=true'):
    got=client.get(url,headers={'If-None-Match':'"foreign"'})
    self.assertEqual(got.status_code,200)
    self.assertEqual(got.headers['cache-control'],'private, no-store')
    self.assertNotIn('etag',got.headers)
   (self.folder/r.BIND).write_bytes(r._binding(self.db,'b'*64))
   got=client.get('/api/analytics/hill-score')
   self.assertEqual(got.headers['cache-control'],'private, no-store')
   self.assertIsNone(got.json()['snapshot'])
   self.assertEqual(self.worker.path.read_bytes(),before)
