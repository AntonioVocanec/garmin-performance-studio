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
        kwargs.setdefault("reported_at", self.now)
        return decision(self.db, self.day, kwargs.pop('today',self.day), intent, feeling, now=self.now, **kwargs)

    def test_completed_workouts_and_automatic_intent(self):
        from studio_analytics.training_decision import plan_intent
        from studio_analytics.activity_review import review
        from studio_analytics.migrations import migration_21
        from types import SimpleNamespace
        from contextlib import nullcontext
        migration_21(self.db)
        self.db.execute("INSERT INTO runna_plan(event_key,title,event_date,last_seen) VALUES('p','12km Easy Run',?,?)",
                        (str(self.day), self.now.isoformat()))
        for key in ('one','two'):
            self.db.execute('INSERT INTO activities(activity_id,activity_date,name) VALUES(?,?,?)',(key,str(self.day),key))
        import json
        self.db.execute('INSERT INTO analytics_activity_snapshots VALUES(?,?,?)',
                        ('one',json.dumps({'date':str(self.day),'calories':0,'elapsedSeconds':100}),self.now.isoformat()))
        self.db.execute('INSERT INTO analytics_activity_snapshots VALUES(?,?,?)',
                        ('two',json.dumps({'date':'2025-01-01','calories':114}),self.now.isoformat()))
        core = SimpleNamespace(archive_connection=lambda:nullcontext(self.db),safe_call=lambda path,params:{
            'ok':True,'data':{'activityId':'one','startTimeLocal':str(self.day)+'T09:30:00',
                              'summaryDTO':{'directWorkoutRpe':70,'directWorkoutFeel':0} if path.endswith('one') else {}}})
        self.assertEqual(review(core,'one',self.day)['watchRpe'],7)
        self.assertEqual(review(core,'one',self.day)['watchFeel'],0)
        review(core,'two',self.day,SimpleNamespace(rpe=3,feel=50))
        result = self.result(intent='undecided',workout_review=True,feeling='unknown')
        self.assertEqual(result['activities'][0]['elapsedSeconds'],100)
        self.assertEqual(result['activities'][0]['calories'],0)
        self.assertIsNone(result['activities'][1]['calories'])
        self.assertEqual(result['intent'],'easy')
        self.assertNotIn('feeling',[r['source'] for r in result['missing']])
        self.assertEqual([(a['id'],a['review']['watchFeel'],a['review']['manualRpe']) for a in result['activities']],
                         [('one',0,None),('two',None,3)])
        self.assertEqual(self.result(intent='rest',workout_review=True)['intent'],'rest')
        def from_runna():
            return self.result(intent='rest',workout_review=True,runna_only=True)
        self.assertEqual(from_runna()['intent'],'easy')
        self.db.execute("INSERT INTO runna_plan(event_key,title,event_date) VALUES('q','Tempo',?)",(str(self.day),))
        self.assertEqual(len(from_runna()['plans']),2)
        self.assertEqual(from_runna()['intent'],'undecided')
        self.db.execute('DELETE FROM runna_plan')
        self.assertFalse(from_runna()['plans'])
        self.assertEqual(len(from_runna()['activities']),2)
        self.assertNotIn('choose_intent',from_runna()['alternatives'])
        self.assertEqual(plan_intent('Rolling 400s'),'intervals')
        self.assertEqual(plan_intent('Easy Run + Tempo'),'undecided')
        self.db.execute('UPDATE activity_reviews SET checked_at=0')
        core.safe_call=lambda *args: {'ok':True,'data':{'activityId':'two','startTimeLocal':str(self.day)+'T09:30:00',
                              'summaryDTO':{'directWorkoutRpe':40,'directWorkoutFeel':37}}}
        latest=review(core,'two',self.day)
        self.assertEqual((latest['watchRpe'],latest['watchFeel'],latest['manualFeel']),(4,None,50))

    def test_fresh_source_cannot_refresh_an_omitted_daily_measurement(self):
        from types import SimpleNamespace
        import server
        from studio_analytics.health import store_results

        old = (self.now-timedelta(hours=10)).isoformat()
        self.db.execute("UPDATE health_observations SET fetched_at=? WHERE observation_date=? AND metric='restingHeartRate'",
                        (old, str(self.day)))
        self.db.commit()
        core = SimpleNamespace(archive_connection=lambda:self.db, daily_trends=server.daily_trends)
        raw = {'calendarDate':str(self.day),'bodyBattery':{'latestValue':77}}
        for value in ('omitted', None, 'invalid', -1, 0, float('nan')):
            if value != 'omitted':
                raw['heartRate'] = {'restingValue':value}
            result = {'ok':True,'data':[raw], '_fetchedAt':self.now.isoformat()}
            store_results(core, {'dailySummaries':result}, self.day, self.day, sleep={})
            r = self.result()
            m = r['metrics']['restingHeartRate']
            self.assertEqual((r['eligibleMetrics'], r['status']), (['hrv','sleepSeconds'], 'insufficient'))
            self.assertEqual((m['reference']['current'], m['fetchedAt'], m['attemptStatus'], m['retained']),
                             (60, old, 'available', True))
        raw['heartRate'] = {'restingValue':60}
        store_results(core, {'dailySummaries':result}, self.day, self.day, sleep={})
        self.assertEqual(self.result()['status'],'context_available')
        self.assertEqual(self.result()['metrics']['restingHeartRate']['fetchedAt'],self.now.isoformat())

    def test_partial_returns_only_its_own_measurements(self):
        from types import SimpleNamespace
        from studio_analytics.health import store_results
        self.db.commit()
        self.now += timedelta(seconds=1)
        stamp = self.now.isoformat()
        result = {'ok':True, 'partial':True, '_fetchedAt':stamp, '_attemptedAt':stamp}
        store_results(SimpleNamespace(archive_connection=lambda:self.db), {'dailySummaries':result}, self.day, self.day,
                      rows=[{'date':str(self.day),'restingHeartRate':61}])
        m = self.result()['metrics']['restingHeartRate']
        self.assertEqual((m['reference']['current'],m['fetchedAt'],m['retained'],m['attemptStatus']), (61,stamp,False,'partial'))
        self.assertNotIn('restingHeartRate',self.result()['eligibleMetrics'])

    def test_invalid_fetch_time_preserves_observation_and_future_reference(self):
        from types import SimpleNamespace
        from studio_analytics.health import store_results
        core = SimpleNamespace(archive_connection=lambda:self.db)
        self.db.commit()
        for stamp in ('', 'bad', '2026-01-01T10:00:00', None):
            result = {'ok':True, '_fetchedAt':stamp}
            store_results(core, {'dailySummaries':result}, self.day, self.day,
                          rows=[{'date':str(self.day),'restingHeartRate':99}])
            r = self.result()
            m = r['metrics']['restingHeartRate']
            self.assertEqual((m['reference']['current'], m['attemptStatus']), (60,'unknown'))
            self.assertNotIn('restingHeartRate',r['eligibleMetrics'])
        self.day += timedelta(days=1)
        self.now += timedelta(days=1)
        m = self.result()['metrics']['restingHeartRate']['reference']
        self.assertEqual((m['current'],m['sampleDays'],m['median28d']), (None,10,60))

    def test_confirmation_expiry_calendar_and_safety(self):
        for stamp, expected in ((self.now-timedelta(hours=4), 'expired'), (self.now-timedelta(days=1), 'invalid_time'),
                                (self.now+timedelta(seconds=1), 'invalid_time'), (self.now.replace(tzinfo=None), 'invalid_time'),
                                (None, 'invalid_time')):
            r = self.result(reported_at=stamp)
            self.assertEqual((r['status'], r['subjective']['confirmation']), ('missing_subjective', expected))
            for feeling in ('pain','ill'):
                self.assertEqual(self.result(feeling=feeling, reported_at=stamp)['status'], 'assessment')
        stamp = self.now - timedelta(hours=4) + timedelta(seconds=2)
        r = self.result(reported_at=stamp)
        self.assertEqual(datetime.fromisoformat(r['nextReviewAt']), self.now+timedelta(seconds=2))
        self.assertEqual(r['subjective']['reportedAt'], stamp.isoformat())

    def test_measurement_expiry_and_history(self):
        self.assertEqual(datetime.fromisoformat(self.result()['nextReviewAt']), self.now+timedelta(minutes=5))
        self.now += timedelta(minutes=5)
        r = self.result(feeling='unknown')
        self.assertEqual(r['eligibleMetrics'], [])
        self.assertEqual(datetime.fromisoformat(r['nextReviewAt']).astimezone(timezone.utc).hour, 23)
        for status in ('partial','failed','available'):
            self.db.execute('UPDATE health_fetches SET status=?,attempted_at=? WHERE observation_date=?',
                            (status,'invalid',str(self.day)))
            m = self.result()['metrics']['restingHeartRate']
            self.assertEqual((m['reference']['current'], m['reference']['median28d'], m['reference']['freshness']), (60,60,'unknown'))
        self.db.execute("UPDATE health_observations SET fetched_at='bad' WHERE observation_date=? AND metric='hrv'",(str(self.day),))
        self.assertEqual(self.result()['metrics']['hrv']['reference']['freshness'],'unknown')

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
        from unittest.mock import patch
        writes = self.db.total_changes
        with patch('socket.socket.connect', side_effect=AssertionError('unexpected network request')) as connect:
            r=self.result(feeling='unknown')
            self.result(anchor='123', treadmill=True)
            connect.assert_not_called()
        self.assertEqual(self.db.total_changes, writes)
        self.assertEqual(r['journal']['fatigue'],5)
        self.assertEqual(r['status'],'missing_subjective')
        self.assertFalse(r['nutrition']['usedForDecision'])
        self.assertIn('longitudinal',r['contextOnly'])
        self.assertIsNone(r['longitudinal'])
