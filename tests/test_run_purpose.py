"""Synthetic plan attribution, Garmin distance instructions and reversible run purpose."""

import json
import sqlite3
import unittest
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from copy import deepcopy
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from nutrition.migrations import MIGRATIONS
from studio_analytics import run_structure
from studio_analytics.migrations import migration_12, migration_21
from studio_analytics.routes import create_router
from studio_analytics.run_structure import (
    attribution, description_blocks, distance_hint, enrich, remember_plans, workout_blocks,
)
from studio_analytics.training import read_activities
from studio_analytics.training_nutrition import annotate_runs


DAY = '2026-03-30'
RUN = dict(id='123', date=DAY, distanceMeters=5000, durationSeconds=1500)
PARAMS = dict(day=DAY, activityId=RUN['id'])
TITLE = 'Easy Run • 5 km'
PURPOSE = '/api/analytics/run-purpose'
STRUCTURE = '/api/analytics/run-structure'
EVIDENCE = '/api/analytics/run-evidence'


def step(meters, notes='', **fields):
    return dict(durationType='DISTANCE', durationValue=meters, notes=notes, **fields)


def workout(*steps, **fields):
    return [dict(steps=list(steps), **fields)]


def remember(title=TITLE, description='1 km warmup\n4 km easy'):
    remember_plans([dict(date=DAY, title=title, description=description, distanceKm=5)])


class PlanAttributionTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(run_structure, '_HINTS', OrderedDict()))

    def test_title_fallback_requires_total_or_unambiguous_single_distance(self):
        self.assertEqual(distance_hint(TITLE, 7), (7, 'archive'))
        self.assertEqual(distance_hint(TITLE, 0), (None, 'invalidDistance'))
        for title, km in [('Tempo • 5,25 km', 5.25), ('Long Run 21.1km', 21.1),
                          ('Recovery Run 3 mi', 4.828032), ('5K Easy Run', 5), ('Easy Run #4 - 5 km Easy', 5),
                          ('Intervals 6 × 400m | 8 km', 8), ('Fartlek total: 8 km', 8)]:
            with self.subTest(title=title):
                length, source = distance_hint(title, None)
                self.assertEqual(source, 'title')
                self.assertAlmostEqual(length, km)
        for title in ('Intervals 1 km', '6 × 1km', 'Tempo 6x 1km', 'Rolling 400s 1 km',
                      'Tempo 1km + 4 km', 'Easy Run 3–5 km', 'Long Run 3:10/km',
                      'Tempo 5km + 400m', 'Easy Run 5000 km', 'Easy Run • 0 km', '5 km', None):
            with self.subTest(title=title):
                self.assertIsNone(distance_hint(title, None)[0])

    def test_only_one_matching_plan_on_one_run_date_can_supply_intent(self):
        plan = (TITLE, None)
        for plans, count, meters, reason in [
                ([], 1, 5000, 'missing'), ([plan, plan], 1, 5000, 'manyPlans'),
                ([plan], 2, 5000, 'manyRuns'), ([plan], 1, None, 'distance'),
                ([plan], 1, 5501, 'distance'), ([('Intervals 1 km', None)], 1, 1000, 'missingDistance'),
                ([('Tempo or Easy Run', 5)], 1, 5000, 'unclassified')]:
            with self.subTest(reason=reason):
                result = attribution(dict(RUN, distanceMeters=meters, name='Easy Run'), plans, count)
                self.assertEqual((result['intent'], result['reason'], result['blocks']), ('undecided', reason, []))
        for meters in (4500, 5500):
            result = attribution(dict(RUN, distanceMeters=meters), [plan], 1)
            self.assertEqual((result['intent'], result['source'], result['status']), ('easy', 'title', 'matched'))
        self.assertEqual(attribution(RUN, [('Fartlek • 5 km', None)], 1)['intent'], 'intervals')

    def test_dated_description_fallback_uses_derived_fields_only(self):
        title = 'Workout • 5 km'
        remember(title, 'Easy Run • 5 km\n1 km warmup\n4 km easy\n📲 private-marker')
        plans = [(title, 5)]
        result = attribution(RUN, plans, 1)
        self.assertEqual((result['intent'], result['source']), ('easy', 'description'))
        self.assertEqual([x['kind'] for x in result['blocks']], ['warmup', 'easy'])
        self.assertNotIn('private-marker', repr(run_structure._HINTS))
        self.assertNotIn(title, repr(run_structure._HINTS))
        self.assertEqual(attribution(dict(RUN, date='2026-03-29'), plans, 1)['intent'], 'undecided')
        self.assertEqual(attribution(RUN, [('Other title', 5)], 1)['blocks'], [])
        self.assertEqual(attribution(dict(RUN, distanceMeters=10000), [(title, 10)], 1)['blocks'], [])
        manual = attribution(RUN, plans, 1, 'tempo')
        self.assertEqual((manual['intent'], manual['source'], manual['automaticIntent']), ('tempo', 'manual', 'easy'))
        self.assertEqual(manual['blocks'], [])
        self.assertEqual(attribution(RUN, plans, 1), result)
        remember(title, 'Unknown')
        self.assertEqual(attribution(RUN, plans, 1)['blocks'], [])

    def test_distance_description_preserves_decimal_commas_and_km_targets(self):
        self.assertEqual(description_blocks(
            '1,5 km warm-up, 2.5 km steady at 4:32/km; 1000m cool-down\n📲 123 km private', 5), [
                dict(startMeters=0, endMeters=1500, kind='warmup'),
                dict(startMeters=1500, endMeters=4000, kind='steady', targetPace=272),
                dict(startMeters=4000, endMeters=5000, kind='cooldown')])

    def test_ambiguous_or_incomplete_descriptions_never_shift_a_phase(self):
        for text in ('10 min warmup\n5 km easy', '2 × 5 km easy', '3km easy\n2km unknown',
                     '5 km easy with 1 km tempo', '4 km easy', '0 km easy\n5 km easy',
                     '01:00 recovery\n5 km easy', '• 200m recovery\n5km easy',
                     '9'*400 + 'km easy', '5000m easy\n15s recovery'):
            with self.subTest(description=text[:25]):
                self.assertEqual(description_blocks(text, 5), [])


class WorkoutStructureTests(unittest.TestCase):
    def test_exact_repeat_expansion_preserves_recovery_and_does_not_mutate_source(self):
        data = workout(step(1000, intensity='WARMUP'), step(800, 'Tempo 4:25/km'),
                       step(200, intensity='REST'), dict(durationType='REPEAT_UNTIL_STEPS_CMPLT',
                                                         durationValue=1, targetValue=3),
                       step(1000, intensity='COOLDOWN'))
        before = deepcopy(data)
        blocks, reason = workout_blocks(data, 5000)
        self.assertIsNone(reason)
        self.assertEqual([b['kind'] for b in blocks], ['warmup'] + ['fast', 'recovery']*3 + ['cooldown'])
        self.assertEqual([b['startMeters'] for b in blocks], [0, 1000, 1800, 2000, 2800, 3000, 3800, 4000])
        self.assertEqual([b['endMeters'] for b in blocks], [1000, 1800, 2000, 2800, 3000, 3800, 4000, 5000])
        self.assertEqual([b['targetPace'] for b in blocks if b['kind'] == 'fast'], [265]*3)
        self.assertEqual(data, before)

    def test_progression_requires_decreasing_target_pace_not_just_name(self):
        for second, role in [('4:40/km', 'progression'), ('4:55/km', 'fast'), ('5:00/km', 'fast')]:
            data = workout(step(2000, '4:55/km'), step(3000, second), workoutName='Progressive')
            self.assertEqual([b['kind'] for b in workout_blocks(data, 5000)[0]], [role, role])
        self.assertEqual(workout_blocks(workout(step(5000, targetType='SPEED')), 5000), ([], 'unknownRole'))

    def test_timed_unknown_or_conflicting_workout_is_not_partially_reconstructed(self):
        easy = step(5000, 'easy')
        for data, reason in [
                ([], 'missing'), (workout(easy)*2, 'missing'), (workout(*([easy]*81)), 'missing'),
                (workout(easy, dict(durationType='TIME', durationValue=60)), 'timed'),
                (workout(step(5000, 'easy', stepIndex=2)), 'ambiguous'),
                (workout(step(0, 'easy')), 'ambiguous'), (workout(step(4000, 'easy')), 'distance'),
                (workout(step(5000, intensity='ACTIVE')), 'unknownRole')]:
            with self.subTest(reason=reason):
                self.assertEqual(workout_blocks(data, 5000), ([], reason))

    def test_invalid_or_unbounded_repeat_is_rejected(self):
        for first, count in ((-1, 2), (2, 2), (1.5, 2), (0, 1), (0, 2.5), (0, 41), (1, 51)):
            with self.subTest(first=first, count=count):
                repeat = dict(durationType='REPEAT_UNTIL_STEPS_CMPLT', durationValue=first, targetValue=count)
                self.assertEqual(workout_blocks(workout(step(500, 'fast'), step(500, 'recovery'), repeat), 5000),
                                 ([], 'ambiguous'))

    def test_wrong_activity_stale_partial_and_failures_are_never_cached_as_success(self):
        good = dict(ok=True, data=workout(step(5000, 'easy'), activityId=123))
        read = Mock(side_effect=[dict(good, partial=True), dict(good, freshness='stale'),
                                 dict(ok=True, data=workout(step(5000, 'easy'), activityId='124')),
                                 OSError(), good])
        reader = SimpleNamespace(paths=lambda key: dict(workouts=(key, {})), read=read)
        self.assertEqual(enrich(RUN, reader, cached_only=True), RUN)
        self.assertEqual(enrich(dict(RUN, id='invalid'), reader)['id'], 'invalid')
        read.assert_not_called()
        for _ in range(4):
            self.assertEqual(enrich(RUN, reader), RUN)
        success = enrich(RUN, reader)
        self.assertEqual(success['blocks'], [dict(startMeters=0, endMeters=5000, kind='easy')])
        self.assertEqual(enrich(RUN, reader, cached_only=True), success)
        self.assertNotIn('blocks', enrich(dict(RUN, distanceMeters=4500), reader, cached_only=True))
        self.assertEqual(read.call_count, 5)
        self.assertNotIn('blocks', RUN)


class PurposeApiTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(run_structure, '_HINTS', OrderedDict()))
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.archive = self.root / 'test.sqlite3'
        self.settings = Path(str(self.archive) + '-run-purpose.json')
        with closing(sqlite3.connect(self.archive)) as db:
            for migrate in MIGRATIONS.values():
                migrate(db)
            migration_12(db)
            migration_21(db)
            db.executescript("""
                CREATE TABLE activities(activity_id TEXT PRIMARY KEY, activity_date TEXT, name TEXT,
                    sport TEXT, is_run INTEGER, distance_meters REAL, duration_seconds REAL,
                    pace_seconds_per_km REAL, average_heart_rate REAL, training_load REAL, elevation_gain REAL);
                CREATE TABLE activity_rpe(activity_id TEXT, activity_date TEXT, rpe REAL, updated_at TEXT);
                CREATE TABLE daily_journal(entry_date TEXT, fatigue REAL, updated_at TEXT);
                CREATE TABLE runna_plan(event_date TEXT, title TEXT, distance_km REAL);
                INSERT INTO activities VALUES
                    ('121','2026-03-29','Test','running',1,5000,1500,300,140,35,12),
                    ('123','2026-03-30','Test','running',1,5000,1500,300,140,35,12),
                    ('124','2026-03-30','Test','cycling',0,5000,1500,300,140,35,12),
                    ('125','2026-03-30','Sauna','running',1,5000,1500,300,140,35,12);
                INSERT INTO runna_plan VALUES
                    ('2026-03-29', 'Tempo', 5),
                    ('2026-03-30', 'Easy Run • 5 km', NULL),
                    ('2026-03-31', 'Intervals 5 x 1 km', NULL),
                    ('2026-04-01', 'Easy Run • 5 km', NULL);
            """)
            db.commit()
        self.before = self.archive.read_bytes()
        self.core = SimpleNamespace(
            ROOT=self.root, ARCHIVE_PATH=self.archive, iso_today=lambda: date.fromisoformat(DAY),
            archive_connection=lambda: closing(sqlite3.connect(self.archive.as_uri() + '?mode=ro', uri=True)),
            safe_call=Mock(return_value=dict(ok=True, data=workout(
                step(5000, 'easy private-marker'), activityId=123, workoutName='private-marker'))))
        self.client = self.open_client()

    def tearDown(self):
        self.assertEqual(self.archive.read_bytes(), self.before)

    def open_client(self, *, sections=True):
        def paths(key):
            return dict(workouts=('workouts/' + key, {}))

        app = FastAPI()
        app.include_router(create_router(self.core, detail_paths=paths if sections else None))
        return self.enterContext(TestClient(app))

    def plan(self):
        day = self.core.iso_today()
        with self.core.archive_connection() as db:
            records = [r for r in read_activities(db, day, day) if r['isRun'] and not r['isSauna']]
            annotate_runs(db, records, day, day)
            return records[0]['plan']

    def save(self, intent, previous=None, **extra):
        return self.client.put(PURPOSE, json={**PARAMS, 'intent': intent, 'previous': previous, **extra})

    def test_import_only_adds_verified_missing_choices(self):
        path=PURPOSE+'-backup'
        self.assertEqual(self.client.get(path).json()['choices'],{})
        data={DAY+'/123':'intervals',DAY+'/777':'easy'}
        self.assertEqual(self.client.post(path,json={'choices':data},headers={'sec-fetch-site':'cross-site'}).status_code,403)
        self.assertEqual(self.client.post(path,json={'choices':{'invalid':'long'}}).status_code,422)
        self.assertEqual(self.client.post(path,json={'choices':data}).json(),dict(ok=True,added=1,skipped=1))
        data[DAY+'/123']='long'
        self.assertEqual(self.client.post(path,json={'choices':data}).json()['added'],0)
        self.assertEqual(self.client.get(path).json()['choices'],{DAY+'/123':'intervals'})

    def test_prior_intents_are_reversible_without_changing_selected_date(self):
        def history():
            res=self.client.get(PURPOSE,params={'day':DAY})
            self.assertIn('no-store',res.headers['cache-control'])
            return res.json()['runs']
        self.assertEqual([r['id'] for r in history()],['121'])
        args=dict(day='2026-03-29',activityId='121',intent='long',previous=None)
        self.assertEqual(self.client.put(PURPOSE,json=args).status_code,200)
        self.assertEqual(history()[0]['intent'],'long')
        self.assertFalse(self.plan()['manual'])
        self.assertEqual(self.client.put(PURPOSE,json=dict(args,intent=None,previous='long')).status_code,200)
        self.assertEqual(history()[0]['intent'],'tempo')
        result=self.client.get('/api/analytics/run-review',params=PARAMS)
        self.assertEqual(result.status_code,200)
        self.assertEqual(result.json()['actual'],[])

    def test_manual_override_survives_reload_filters_history_and_restores_original(self):
        remember()
        original = self.plan()
        self.assertFalse(original['manual'])
        self.assertEqual((original['intent'], original['source']), ('easy', 'title'))
        initial = self.client.get(EVIDENCE, params=PARAMS).json()
        self.assertEqual(initial['candidates'][0]['reason'], 'purpose')
        self.assertEqual(initial['nextPlan'], dict(date='2026-04-01', distanceKm=5, intent='easy'))
        self.assertFalse(self.settings.exists())
        saved = self.save('tempo')
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.headers['cache-control'], 'private, no-store')
        self.assertEqual(saved.json(), dict(ok=True, intent='tempo', **PARAMS))
        self.assertEqual(self.save('tempo').json(), saved.json())
        self.assertEqual(json.loads(self.settings.read_bytes()),
                         dict(version=1, choices={DAY + '/123': 'tempo'}))
        self.assertEqual(self.save('long').status_code, 409)
        self.assertEqual(self.save(None, 'long').status_code, 409)
        reopened = self.open_client()
        manual = self.plan()
        self.assertTrue(manual['manual'])
        self.assertEqual((manual['automaticStatus'], manual['automaticIntent']), ('matched', 'easy'))
        current = reopened.get(EVIDENCE, params=PARAMS).json()
        self.assertEqual(current['anchor']['intent'], 'tempo')
        self.assertEqual(current['anchor']['blocks'], [])
        self.assertIsNone(current['candidates'][0]['reason'])
        self.assertIsNone(current['nextPlan'])
        self.assertEqual(self.save(None, 'tempo').status_code, 200)
        self.assertEqual(reopened.get(EVIDENCE, params=PARAMS).json(), initial)
        self.assertEqual(self.plan(), original)
        self.assertEqual(json.loads(self.settings.read_bytes())['choices'], {})
        self.core.safe_call.assert_not_called()

    def test_concurrent_edits_have_one_winner_and_one_conflict(self):
        ready = Barrier(2)

        def submit(intent):
            ready.wait(timeout=10)
            return self.save(intent)

        with ThreadPoolExecutor(max_workers=2) as workers:
            results = list(workers.map(submit, ('long', 'tempo')))
        self.assertCountEqual([r.status_code for r in results], [200, 409])
        winner = next(r.json()['intent'] for r in results if r.status_code == 200)
        self.assertEqual(self.plan()['intent'], winner)
        self.assertEqual(self.save('recovery', winner).status_code, 200)
        self.assertEqual(self.plan()['intent'], 'recovery')

    def test_bad_settings_are_reported_and_preserved(self):
        for raw in (b'{', b'[]', b'{"version":2,"choices":{}}',
                    b'{"version":true,"choices":{}}',
                    b'{"version":1,"choices":{"2026-02-29/123":"long"}}',
                    b'{"version":1,"choices":{"wrongkey":"tempo"}}',
                    b'{"version":1,"choices":{"2026-03-30/123":"other"}}'):
            with self.subTest(raw=raw):
                self.settings.write_bytes(raw)
                self.assertTrue(self.plan()['settingsUnavailable'])
                self.assertEqual(self.plan()['intent'], 'easy')
                self.assertEqual(self.save('tempo').status_code, 503)
                self.assertEqual(self.settings.read_bytes(), raw)

    def test_interrupted_replacement_preserves_settings_and_removes_temporary_file(self):
        self.assertEqual(self.save('tempo').status_code, 200)
        before = self.settings.read_bytes()
        with patch('studio_analytics.run_purpose.os.replace', side_effect=PermissionError()):
            self.assertEqual(self.save('long', 'tempo').status_code, 503)
        self.assertEqual(self.settings.read_bytes(), before)
        self.assertCountEqual(self.root.iterdir(), [self.settings, self.archive])

    def test_other_sites_unknown_fields_and_invalid_identifiers_cannot_change_purpose(self):
        body = dict(**PARAMS, intent='tempo', previous=None)
        self.assertEqual(self.client.put(PURPOSE, json=body,
                                         headers={'Sec-Fetch-Site': 'cross-site'}).status_code, 403)
        self.assertEqual(self.client.put(PURPOSE, json=body,
                                         headers={'Content-Type': 'application/custom+json'}).status_code, 415)
        for invalid in [dict(intent='other'), dict(previous='unknown'), dict(name='private-marker')]:
            self.assertEqual(self.client.put(PURPOSE, json={**body, **invalid}).status_code, 422)
        self.assertEqual(self.client.put(PURPOSE, json=dict(PARAMS, intent='long')).status_code, 422)
        for fields, code in [(dict(day='2026-03-31'), 422), (dict(day='2026-02-29'), 422),
                             (dict(activityId='0'), 422), (dict(activityId='1'*21), 422),
                             (dict(day='2026-03-29'), 404), (dict(activityId='124'), 404),
                             (dict(activityId='125'), 404), (dict(activityId='999'), 404)]:
            with self.subTest(fields=fields):
                self.assertEqual(self.save('tempo', **fields).status_code, code)
                self.assertEqual(self.client.get(STRUCTURE, params={**PARAMS, **fields}).status_code, code)
        self.assertFalse(self.settings.exists())
        self.core.safe_call.assert_not_called()

    def test_structure_prefers_dated_plan_then_validated_cached_garmin(self):
        remember()
        local = self.client.get(STRUCTURE, params=PARAMS)
        self.assertEqual(local.status_code, 200)
        self.assertEqual(local.headers['cache-control'], 'private, no-store')
        self.assertEqual(local.json(), dict(ok=True, **PARAMS, source='runna', reason=None,
                                            blocks=self.plan()['blocks']))
        self.core.safe_call.assert_not_called()
        remember(description='Unknown')
        from_watch = self.client.get(STRUCTURE, params=PARAMS)
        self.assertEqual(from_watch.json(), dict(ok=True, **PARAMS, source='garmin', reason=None,
                                                blocks=[dict(startMeters=0, endMeters=5000, kind='easy')]))
        self.assertNotIn('private-marker', from_watch.text)
        self.assertEqual(self.client.get(STRUCTURE, params=PARAMS).json(), from_watch.json())
        self.core.safe_call.assert_called_once_with('workouts/123', {})

    def test_missing_source_and_timed_steps_never_invent_distance_blocks(self):
        unavailable = self.open_client(sections=False)
        self.assertEqual(unavailable.get(STRUCTURE, params=PARAMS).status_code, 503)
        self.core.safe_call.assert_not_called()
        self.core.safe_call.return_value = dict(ok=True, data=workout(dict(durationType='TIME', durationValue=900)))
        result = self.client.get(STRUCTURE, params=PARAMS)
        self.assertEqual(result.json(), dict(ok=True, **PARAMS, source=None, reason='timed', blocks=[]))
