"""Synthetic real producer + ASGI archive: no external source or user data."""
from datetime import date
from hashlib import sha256
from pathlib import Path
import unittest
from unittest.mock import patch, Mock

import app as web
from studio_analytics import period_archive_retention as r, vo2_dated_archive as v
from tests.test_vo2_dated_read_only import LocalArchiveFixture

D=date(2026,3,29)
V='/api/analytics/vo2-history?day='

class ScopedRepresentation(LocalArchiveFixture,unittest.TestCase):
 def setUp(self):
  super().setUp()
  self.sdk=Mock(profile_id=301)
  self.sdk.get_training_status.return_value=None
  self.sdk.get_running_tolerance.return_value=[]
  self.sdk.get_endurance_score.return_value={}
  self.sdk.get_max_metrics_range.return_value=[self.point(63)]
  self.bind_native(301)
  for attr,val in [('ENV',{}),('_get_garmin_connect_client',lambda:self.sdk),('_data_cache',{}),('_source_limits',{}),('_source_requests',{}),('_quota_probes',set())]:
   p=patch.object(web.core,attr,val);p.start();self.addCleanup(p.stop)

 def point(self,value,outer=None,inner=None):
  return {**(outer or {}),'generic':{'calendarDate':str(D),'vo2MaxPreciseValue':value,'vo2MaxValue':round(value),**(inner or {})}}

 def bind_native(self,owner,db=None):
  self.owner=sha256(str(owner).encode()).hexdigest()
  self.pin.write_bytes(r._binding(db or self.db,self.owner))
  web.app.state.hill.data={'account':self.owner}

 def producer(self,fresh=False):
  out=web.core.safe_garmin_training_call(D,force_refresh=fresh)
  return (out.get('data') or {}).get('vo2Max')

 def archive(self,day=D,headers=None):
  return self.client.get(V+str(day),headers=headers or {})

 def test_same_verified_scope_stable_without_owner_or_db_exposure_and_new_revision(self):
  old=self.archive();a=old.json();prod=self.producer()
  token=a['representationScope']
  self.assertRegex(token,r'^[a-f0-9]{64}$')
  self.assertEqual(prod['representationScope'],token)
  self.assertNotEqual(token,self.owner)
  self.assertNotEqual(token,self.bind['archive'])
  self.assertNotIn(str(self.db),old.text)
  self.assertEqual(self.archive(date(2026,3,28)).json()['representationScope'],token)
  stat=self.pack.stat();scope=r._ref(self.db)
  legacy='"'+sha256(f"{scope}:{self.owner}:{D}:{stat.st_dev}:{stat.st_ino}:{stat.st_mtime_ns}:{stat.st_size}".encode()).hexdigest()+'"'
  self.assertEqual(self.archive(headers={'If-None-Match':legacy}).status_code,200)
  with patch.object(v,'read_window',side_effect=AssertionError('304 cannot parse annual archive')):
   reply=self.archive(headers={'If-None-Match':old.headers['etag']})
   self.assertEqual(reply.status_code,304)
  self.put([v._row(str(D),66.54321,67,v.NATIVE)])
  new=self.archive(headers={'If-None-Match':old.headers['etag']})
  self.assertEqual(new.status_code,200)
  self.assertEqual(new.json()['representationScope'],token)
  self.assertEqual(new.json()['value'],66.54321)

 def test_cached_native_a_never_acquires_new_b_scope(self):
  a=self.producer()
  token_a=self.archive().json()['representationScope']
  self.assertEqual(a['representationScope'],token_a)
  calls=self.sdk.get_max_metrics_range.call_count
  self.bind_native(302);self.sdk.profile_id=302
  self.put([v._row(str(D),66.54321,67,v.NATIVE)])
  b=self.archive().json()
  cached=self.producer()
  self.assertEqual(cached['value'],63)
  self.assertEqual(cached['representationScope'],token_a)
  self.assertNotEqual(b['representationScope'],token_a)
  self.assertEqual(self.sdk.get_max_metrics_range.call_count,calls)
  self.sdk.get_max_metrics_range.return_value=[self.point(66.54321)]
  updated=self.producer(fresh=True)
  self.assertEqual(updated['representationScope'],b['representationScope'])
  self.assertEqual(updated['value'],66.54321)

 def test_unprovisioned_legacy_can_display_but_never_merge_as_scoped(self):
  self.pin.unlink()
  prod=self.producer()
  self.assertEqual(prod['value'],63)
  self.assertNotIn('representationScope',prod)
  reply=self.archive()
  self.assertEqual(reply.status_code,503)
  self.assertEqual(reply.headers['x-studio-archive-scope'],'unavailable')

 def test_pin_owner_or_db_conflict_blocks_native_vo2(self):
  self.bind_native(302)
  self.assertIsNone(self.producer())
  web.core._data_cache.clear()
  self.bind_native(301,self.root/'other.sqlite3')
  self.assertIsNone(self.producer())

 def test_explicit_mismatched_source_owner_outer_or_nested_cannot_present(self):
  for outer,inner in [({'userProfilePK':302},{}),({}, {'ownerId':302}),({'userProfileId':301},{'userProfilePK':302})]:
   with self.subTest(outer=outer,inner=inner):
    web.core._data_cache.clear()
    self.sdk.get_max_metrics_range.return_value=[self.point(79,outer,inner)]
    self.assertIsNone(self.producer())

 def test_unknown_profile_cannot_publish_new_value_in_verified_archive_context(self):
  self.sdk.profile_id=None
  self.assertIsNone(self.producer())

 def test_native_client_profile_switch_during_request(self):
  def receive(*a,**k):
   self.sdk.profile_id=302
   return [self.point(79)]
  self.sdk.get_max_metrics_range.side_effect=receive
  self.assertIsNone(self.producer())

 def test_pin_switch_mid_request_with_same_session_does_not_relabel(self):
  def receive(*a,**k):
   self.bind_native(302)
   return [self.point(79)]
  self.sdk.get_max_metrics_range.side_effect=receive
  self.assertIsNone(self.producer())

 def test_db_binding_switch_mid_request_even_same_owner(self):
  def receive(*a,**k):
   db=self.root/'other.sqlite3'
   web.core.ARCHIVE_PATH=db
   self.bind_native(301,db)
   return [self.point(79)]
  self.sdk.get_max_metrics_range.side_effect=receive
  self.assertIsNone(self.producer())

 def test_definitive_binding_loss_distinct_from_transient_storage_problem(self):
  self.bind_native(302)
  web.app.state.hill.data={'account':sha256(b'301').hexdigest()}
  reply=self.archive()
  self.assertEqual(reply.status_code,503)
  self.assertEqual(reply.headers['x-studio-archive-scope'],'unavailable')
  self.bind_native(301)
  with patch.object(r,'_get',side_effect=PermissionError('temporary')):
   reply=self.archive()
   self.assertEqual(reply.status_code,503)
   self.assertNotIn('x-studio-archive-scope',reply.headers)
  with patch.object(v,'read_window',side_effect=OSError('temporary')):
   reply=self.archive()
   self.assertEqual(reply.status_code,503)
   self.assertNotIn('x-studio-archive-scope',reply.headers)

 def test_verified_but_absent_pack_has_scope_without_initialization(self):
  self.pack.unlink()
  reply=self.archive()
  self.assertEqual(reply.status_code,200)
  data=reply.json();self.assertFalse(data['initialized'])
  self.assertEqual(data['representationScope'],self.producer()['representationScope'])
