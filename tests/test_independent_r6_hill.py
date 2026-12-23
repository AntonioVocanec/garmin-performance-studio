from datetime import timedelta
from hashlib import sha256
from pathlib import Path
import unittest
from unittest.mock import patch
from studio_analytics import period_archive_retention as r, vo2_dated_archive as v, hill_dated_archive as h
from studio_analytics.hill_sync import HillSync
import test_r6_vo2_identity as donor

class NewHillEdges(unittest.TestCase):
    # Reuse setup helper only; do not duplicate the original test suite through inheritance.
    setUp=donor.HillIdentity.setUp
    hillraw=donor.HillIdentity.hillraw
    point=donor.HillIdentity.point
    route=donor.HillIdentity.route

    def trace(self,activity_id):
        return dict(activityId=activity_id,userProfilePK=301,metricDescriptors=[
            dict(metricsIndex=i,key=k) for i,k in enumerate(['sumDistance','sumElapsedDuration','directElevation','directHeartRate'])],
            activityDetailMetrics=[dict(metrics=[i,i/4,i/20,130]) for i in range(0,201,4)])
    def seed_activity(self,activity_id=11):
        self.api.get_activities_by_date.return_value=[
            dict(activityId=activity_id,ownerId=301,startLatitude=1,startTimeLocal=str(self.day)+' 08:00:00',
                 distance=200,elevationGain=10,activityType=dict(typeKey='running'))]
        self.api.get_activity_details.return_value=self.trace(activity_id)
        self.worker._pause=lambda:None

    def test_change_binding_inside_valid_activity_detail_never_replaces_snapshot_or_archives(self):
        self.seed_activity()
        self.api.get_max_metrics_range.return_value=[self.point(self.day,52,userProfilePK=301)]
        old_hill=self.hp.read_bytes()
        def valid_trace_but_binding_switched(*args,**kwargs):
            (self.folder/r.BIND).write_bytes(r._binding(self.db,sha256(b'302').hexdigest()))
            return self.trace(11)
        self.api.get_activity_details.side_effect=valid_trace_but_binding_switched
        self.worker._run()
        self.api.get_activity_details.assert_called_once_with('11',maxchart=10000,maxpoly=1)
        self.assertEqual(self.worker.path.read_bytes(),self.old)
        self.assertEqual(self.vo.read_bytes(),self.old_archive)
        self.assertEqual(self.hp.read_bytes(),old_hill)
        out=self.route()
        self.assertTrue(out['stale'])
        self.assertIsNone(out['snapshot'])

    def test_cold_valid_same_owner_trace_and_vo2_are_available(self):
        # Separate new worker, no saved Hill snapshot; previous binding/long term proof retained.
        self.worker.path.unlink()
        self.worker=HillSync(self.core)
        self.worker.activity_recovery_enabled=False
        self.assertIsNone(self.worker.data)
        self.seed_activity()
        self.worker._run()
        out=self.route()
        self.assertIsNotNone(out['snapshot'])
        self.assertEqual(out['snapshot']['end'],str(self.day))
        self.assertEqual(out['snapshot']['days'][-1]['vo2'],51)
        self.assertEqual(len(out['snapshot']['activities']),1)
        self.assertEqual(out['snapshot']['activities'][0]['covered'],200)
        self.assertFalse(out['stale'])
        self.assertIsNone(self.worker.error)

    def test_explicit_foreign_activity_id_cannot_be_used_as_requested_trace(self):
        # Same account, actual trace reply explicitly identifies a different activity.
        self.seed_activity(11)
        self.api.get_activity_details.return_value=self.trace(22)
        self.worker._run()
        self.api.get_activity_details.assert_called_once_with('11',maxchart=10000,maxpoly=1)
        out=self.route()
        if out['snapshot'] is not None:
            rows=out['snapshot']['activities']
            self.assertTrue(not rows or all(p['covered']==0 for p in rows),
                'A measured trace for a different explicit activity ID appeared as the requested activity')

    def test_explicit_mismatch_leaves_prior_confirmed_trace_unchanged(self):
        self.seed_activity(11)
        self.worker._run()
        previous=self.worker.path.read_bytes()
        archive=self.vo.read_bytes()
        first=self.route()['snapshot']['activities'][0]
        self.assertEqual(first['covered'],200)
        # A changed list requires new details; never attach a wrong explicit id to it.
        self.api.get_activities_by_date.return_value[0]['distance']=300
        self.api.get_activity_details.return_value=self.trace(22)
        self.worker._run()
        self.assertEqual(self.api.get_activity_details.call_count,2)
        self.assertEqual(self.worker.path.read_bytes(),previous)
        self.assertEqual(self.vo.read_bytes(),archive)
        self.assertEqual(self.route()['snapshot']['activities'][0],first)
        self.assertTrue(self.route()['stale'])

    def test_legacy_absent_activity_id_and_exact_string_id_work(self):
        self.seed_activity(11)
        without_id=self.trace(11)
        without_id.pop('activityId')
        self.api.get_activity_details.return_value=without_id
        self.worker._run()
        self.assertEqual(self.route()['snapshot']['activities'][0]['covered'],200)
        # An updated list forces the details refresh; same id as a string remains valid.
        self.api.get_activities_by_date.return_value[0]['distance']=300
        self.api.get_activity_details.return_value=self.trace('11')
        self.worker._run()
        self.assertEqual(self.api.get_activity_details.call_count,2)
        self.assertEqual(self.route()['snapshot']['activities'][0]['covered'],200)
        self.assertEqual(self.route()['snapshot']['activities'][0]['distance'],300)
        self.assertIsNone(self.worker.error)
