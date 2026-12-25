import sqlite3
from contextlib import closing
from datetime import date
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio_analytics.run_patterns import revision_id
from studio_analytics.run_performance import register_performance


class CheckedHistory(TestCase):
    def test_shared_intent_and_checked_run_exclusion(self):
        db = sqlite3.connect(':memory:', check_same_thread=False)
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE activities(activity_id,activity_date,name,sport,is_run,distance_meters,
                duration_seconds,pace_seconds_per_km,average_heart_rate,training_load,elevation_gain);
            CREATE TABLE analytics_activity_snapshots(activity_id,data_json,fetched_at);
            CREATE TABLE analytics_activity_coverage(activity_date,complete,fetched_at);
            CREATE TABLE runna_plan(event_date,title,distance_km);
            CREATE TABLE activity_reviews(activity_id,watch_rpe,watch_feel,manual_rpe,manual_feel);
            CREATE TABLE activity_rpe(activity_id,rpe);
            CREATE TABLE nutrition_diary_days(entry_date,complete);
            CREATE TABLE nutrition_food_log_entries(entry_date,meal,snapshot_json,voided);
            CREATE TABLE health_observations(observation_date,value,metric);
            CREATE TABLE overview_plan_history(revision,current,removed,day,payload,plan_id);
            CREATE TABLE overview_link_history(revision,activity_id,current,action);
            INSERT INTO nutrition_diary_days VALUES ('2026-03-04',1);
            INSERT INTO nutrition_food_log_entries VALUES ('2026-03-04','breakfast','{"carbs":"120","kcal":"550"}',0);
            INSERT INTO overview_link_history VALUES (1,'3',1,'confirm');
            INSERT INTO overview_plan_history VALUES (1,1,0,'2026-03-03','{}',1);
        """)
        # Two manual examples support later names. Run 3 conflicts with all four split pulses.
        db.executemany("INSERT INTO activities VALUES (?,?,'Easy Run 4km','running',1,4000,1200,300,?,10,1)",
                       [(str(i), f'2026-03-0{i}', 170 if i == 3 else 140) for i in range(1, 6)])
        db.commit()
        db.execute('PRAGMA query_only=ON')
        app = FastAPI()
        core = SimpleNamespace(iso_today=lambda: date(2026, 3, 5), archive_connection=lambda: db)
        register_performance(app, core, None)
        choices = {'2026-03-01/1': 'easy', '2026-03-02/2': 'easy'}
        state = {revision_id(1): dict(day='2026-03-03', created='2026-03-01', intent='easy', pace=300, pulse=140, km=4)}
        splits = [dict(km=i, pulse=140, pace=300, coverage=1, pulseCoverage=1, stopped=0, ascent=0, moving=300)
                  for i in range(1, 5)]
        selected = dict(day='2026-03-05', activityId='5')
        with (patch('studio_analytics.run_purpose.choices', return_value=(choices, False)),
              patch('studio_analytics.run_performance.LocalRuns.read',
                    side_effect=lambda run, kind: dict(km=splits) if kind == 'metrics' else {}),
              patch('studio_analytics.run_patterns.read_state', return_value=state),
              TestClient(app) as client):
            pair = dict(selected, otherDay='2026-03-04', otherId='4')
            outlook = client.get('/run-outlook', params=selected)
            self.assertEqual(outlook.headers['cache-control'], 'private, no-store')
            self.assertEqual(outlook.json()['activityId'], '5')
            self.assertEqual([w['days'] for w in outlook.json()['lag']['windows']], [1,2,3,4,7])
            self.assertEqual(outlook.json()['lag']['windows'][0]['carbs'],120)
            self.assertIn('status', outlook.json()['expected'])
            self.assertEqual(client.get('/run-outlook', params=dict(selected, activityId='4')).status_code, 404)
            checked = client.get('/run-questions', params=selected)
            self.assertEqual(checked.headers['cache-control'], 'private, no-store')
            data = checked.json()
            self.assertEqual((data['total'], data['sensorExcluded'], data['usable']), (4, 1, 3))
            self.assertEqual(client.get('/run-questions', params=dict(selected, days=30)).status_code, 422)
            self.assertEqual(client.get('/run-questions', params=dict(selected, activityId='4')).status_code, 404)
            route = client.get('/run-route-match', params=pair)
            self.assertEqual(route.headers['cache-control'], 'private, no-store')
            self.assertEqual(route.json()['status'], 'missing')
            self.assertEqual(client.get('/run-route-match', params=pair,
                                        headers={'Sec-Fetch-Site': 'cross-site'}).status_code, 403)
            pick = client.get('/run-performance', params=dict(day=selected['day'], picker=True)).json()
            self.assertEqual(len(pick['runs']), 5)
            self.assertNotIn('samples', pick)
            duel = client.get('/run-duel', params=pair)
            self.assertEqual(duel.headers['cache-control'], 'private, no-store')
            self.assertEqual(duel.json()['matched'], 4)
            self.assertEqual(client.get('/run-duel', params=dict(pair, otherId='5')).status_code, 422)
            self.assertEqual(client.get('/run-duel', params=dict(pair, otherId='3')).status_code, 404)
            flagged = dict(selected, otherDay='2026-03-03', otherId='3')
            self.assertEqual(client.get('/run-duel', params=flagged).json()['matched'], 0)
            local = client.get('/run-local', params=selected).json()['diagnostics']
            self.assertEqual([r['activityId'] for r in local['history']], ['4', '2', '1'])
            self.assertIn(dict(day='2026-03-03', reason='sensor'), local['excluded'])
            perf = client.get('/run-performance', params=dict(day=selected['day'])).json()
            self.assertEqual([r['id'] for r in perf['runs'] if r['sensorCheck']], ['3'])
            self.assertEqual(len(perf['samples']), 4)
            saved, = perf['saved']
            self.assertEqual((saved['status'], saved['pace'], saved['pulse']), ('missing', None, None))

    def test_previous_week_distinguishes_recorded_zero_missing_and_rest(self):
        from datetime import date
        from studio_analytics.run_week import week
        with closing(sqlite3.connect(':memory:')) as db:
            db.execute('create table health_observations(observation_date text, metric text, value real)')
            d='2026-03-19'
            for distances,covered,count,expected in [([5000,0],True,2,5),([0],True,1,0),([None,5000],True,2,None),([-1,5000],True,2,None),([5000],False,1,None),([],True,0,0)]:
                with self.subTest(distances=distances,covered=covered,count=count):
                    entry=week(db,date(2026,3,20),{},{d:{'activityCount':count,'activityCoverage':covered}},[{'date':d,'distanceMeters':n} for n in distances])[-1]
                    self.assertEqual(entry['km'],expected)
                    self.assertEqual(entry['rest'],count==0 if covered else None)
