import asyncio,json,threading
from datetime import timedelta
from hashlib import sha256
from pathlib import Path
from unittest import IsolatedAsyncioTestCase
from unittest.mock import Mock,patch
from studio_analytics import hill_sync, period_archive_retention as r, vo2_dated_archive as v, hill_dated_archive as h
import test_r6_vo2_identity as donor
from test_r8_lifecycle import until

class BoundLifecycleQA(IsolatedAsyncioTestCase):
 def setUp(self):
  self.f=donor.HillIdentity();self.f.setUp();self.addCleanup(self.f.doCleanups)
 def configure(self):
  f=self.f;old=f.worker
  prior=f.day;earlier=prior+timedelta(days=1);later=prior+timedelta(days=2)
  f.day=earlier
  entered=threading.Event();release=threading.Event()
  old.activity_recovery_enabled=True
  old._recover_activity_list=Mock()
  def hillraw(start,end):
   result=f.hillraw(end);result['hillScoreDTOList'][0]['overallScore']=77 if end==str(later) else 33
   return result
  def oxygen(start,end,**kw):
   self.assertEqual(kw,{'aggregation':'daily','sport':'running'})
   return [f.point(end,53 if end==str(later) else 55,userProfilePK=301)]
  def listing(start,end):
   if end==str(earlier):
    entered.set()
    if not release.wait(5):raise AssertionError('gate timeout')
   return []
  f.api.get_hill_score.side_effect=hillraw
  f.api.get_max_metrics_range.side_effect=oxygen
  f.api.get_activities_by_date.side_effect=listing
  return old,prior,earlier,later,entered,release
 async def test_true_inflight_source_lock_old_owner_cannot_recover_publish_or_retain_after_close(self):
  f=self.f;old,prior,earlier,later,entered,release=self.configure()
  initial_bytes=old.path.read_bytes();initial_h=h._load(f.hp);initial_v=v._load(f.vo)
  new=None
  try:
   self.assertTrue(old.read(force=True)['refreshing'])
   await until(entered.is_set)
   # This synthetic provider gate is INSIDE _call's actual shared API lock.
   acquired=f.core._garmin_connect_api_lock.acquire(blocking=False)
   if acquired:f.core._garmin_connect_api_lock.release()
   self.assertFalse(acquired)
   await asyncio.wait_for(old.close(),3)
   self.assertTrue(old.running)
   self.assertTrue(old.stopping.is_set())
   f.day=later
   new=hill_sync.HillSync(f.core)
   new.activity_recovery_enabled=True;new._recover_activity_list=Mock()
   checked=f.api.get_hill_score.call_count
   self.assertTrue(new.read(force=True)['refreshing'])
   self.assertTrue(new.running)
   self.assertEqual(f.api.get_hill_score.call_count,checked)
   # Old acquisition completes late; only the new instance may write.
   release.set()
   await until(lambda:not old.running and not new.running)
   old._recover_activity_list.assert_not_called()
   new._recover_activity_list.assert_called_once()
   self.assertEqual(new.data['account'],sha256(b'301').hexdigest())
   self.assertEqual(new.data['end'],str(later))
   disk=json.loads(new.path.read_bytes())
   self.assertEqual(disk['days'][-1]['score'],77)
   self.assertEqual(disk['days'][-1]['vo2'],53)
   self.assertEqual(h._load(f.hp)[str(later)]['score'],77)
   self.assertEqual(v._load(f.vo)[str(later)]['value'],53)
   self.assertEqual(h._load(f.hp)[str(prior)],initial_h[str(prior)])
   self.assertEqual(v._load(f.vo)[str(prior)],initial_v[str(prior)])
   self.assertNotIn(str(earlier),h._load(f.hp))
   self.assertNotIn(str(earlier),v._load(f.vo))
   self.assertNotEqual(new.path.read_bytes(),initial_bytes)
   calls=f.api.get_hill_score.call_count
   self.assertFalse(old.read(force=True)['refreshing'])
   self.assertEqual(f.api.get_hill_score.call_count,calls)
   f.worker=new
   # Direct actual API GET after safe stop, in-process TestClient only.
   out=await asyncio.to_thread(f.route)
   self.assertEqual(out['snapshot']['end'],str(later))
   self.assertEqual(out['snapshot']['days'][-1]['score'],77)
  finally:
   release.set()
   await old.close()
   if new:await new.close()
 async def test_changed_binding_after_bounded_close_withholds_old_profile_and_preserves_bytes(self):
  f=self.f;old,prior,earlier,later,entered,release=self.configure()
  paths=(old.path,f.hp,f.vo)
  initial=[p.read_bytes() for p in paths]
  try:
   self.assertTrue(old.read(force=True)['refreshing'])
   await until(entered.is_set)
   await asyncio.wait_for(old.close(),3)
   self.assertTrue(old.running)
   # Fault injection of a different explicit pin IN ISOLATION; not real reprovisioning.
   (f.folder/r.BIND).write_bytes(r._binding(f.db,sha256(b'302').hexdigest()))
   release.set()
   await until(lambda:not old.running)
   old._recover_activity_list.assert_not_called()
   self.assertEqual([p.read_bytes() for p in paths],initial)
   out=await asyncio.to_thread(f.route)
   self.assertIsNone(out['snapshot'])
   self.assertTrue(out['stale'])
   self.assertFalse(old.read(force=True)['refreshing'])
  finally:
   release.set();await old.close()
