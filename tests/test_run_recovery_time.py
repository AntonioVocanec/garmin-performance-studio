from datetime import UTC
import json
import sqlite3
import unittest
from zoneinfo import ZoneInfo

from studio_analytics.run_recovery_time import matched_hours


DAY = '2026-04-15'


def reading(time='10:00:00', hours=12, day=DAY, context='AFTER_POST_EXERCISE_RESET'):
    return dict(timestampLocal=day+'T'+time, context=context, recoveryHours=hours)


class RecoveryTime(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE activities(activity_id TEXT, activity_date TEXT, sport TEXT, duration_seconds REAL);
            CREATE TABLE analytics_activity_snapshots(activity_id TEXT, data_json TEXT);
        """)
        self.run = dict(id='1', day=DAY, type='running', date=DAY+' 09:00:00',
                        s=dict(durationSeconds=3000, elapsedSeconds=3600))
        self.activity('1', self.run['date'], 3600, 'running')

    def activity(self, key, start, elapsed, sport='swimming', timer=None):
        self.db.execute('INSERT INTO activities VALUES (?,?,?,?)', (key, start[:10], sport, timer))
        source = dict(id=key, type=sport, date=start, elapsedSeconds=elapsed)
        self.db.execute('INSERT INTO analytics_activity_snapshots VALUES (?,?)', (key, json.dumps(source)))

    def hours(self, *rows, zone=UTC):
        return matched_hours(self.db, self.run, list(rows), zone)

    def test_inclusive_window_pauses_and_zero(self):
        self.db.execute('PRAGMA query_only=ON')
        self.assertEqual(self.hours(reading(hours=0)), 0)
        self.assertEqual(self.hours(reading('10:02:00', 168)), 168)
        self.assertEqual(self.hours(reading('10:01:00', 8.5)), 8.5)
        for t in ('09:50:00','09:59:59.999','10:02:00.001'):
            self.assertIsNone(self.hours(reading(t)))
        del self.run['s']['elapsedSeconds']
        self.assertIsNone(self.hours(reading()))
        self.run['summaryDTO'] = dict(startTimeLocal=DAY+'T09:00:00', elapsedDuration=3600)
        self.assertEqual(self.hours(reading()), 12)

    def test_missing_or_unrelated_measurements_are_not_a_personal_countdown(self):
        for context in ('AFTER_WAKEUP_RESET','UPDATE_REALTIME_VARIABLES',None):
            self.assertIsNone(self.hours(reading(context=context)))
        self.assertEqual(self.hours(reading(), reading(hours=4, context='UPDATE_REALTIME_VARIABLES')), 12)
        for n in (False, True, None, -1, 169, '10', float('nan'), float('inf')):
            self.assertIsNone(self.hours(reading(hours=n)))
        for time in ('10:00:00','10:01:00'):
            self.assertIsNone(self.hours(reading(), reading(time)))
        self.assertIsNone(self.hours(reading(day='2026-04-16')))
        self.assertIsNone(self.hours(reading('10:00:00+02:00')))
        self.run['date'] = DAY
        self.assertIsNone(self.hours(reading()))

    def test_all_sports_compete_including_earlier_finishes(self):
        self.activity('2', DAY+' 08:00:00', 3600)
        self.activity('3', DAY+' 10:30:00', 600)
        self.assertEqual(self.hours(reading()), 12)
        self.activity('4', DAY+' 09:48:00', 600)
        self.assertIsNone(self.hours(reading()))
        self.assertEqual(self.hours(reading('10:00:01')), 12)
        self.activity('5', DAY+' 09:52:00', 600, 'cycling')
        self.assertEqual(self.hours(reading('10:00:01')), 12)
        self.assertIsNone(self.hours(reading('10:02:00')))

    def test_next_activity_start_is_not_a_finish_and_timer_is_only_a_lower_bound(self):
        self.activity('2', DAY+' 10:00:10', 600)
        self.activity('3', DAY+' 10:00:15', None, timer=600)
        self.activity('4', '2026-04-12 10:00:00', None, timer=1200)
        self.activity('5', '2026-04-09 07:00:00', None)
        self.db.execute("DELETE FROM analytics_activity_snapshots WHERE activity_id='5'")
        self.assertEqual(self.hours(reading('10:00:30')), 12)
        self.activity('6', DAY+' 09:58:00', None, timer=150)
        self.assertEqual(self.hours(reading('10:00:29')), 12)
        self.assertIsNone(self.hours(reading('10:00:30')))

    def test_wrong_activity_scope_or_day(self):
        for change in (dict(id='2'), dict(type='cycling'), dict(day='2026-04-16'),
                       dict(date='2026-04-14 09:00:00')):
            self.assertIsNone(matched_hours(self.db, {**self.run, **change}, [reading()], UTC))
        self.activity('6', DAY+' 09:45:00', None)
        self.assertIsNone(self.hours(reading()))

    def test_competing_activity_across_midnight(self):
        self.run.update(date=DAY+' 23:00:00')
        self.assertEqual(self.hours(reading('00:01:00', day='2026-04-16')), 12)
        self.activity('2', '2026-04-16 00:00:00', 60)
        self.assertIsNone(self.hours(reading('00:01:00', day='2026-04-16')))

    def test_dst_gap_fold_and_explicit_offset(self):
        self.db.executescript('DELETE FROM activities; DELETE FROM analytics_activity_snapshots;')
        day = '2026-03-29'
        zone = ZoneInfo('Europe/Zagreb')
        self.run.update(day=day, date=day+' 01:30:00')
        self.activity('1', self.run['date'], 3600, 'running')
        self.assertEqual(self.hours(reading('03:30:00', day=day), zone=zone), 12)
        self.assertIsNone(self.hours(reading('02:30:00', day=day), zone=zone))
        self.db.executescript('DELETE FROM activities; DELETE FROM analytics_activity_snapshots;')
        day = '2026-10-25'
        self.run.update(day=day, date=day+' 02:10:00')
        self.activity('1', self.run['date'], 3600, 'running')
        self.assertIsNone(self.hours(reading('03:10:00', day=day), zone=zone))
        self.run.update(date=day+' 02:10:00+01:00')
        self.assertEqual(self.hours(reading('03:10:00', day=day), zone=zone), 12)
