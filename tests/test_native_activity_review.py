import sqlite3
import unittest
from contextlib import contextmanager
from datetime import date
from studio_analytics.activity_review import decode, native_summary, existing_detail_rating, read, persist_native

DAY=date(2026,12,19)
KEY="12345"

def summary(raw=70, feel=75, day=str(DAY), key=KEY):
    return {"activityId":key,"summaryDTO":{"startTimeLocal":day+"T09:10:02","directWorkoutRpe":raw,"directWorkoutFeel":feel}}

class Core:
    def __init__(self):
        self.db=sqlite3.connect(":memory:")
        self.db.executescript("""
        CREATE TABLE activities(activity_id TEXT PRIMARY KEY, activity_date TEXT);
        CREATE TABLE activity_reviews(activity_id TEXT PRIMARY KEY,watch_rpe INTEGER,watch_feel INTEGER,manual_rpe INTEGER,manual_feel INTEGER,checked_at INTEGER);
        CREATE TABLE activity_rpe(activity_id TEXT PRIMARY KEY,rpe INTEGER);
        """)
        self.db.execute("INSERT INTO activities VALUES(?,?)",(KEY,str(DAY)))
        self.db.commit()
    @contextmanager
    def archive_connection(self):
        yield self.db
    def safe_call(self,*args,**kwargs):
        raise AssertionError("This feature must not open another Garmin request")

class TestNativeReview(unittest.TestCase):
    def setUp(self):
        self.core=Core()
        self.addCleanup(self.core.db.close)

    def test_strict_native_scale_and_optional_values(self):
        self.assertEqual(native_summary(summary(0,0),KEY,DAY),(0,0))
        self.assertEqual(native_summary(summary(None,25),KEY,DAY),(None,25))
        self.assertEqual(native_summary(summary(99,99),KEY,DAY),(None,None))
        self.assertEqual(decode({"trainingEffect":4,"trainingLoad":99,"directWorkoutRpe":False}),(None,None))

    def test_exact_identity_and_local_day(self):
        for bad in [summary(key="99999"),summary(day="2026-12-18"),{"summaryDTO":summary()["summaryDTO"]},
                    dict(summary(),startTimeLocal="2026-12-18T22:01:00")]:
            self.assertIsNone(native_summary(bad,KEY,DAY))

    def test_valid_projection_is_read_only_even_on_query_only_database(self):
        db = self.core.db
        db.execute("INSERT INTO activity_reviews(activity_id,watch_rpe,manual_rpe,manual_feel) VALUES(?,2,9,100)",(KEY,))
        db.commit()
        db.execute("PRAGMA query_only=ON")
        first=existing_detail_rating(self.core,KEY,DAY,{"ok":True,"data":summary(0,0)})
        self.assertEqual(first,{"watchRpe":0,"watchFeel":0})
        second=existing_detail_rating(self.core,KEY,DAY,{"ok":True,"data":summary(None,75)})
        self.assertEqual(second,{"watchRpe":2,"watchFeel":75})
        status=read(db,KEY,DAY)
        self.assertEqual((status["watchRpe"],status["watchFeel"],status["manualRpe"],status["manualFeel"]),(2,None,9,100))
        self.assertEqual(db.execute("SELECT COUNT(*) FROM activity_rpe").fetchone()[0],0)

    def test_explicit_native_persistence_respects_manual_fields_and_missing_values(self):
        db=self.core.db
        db.execute("INSERT INTO activity_reviews(activity_id,manual_rpe,manual_feel) VALUES(?,9,100)",(KEY,))
        persist_native(db,KEY,DAY,(0,25),1)
        persist_native(db,KEY,DAY,(None,75),2)
        status=read(db,KEY,DAY)
        self.assertEqual((status["watchRpe"],status["watchFeel"],status["manualRpe"],status["manualFeel"]),(0,75,9,100))

    def test_stale_partial_and_unverified_never_import(self):
        for source in [{"ok":False,"data":summary()}, {"ok":True,"partial":True,"data":summary()},
                       {"ok":True,"freshness":"stale","data":summary()},
                       {"ok":True,"data":summary(key="33333")}]:
            self.assertEqual(existing_detail_rating(self.core,KEY,DAY,source),{"watchRpe":None,"watchFeel":None})
        self.assertEqual(self.core.db.execute("SELECT COUNT(*) FROM activity_reviews").fetchone()[0],0)
