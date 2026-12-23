"""V2 catalogue and the actual dashboard writer share the same activity ledger."""
from datetime import datetime, timezone, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch
import json

import test_dashboard_activity_write_order as fixture
import test_overview_source_ranges as dashboard_fixture
import server
from studio_analytics import activity_sync as sync
from studio_analytics.full_run_archive import FullRunArchive
from studio_analytics.health import store_activities
from studio_analytics.run_archive import LocalRuns


class CatalogueObservationOrder(TestCase):
    def setUp(self):
        self.f=f=fixture.DashboardWriteOrder()
        f.setUp()
        self.addCleanup(f.doCleanups)
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store=LocalRuns(Path(temp.name)/'synthetic.sqlite3')
        self.reader=Mock()
        self.reader.saved_session_revision.return_value=17
        self.origin=datetime.fromisoformat(f.day+'T08:00:00+00:00')
        self.elapsed=self.origin.timestamp()
        self.observed=self.origin
        def wall():return self.elapsed
        class ControlledDatetime(datetime):
            @classmethod
            def now(cls,tz=None):
                value=self.observed
                return value if tz is None else value.astimezone(tz)
        self.enterContext(patch.object(sync,'datetime',ControlledDatetime))
        history=SimpleNamespace(store=self.store,core=server,foreground=0,resume_at=0,
                    cooldown=lambda:0,wake=None,full_archive=FullRunArchive(server,self.store,None,self.reader))
        self.v2=sync.ActivitySync(history,lambda:True,wall)
        self.raw={**f.raw,'ownerId':9}
        self.day=dashboard_fixture.DAY
        self.elapsed+=91

    def stamp(self,hour):
        return (self.origin+timedelta(hours=hour-8)).isoformat()

    def dashboard(self,distance,hour):
        self.f.send(distance,self.stamp(hour))

    def native(self,distance,hour,*,interleave=None,raw=None):
        self.elapsed+=sync.SPACING+1
        self.observed=self.origin+timedelta(hours=hour-8)
        row=dict(self.raw if raw is None else raw,distance=distance)
        self.v2.control('check')
        self.reader.read.return_value=[row]
        real=self.v2.page
        def delayed(*args,**kw):
            if interleave:interleave()
            return real(*args,**kw)
        with patch.object(self.v2,'page',side_effect=delayed):
            self.v2.tick()

    def values(self):
        return self.f.stored()

    def test_native_later_blocks_delayed_dashboard_and_accepts_newer_edit(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)  # Known-row identity binds owner; no invented revision.
        self.native(7000,10)
        before=self.values()
        self.assertEqual(before[:2],(7000,7000))
        self.dashboard(5000,9)
        self.assertEqual(self.values(),(7000,7000,self.stamp(10).replace('+00:00','.000000+00:00')))
        self.dashboard(7500,11)
        self.assertEqual(self.values(),(7500,7500,self.stamp(11)))

    def test_native_response_finishing_after_newer_dashboard_cannot_overwrite(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)
        self.native(6000,9,interleave=lambda:self.dashboard(7500,10))
        self.assertEqual(self.values(),(7500,7500,self.stamp(10)))
        self.native(8000,11)
        expected=self.stamp(11).replace('+00:00','.000000+00:00')
        self.assertEqual(self.values(),(8000,8000,expected))

    def test_snapshot_only_prior_newer_than_native_not_replaced_or_mirrored(self):
        self.native(6000,8)  # Establish owner and ordinary catalogue.
        item=server.normalize_activity_item(dict(self.raw,activityId=152,distance=7700))
        store_activities(server,[item],dict(ok=True,_fetchedAt=self.stamp(10)),self.day,self.day)
        self.native(4000,9,raw=dict(self.raw,activityId=152))
        db=self.f.fixture.db
        self.assertIsNone(db.execute("SELECT distance_meters FROM activities WHERE activity_id='152'").fetchone())
        snap,stamp=db.execute("SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id='152'").fetchone()
        self.assertEqual((json.loads(snap)['distanceMeters'],stamp),(7700,self.stamp(10)))
        self.native(8100,11,raw=dict(self.raw,activityId=152))
        self.assertEqual(db.execute("SELECT distance_meters FROM activities WHERE activity_id='152'").fetchone(),(8100,))
        snap,stamp=db.execute("SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id='152'").fetchone()
        self.assertEqual(json.loads(snap)['distanceMeters'],8100)
        self.assertEqual(stamp,self.stamp(11).replace('+00:00','.000000+00:00'))

    def test_equal_known_snapshot_reconfirmation_blocks_late_conflict_without_base_write(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)
        db=self.f.fixture.db
        with db:
            db.execute("CREATE TRIGGER forbid_same_value_write BEFORE UPDATE ON activities BEGIN SELECT RAISE(ABORT,'unchanged base row'); END")
        self.native(6500,10)
        before=self.values()
        self.assertEqual(before,(6500,6500,self.stamp(10).replace('+00:00','.000000+00:00')))
        with db:db.execute("DROP TRIGGER forbid_same_value_write")
        self.dashboard(5000,9)
        self.assertEqual(self.values(),before)

    def test_snapshot_only_equal_observation_repairs_missing_base_without_changing_stamp(self):
        self.native(6000,8)
        missing=dict(self.raw,activityId=152,distance=7700)
        item=server.normalize_activity_item(missing)
        store_activities(server,[item],dict(ok=True,_fetchedAt=self.stamp(10)),self.day,self.day)
        self.native(4000,10,raw=missing)
        db=self.f.fixture.db
        self.assertIsNone(db.execute("SELECT distance_meters FROM activities WHERE activity_id='152'").fetchone())
        self.native(7700,10,raw=missing)
        self.assertEqual(db.execute("SELECT distance_meters FROM activities WHERE activity_id='152'").fetchone(),(7700,))
        self.assertEqual(db.execute("SELECT fetched_at FROM analytics_activity_snapshots WHERE activity_id='152'").fetchone(),(self.stamp(10),))

    def test_native_omission_preserves_previous_measurement_and_accepts_real_zero(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)
        partial={k:v for k,v in self.raw.items() if k!='averageHR'}
        self.native(6800,10,raw={**partial,'trainingLoad':0})
        db=self.f.fixture.db
        self.assertEqual(tuple(db.execute("SELECT distance_meters,average_heart_rate,training_load FROM activities WHERE activity_id='151'").fetchone()),(6800,155,0))
        encoded,stamp=db.execute("SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id='151'").fetchone()
        item=json.loads(encoded)
        self.assertEqual((item['distanceMeters'],item['avgHeartRate'],item['trainingLoad']),(6800,155,0))
        self.assertEqual(stamp,self.stamp(10).replace('+00:00','.000000+00:00'))

    def test_unorderable_legacy_snapshot_is_preserved_but_base_only_archive_can_be_observed(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)
        db=self.f.fixture.db
        with db:db.execute("UPDATE analytics_activity_snapshots SET fetched_at='legacy' WHERE activity_id='151'")
        self.native(7200,10)
        self.assertEqual(self.values(),(6500,6500,'legacy'))
        # A genuine old base-only row: first valid new observation will create
        # the snapshot without dropping the other established measurements.
        other=server.normalize_activity_item(dict(self.raw,activityId=152,distance=6100))
        with db:server.persist_activities([other],connection=db)
        partial=dict(self.raw,activityId=152)
        partial.pop('averageHR')
        self.native(7200,11,raw=partial)
        self.assertEqual(tuple(db.execute("SELECT distance_meters,average_heart_rate FROM activities WHERE activity_id='152'").fetchone()),(7200,155))
        body,stamp=db.execute("SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id='152'").fetchone()
        self.assertEqual((json.loads(body)['distanceMeters'],json.loads(body)['avgHeartRate']),(7200,155))
        self.assertEqual(stamp,self.stamp(11).replace('+00:00','.000000+00:00'))

    def test_no_confirmed_field_or_conflicting_identity_does_not_promote_time(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)
        before=self.values()
        envelope={k:v for k,v in self.raw.items() if k in ('activityId','ownerId','startTimeLocal','activityType')}
        self.native(None,10,raw=envelope)
        self.assertEqual(self.values(),before)
        self.native(9100,11,raw={**self.raw,'activityType':{'typeKey':'cycling'}})
        self.assertEqual(self.values(),before)

    def test_failed_mirror_rolls_back_base_and_snapshot_together(self):
        import sqlite3
        self.dashboard(6500,8)
        self.native(6500,8.5)
        before=self.values()
        db=self.f.fixture.db
        with db:
            db.execute("CREATE TRIGGER deny_snapshot BEFORE UPDATE ON analytics_activity_snapshots BEGIN SELECT RAISE(ABORT,'synthetic mirror error'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.native(7100,10)
        self.assertEqual(self.values(),before)

    def test_existing_divergent_base_cannot_demote_an_omitted_confirmed_snapshot_measurement(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)
        db=self.f.fixture.db
        with db:db.execute("UPDATE activities SET average_heart_rate=140 WHERE activity_id='151'")
        partial={k:v for k,v in self.raw.items() if k!='averageHR'}
        self.native(7100,10,raw=partial)
        self.assertEqual(tuple(db.execute("SELECT distance_meters,average_heart_rate FROM activities WHERE activity_id='151'").fetchone()),(7100,155))
        body,stamp=db.execute("SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id='151'").fetchone()
        self.assertEqual((json.loads(body)['distanceMeters'],json.loads(body)['avgHeartRate']),(7100,155))
        self.assertEqual(stamp,self.stamp(10).replace('+00:00','.000000+00:00'))

    def test_divergent_snapshot_dimensions_do_not_detach_saved_activity_files(self):
        self.dashboard(6500,8)
        self.native(6500,8.5)
        db=self.f.fixture.db
        # Emulate historical base/snapshot disagreement, and actually store a
        # local metric against the extant primary identity.
        with db:db.execute("UPDATE activities SET distance_meters=6000 WHERE activity_id='151'")
        row=server.normalize_activity_item(dict(self.raw,distance=6000))
        self.store.update(row,km=[dict(km=1,duration=234)])
        before=self.values()
        self.native(7100,10)
        self.assertEqual(self.values(),before)
        self.assertEqual(self.store.read(row)['km'][0]['duration'],234)

    def test_new_identity_without_measured_fields_is_still_saved(self):
        envelope={k:v for k,v in self.raw.items() if k in ('activityId','ownerId','startTimeLocal','activityType')}
        self.native(None,8,raw=envelope)
        db=self.f.fixture.db
        self.assertEqual(tuple(db.execute("SELECT activity_id,distance_meters,duration_seconds FROM activities").fetchone()),('151',None,None))
        body,_=db.execute("SELECT data_json,fetched_at FROM analytics_activity_snapshots WHERE activity_id='151'").fetchone()
        self.assertIsNone(json.loads(body)['distanceMeters'])

    def test_snapshot_only_archive_requires_owner_identity_overlap_before_binding(self):
        item=server.normalize_activity_item(dict(self.raw,distance=6500))
        store_activities(server,[item],dict(ok=True,_fetchedAt=self.stamp(8)),self.day,self.day)
        db=self.f.fixture.db
        self.native(4000,9,raw=dict(self.raw,activityId=152,ownerId=10))
        self.assertNotIn('owner',self.v2.state)
        self.assertEqual(self.v2.operator_status()['session']['state'],'wrong_profile')
        self.assertEqual(db.execute('SELECT COUNT(*) FROM activities').fetchone()[0],0)
        # Simulate the separately changed saved-session revision before an
        # otherwise eligible request, not a bypass of the account hold.
        self.reader.saved_session_revision.return_value=18
        self.elapsed+=1800
        self.native(7000,10)
        self.assertIn('owner',self.v2.state)
        self.assertEqual(self.values(),(7000,7000,self.stamp(10).replace('+00:00','.000000+00:00')))
