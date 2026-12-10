import sqlite3
import unittest
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

from studio_analytics.baseline import UNITS
from studio_analytics.health import METRICS,store_results
from studio_analytics.migrations import migration_12
from studio_analytics.recovery_context import recovery_history


class RecoveryCalendarTests(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        migration_12(self.db)
        self.db.executescript("""
        CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT, sport TEXT, is_run INTEGER,
          distance_meters REAL,duration_seconds REAL,pace_seconds_per_km REAL,average_heart_rate REAL,training_load REAL,elevation_gain REAL);
        CREATE TABLE activity_rpe(activity_id TEXT,activity_date TEXT,rpe REAL,updated_at TEXT);
        CREATE TABLE daily_journal(entry_date TEXT,fatigue REAL,updated_at TEXT);
        """)
        self.target=date(2026,1,1)
        self.stamp='2026-01-01T10:00:00+00:00'
    def put(self,day,k,v):
        self.db.execute('INSERT OR REPLACE INTO health_observations VALUES (?,?,?,?,?)',(str(day),k,v,METRICS[k][0],self.stamp))
    def report(self,day=None):
        d=day or self.target
        return recovery_history(self.db,d,14,d,datetime(2026,1,1,11,tzinfo=timezone.utc))
    def test_calendar_and_canonical_reference(self):
        from server import personal_recovery_baseline
        for d in (self.target,date(2026,3,29),date(2026,10,25)):
            rows=[]
            for n in range(7,0,-1):
                old=d-timedelta(days=n)
                rows.append(dict(date=str(old),hrv=50,restingHeartRate=60,totalSeconds=28800))
                for k,v in zip(UNITS,(50,60,28800)): self.put(old,k,v)
            for k,v in zip(UNITS,(45,65,25200)): self.put(d,k,v)
            self.put(d+timedelta(days=1),'hrv',100)
            base=personal_recovery_baseline({'history':rows,'totalSeconds':25200},{'hrvLastNight':45,'restingHeartRate':65},rows,d)
            result=self.report(d)
            row=result['rows'][-1]
            for k in UNITS:
                self.assertEqual(row['metrics'][k]['reference'],base['sleep' if k=='sleepSeconds' else k])
            self.assertTrue(row['withShortSleep'])
            self.assertEqual(row['comparable'],3)
            self.assertEqual(result['rows'][-2]['referenceCount'],0)
    def test_missing_breaks_run_and_never_borrows_a_date(self):
        for i in range(-15,1):
            for k,v in zip(UNITS,(50,60,28000) if i<-4 else (40,70,20000)):
                if not(i==-1 and k=='hrv'): self.put(self.target+timedelta(days=i),k,v)
        report=self.report()
        self.assertIsNone(report['rows'][-2]['lowHrvHighRhr'])
        self.assertEqual(report['patterns']['withShortSleep']['consecutive'],1)
        self.assertEqual(report['rows'][-2]['currentCount'],2)
        for k in ('sleepSeconds','restingHeartRate'):
            self.db.execute('DELETE FROM health_observations WHERE observation_date=? AND metric=?',(str(self.target),k))
        self.assertEqual(self.report()['rows'][-1]['currentCount'],1)
        self.assertEqual(self.report(self.target+timedelta(days=2))['rows'][-1]['currentCount'],0)
    def test_archived_observation_survives_failed_or_partial_refresh(self):
        self.put(self.target,'hrv',45)
        self.db.commit()
        core=SimpleNamespace(archive_connection=lambda:self.db)
        for status in ('partial','failed'):
            stamp='2026-01-01T'+('11' if status=='partial' else '12')+':00:00+00:00'
            source={'ok':True,'freshness':'stale','partial':True,'_attemptStatus':status,'_attemptedAt':stamp,'_fetchedAt':self.stamp}
            store_results(core,{'hrv':source},self.target,self.target,rows=[{'date':str(self.target),'hrv':99}])
            metric=self.report()['rows'][-1]['metrics']['hrv']
            self.assertEqual((metric['reference']['current'],metric['attemptStatus'],metric['retained']),(45,status,True))
            self.assertEqual(metric['fetchedAt'],self.stamp)
            self.assertEqual(metric['attemptedAt'],stamp)
    def test_previous_day_context(self):
        prev=str(self.target-timedelta(days=1))
        for i,day in enumerate([prev,prev,str(self.target)]):
            self.db.execute("INSERT INTO activities VALUES (?,?,?,'running',1,1000,300,300,140,20,0)",(str(i),day,'Run'))
        self.db.execute("INSERT INTO daily_journal VALUES (?,2,?)",(prev,self.stamp))
        self.db.execute("INSERT INTO activity_rpe VALUES ('0',?,3,?)",(prev,self.stamp))
        t=self.report()['rows'][-1]['previousTraining']
        self.assertEqual((t['load'],t['activityCount'],t['fatigue']),(None,2,2))
        self.assertEqual([a['rpe'] for a in t['activities']],[3,None])
        self.db.executemany('INSERT INTO analytics_activity_coverage VALUES (?,1,?)',[(prev,self.stamp),('2025-12-30',self.stamp)])
        first,second=self.report()['rows'][-2:]
        self.assertEqual(first['previousTraining']['load'],0)
        self.assertEqual(second['previousTraining']['load'],40)
