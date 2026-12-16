import sqlite3
from datetime import date, datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase

from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio_analytics.run_monitor import register_monitor, Result
from studio_analytics.run_questions import prepare
from studio_analytics.run_week import weather_profile, week


class MonitorTest(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.path = root/'archive.sqlite3-run-monitor.json'
        core = SimpleNamespace(ARCHIVE_PATH=root/'archive.sqlite3',ROOT=root)
        self.calls = []
        self.watch = dict(key='earlier',day='2026-03-01',activityId='234',days=180)
        self.change = dict(watch=self.watch,revision=0)
        self.app = FastAPI()

        def calculate(watch):
            self.calls.append(watch)
            if self.fail:
                raise ValueError()
            return Result(through=date(2026,3,2),checked=datetime.now(timezone.utc),count=len(self.calls),
                          delta=None,level='insufficient',recent=[])
        self.fail = False
        self.tick = register_monitor(self.app,core,calculate)
        self.client = TestClient(self.app)

    def test_disabled_then_tick_refresh_and_stop(self):
        self.tick()
        url = '/run-monitor'
        self.assertIsNone(self.client.get(url).json()['watch'])
        self.assertFalse(self.path.exists())
        self.assertEqual(self.calls,[])
        result = self.client.put(url,json=self.change)
        self.assertEqual(result.status_code,200)
        self.assertIn('no-store',result.headers['cache-control'])
        self.tick()
        updated = self.client.get(url).json()
        self.assertEqual(updated['initial'],1)
        self.assertEqual(updated['result']['count'],2)
        self.assertEqual(self.client.put(url,json=self.change).status_code,409)
        self.fail = True
        self.assertRaises(ValueError,self.tick)
        self.assertTrue(self.client.get(url).json()['stale'])
        import json
        self.assertTrue(json.loads(self.path.read_text())['items'][0]['stale'])
        self.assertEqual(self.client.put(url,json=dict(revision=1,watch=None)).status_code,200)
        self.tick()
        self.assertEqual(len(self.calls),3)
        self.assertNotIn('earlier',self.path.read_text())

    def test_legacy_and_multiple_independent_watches(self):
        import json
        url = '/run-monitor'
        self.client.put(url,json=self.change)
        initial = self.client.get(url).json()['items'][0]
        self.path.write_text(json.dumps(dict(revision=1,watch=self.watch,initial=1,result=initial['result'])))
        self.assertEqual(len(self.client.get(url).json()['items']),1)
        for i,key in enumerate(('long','load','deficit','carbs'),1):
            saved = self.client.put(url,json=dict(revision=i,action='add',watch=dict(self.watch,key=key)))
            self.assertEqual(saved.status_code,200)
            self.assertEqual(len(saved.json()['items']),i+1)
        self.assertEqual(self.client.put(url,json=dict(revision=5,action='add',watch=dict(self.watch,key='temp'))).status_code,422)
        self.assertEqual(self.client.put(url,json=dict(revision=5,watch=None)).status_code,409)
        self.tick()
        updated = self.client.get(url).json()['items']
        self.assertEqual(updated[0]['previous']['count'],1)
        remaining = self.client.put(url,json=dict(revision=5,action='remove',watch=self.watch)).json()
        self.assertEqual([x['watch']['key'] for x in remaining['items']],['long','load','deficit','carbs'])
        self.assertEqual(self.client.put(url,json=dict(revision=5,action='refresh',watch=None)).status_code,409)

    def test_energy_requires_a_later_fresh_unique_daily_summary(self):
        from studio_analytics.health import _completed_energy
        core = SimpleNamespace(records=lambda data:data)
        yesterday = dict(calendarDate='2025-01-03',calories=dict(burnedTotal=2300))
        today = dict(calendarDate='2025-01-04',calories=dict(burnedTotal=500))
        def values(*rows,partial=False):
            return list(_completed_energy(core,dict(data=rows,partial=partial),
                        ['2025-01-03','2025-01-04'],'2025-01-04T10:01:02+00:00'))
        self.assertEqual(values(yesterday,today)[0][:3],('2025-01-03','burnedTotal',2300))
        self.assertFalse(values(yesterday,yesterday))
        self.assertEqual(values(dict(yesterday,calories={}),yesterday),values(yesterday))
        self.assertFalse(values(yesterday,dict(yesterday,calories=dict(burnedTotal=2000))))
        self.assertFalse(values(today))
        self.assertFalse(values(dict(yesterday,calendarDate='2025-01-03INVALID')))
        self.assertFalse(values(yesterday,partial=True))

    def test_prior_indoor_long_run_and_complete_diary(self):
        from studio_analytics.run_questions import extra_factors
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE analytics_activity_coverage(activity_date,complete);
            CREATE TABLE health_observations(observation_date,metric,value);
            INSERT INTO health_observations VALUES ('2025-01-05','burnedTotal',2400);
        """)
        db.executemany("INSERT INTO analytics_activity_coverage VALUES (?,1)",
                       [(str(date(2025,1,i)),) for i in range(1,7)])
        rows = [dict(id=1,date='2025-01-04',startedAt='2025-01-04T10:00',type='treadmill_running',plan=dict(intent='long')),
                dict(id=2,date='2025-01-06',startedAt='2025-01-06T09:00',type='running',plan=dict(intent='easy'))]
        history = [dict(activityId='2',diary='2025-01-05')]
        diary = dict(kcal=1900,complete=True,entries=3,estimated=False)
        for estimated, deficit in [(False,500),(True,None)]:
            extra_factors(db,history,rows,{'2025-01-05':dict(diary,estimated=estimated)},date(2025,1,6),date(2025,1,6))
            self.assertEqual(history[0]['long'],47)
            self.assertEqual(history[0]['deficit'],deficit)

    def test_distinct_prior_long_run_and_signed_deficit(self):
        from studio_analytics.run_questions import _question
        rows = [dict(day=str(i),diary='d'+str(i),pace=305,pulse=135+i,load=15,
                     longDay='long',long=24+i*20,deficit=-150+i*300) for i in range(6)]
        self.assertFalse(_question('long',rows)['pairs'])
        for i,row in enumerate(rows):
            row['longDay']=str(i)
        self.assertEqual(len(_question('long',rows)['pairs']),3)
        self.assertEqual(len(_question('deficit',rows)['pairs']),3)

    def test_reject_cross_site_invalid_and_damaged_state(self):
        url = '/run-monitor'
        self.assertEqual(self.client.put(url,json=self.change,headers={'Sec-Fetch-Site':'cross-site'}).status_code,403)
        self.assertEqual(self.client.put(url,json=dict(self.change,watch=dict(self.watch,key='wrong'))).status_code,422)
        self.path.write_text('{')
        self.assertEqual(self.client.put(url,json=self.change).status_code,503)
        self.assertEqual(self.path.read_text(),'{')
        self.assertEqual(self.calls,[])

    def test_later_dates_only_in_monitor(self):
        run = dict(date='2026-03-02')
        rows = [dict(day='2026-03-0'+str(n),pulse=142,pace=310,expected=4,measured=4,carbs=None)
                for n in range(1,5)]
        args = (run,rows,{},{},90)
        self.assertEqual([r['day'] for r in prepare(*args)[0]],['2026-03-01'])
        self.assertEqual([r['day'] for r in prepare(*args,through=date(2026,3,3))[0]],['2026-03-01','2026-03-03'])


    def test_following_day_may_use_diaries_near_the_reference_date(self):
        run = dict(date='2026-03-04')
        history = [dict(day='2026-03-05',pulse=142,pace=310,expected=4,measured=4,carbs=230)]
        food = {'2026-03-0'+str(n):dict(entries=1,complete=True,carbs=n*100) for n in range(1,5)}
        records,_,_ = prepare(run,history,food,{},90,through=date(2026,3,5))
        self.assertEqual(records[0]['earlier'],500)
        history[0]['day']='2026-03-03'
        self.assertIsNone(prepare(run,history,food,{},90)[0][0]['earlier'])


class WeekTest(TestCase):
    def test_zero_week_and_incomplete_records(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.execute('create table health_observations(observation_date,metric,value)')
        yesterday = '2025-12-31'
        db.execute("insert into health_observations values (?, 'sleepSeconds',0)",(yesterday,))
        loads = {yesterday:dict(activityCoverage=True,activityCount=0,load=0)}
        food = {yesterday:dict(complete=True,entries=1,estimated=False,carbs=0,kcal=None)}
        rows = week(db,date(2026,1,1),food,loads,[])
        self.assertEqual(len(rows),7)
        self.assertEqual(rows[0]['day'],'2025-12-25')
        for k in ('carbs','load','sleep','km','activities'):
            self.assertIsNone(rows[0][k])
            self.assertEqual(rows[-1][k],0)
        self.assertTrue(rows[-1]['rest'])
        self.assertIsNone(rows[-1]['kcal'])
        self.assertIsNone(rows[0]['rest'])

    def test_controlled_thresholds_and_missing_weather(self):
        rows = [dict(day=str(i),pace=270,pulse=140+10*(i%2),expected=3,measured=3,
                     temp=(4.3,8.3)[i%2],head=(1.4,4.4)[i%2],load=(2.2,32.2)[i%2]) for i in range(6)]
        for p in weather_profile(rows):
            self.assertEqual(p['controlled']['n'],3)
            self.assertEqual(p['controlled']['delta'],10)
        rows[1]['temp'] = None
        temp,wind = weather_profile(rows)
        self.assertEqual(temp['known'],5)
        self.assertEqual(wind['standard']['n'],3)
        self.assertIsNone(wind['controlled']['delta'])
