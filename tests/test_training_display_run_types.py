"""A locally supported running type must agree across training readers; never expand sync eligibility."""
from contextlib import closing
from datetime import date
import sqlite3
import unittest

import server
from studio_analytics.activity_sync import sport
from studio_analytics.migrations import migration_12
from studio_analytics.training_log import training_log

DAY = date(2026, 12, 21)
EXTRA = ('virtual_run', 'ultra_run', 'ultra_running', 'indoor_running')


class DisplayRunTypes(unittest.TestCase):
    def test_dashboard_distribution_calendar_and_source_eligibility(self):
        for kind in (*EXTRA, 'running', 'virtual_ride', 'multisport'):
            with self.subTest(kind=kind):
                wire = []
                archive = server.normalize_activities([dict(activityId=1, startTimeLocal=str(DAY)+'T08:00:00',
                    activityType={'typeKey':kind}, distance=3200, duration=960)], DAY, dashboard_rows=wire)
                wanted = kind in ('running',*EXTRA)
                self.assertEqual(sport(archive[0]) == 'run', kind == 'running')
                self.assertEqual(archive[0]['isRun'], kind == 'running')
                self.assertEqual(server.training_sport_group(wire[0])[0] == 'running', wanted)
                pattern = server.summarize_training(wire,DAY)['trainingPatterns']['last28Days']
                self.assertEqual((pattern['runCount'],pattern['distanceKm']),(int(wanted),3.2 if wanted else 0))

    def test_read_only_training_log_accepts_the_existing_archive_without_backfilling_flags(self):
        with closing(sqlite3.connect(':memory:')) as db:
            migration_12(db)
            db.execute('''CREATE TABLE activities (activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL, pace_seconds_per_km REAL,
                average_heart_rate REAL, training_load REAL,elevation_gain REAL)''')
            for i, kind in enumerate((*EXTRA,'virtual_ride','multisport')):
                db.execute('INSERT INTO activities VALUES (?,?,?,?,0,3200,960,300,NULL,15,NULL)',
                           (str(i),str(DAY),'Test',kind))
            db.execute('PRAGMA query_only=ON')
            rows = {r['type']:r['isRun'] for r in training_log(db,DAY)['activities']}
            self.assertEqual({k:v for k,v in rows.items() if v},dict.fromkeys(EXTRA, True))
            self.assertEqual(db.execute('SELECT SUM(is_run) FROM activities').fetchone()[0],0)
