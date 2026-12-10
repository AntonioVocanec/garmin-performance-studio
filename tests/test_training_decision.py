import sqlite3
import unittest
from datetime import date, datetime, timedelta, timezone

from nutrition.migrations import MIGRATIONS
from studio_analytics.health import METRICS
from studio_analytics.migrations import migration_12
from studio_analytics.training_decision import decision, INTENTS, local_date


class TrainingDecisionTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        for migration in MIGRATIONS.values():
            migration(self.db)
        migration_12(self.db)
        self.db.executescript("""
        CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT, sport TEXT, is_run INTEGER,
          distance_meters REAL,duration_seconds REAL,pace_seconds_per_km REAL,average_heart_rate REAL,training_load REAL,elevation_gain REAL);
        CREATE TABLE activity_rpe(activity_id TEXT,activity_date TEXT,rpe REAL,updated_at TEXT);
        CREATE TABLE daily_journal(entry_date TEXT,fatigue REAL,updated_at TEXT);
        CREATE TABLE runna_plan(event_key TEXT,title TEXT,event_date TEXT,start_time TEXT,distance_km REAL,
          duration_min_seconds REAL,duration_max_seconds REAL,last_seen TEXT);
        """)
        self.day = date(2026,1,1)
        self.now = datetime(2026,1,1,9,tzinfo=timezone.utc)
        self.values = {'hrv':50, 'restingHeartRate':60, 'sleepSeconds':28800}
        for offset in range(10):
            d = str(self.day-timedelta(days=offset))
            self.db.execute('INSERT INTO analytics_activity_coverage VALUES (?,?,?)',(d,1,self.now.isoformat()))
            for k,v in self.values.items():
                self.db.execute('INSERT INTO health_observations VALUES (?,?,?,?,?)',(d,k,v,METRICS[k][0],self.now.isoformat()))
                self.db.execute('INSERT OR REPLACE INTO health_fetches VALUES (?,?,?,?,?)',(d,METRICS[k][0],'available',self.now.isoformat(),None))

    def result(self, intent='easy', feeling='well', **kwargs):
        return decision(self.db, self.day, kwargs.pop('today',self.day), intent, feeling, now=self.now, **kwargs)

    def test_priority_and_intents(self):
        for intent in INTENTS:
            for feeling in ('ill','pain'):
                r=self.result(intent,feeling)
                self.assertEqual((r['status'],r['alternatives']),('assessment',['assess_symptoms']))
            expected={'rest':'rest','undecided':'missing_intent'}.get(intent,'context_available')
            self.assertEqual(self.result(intent)['status'],expected)
        self.assertEqual(self.result(feeling='unknown')['status'],'missing_subjective')
        self.assertEqual(self.result(feeling='fatigued')['status'],'conservative')

    def test_missing_stale_and_insufficient_baseline(self):
        for k in self.values:
            with self.subTest(k=k):
                self.db.execute('SAVEPOINT one')
                self.db.execute('DELETE FROM health_observations WHERE observation_date=? AND metric=?',(str(self.day),k))
                self.assertEqual(self.result()['status'],'insufficient')
                self.db.execute('ROLLBACK TO one')
                self.db.execute('DELETE FROM health_observations WHERE observation_date<? AND metric=?',(str(self.day),k))
                self.assertEqual(self.result()['missing'][0],{'source':k,'reason':'missing_reference'})
                self.db.execute('ROLLBACK TO one')
                self.db.execute('UPDATE health_fetches SET status=? WHERE observation_date=? AND source=?',('failed',str(self.day),METRICS[k][0]))
                r=self.result()
                self.assertEqual(r['status'],'insufficient')
                self.assertEqual(r['metrics'][k]['reference']['current'],self.values[k])
                self.assertNotIn(k,r['eligibleMetrics'])
                self.db.execute('ROLLBACK TO one')
                self.db.execute('RELEASE one')

    def test_joint_pattern_and_load_completeness(self):
        for k,v in [('hrv',40),('restingHeartRate',70)]:
            self.db.execute('UPDATE health_observations SET value=? WHERE observation_date>=? AND metric=?',(v,'2025-12-31',k))
        r=self.result('tempo')
        self.assertEqual(r['patterns']['lowHrvHighRhr']['consecutive'],2)
        self.assertEqual(r['status'],'conservative')
        self.assertEqual(r['loads'][-1]['restDays'],7)
        self.db.execute("DELETE FROM analytics_activity_coverage WHERE activity_date='2025-12-30'")
        self.assertIsNone(self.result()['loads'][1]['load'])
        self.assertEqual(self.result()['loads'][0]['load'],0)
        self.db.execute("DELETE FROM health_observations WHERE metric='hrv'")
        self.assertEqual(self.result()['status'],'insufficient')

    def test_plan_provenance_and_retrospective(self):
        self.db.execute('INSERT INTO runna_plan VALUES (?,?,?,?,?,?,?,?)',('a','Synthetic',str(self.day),'10:00',5,1800,2100,'2025-12-31T23:30:00+00:00'))
        self.assertEqual(local_date('2025-12-31T23:30:00+00:00'),self.day)
        self.assertEqual(self.result('undecided')['status'],'context_available')
        self.db.execute("UPDATE runna_plan SET last_seen='2025-12-30T00:00:00+00:00'")
        self.assertEqual(self.result('undecided')['status'],'missing_intent')
        self.assertEqual(self.result(today=date(2026,1,2))['status'],'retrospective')
        r=self.result(today=date(2025,12,31))
        self.assertEqual((r['status'],r['metrics'],r['feeling']),('future',{},'unknown'))

    def test_context_inputs_cannot_mutate_or_promote(self):
        self.db.execute('INSERT INTO daily_journal VALUES (?,?,?)',(str(self.day),5,self.now.isoformat()))
        self.db.execute('INSERT INTO nutrition_diary_days VALUES (?,?)',('2025-12-31',1))
        self.db.execute('PRAGMA query_only=ON')
        r=self.result(feeling='unknown')
        self.assertEqual(r['journal']['fatigue'],5)
        self.assertEqual(r['status'],'missing_subjective')
        self.assertFalse(r['nutrition']['usedForDecision'])
        self.assertIn('longitudinal',r['contextOnly'])
        self.assertIsNone(r['longitudinal'])
