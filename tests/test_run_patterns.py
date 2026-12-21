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

    def test_readiness_distinguishes_earlier_dates_missing_current_and_zero(self):
        rows=[run(i) for i in range(1,6)]
        self.store.weather(rows[0],dict(status='partial',temp=3,humidity=0))
        for r in rows[1:4]:
            self.store.weather(r,dict(status='available',temp=0,humidity=85,lat=1,lon=2))
        ready={}
        self.assertIsNone(explain(rows[-1],rows[:2],self.store,{},{},{},readiness=ready))
        self.assertEqual(ready,dict(pulse=2,pace=2))
        result=explain(rows[-1],rows,self.store,{},{},{},readiness=ready)
        self.assertEqual(ready['temp'],dict(n=3,present=False))
        self.assertNotIn('temp',result['comparisons'])
        self.store.weather(rows[-1],dict(status='available',temp=6,humidity=0))
        result=explain(rows[-1],rows,self.store,{},{},{},readiness=ready)
        self.assertEqual(result['comparisons']['temp']['center'],0)
        self.assertEqual(result['comparisons']['humidity']['current'],0)
        self.assertNotIn('lat',self.store.read(rows[1]))
        self.assertNotIn('temperature',self.store.read(rows[0]))
        self.assertFalse(result['factors'])

    def test_weather_fills_comparable_runs_and_respects_pause(self):
        self.rows=[run(1),run(2,pace=390),run(3)]
        q=self.queue(lambda _:self.fail('all base measurements present'))
        for r in self.rows:
            self.store.update(r,km=[dict(km=n,pulse=130,ascent=0,head=0) for n in range(1,4)])
        q.control(Control(action='start',days=90))
        self.assertTrue(q.wind_allowed())
        self.assertEqual(q.status(1,True)[0]['id'],'3')
        q.wind_load=lambda r:self.store.weather(r,dict(status='available',temp=0,humidity=71))
        with patch('studio_analytics.run_queue.time',return_value=1):
            q.tick()
        state=q.status(100)
        self.assertEqual((state['windDone'],state['weatherDone'],state['bothDone'],state['windPending']),(3,1,1,2))
        self.assertEqual(q.status(100,True)[0]['id'],'1')
        q.set_wind(False)
        self.assertIsNone(q.status(100,True))

    def test_weather_daily_limit_survives_retry_restart_and_resumes_next_day(self):
        self.rows=[run(i) for i in range(1,7)]
        q=self.queue(lambda _:self.fail('all base measurements present'))
        for r in self.rows:
            self.store.update(r,km=[dict(km=n,pulse=130,ascent=0,head=0) for n in range(1,4)])
        q.control(Control(action='start',days=90))
        q.set_wind(True,4)
        q.wind_load=lambda r:self.store.weather(r,dict(status='available',temp=0,humidity=71))
        for t in (1,25,50,75):
            with patch('studio_analytics.run_queue.time',return_value=t):
                q.tick()
        state=q.status(100)
        self.assertEqual((state['windUsed'],state['windPending'],state['windLimit'],state['eta']),(4,2,4,None))
        q.set_wind(False,12)
        self.assertEqual(q.status(125)['windLimit'],4)
        q.set_wind(None,24)
        self.assertFalse(q.wind_allowed())
        q.set_wind(True)
        self.assertEqual(q.status(125)['windLimit'],24)
        q.set_wind(False)
        q=self.queue(None)
        q.set_wind(True,4)
        q.control(Control(action='retry',days=90))
        self.assertIsNone(q.status(125,True))
        self.core.iso_today=lambda:date(2026,3,15)
        self.assertEqual(q.status(130)['windUsed'],0)
        self.assertIsNotNone(q.status(130,True))

    def test_saved_interval_plan_requires_identity_protocol_and_unchanged_laps(self):
        from studio_analytics.run_repeats import read_series,series
        anchor=dict(run(4),intent='intervals')
        rows=[dict(kind='active',seconds=100,pace=250,pulse=140,startMeters=i*400,endMeters=(i+1)*400)
              for i in range(2)]
        known=[dict(r,unit='DISTANCE',planned=400,target=249) for r in rows]
        result=dict(series(known),chartState='ready',planState='ready')
        self.store.review(anchor,dict(series=result,actual=known))
        reader=SimpleNamespace(local=self.store,paths=lambda _:dict(workouts=('plan',{})),
                               read=lambda *_:dict(status=503))
        def load(run,items):
            return read_series(reader,run,[dict(r) for r in items],remember=True)
        self.assertEqual(load(anchor,rows)['planState'],'archived')
        self.assertEqual(load(anchor,rows)['protocol'],result['protocol'])
        self.assertFalse(load(dict(anchor,id='77'),rows)['protocol'])
        self.assertFalse(load(anchor,[dict(rows[0],seconds=101),rows[1]])['protocol'])
        reader.read=lambda *_:dict(status=404)
        self.assertFalse(load(anchor,rows)['protocol'])
        reader.read=lambda *_:dict(status=503)
        self.store.update(anchor,protocol='changed')
        self.assertFalse(load(anchor,rows)['protocol'])

    def test_partial_resume_pause_and_new_run(self):
        calls=[]
        def fetch(r):
            calls.append(r['id'])
            self.store.update(r,km=[dict(km=k,pulse=130,ascent=0) for k in (1,2,3)])
        q=self.queue(fetch)
        q.set_wind(False)  # Isolate resuming the base queue while weather is paused.
        self.assertFalse(q.state()['enabled'])
        self.assertEqual(q.tick(),120)
        self.assertEqual(calls,[])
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

    def test_explicit_moved_activity_is_reserved_even_when_unmatched_or_revoked(self):
        day=date(2026,3,5)
        for d in (4,5):
            p=dict(revision=revision_id('v'+str(d)),km=3,day=run(d)['date'],intent='easy',
                   expected={k:dict(n=3,center=value) for k,value in [('pace',300),('pulse',130)]})
            save_prediction(self.store.folder,p,date(2026,3,2))
        db=sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript('''
        CREATE TABLE overview_plan_history (revision,day,current,removed);
        CREATE TABLE overview_link_history (revision,activity_id,current,action);
        INSERT INTO overview_plan_history VALUES ('v4','2026-03-04',1,0),('v5','2026-03-05',1,0);
        INSERT INTO overview_link_history VALUES ('v4','5',1,'confirm');
        ''')
        with patch('studio_analytics.training.read_activities',return_value=[run(5)]) as read, patch(
                'studio_analytics.training_nutrition.annotate_runs'):
            def statuses():
                return [x['status'] for x in evaluations(db,self.store.folder,day,None)]
            self.assertEqual(statuses(),['unconfirmed','linked'])
            read.return_value=[run(5,pulse=255)]
            self.assertEqual(statuses(),['unconfirmed','missing'])
            db.execute("UPDATE overview_link_history SET action='revoke'")
            read.return_value=[run(5)]
            self.assertEqual(statuses(),['unique','revoked'])

    def test_history_wind_automatic_without_duplicate_count(self):
        q=self.queue(lambda _:self.fail('all base measurements present'))
        for r in self.rows:
            self.store.update(r,km=[dict(km=n,pulse=130,ascent=0) for n in range(1,4)])
        q.control(Control(action='start',days=180))
        self.assertTrue(q.wind_allowed())
        q.wind_load=lambda r:self.store.update(r,km=[dict(km=n,head=0) for n in range(1,4)])
        with patch('studio_analytics.run_queue.time',return_value=1):
            q.tick()
        state=q.status(100)
        self.assertEqual((state['total'],state['done'],state['windDone'],state['windPending']),(2,2,1,1))
        q.set_wind(False)
        self.assertIsNone(q.status(100,True))
        self.assertEqual(q.status(100)['windDone'],1)
        self.core.iso_today=lambda:date(2026,6,2)
        q.set_wind(True)
        self.assertEqual(q.status(100)['windTotal'],0)

    def test_history_respects_date_and_quality(self):
        from studio_analytics.run_patterns import validation
        rows=[run(i) for i in range(1,4)]+[run(4,pulse=150),run(4,pulse=110),run(5,pulse=255)]
        rows[0]['plan']['status']='inferred'
        self.assertFalse(validation(rows,run(4)['date'],self.store))
        rows[0]['plan']['status']='matched'
        result=validation(rows[::-1],run(4)['date'],self.store)
        self.assertEqual(result[0]['n'],1)
        self.assertEqual(result[0]['pulse'],dict(error=20,bias=0))
        self.assertEqual(headwind(dict(km=[dict(head=12),dict(head=-12)]),2,True),12)

    def test_intermediate_rise_and_unequal_intervals(self):
        from studio_analytics.run_performance import fatigue
        rows=[dict(km=i,pulse=140 if i in (4,5) else 130,pace=315,moving=315,ascent=0) for i in range(1,9)]
        result=fatigue(dict(run(1),distanceMeters=8000),dict(km=rows),profile=True)
        self.assertEqual(result['event']['start'],4)
        self.assertEqual(result['finish']['pulse'],0)
        self.assertEqual(next(c['delta'] for c in result['changes'] if c['key']=='pulse'),0)
        work=[dict(number=i,target=250 if i!=4 else 260,planned=400,unit='m',
                   pace=250 if i<3 else 261,pulse=130) for i in range(1,6)]
        self.assertIsNone(interval_shifts(dict(work=work))[0]['first'])

    def test_rest_reasons_and_plan_correction(self):
        from studio_analytics.run_repeats import rest_metrics
        samples=[SimpleNamespace(time=i,hr=140) for i in range(0,125)]
        pause=dict(_from=60,_to=118,seconds=60)
        result=rest_metrics(samples,dict(_to=60),pause)
        self.assertEqual(result['restReason'],'boundary')
        self.assertEqual(result['drop30'],0)
        self.assertNotIn('drop60',result)
        self.assertEqual(rest_metrics(samples,dict(_to=60),dict(pause,_to=140))['restReason'],'gap')
        self.assertEqual(rest_metrics([],dict(_to=60),pause)['restReason'],'samples')
        self.store.update(run(1),work=[dict(number=1)],easy=[],protocol='valid')
        self.store.review(run(1),dict(series=dict(planState='limited')))
        self.assertEqual(self.store.read(run(1))['protocol'],'valid')
        self.store.review(run(1),dict(state='mismatch'))
        self.assertFalse(self.store.read(run(1))['work'])
