from datetime import date,timedelta,timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import threading,time
from types import SimpleNamespace
import unittest
from unittest.mock import Mock,patch
from fastapi.testclient import TestClient
import app as application
from studio_analytics import period_archive_retention as r, vo2_dated_archive as v, hill_dated_archive as h
from studio_analytics.hill_sync import HillSync
import test_activity_vo2 as activity_fixture

class HillIdentity(unittest.TestCase):
 def setUp(self):
  tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup);self.folder=Path(tmp.name)
  self.db=self.folder/'synth.sqlite3';self.day=date(2026,3,10)
  self.api=Mock(profile_id=301)
  self.core=Mock(ARCHIVE_PATH=self.db,LOCAL_TZ=timezone.utc,_garmin_connect_api_lock=threading.RLock())
  self.core.iso_today.side_effect=lambda:self.day;self.core._get_garmin_connect_client.return_value=self.api
  self.core._cooldown.return_value=0
  self.api.get_hill_score.return_value=self.hillraw(self.day)
  self.api.get_max_metrics_range.return_value=[self.point(self.day,51)]
  self.api.get_activities_by_date.return_value=[]
  self.worker=HillSync(self.core);self.worker.activity_recovery_enabled=False
  self.vo=self.folder/'dated-vo2.json';self.hp=self.folder/'dated-hill.json'
  for obj,name,val in [(r,'root',self.folder),(v,'private_destination',self.vo),(h,'private_destination',self.hp)]:
   p=patch.object(obj,name,return_value=val);p.start();self.addCleanup(p.stop)
  self.worker._run()
  self.assertIsNone(self.worker.error)
  self.assertEqual(self.worker.data['days'][-1]['vo2'],51)
  r.stage_binding(self.folder,self.db,self.worker.data)
  v.store(self.vo,v.from_cached_hill(self.worker.data))
  h.store(self.hp,h.from_cached_hill(self.worker.data))
  self.old=self.worker.path.read_bytes()
  self.old_archive=self.vo.read_bytes()
 def hillraw(self,day):
  return dict(userProfilePK=301,hillScoreDTOList=[dict(calendarDate=str(day),overallScore=34,userProfilePK=301)])
 def point(self,day,value,**kwargs):
  return dict(generic=dict(calendarDate=str(day),vo2MaxValue=value,**kwargs))
 def route(self):
  # Actual passive route, no lifespan and no new provider call while obtaining prior snapshot.
  self.worker.attempt=time.monotonic()
  with patch.object(application.app.state,'hill',self.worker,create=True):
   with patch.object(self.core,'iso_today',return_value=self.day):
    response=TestClient(application.app).get('/api/analytics/hill-score')
  self.assertEqual(response.status_code,200);return response.json()
 def test_foreign_nested_vo2_rejected_before_hill_api_representation(self):
  self.api.get_max_metrics_range.return_value=[self.point(self.day,79,userProfileId=302)]
  self.worker._run()
  out=self.route()
  self.assertEqual(out['snapshot']['days'][-1]['vo2'],51)
  self.assertTrue(out['issues'] or out['stale'])
  self.assertEqual(self.vo.read_bytes(),self.old_archive)
 def test_mixed_hill_owner_not_published_or_archived(self):
  self.api.get_hill_score.return_value=dict(userProfilePK=301,hillScoreDTOList=[
    dict(calendarDate=str(self.day),overallScore=88,ownerId=302,primaryTrainingDevice=True)])
  self.worker._run()
  self.assertIsNotNone(self.worker.error)
  self.assertEqual(self.worker.path.read_bytes(),self.old)
  self.assertEqual(self.route()['snapshot']['days'][-1]['score'],34)
 def test_after_return_identity_change_does_not_replace_confirmed_snapshot(self):
  def reply(*a,**k):
   self.api.profile_id=302;return [self.point(self.day,79)]
  self.api.get_max_metrics_range.side_effect=reply
  self.worker._run()
  self.assertEqual(self.worker.path.read_bytes(),self.old)
  self.assertEqual(self.vo.read_bytes(),self.old_archive)
  self.assertEqual(self.route()['snapshot']['days'][-1]['vo2'],51)
 def test_unavailable_session_cannot_publish_new_confirmed_vo2(self):
  self.api.profile_id=None
  self.api.get_max_metrics_range.return_value=[self.point(self.day,79)]
  self.worker._run()
  self.assertEqual(self.worker.path.read_bytes(),self.old)
 def test_rollover_retains_oldest_requested_day_with_own_date(self):
  requested=self.day
  oldest=requested-timedelta(days=89)
  self.api.get_hill_score.return_value=dict(userProfilePK=301,hillScoreDTOList=[dict(calendarDate=str(oldest),overallScore=40)])
  self.api.get_max_metrics_range.return_value=[self.point(oldest,52)]
  def reply(*a,**k):self.day+=timedelta(days=1);return []
  self.api.get_activities_by_date.side_effect=reply
  self.worker._run()
  self.assertEqual(self.worker.data['end'],str(requested))
  self.assertEqual(v._load(self.vo)[str(oldest)]['value'],52)
  self.assertEqual(v._load(self.vo)[str(requested)]['value'],51)
  self.assertEqual(h._load(self.hp)[str(oldest)]['score'],40)
  self.assertNotIn(str(self.day),v._load(self.vo))
  out=self.route();self.assertTrue(out['stale']);self.assertEqual(out['snapshot']['end'],str(requested))

 def test_without_binding_stale_unverified_previous_cache_cannot_block_valid_native(self):
  (self.folder/r.BIND).unlink()
  self.worker.data=dict(self.worker.data,account=sha256(b'302').hexdigest(),
                        datedSourceVerified={'hill':False,'vo2':False},vo2LastSuccess=99)
  self.api.get_max_metrics_range.return_value=[self.point(self.day,52,userProfilePK=301)]
  self.worker._run()
  self.assertIsNone(self.worker.error)
  self.assertEqual(self.worker.data['account'],sha256(b'301').hexdigest())
  self.assertEqual(self.worker.data['days'][-1]['vo2'],52)
  self.assertNotEqual(self.worker.data['vo2LastSuccess'],99)
  self.assertEqual(self.vo.read_bytes(),self.old_archive)
 def test_new_binding_during_list_read_defers_recovery_and_never_displays_old_owner(self):
  self.worker.activity_recovery_enabled=True
  self.worker._recover_activity_list=Mock()
  def reply(*a,**k):
   (self.folder/r.BIND).write_bytes(r._binding(self.db,sha256(b'302').hexdigest()))
   return []
  self.api.get_activities_by_date.side_effect=reply
  self.worker._run()
  self.worker._recover_activity_list.assert_not_called()
  self.assertEqual(self.worker.path.read_bytes(),self.old)
  self.assertEqual(self.vo.read_bytes(),self.old_archive)
  out=self.route()
  self.assertTrue(out['stale'])
  self.assertIsNone(out['snapshot'])
 def test_wrong_profile_unseen_day_never_seeded_even_without_old_value(self):
  earlier=self.day-timedelta(days=1)
  self.api.get_max_metrics_range.return_value=[self.point(earlier,79,ownerId=302)]
  self.worker._run()
  out=self.route()
  self.assertIsNone(out['snapshot']['days'][-2]['vo2'])
  self.assertEqual(out['snapshot']['days'][-1]['vo2'],51)
  self.assertEqual(self.vo.read_bytes(),self.old_archive)
 def test_unchanged_confirmed_owner_valid_new_day_works(self):
  self.day+=timedelta(days=1)
  self.api.get_max_metrics_range.return_value=[self.point(self.day,52,userProfilePK=301)]
  self.api.get_hill_score.return_value=self.hillraw(self.day)
  self.worker._run()
  self.assertEqual(self.worker.data['days'][-1]['vo2'],52)
  self.assertEqual(v._load(self.vo)[str(self.day)]['value'],52)
  self.assertEqual(v._load(self.vo)[str(self.day-timedelta(days=1))]['value'],51)
  self.assertIsNone(self.worker.error)
 def test_clock_rollback_never_publishes_reserved_future_window(self):
  def reply(*a,**k):
   self.day-=timedelta(days=1);return []
  self.api.get_activities_by_date.side_effect=reply
  self.worker._run()
  self.assertEqual(self.worker.path.read_bytes(),self.old)
  self.assertEqual(self.vo.read_bytes(),self.old_archive)
  self.assertIsNotNone(self.worker.error)

class TargetedIdentity(unittest.TestCase):
 # Reuse setUp/request methods, not old test discovery; explicit run context.
 setUp=activity_fixture.RunDayTests.setUp;start=activity_fixture.RunDayTests.start;check=activity_fixture.RunDayTests.check;db=activity_fixture.RunDayTests.db;send=activity_fixture.RunDayTests.send
 def test_session_identity_changes_during_dated_fetch(self):
  before=self.dest.read_bytes()
  def late(*args,**kwargs):
   self.api.profile_id=302
   return [dict(generic=dict(calendarDate=self.day,vo2MaxValue=79))]
  self.read.side_effect=late
  job=self.check()
  self.assertEqual(job['status'],'error')
  self.assertEqual(self.dest.read_bytes(),before)
  self.assertEqual(self.read.call_count,1)
 def test_already_protected_binding_change_preserves_prior(self):
  before=self.dest.read_bytes()
  def late(*a,**k):
   self.hill.data['account']=sha256(b'302').hexdigest()
   return [self.point]
  self.read.side_effect=late
  self.assertEqual(self.check()['status'],'error')
  self.assertEqual(self.dest.read_bytes(),before)
 def test_real_native_same_account_previous_day_replies_as_original_day(self):
  self.core.iso_today=lambda:date.fromisoformat(self.day)
  def late(*a,**k):
   self.core.iso_today=lambda:date.fromisoformat(self.day)+timedelta(days=1)
   return [self.point]
  self.read.side_effect=late
  self.assertEqual(self.check()['status'],'confirmed')
  self.assertIn(self.day,v._load(self.dest))
  self.assertNotIn(str(self.core.iso_today()),v._load(self.dest))
