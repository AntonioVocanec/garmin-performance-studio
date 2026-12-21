import json
import sqlite3
import unittest
from datetime import date, timedelta
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from nutrition.migrations import MIGRATIONS
from studio_analytics.migrations import migration_12, migration_21
from studio_analytics.nutrition_patterns import nutrition_patterns
from studio_analytics.routes import create_router
from studio_analytics.run_evidence import run_evidence
from studio_analytics.training_nutrition import context_contrast, training_nutrition_day


DAY = timedelta(days=1)
STAMP = '2026-03-30T06:00:00+00:00'


class RunEvidenceTests(unittest.TestCase):
    def test_retained_sleep_is_never_used_for_the_summary(self):
        def context(seconds, retained):
            return dict(previousTraining=dict(load=57),
                        metrics=dict(sleepSeconds=dict(retained=retained, reference=dict(current=seconds))))

        refs = [dict(run=dict(date='2026-03-19'), context=context(10000, True)),
                dict(run=dict(date='2026-03-20'), context=context(25000, False))]
        self.assertEqual(context_contrast(context(26000, True), refs)['sleepSeconds'],
                         dict(reference=25000, knownDates=1, totalDates=2, delta=None))
        self.assertEqual(context_contrast(context(26000, False), refs)['sleepSeconds']['delta'], 1000)

    def setUp(self):
        self.day = date(2026, 3, 30)  # Calendar days span a Zagreb DST change.
        self.db = sqlite3.connect(':memory:', check_same_thread=False)
        self.addCleanup(self.db.close)
        for migrate in MIGRATIONS.values():
            migrate(self.db)
        migration_12(self.db)
        migration_21(self.db)
        self.db.executescript("""
            CREATE TABLE activities(activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL,
                pace_seconds_per_km REAL, average_heart_rate REAL, training_load REAL, elevation_gain REAL);
            CREATE TABLE activity_rpe(activity_id TEXT, activity_date TEXT, rpe REAL, updated_at TEXT);
            CREATE TABLE daily_journal(entry_date TEXT, fatigue REAL, updated_at TEXT);
            CREATE TABLE runna_plan(event_date TEXT, title TEXT, distance_km REAL);
        """)

    def when(self, offset):
        return str(self.day-offset*DAY)

    def activity(self, offset, key, *, kind='running', name='Test', km=5, ascent=10, pulse=140,
                 pace=330, plan='Easy Run', belt=None, is_run=True):
        day = self.when(offset)
        self.db.execute('INSERT INTO activities VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                        (key, day, name, kind, is_run, km*1000, 1650, pace, pulse, 40, ascent))
        if plan:
            self.db.execute('INSERT INTO runna_plan VALUES (?,?,?)', (day, plan, km))
        self.db.execute('INSERT INTO analytics_activity_snapshots VALUES (?,?,?)',
                        (key, json.dumps(dict(date=day+'T11:00:00', treadmillContext=belt,
                                              privateData='secret-marker')), STAMP))

    def log(self, offset, meal, carbs, kcal, *, confirmed=True, voided=False, estimated=False):
        day = self.when(offset)
        snapshot = dict(carbs=carbs, kcal=kcal, sourceKind='estimate' if estimated else 'food')
        self.db.execute('''INSERT INTO nutrition_food_log_entries
            (id,entry_date,meal,name,quantity,unit,snapshot_json,voided,created_at)
            VALUES (?,?,?,'secret-marker',1000,'g',?,?,?)''',
            (str(self.db.total_changes), day, meal, json.dumps(snapshot), voided, STAMP))
        self.db.execute('INSERT OR REPLACE INTO nutrition_diary_days VALUES (?,?)', (day, confirmed))

    def readonly(self):
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')

    def report(self, days=28, treadmill=False):
        return run_evidence(self.db, self.day, '1', days, self.day, treadmill)

    def test_indoor_long_run_counts_towards_recovery_but_is_not_an_outdoor_peer(self):
        from contextlib import nullcontext
        from studio_analytics.run_performance import register_performance
        self.activity(0, '111')
        self.activity(2, '222', kind='treadmill_running', km=20, plan='Long Run')
        for n in range(6):
            self.db.execute("INSERT INTO analytics_activity_coverage VALUES (?,1,?)", (self.when(n), STAMP))
        self.readonly()
        app = FastAPI()
        register_performance(app, SimpleNamespace(iso_today=lambda:self.day,
                             archive_connection=lambda:nullcontext(self.db)), None)
        with TestClient(app) as client:
            response = client.get('/run-local', params=dict(day=self.when(0), activityId='111'))
            self.assertEqual(response.status_code, 200)
            result = response.json()
            self.assertEqual(result['facts']['longRun']['hours'], 47)
            self.assertEqual(result['facts']['longRun']['bucket'], 48)
            self.assertFalse(result['diagnostics']['history'])
            params = dict(day=self.when(0), activityId='111', otherId='222', otherDay=self.when(2))
            self.assertEqual(client.get('/run-duel', params=params).status_code, 404)
            params['otherId'] = '111'
            self.assertEqual(client.get('/run-duel', params=params).status_code, 422)

    def test_calendar_boundaries_multiple_runs_and_activity_identity(self):
        self.activity(0, '1')
        self.activity(0, '2')  # Today's other run must not become a reference.
        self.activity(28, '3')
        self.activity(29, '4')
        self.activity(90, '5')
        self.activity(91, '6')
        self.activity(3, '7', name='Sauna')
        self.activity(4, '8', is_run=False)
        self.activity(-1, '9')
        self.log(92, 'breakfast', '10', '100')
        self.readonly()
        short = self.report()
        self.assertEqual((short['start'], short['end']), (self.when(28), self.when(1)))
        self.assertEqual([r['id'] for r in short['candidates']], ['3'])
        self.assertEqual(short['anchor']['planStatus'], 'ambiguous')
        self.assertEqual(short['candidates'][0]['reason'], 'unknownPurpose')
        report = self.report(90)
        self.assertEqual([r['id'] for r in report['candidates']], ['3', '4', '5'])
        self.assertEqual(report['candidates'][-1]['food'][1]['carbs'], 10)
        self.assertNotIn('secret-marker', json.dumps(report))
        self.assertIsNone(run_evidence(self.db, self.day, '3', 28, self.day))

    def test_meal_sums_use_recorded_snapshots_and_separate_unknown_from_zero(self):
        self.activity(0, '1')
        self.activity(1, '2')
        self.log(0, 'lunch', 999, 999)
        self.log(1, 'dinner', '12.125', 150)
        self.log(1, 'dinner', '0.875', 50)
        self.log(1, 'lunch', 0, '0')
        self.log(1, 'dinner', 999, 999, voided=True)
        self.log(2, 'lunch', '1', '50')
        self.log(2, 'lunch', None, '25', estimated=True)
        self.log(2, 'dinner', 0, None)
        self.log(3, 'lunch', 12, 100, confirmed=False)
        self.readonly()
        report = self.report()
        day, prior = report['anchor']['food']
        self.assertEqual((day['date'], prior['date']), ('2026-03-29', '2026-03-28'))
        self.assertEqual((day['entries'], day['carbs'], day['kcal'], day['complete']), (3, 13, 200, True))
        self.assertEqual(day['meals']['dinner'], dict(entries=2, carbs=13, kcal=200, estimated=False))
        self.assertEqual(day['meals']['lunch']['carbs'], 0)
        self.assertNotIn('breakfast', day['meals'])
        self.assertEqual((prior['carbs'], prior['kcal'], prior['estimated']), (None, None, True))
        self.assertEqual(prior['meals']['lunch'], dict(entries=2, carbs=None, kcal=75, estimated=True))
        self.assertFalse(report['candidates'][0]['food'][1]['complete'])

    def test_manual_review_preserves_watch_zero_for_later_fallback(self):
        self.activity(0, '1')
        self.activity(3, '2')
        self.db.execute("INSERT INTO activity_reviews VALUES ('1',0,0,9,100,NULL)")
        self.db.commit()
        current = self.report()['anchor']
        self.assertEqual((current['rpe'], current['feel']), (9, 100))
        self.db.execute("UPDATE activity_reviews SET manual_rpe=NULL,manual_feel=NULL WHERE activity_id='1'")
        self.readonly()
        current = self.report()['anchor']
        self.assertEqual((current['rpe'], current['feel']), (0, 0))

    def test_context_retains_an_old_reading_and_does_not_infer_a_rest_day(self):
        self.activity(0, '1')
        self.activity(3, '2')
        self.db.execute("INSERT INTO activity_reviews VALUES ('1',0,0,NULL,NULL,NULL)")
        self.db.execute("INSERT INTO analytics_activity_coverage VALUES (?,1,?)", (self.when(1), STAMP))
        self.db.execute("INSERT INTO nutrition_diary_days VALUES (?,1)", (self.when(1),))
        self.db.execute("INSERT INTO health_observations VALUES (?,'sleepSeconds',20000,'sleepHistory',?)",
                        (self.when(0), STAMP))
        self.db.execute("INSERT INTO health_fetches VALUES (?,'sleepHistory','failed',?,NULL)",
                        (self.when(0), '2026-03-30T07:00:00+00:00'))
        self.readonly()
        report = self.report()
        current = report['anchor']
        self.assertEqual(current['retained'], ['sleepSeconds'])
        self.assertEqual((current['rpe'], current['feel'], current['sleepSeconds']), (0, 0, 20000))
        self.assertIsNone(current['hrv'])
        self.assertIsNone(current['restingHeartRate'])
        self.assertEqual(current['load'], 0)
        self.assertIsNone(report['candidates'][0]['load'])
        self.assertEqual(current['food'][0], dict(date=self.when(1), complete=True,
                         meals={}, entries=0, carbs=None, kcal=None, estimated=False))

    def test_structural_rules_do_not_filter_interactive_metrics_or_relax_known_intent(self):
        self.activity(0, '1')
        self.activity(1, '2', kind='trail_running')
        self.activity(2, '3', km=5.501)
        self.activity(3, '4', ascent=30.1)
        self.activity(4, '5', pulse=0)
        self.activity(5, '6', plan='Tempo')
        self.activity(6, '7', plan=None)
        self.activity(7, '8', km=5.5, ascent=30, pulse=160, pace=350)
        self.readonly()
        self.assertEqual([r['reason'] for r in self.report()['candidates']],
                         ['subtype', 'distance', 'ascent', 'missingMeasurement',
                          'purpose', 'unknownPurpose', None])

    def test_next_plan_uses_one_known_intent_and_distance_without_disclosing_titles(self):
        self.activity(0, '1')
        self.db.executemany('INSERT INTO runna_plan VALUES (?,?,?)', [
            (self.when(-1), 'Tempo', 5), (self.when(-2), 'Easy Run', 6),
            (self.when(-3), 'Easy Run', 5), (self.when(-3), 'Recovery Run', 5),
            (self.when(-4), 'Easy Run', None), (self.when(-5), 'Easy Run secret-marker', 5.5),
            (self.when(-6), 'Easy Run', 5)])
        self.readonly()
        report = self.report()
        self.assertEqual(report['nextPlan'], dict(date=self.when(-5), distanceKm=5.5, intent='easy'))
        self.assertNotIn('secret-marker', json.dumps(report))
        later = run_evidence(self.db, self.day, '1', 28, self.day+6*DAY)
        self.assertEqual(later['nextPlan']['date'], self.when(-6))
        self.assertIsNone(run_evidence(self.db, self.day, '1', 28, self.day+7*DAY)['nextPlan'])

    def test_next_plan_excludes_distant_or_ambiguous_events(self):
        self.activity(0, '1')
        self.db.executemany('INSERT INTO runna_plan VALUES (?,?,?)', [
            (self.when(-1), 'Easy Run or Tempo', 5), (self.when(-91), 'Easy Run', 5)])
        self.readonly()
        self.assertIsNone(self.report()['nextPlan'])

    def test_auto_tie_breaks_on_confirmed_distinct_dates_capped_at_three_per_measure(self):
        self.activity(0, '1')
        # All windows already have three dates for each performance measure.
        for i, offset in enumerate((1, 2, 3, 10, 10, 10, 16, 20, 25, 30, 48, 73), 2):
            self.activity(offset, str(i))
        self.log(1, 'lunch', 125, 500)
        self.log(11, 'lunch', 0, 0)  # Three activities, one confirmed zero.
        self.log(17, 'lunch', 125, 500, estimated=True)
        self.log(21, 'lunch', 125, 500, confirmed=False)
        self.log(26, 'lunch', 125, 500)
        self.log(26, 'dinner', None, 100)
        for offset in (31, 49, 74):
            self.log(offset, 'lunch', 125, 500)
            self.log(offset, 'dinner', None, None, voided=True)
        self.readonly()

        def result(window):
            return training_nutrition_day(self.db, self.day, self.day, window=window)['workouts'][0]

        automatic = result('auto')
        self.assertEqual((automatic['windowDays'], automatic['windowReason']), (56, 'diaryCoverage'))
        self.assertEqual(result('7')['windowReason'], 'manual')
        self.assertEqual(result('28')['windowDays'], 28)
        self.assertEqual(result('84')['windowDays'], 84)

    def test_auto_window_prefers_dates_for_performance_and_keeps_shortest_tie(self):
        for offset in (0, 1, 2, 10, 30, 75):
            self.activity(offset, str(offset+1))
        self.log(2, 'dinner', 321, 1000)
        self.readonly()
        report = training_nutrition_day(self.db, self.day, self.day, window='auto')
        first = report['workouts'][0]
        self.assertEqual((first['windowDays'], first['windowReason']), (28, 'performance'))

    def test_distance_does_not_mask_unverified_belt_for_a_saved_followup(self):
        belt = dict(inclinePercent=1, equipmentId='A', calibration='verified',
                    speedSource='belt', distanceSource='belt')
        self.activity(0, '1', belt=belt, kind='treadmill_running', km=4.5)
        self.activity(1, '2', kind='treadmill_running', km=5)
        self.activity(2, '3', belt=belt, kind='treadmill_running', km=5)
        self.readonly()
        self.assertEqual([r['reason'] for r in self.report(treadmill=True)['candidates']],
                         ['treadmillUnknown', 'distance'])

    def test_treadmill_needs_opt_in_and_explicit_machine_conditions(self):
        common = dict(kind='treadmill_running', ascent=0)
        belt = dict(inclinePercent=1, equipmentId='A', calibration='verified',
                    speedSource='belt', distanceSource='belt')
        self.activity(0, '1', belt=belt, **common)
        self.activity(1, '2', **common)
        self.activity(2, '3', belt={**belt, 'inclinePercent': 2}, **common)
        self.activity(3, '4', belt=belt, **common)
        self.readonly()
        disabled = self.report()
        self.assertTrue(all(r['reason']=='treadmillOff' for r in [disabled['anchor'], *disabled['candidates']]))
        self.assertEqual([r['reason'] for r in self.report(treadmill=True)['candidates']],
                         ['treadmillUnknown','treadmillDifferent',None])
        report = training_nutrition_day(self.db, self.day, self.day, window='7')
        self.assertTrue(all(g['count']==0 for g in report['workouts'][0]['groups']))
        history = nutrition_patterns(self.db, self.day, 28, self.day, 'treadmill_running', enhanced=True)
        self.assertEqual(history['performancePatterns'], [])
        self.assertIsNone(history['rows'][-1]['workouts'][0]['pulseReference'])

    def test_independent_history_keeps_visible_dates_and_uses_the_extra_prior_day(self):
        for offset in (0, 1, 2, 27, 28):
            self.activity(offset, str(offset+1), pace=330+offset%2*10)
            self.log(offset+1, 'lunch', 100+offset%2*0.1, 500)
            self.db.execute("INSERT INTO health_observations VALUES (?,'sleepSeconds',20000,'sleepHistory',?)",
                            (self.when(offset), STAMP))
            self.db.execute("INSERT INTO analytics_activity_coverage VALUES (?,1,?)", (self.when(offset+1), STAMP))
        self.db.execute("INSERT INTO health_fetches VALUES (?,'sleepHistory','failed',?,NULL)",
                        (self.when(2), STAMP))
        self.readonly()
        enhanced = nutrition_patterns(self.db, self.day, 28, self.day, 'running', enhanced=True)
        self.assertEqual(len(enhanced['rows']), 28)
        self.assertEqual(enhanced['rows'][0]['date'], self.when(27))
        self.assertEqual(enhanced['rows'][-1]['date'], self.when(0))
        logged = enhanced['performancePatterns'][2]
        self.assertEqual((logged['runDays'], logged['nutritionDays'], logged['contextDays']), (4, 4, 3))
        self.assertEqual(logged['pairs'], 0)

    def test_selected_run_cannot_supply_a_fifth_historical_pair(self):
        for i in range(10):
            offset = i*2
            self.activity(offset, str(i+1), pace=330-8*(i%2))
            self.log(offset+1, 'lunch', 100+50*(i%2), 500+100*(i%2))
            self.db.execute("INSERT INTO health_observations VALUES (?,'sleepSeconds',20000,'sleepHistory',?)",
                            (self.when(offset), STAMP))
            self.db.execute("INSERT INTO analytics_activity_coverage VALUES (?,1,?)", (self.when(offset+1), STAMP))
        self.readonly()
        enhanced = nutrition_patterns(self.db, self.day, 28, self.day, 'running', enhanced=True)
        original = nutrition_patterns(self.db, self.day, 28, self.day, 'running')
        self.assertEqual(original['performancePatterns'][0]['pairs'], 5)
        logged = enhanced['performancePatterns'][2]
        self.assertEqual((logged['runDays'], logged['pairs'], logged['direction']), (9, 4, None))
        self.assertTrue(all(p['day'] < self.when(0) for p in logged['evidence']))
        self.assertEqual(enhanced['rows'][-1]['workouts'][0]['id'], '1')

    def test_pairing_includes_the_first_day_before_the_visible_diary_window(self):
        for offset in (26, 28):
            self.activity(offset, str(offset), pace=300+offset*4)
            self.log(offset+1, 'lunch', 140 if offset==26 else 200, 500)
            self.db.execute("INSERT INTO health_observations VALUES (?,'sleepSeconds',20000,'sleepHistory',?)",
                            (self.when(offset), STAMP))
            self.db.execute("INSERT INTO analytics_activity_coverage VALUES (?,1,?)", (self.when(offset+1), STAMP))
        self.readonly()
        report = nutrition_patterns(self.db, self.day, 28, self.day, 'running', enhanced=True)
        first = report['performancePatterns'][2]['evidence'][0]
        self.assertEqual((first['prior'], first['day'], first['priorIntake'], first['intake']),
                         (self.when(28), self.when(26), 200, 140))
        self.assertEqual(report['start'], self.when(27))
        self.assertEqual(report['coverage']['confirmed'], 1)

    def test_followup_uses_anchor_tolerance_and_only_later_days(self):
        self.activity(96, '1')
        self.activity(97, '2')
        self.activity(95, '3', km=5.52)  # within 10% of itself, outside anchor's 5 km Â± 10%.
        self.activity(93, '4', km=4.5)
        self.activity(90, '5', plan='Tempo Run')
        self.activity(6, '6')
        self.activity(5, '7')
        self.log(97, 'dinner', 220, 1000)
        self.log(98, 'dinner', 240, 1100)
        self.log(94, 'dinner', 120, 800)
        self.log(95, 'dinner', 140, 900)
        self.readonly()
        core = SimpleNamespace(archive_connection=lambda: self.db, iso_today=lambda: self.day)
        api = FastAPI()
        api.include_router(create_router(core))
        with TestClient(api) as client:
            def fetch(**values):
                return client.get('/api/analytics/run-followups', params={
                    'day':self.when(96), 'end':self.when(0), 'activityId':'1', **values})

            response = fetch()
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers['cache-control'], 'private, no-store')
            self.assertNotIn('secret-marker', response.text)
            report = response.json()
            self.assertEqual((report['day'], report['start'], report['end'], report['days']),
                             (self.when(96), self.when(95), self.when(6), 90))
            self.assertEqual([(r['id'], r['reason']) for r in report['candidates']],
                             [('3', 'distance'), ('4', None), ('5', 'purpose'), ('6', None)])
            self.assertEqual([d['carbs'] for d in report['anchor']['food']], [220, 240])
            self.assertEqual([d['carbs'] for d in report['candidates'][1]['food']], [120, 140])
            self.assertEqual(fetch(end=self.when(96)).json()['candidates'], [])
            self.assertEqual(len(fetch(end=self.when(94)).json()['candidates']), 1)
            self.assertEqual(fetch(activityId='3').status_code, 404)
            for value in (dict(end=self.when(-1)), dict(end=self.when(97)), dict(activityId='x'),
                          dict(activityId='9'*21), dict(day='0001-01-01')):
                self.assertEqual(fetch(**value).status_code, 422)

    def test_followup_rejects_other_same_day_runs_and_requires_treadmill_permission(self):
        belt = dict(inclinePercent=1, equipmentId='A', calibration='verified',
                    speedSource='belt', distanceSource='belt')
        for offset, key in [(5,'1'), (5,'2'), (4,'3')]:
            self.activity(offset, key, kind='treadmill_running', ascent=0, belt=belt)
        self.activity(3, '4', kind='treadmill_running', ascent=0)
        self.readonly()
        for opted in (True, False):
            result = run_evidence(self.db, self.day-5*DAY, '1', 5, self.day,
                                  treadmill=opted, followups=True)
            self.assertEqual([r['id'] for r in result['candidates']], ['3', '4'])
            self.assertEqual([r['reason'] for r in result['candidates']],
                             ['unknownPurpose','treadmillUnknown'] if opted else ['treadmillOff']*2)

    def test_section_route_validates_range_before_bounded_reads_and_keeps_raw_track_private(self):
        from test_run_sections import example
        self.activity(0, '1', km=3)
        self.activity(2, '2', km=6)
        self.activity(4, '3', km=5, plan='Intervals')
        self.activity(7, '4', km=1)
        self.db.execute('UPDATE activities SET duration_seconds=900 WHERE activity_id=?', ('1',))
        self.db.execute('UPDATE activities SET duration_seconds=1440 WHERE activity_id=?', ('2',))
        self.readonly()
        sources = {'1': example(1, 30, 3000)[1], '2': example(2, 28, 6000)[1]}
        calls = []

        def read(key, kind):
            calls.append((key, kind))
            return dict(ok=True, data=sources[key][kind])

        core = SimpleNamespace(archive_connection=lambda: self.db, iso_today=lambda: self.day, safe_call=read)
        api = FastAPI()
        api.include_router(create_router(core, detail_paths=lambda i: dict(summary=(i, 'summary'), chart=(i, 'chart'))))
        with TestClient(api) as client:
            def fetch(**values):
                args = dict(day=str(self.day), activityId='1', days=28)
                return client.get('/api/analytics/run-sections', params={**args, **values})
            for args in [dict(batch=-1), dict(batch=2), dict(days=365), dict(activityId='x'),
                         dict(offsetMeters=2001), dict(lengthMeters=800), dict(offsetMeters=-10)]:
                self.assertEqual(fetch(**args).status_code, 422)
            self.assertEqual(fetch(activityId='2').status_code, 404)
            self.assertEqual(calls, [])
            response = fetch()
            self.assertEqual(response.status_code, 200)
            self.assertIn('no-store', response.headers['cache-control'])
            item = response.json()
            self.assertEqual(item['section']['measuredRuns'], 1)
            self.assertEqual(item['candidates'][0]['section']['totalMeters'], 6000)
            self.assertEqual(item['candidates'][0]['paceSecondsPerKm'], 300)
            for raw in ('directLatitude', 'activityDetailMetrics', 'legs', 'longitude', 'summaryDTO'):
                self.assertNotIn(raw, response.text)
            self.assertEqual(fetch(offsetMeters=1000, lengthMeters=1200).json()['section']['lengthMeters'], 1200)
            self.assertEqual(len(calls), 4)

    def test_read_only_http_validation_and_no_store(self):
        self.activity(0, '1')
        self.readonly()
        core = SimpleNamespace(archive_connection=lambda: self.db, iso_today=lambda: self.day)
        api = FastAPI()
        api.include_router(create_router(core))
        with TestClient(api) as client:
            def fetch(**values):
                return client.get('/api/analytics/run-evidence', params={'day':self.when(0), 'activityId':'1', **values})

            response = fetch()
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers['cache-control'], 'private, no-store')
            self.assertEqual(response.json()['anchor']['id'], '1')
            self.assertEqual(fetch(days=90).status_code, 200)
            for value in (dict(days=29), dict(activityId='x'), dict(activityId='9'*21),
                          dict(day=self.when(-1)), dict(day='0001-01-01')):
                self.assertEqual(fetch(**value).status_code, 422)
            self.assertEqual(fetch(activityId='77').status_code, 404)
