from contextlib import nullcontext
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_performance import backtest, comparisons, fatigue, register_performance
from studio_analytics.run_sections import prepare_source

if __package__:
    from .test_run_sections import example
else:
    from test_run_sections import example


class ArchiveTests(TestCase):
    def setUp(self):
        folder=TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path=Path(folder.name)/'tests.sqlite3'
        self.local=LocalRuns(self.path)
        self.run_data,self.raw=example(1,10,6000,pause=25)
        self.run_data.update(plan={'intent':'long'},isRun=True,isSauna=False,durationSeconds=1440)

    def test_preserve_measured_sequence_separately_from_plan(self):
        planned=[dict(kind='fast',startMeters=0,endMeters=1000)]
        actual=[dict(kind='active',startMeters=0,endMeters=985,seconds=300,pulse=133,_from=10)]
        self.local.review(self.run_data, dict(plan=planned,actual=actual,sourceStatus='ready'))
        self.local.review(self.run_data, dict(plan=planned,sourceStatus='timeout'))
        saved=self.local.read(self.run_data)
        self.assertEqual(saved['actualBlocks'],[dict(kind='active',startMeters=0,endMeters=985,seconds=300)])
        self.assertEqual(saved['blocks'][0]['endMeters'],1000)
        self.local.review(self.run_data,dict(sourceStatus='totals'))
        self.assertEqual(self.local.read(self.run_data)['actualBlocks'],[])

    def test_verify_named_pair_only_after_request_and_without_storing_raw_samples(self):
        class Core:
            ARCHIVE_PATH=self.path
            iso_today=staticmethod(lambda:date(2026,1,10))
            archive_connection=staticmethod(lambda:nullcontext(None))
        app=FastAPI()
        register_performance(app,Core(),None)
        rows=[dict(self.run_data,id=str(i),date=f'2026-01-0{i}',type='treadmill_running',
                   name='400m Repeats',plan=dict(status='missing',intent='undecided')) for i in [1,2]]
        body=dict(day=rows[1]['date'],activityId='2',otherDay=rows[0]['date'],otherId='1')
        path='/run-archive/segments'
        parts=[dict(kind='active',startMeters=i*400,endMeters=(i+1)*400,seconds=110,pulse=160,_from=10) for i in range(2)]
        with patch('studio_analytics.run_performance.read_activities',return_value=rows), \
                patch('studio_analytics.run_performance.annotate_runs'), \
                patch('studio_analytics.run_review.watch') as watch, TestClient(app) as client:
            self.assertEqual(client.post(path,json=body).status_code,404)
            body.update(treadmill=True)
            self.assertEqual(client.post(path,json=body,headers={'Sec-Fetch-Site':'cross-site'}).status_code,403)
            self.assertEqual(client.post(path,json=dict(body,otherDay=body['day'])).status_code,422)
            self.assertEqual(client.post(path,json=dict(body,otherId='7')).status_code,404)
            watch.assert_not_called()
            watch.return_value=([],'limited')
            self.assertEqual(client.post(path,json=body).status_code,429)
            watch.return_value=([],'none')
            self.assertEqual(client.post(path,json=body).json()['status'],'missing')
            watch.return_value=(parts,'ready')
            watch.reset_mock()
            for _ in range(2):
                self.assertEqual(client.post(path,json=body).json(),dict(ok=True,status='verified'))
            self.assertEqual(watch.call_count,2)
            for row in rows:
                self.assertEqual(self.local.read(row)['actualBlocks'],LocalRuns.measured(parts))

    def test_distance_time_quality_and_privacy(self):
        chart=self.raw['chart']
        chart['metricDescriptors'].append(dict(key='directPower',metricsIndex=7,unit={'key':'W'}))
        for row in chart['activityDetailMetrics']:
            row['metrics'].append(240)
        source=prepare_source(self.run_data,**self.raw)
        self.local.track(self.run_data,source,chart,[dict(km=1,coverage=1,head=3)])
        self.local.track(self.run_data,source,chart)
        data=self.local.read(self.run_data)
        self.assertEqual(len(data['km']),6)
        self.assertEqual(data['km'][1]['elapsed'],625)
        self.assertEqual(data['km'][0]['head'],3)
        self.assertEqual(data['km'][0]['power'],240)
        self.assertEqual(data['km'][1]['pace'],300)
        self.assertNotRegex(str(data).lower(),'longitude|latitude|gps|route|metricsindex')
        self.assertFalse(self.local.read(dict(self.run_data,distanceMeters=5999)))

    def test_fatigue_requires_contiguous_distances_and_same_block(self):
        rows=[dict(km=k,pace=300,moving=300,pulse=128 if k>=5 else 120,ascent=2,
                   cadence=170 if k>=4 else 180) for k in range(1,7)]
        f=fatigue(self.run_data,dict(km=rows))
        self.assertEqual(f['event']['start'],5)
        self.assertEqual(f['changes'][0]['first'],4)
        self.assertEqual(f['finish']['pulse'],8)
        self.assertIsNone(fatigue(self.run_data,dict(km=rows[:4]+rows[5:]))['event'])
        self.run_data['plan']['blocks']=[dict(kind='steady',startMeters=0,endMeters=4000),
                                       dict(kind='fast',startMeters=4000,endMeters=6000)]
        self.assertIsNone(fatigue(self.run_data,dict(km=rows))['event'])
        self.run_data['plan']['intent']='intervals'
        self.assertIsNone(fatigue(self.run_data,dict(km=rows)))

    def test_sensor_check_excludes_steady_trend(self):
        from studio_analytics.run_performance import summarize
        run = dict(self.run_data, name='test', plan={'intent':'easy'}, type='running', distanceMeters=6000,
                   paceSecondsPerKm=300, avgHeartRate=155, elevationGain=0)
        data = dict(km=[dict(km=i,pace=300,pulse=140 if i<4 else 170,coverage=1,pulseCoverage=1,stopped=0)
                        for i in range(1,7)])
        result = summarize(run, data)
        self.assertTrue(result['sensorCheck'])
        self.assertFalse(result['steady'])

    def test_date_balanced_backtest_uses_previous_runs_only(self):
        rows=[dict(date=str(i),steady=True,intent='easy',km=8,climb=1,pace=300 if i<4 else 315,
                   pulse=130,finish=None,protocol=None) for i in [1,1,2,3,4]]
        self.assertEqual(backtest(rows,'1')['pace'],dict(n=1,value=15))
        self.assertIsNone(comparisons(rows,rows[:3])[1]['delta'])
        self.assertEqual(comparisons(rows,rows[:4])[1]['before']['n'],3)

    def test_durable_log_conflicts_and_unreadable_data(self):
        item=dict(kind='water',ml=100,minute=1,carbs=0)
        self.local.replace_events(self.run_data,0,[item])
        again=LocalRuns(self.path)
        self.assertEqual(again.replace_events(self.run_data,0,[item])['revision'],1)
        with self.assertRaises(RuntimeError):
            again.replace_events(self.run_data,0,[])
        again.path(self.run_data,'fuel').write_bytes(b'broken')
        with self.assertRaises(ValueError):
            again.replace_events(self.run_data,1,[])

    def test_fuel_endpoint_checks_date_duration_units_and_revision(self):
        class Core:
            ARCHIVE_PATH=self.path
            iso_today=date.today
            archive_connection=staticmethod(lambda:nullcontext(None))
        app=FastAPI()
        register_performance(app,Core(),None)
        body=dict(day=self.run_data['date'],activityId='1',events=[],revision=0)
        with patch('studio_analytics.run_performance.read_activities',return_value=[self.run_data]), \
                patch('studio_analytics.run_performance.annotate_runs'), TestClient(app) as client:
            for minute,grams,status in [(25,25,422),(4,0,422),(4,25,200),(4,25,200),(4,28,409)]:
                body.update(events=[dict(kind='gel',minute=minute,carbs=grams,ml=0)])
                self.assertEqual(client.post('/run-fuel',json=body).status_code,status)
            self.assertEqual(client.post('/run-fuel',json=body,headers={'Sec-Fetch-Site':'cross-site'}).status_code,403)
            self.assertEqual(client.get('/run-local',params=dict(day=body['day'],activityId='1')).json()['revision'],1)
            self.assertEqual(client.post('/run-fuel',json=dict(body,revision=1,events=[])).json()['events'],[])

    def test_preparation_does_not_count_overlapping_or_estimated_diaries(self):
        import json
        import sqlite3
        from studio_analytics.run_performance import preparation
        db=sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE overview_plan_history(revision,plan_id,day,payload,current,removed);
            CREATE TABLE overview_link_history(revision,current,action);
        """)
        plan=dict(title='Easy Run',date='2026-03-11',distanceKm=6)
        db.execute("INSERT INTO overview_plan_history VALUES(1,1,'2026-03-11',?,1,0)",(json.dumps(plan),))
        runs=[dict(date=f'2026-03-{n:02d}',plan=dict(intent='easy'),distanceMeters=6000) for n in (3,5,7,9,10)]
        food={f'2026-03-{n:02d}':dict(entries=1,complete=True,carbs=200,kcal=2000,estimated=n==4)
              for n in range(1,11)}
        coverage={k:dict(fetchedAt=None,activityCoverage=True,load=0) for k in food}
        with patch('studio_analytics.run_performance.read_activities',return_value=[]), \
                patch('studio_analytics.run_performance.daily_loads',return_value=coverage), \
                patch('studio_analytics.run_performance._diaries',return_value=food):
            p=preparation(db,date(2026,3,10),runs)
            self.assertEqual(p['reference'][0],dict(n=4,carbs=200,kcal=2000))
            self.assertEqual(p['reference'][1],dict(n=3,carbs=400,kcal=4000))
            self.assertEqual(p['loads'][2]['load'],0)
            db.execute("UPDATE overview_plan_history SET removed=1")
            self.assertIsNone(preparation(db,date(2026,3,10),runs))
