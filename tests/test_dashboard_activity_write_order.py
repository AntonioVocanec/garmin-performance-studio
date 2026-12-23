"""An older/cached dashboard response must not undo newer archived measurements."""
import json
import sqlite3
import unittest
from unittest.mock import patch

import server
import test_overview_source_ranges as fixtures
from studio_analytics.health import store_activities


class DashboardWriteOrder(unittest.TestCase):
    def setUp(self):
        self.fixture=fixtures.DashboardSourceRanges()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.day=fixtures.TODAY
        self.raw=dict(activityId=151,startTimeLocal=self.day+'T09:00:00',activityType=dict(typeKey='running'),
                      activityName='Test',distance=6000,duration=1500,averageHR=155)

    def send(self,distance,stamp,freshness='fresh'):
        source=dict(ok=True,freshness=freshness,_fetchedAt=stamp,data=[dict(self.raw,distance=distance)])
        with patch.object(server,'fetch_activity_history',return_value=source):
            self.fixture.dashboard({})

    def stored(self):
        db=self.fixture.db
        distance,=db.execute("SELECT distance_meters FROM activities WHERE activity_id='151'").fetchone()
        contents,stamp=db.execute("SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id='151'").fetchone()
        return distance,json.loads(contents)['distanceMeters'],stamp

    def test_dashboard_updates_both_rows_only_from_a_demonstrably_newer_observation(self):
        first=self.day+'T08:00:00.000005+00:00'
        self.send(6500,first)
        expected=(6500,6500,first)
        self.assertEqual(self.stored(),expected)
        for label,stamp,kind in (
                ('stale-even-if-timestamp-later',self.day+'T10:00:00Z','stale'),
                ('older-even-if-tagged-fresh',self.day+'T07:00:00Z','fresh'),
                ('equivalent-timezone',self.day+'T10:00:00.000005+02:00','fresh'),
                ('older-submillisecond',self.day+'T10:00:00.000004+02:00','fresh'),
                ('no-fetch-time',None,'fresh'),('bad-time','broken','fresh')):
            with self.subTest(case=label):
                self.send(5000,stamp,kind)
                self.assertEqual(self.stored(),expected)
        last=self.day+'T09:00:00.000006+01:00'
        self.send(7000,last)
        self.assertEqual(self.stored(),(7000,7000,last))

    def test_snapshot_base_and_coverage_rollback_together_on_failed_mirror(self):
        h=self.fixture; db=h.db
        first=self.day+'T08:00:00Z'
        self.send(6500,first)
        before=self.stored()
        cov=lambda:db.execute('SELECT complete,fetched_at FROM analytics_activity_coverage WHERE activity_date=?',(self.day,)).fetchone()
        prior=cov()
        db.execute("""CREATE TRIGGER reject_test_write BEFORE UPDATE ON activities
                      BEGIN SELECT RAISE(ABORT,'isolated synthetic write failure'); END""")
        item=server.normalize_activity_item(dict(self.raw,distance=9000))
        source=dict(ok=True,partial=True,_fetchedAt=self.day+'T09:00:00Z')
        with self.assertRaises(sqlite3.IntegrityError):
            store_activities(server,[item],source,fixtures.DAY,fixtures.DAY,persist_base=True)
        self.assertEqual(self.stored(),before)
        self.assertEqual(cov(),prior)

    def test_anonymous_observation_cannot_replace_existing_unversioned_measurement(self):
        generic=server.normalize_activity_item({k:v for k,v in self.raw.items() if k!='activityId'})
        with self.fixture.db as db:
            server.persist_activities([generic],connection=db)
        corrected={**generic,'avgHeartRate':170}
        store_activities(server,[corrected],dict(ok=True,_fetchedAt=self.day+'T09:00:00Z'),
                         fixtures.DAY,fixtures.DAY,persist_base=True)
        self.assertEqual(self.fixture.db.execute('SELECT COUNT(*),max(average_heart_rate) FROM activities').fetchone(),(1,155.))

    def test_equal_fresh_observation_repairs_missing_base_only_from_confirmed_snapshot(self):
        day=fixtures.DAY; stamp=self.day+'T08:00:00Z'; source=dict(ok=True,_fetchedAt=stamp)
        stored=server.normalize_activity_item(self.raw)
        store_activities(server,[stored],source,day,day)  # Existing snapshot-only writer contract.
        db=self.fixture.db
        self.assertEqual(db.execute('SELECT COUNT(*) FROM activities').fetchone()[0],0)
        # An older or equal-but-contradictory observation is not permission to rebuild.
        self.send(5333,self.day+'T07:00:00Z')
        self.send(5399,stamp)
        self.assertEqual(db.execute('SELECT COUNT(*) FROM activities').fetchone()[0],0)
        self.send(6000,self.day+'T10:00:00+02:00')
        self.assertEqual(self.stored(),(6000,6000,stamp))
        self.assertEqual(db.execute('SELECT COUNT(*) FROM activities').fetchone()[0],1)
