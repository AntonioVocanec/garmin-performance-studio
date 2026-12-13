import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

import app
import server as core
from studio_analytics.activity_review import review
from studio_analytics.routes import ActivityReviewInput


class OverviewWriteTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        env = patch.multiple(core, ARCHIVE_PATH=root / 'test.db', BACKUP_DIR=root / 'backups',
                             _archive_schema_ready=False)
        env.start()
        self.addCleanup(env.stop)
        self.day = core.iso_today()
        core.initialize_archive()

    def test_quick_entry_preserves_other_ratings_and_rejects_stale_write(self):
        data = app.post_journal(app.JournalInput(date=self.day, rpe=0, soreness=3.5,
                                mood=2, notes='ž'*450, expectedUpdatedAt=None))['entry']
        quick = app.JournalInput(date=self.day, mood=5, fatigue=0, expectedUpdatedAt=data['updatedAt'])
        changed = app.post_journal(quick)['entry']
        self.assertEqual((changed['rpe'], changed['soreness'], changed['notes']), (0, 3.5, 'ž'*450))
        self.assertEqual((changed['mood'], changed['fatigue']), (5, 0))
        for stale in (quick, app.JournalInput(date=self.day, notes='', expectedUpdatedAt=None)):
            with self.assertRaises(HTTPException) as conflict:
                app.post_journal(stale)
            self.assertEqual(conflict.exception.status_code,409)
        self.assertEqual(core.read_daily_journal(self.day)['entry'],changed)
        cleared = app.post_journal(app.JournalInput(date=self.day, rpe=None, soreness=None,
                                   mood=None, fatigue=None, notes='', expectedUpdatedAt=changed['updatedAt']))
        self.assertIsNone(cleared['entry'])

    def test_rating_follows_activity_preserves_note_and_rejects_wrong_day(self):
        key = '90071992547409930'
        core.persist_activities([{'id':key,'date':str(self.day)+'T09:30:00','isRun':True,'name':'Easy',
                                  'type':'running','durationSeconds':1200,'distanceMeters':4400}])
        first = app.ActivityRpeInput(rpe=0, note='Test', expectedRpe=None, expectedNote='', expectedDate=self.day)
        self.assertEqual(app.post_activity_rpe(key,first)['entry']['rpe'],0)
        review(core, key, self.day, ActivityReviewInput(rpe=6,feel=50))
        self.assertEqual(app.get_activity_rpe(key)['entry']['rpe'],6)
        for stale in (first, app.ActivityRpeInput(rpe=4, expectedDate=self.day.replace(year=self.day.year-1))):
            with self.assertRaises(HTTPException) as conflict:
                app.post_activity_rpe(key,stale)
            self.assertEqual(conflict.exception.status_code,409)
        edited = app.post_activity_rpe(key,app.ActivityRpeInput(rpe=2,expectedRpe=6))
        self.assertEqual(edited['entry']['note'],'Test')
        with self.assertRaises(HTTPException):
            app.post_activity_rpe(key,app.ActivityRpeInput(rpe=None))
        self.assertEqual(app.get_activity_rpe(key)['entry']['rpe'],2)
        cleared = app.post_activity_rpe(key,app.ActivityRpeInput(rpe=None,note=''))
        self.assertIsNone(cleared['entry'])
        with core.archive_connection() as db:
            row = db.execute('SELECT manual_rpe,manual_feel FROM activity_reviews WHERE activity_id=?',(key,)).fetchone()
            self.assertEqual(row,(None,50))
