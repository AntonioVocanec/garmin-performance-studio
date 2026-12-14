import json
import sqlite3
from contextlib import nullcontext
from datetime import date,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile

from fastapi import HTTPException
from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_queue import History,Control,backup_runs,read_state
from studio_analytics.run_patterns import (expectation,save_prediction,explain,
    revision_id,evaluations,interval_shifts,headwind)


def run(i,pulse=130,pace=315):
    return dict(id=str(i),date=f'2026-03-{i:02d}',plan=dict(intent='easy',status='matched'),
                distanceMeters=3000,type='running',durationSeconds=900,elevationGain=10,
                paceSecondsPerKm=pace,avgHeartRate=pulse,isRun=True,isSauna=False)


class Patterns(TestCase):
    def setUp(self):
        folder=TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path=Path(folder.name)/'tests.sqlite3'
        self.store=LocalRuns(self.path)
        self.rows=[run(1),run(2)]
        self.core=SimpleNamespace(iso_today=lambda:date(2026,3,14),archive_connection=lambda:nullcontext(None))

    def queue(self,load):
        return History(self.core,self.store,lambda *_:self.rows,load)

    def test_partial_resume_pause_and_new_run(self):
        calls=[]
        def fetch(r):
            calls.append(r['id'])
            self.store.update(r,km=[dict(km=k,pulse=130,ascent=0) for k in (1,2,3)])
        q=self.queue(fetch)
        self.assertEqual(q.tick(),10)
        q.control(Control(action='start',days=180))
        self.store.update(run(2),km=[dict(km=1,pulse=None,ascent=0)])
        self.assertEqual(q.status(0)['partial'],1)
        with patch('studio_analytics.run_queue.time',return_value=0):
            q.tick()
        self.assertEqual(calls,['2'])
        restored=self.queue(fetch)
        self.assertEqual(restored.state()['days'],180)
        restored.control(Control(action='pause',days=180))
        restored.tick()
        self.assertEqual(calls,['2'])
        restored.control(Control(action='start',days=180))
        restored.tick()
        self.assertEqual(calls,['2','1'])
        self.assertEqual(restored.status(0)['done'],2)
        self.rows.append(run(3))
        self.assertEqual(restored.status(0,True)[0]['id'],'3')

    def test_rate_limit_survives_restart_and_manual_retry(self):
        def limited(r):
            raise HTTPException(429)
        q=self.queue(limited)
        q.control(Control(action='start',days=90))
        with patch('studio_analytics.run_queue.time',return_value=50):
            q.tick()
            q=self.queue(lambda *_:self.fail('should be paused'))
            q.control(Control(action='retry',days=90))
            self.assertTrue(q.status(100)['limited'])
            self.assertEqual(q.tick(),60)

    def test_defers_invalid_source_without_losing_other_dates(self):
        q=self.queue(lambda *_:None)
        q.control(Control(action='start',days=365))
        with patch('studio_analytics.run_queue.time',return_value=100):
            q.tick()
        self.assertEqual(q.status(110)['deferred'],1)
        self.assertEqual(q.status(110,True)[0]['id'],'1')
        self.assertEqual(q.status(90000,True)[0]['id'],'2')

    def test_backup_contains_user_files_without_queue_or_unrelated_files(self):
        self.store.update(run(1),elapsed=90)
        self.store.replace_events(run(1),0,[dict(minute=0,kind='gel',carbs=20,ml=0)])
        (self.store.folder/'random.json').write_text('{}')
        self.queue(None).control(Control(action='start',days=90))
        backup_runs(self.path,self.path)
        with ZipFile(self.path.with_suffix('.run-data.zip')) as z:
            self.assertEqual(len(z.namelist()),2)
            self.assertTrue(all(json.loads(z.read(n))['version']==1 for n in z.namelist()))
            self.assertIsNone(z.testzip())

    def test_explanation_excludes_today_and_unconfirmed_food(self):
        a=run(12,pulse=144)
        rows=[run(i,pulse=138 if i<=3 else 129) for i in range(1,11)]
        rows.extend([run(12,pulse=170),run(13,pulse=170),dict(run(4),type='track_running')])
        food={str(date.fromisoformat(r['date'])-timedelta(days=1)):dict(entries=1,
            complete=True,estimated=False,carbs=200 if int(r['id'])<=3 or r['id']=='12' else 300) for r in rows}
        e=explain(a,rows,self.store,food,{}, {})
        self.assertEqual(e['main']['n'],10)
        self.assertEqual(e['factors'][0]['key'],'carbs')
        self.assertEqual(e['factors'][0]['contrast'],9)
        food['2026-03-11']['estimated']=True
        self.assertFalse(explain(a,rows,self.store,food,{}, {})['factors'])
        self.assertIsNone(explain(a,rows[:2],self.store,food,{},{}))

    def test_wind_and_repeated_efforts(self):
        self.assertIsNone(headwind(dict(km=[dict(head=2)]),3))
        work=[dict(number=i,target=250 if i%2 else 300,planned=400,unit='m',
                   pace=250,pulse=135 if i<5 else 144) for i in range(1,9)]
        s=interval_shifts(dict(work=work,easy=[2,4,6,8]))
        self.assertEqual(s[1]['first'],5)
        self.assertIsNone(s[0]['first'])

    def test_persisted_forecast_is_not_rewritten_and_rejects_revisions(self):
        rows=[dict(date=run(i)['date'],pulse=125,pace=300+i) for i in (1,2,3,3,5)]
        when=date(2026,3,4)
        dates={r['date'] for r in rows}
        p=dict(revision=revision_id('v1'),km=3,day=str(when),intent='easy',
               expected=expectation(rows,dates,str(when)))
        self.assertEqual(p['expected']['pace']['n'],3)
        with self.assertRaises(ValueError):
            save_prediction(self.store.folder,p,when)
        save_prediction(self.store.folder,p,when-timedelta(days=1))
        p['expected']['pace']['center']=999
        save_prediction(self.store.folder,p,when-timedelta(days=1))
        self.assertEqual(read_state(self.store.folder,'expectations.json')[p['revision']]['pace'],302)
        db=sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript("""
        CREATE TABLE overview_plan_history (revision,day,current,removed);
        CREATE TABLE overview_link_history (revision,activity_id,current,action);
        INSERT INTO overview_plan_history VALUES ('v1','2026-03-04',1,0);
        """)
        with patch('studio_analytics.training.read_activities',return_value=[run(4)]) as read, \
             patch('studio_analytics.training_nutrition.annotate_runs'):
            result=evaluations(db,self.store.folder,when,p)[0]
            self.assertEqual((result['status'],result['pace'],result['pulse']),('unique',13,5))
            read.return_value.append(run(4))
            self.assertEqual(evaluations(db,self.store.folder,when,p)[0]['status'],'unconfirmed')
            db.execute("UPDATE overview_plan_history SET revision='v2'")
            self.assertEqual(evaluations(db,self.store.folder,when,p)[0]['status'],'changed')
