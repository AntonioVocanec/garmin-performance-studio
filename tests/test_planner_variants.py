"""Planner API tests using a local ASGI client and a synthetic archive only."""
import json
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, closing
from datetime import date
from pathlib import Path
from threading import Barrier
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from nutrition.migrations import MIGRATIONS
from nutrition.routes import create_router
from nutrition.service import NutritionService


class PlannerTests(unittest.TestCase):
    @contextmanager
    def connection(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('PRAGMA foreign_keys=ON')
            if self.read_only:
                db.execute('PRAGMA query_only=ON')
            yield db

    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / 'planner.sqlite'
        self.read_only = False
        with self.connection() as db:
            for migrate in MIGRATIONS.values():
                migrate(db)
        core = SimpleNamespace(archive_connection=self.connection, initialize_archive=lambda: None,
            iso_today=lambda: date(2026, 11, 14), ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='test')
        self.service = NutritionService(self.connection, core.iso_today)
        app = FastAPI()
        app.include_router(create_router(core))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.food = self.add_food('Oats')
        self.base = dict(name='Original', portions=1, ingredients=[dict(foodId=self.food['id'], quantity=100)])
        self.parent = self.call('POST', '/recipes', self.base)
        self.variant = dict(self.base, name='Čaj  zimi', variantOf=self.parent['versionId'])

    def call(self, method, path, body=None, status=200, key=None):
        headers = {'Idempotency-Key': key} if key else {}
        response = self.client.request(method, '/api/nutrition' + path, json=body, headers=headers)
        self.assertEqual(response.status_code, status, response.text[:500])
        if status == 200:
            return response.json()['data']

    def add_food(self, name, **extra):
        return self.call('POST', '/foods', dict(name=name, source='Synthetic',
            nutrients=dict(kcal=200, carbs=25, protein=10, fat=5, fiber=5), **extra))

    def archive(self, recipe, status=200):
        return self.call('DELETE', '/recipes/' + recipe['id'] + '/variant',
                         dict(expectedVersion=recipe['version']), status)

    def test_create_patch_and_immutable_source(self):
        self.assertNotIn('variantOf', self.parent)
        self.call('POST', '/recipes', self.base)
        for name, status in [(' ORIGINAL ', 409), ('   ', 422)]:
            self.call('POST', '/recipes', dict(self.variant, name=name), status)
        self.call('POST', '/recipes', dict(self.variant, variantOf=self.parent['id']), 404)
        item = self.call('POST', '/recipes', dict(self.variant, author='Author'))
        path = '/recipes/' + item['id']
        for source in (None, item['versionId']):
            self.call('PATCH', path, dict(self.variant, variantOf=source), 409)
        self.call('PATCH', '/recipes/' + self.parent['id'], self.variant, 409)
        self.call('PATCH', path, self.base, 409)
        self.call('PATCH', '/recipes/' + self.parent['id'], self.base)
        self.call('POST', '/recipes', dict(self.variant, name='Stale'), 409)
        edited = self.call('PATCH', path, dict(self.base, name='Edited'))
        self.assertEqual(edited['author'], 'Author')
        self.assertEqual(edited['variantOf'], self.parent['versionId'])
        self.assertEqual(self.call('GET', path), edited)
        self.assertIn(edited, self.call('GET', '/recipes'))
        self.assertEqual(self.call('GET', '/recipes/versions/' + item['versionId']), item)

    def test_concurrent_replay_and_normalized_uniqueness(self):
        def race(names, keys):
            barrier = Barrier(2)
            def post(name, key):
                barrier.wait(timeout=5)
                return self.client.post('/api/nutrition/recipes', json=dict(self.variant, name=name),
                                        headers={'Idempotency-Key': key})
            with ThreadPoolExecutor(2) as pool:
                return list(pool.map(post, names, keys))
        first, retry = race(['Tea'] * 2, ['same'] * 2)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json(), retry.json())
        self.call('POST', '/recipes', self.variant, 409, 'same')
        replies = race(['Čaj  zimi', ' C\u030cAJ\tZIMI '], ['left', 'right'])
        self.assertEqual(sorted(r.status_code for r in replies), [200, 409])
        self.assertEqual(len(self.call('GET', '/recipes')), 3)

    def test_preview_versions_are_transient_and_atomic(self):
        fid = self.food['id']
        guard = {fid: 1}
        body = dict(self.variant, foodVersions=guard)
        for versions in (None, {}, {fid: True}, {fid: 1, 'extra': 1}):
            self.call('POST', '/recipes', dict(body, foodVersions=versions), 422)
        self.call('POST', '/recipes', dict(self.base, foodVersions=guard), 422)
        item = self.call('POST', '/recipes', body, key='preview')
        self.call('PATCH', '/recipes/' + item['id'], body, 422)
        self.call('PATCH', '/foods/' + fid, dict(name='New', source='Synthetic', nutrients={'kcal': 300}))
        self.assertEqual(self.call('POST', '/recipes', body, key='preview'), item)
        self.call('POST', '/recipes', dict(body, foodVersions={fid: 2}), 409, 'preview')
        newer = dict(body, name='New variant')
        self.call('POST', '/recipes', newer, 409, 'refresh')
        fresh = self.call('POST', '/recipes', dict(newer, foodVersions={fid: 2}), key='refresh')
        self.assertEqual(fresh['nutrients']['kcal'], '300')
        with self.connection() as db:
            for raw, in db.execute('SELECT data_json FROM nutrition_recipe_versions'):
                self.assertNotIn('foodVersions', json.loads(raw))
            db.execute('UPDATE nutrition_foods SET archived=1')
        # The parent still exists. Its archived ingredient now conflicts with
        # creating a variant, distinct from a missing version (404 above).
        count = len(self.call('GET', '/recipes'))
        self.call('POST', '/recipes', dict(self.variant, name='Unavailable'), 409)
        self.assertEqual(len(self.call('GET', '/recipes')), count)

    def test_archive_preserves_history_and_descendants(self):
        self.archive(self.parent, 409)
        item = self.call('POST', '/recipes', self.variant)
        child_body = dict(self.variant, variantOf=item['versionId'], name='Child')
        child = self.call('POST', '/recipes', child_body)
        self.archive(dict(item, version=2), 409)
        self.assertEqual(self.archive(item), dict(id=item['id'], archived=True))
        self.archive(item, 409)
        self.call('POST', '/recipes', dict(child_body, name='Late'), 409)
        self.call('PATCH', '/recipes/' + item['id'], self.variant, 409)
        self.assertEqual(self.call('GET', '/recipes/versions/' + item['versionId']), item)
        listed = self.call('GET', '/recipes')
        self.assertNotIn(item, listed)
        self.assertIn(child, listed)
        self.assertEqual(child['variantSourceName'], item['name'])
        self.call('PATCH', '/recipes/' + child['id'], dict(self.base, name='Edited child'))
        self.call('POST', '/recipes', self.variant)

    def test_archive_guards_active_references_across_versions(self):
        item = self.call('POST', '/recipes', self.variant)
        updated = self.call('PATCH', '/recipes/' + item['id'], self.variant)
        plan = dict(recipeVersionId=item['versionId'], portions=1, meal='lunch', date='2026-11-14')
        entry = self.call('POST', '/plan/entries', plan)
        self.archive(updated, 409)
        path = '/plan/entries/' + entry['id']
        self.call('PATCH', path, dict(plan, status='prepared'))
        self.archive(updated, 409)
        self.call('PATCH', path, dict(plan, status='skipped', expectedVersion=2))
        schedule = dict(recipeVersionId=item['versionId'], plannedDate='2026-11-14', portions=1)
        prep = self.call('POST', '/prep/schedule', schedule, key='schedule')
        self.archive(updated, 409)
        self.call('DELETE', '/prep/schedule/' + prep['id'])
        self.archive(updated)
        self.call('POST', '/plan/entries', plan, 409)
        self.call('POST', '/prep/schedule', schedule, 409, 'late')

    def test_archive_waits_for_remaining_prepared_stock(self):
        item = self.call('POST', '/recipes', self.variant)
        receipt = dict(foodId=self.food['id'], quantity=100, location='pantry')
        self.service.repo.operation('receipt', 'stock', receipt,
                                    lambda db, op: self.service.receive(db, op, receipt))
        request = dict(recipeVersionId=item['versionId'], portions=1, location='fridge', asOf='2026-11-14')
        batch = self.call('POST', '/prep/batches', request, key='cook')
        self.archive(item, 409)
        self.service.log('eat', dict(date='2026-11-14', meal='lunch', kind='portion',
                                     sourceId=batch['lotId'], quantity=1))
        self.archive(item)
        self.call('POST', '/prep/batches', request, 409, 'late-cook')
        self.assertEqual(self.call('GET', '/recipes/versions/' + item['versionId']), item)

    def test_food_planner_units_and_unknown_conversion(self):
        milk = self.add_food('Milk', unit='ml', nutritionData=dict(basis='100ml', carbDefinition='total_including_fiber'))
        oil = self.add_food('Oil', unit='ml', gramsPerUnit='0.8')
        egg = self.add_food('Egg', unit='piece', gramsPerUnit='50')
        unknown = self.add_food('Unknown', unit='piece')
        self.read_only = True
        default = self.call('GET', '/foods')
        enriched = self.call('GET', '/foods?planner=true')
        info = {f['name']: f.pop('plannerNutrition') for f in enriched}
        self.assertEqual(default, enriched)
        self.assertEqual(info['Milk']['macroInfo']['carbs']['value'], '20')
        self.assertEqual(info['Egg']['fiberInfo']['knownSum'], '2.5')
        self.assertEqual(info['Oil']['nutrients']['kcal'], '160')
        self.assertEqual(info['Oats']['nutrients']['kcal'], '200')
        self.assertIsNone(info['Unknown']['nutrients']['kcal'])
        self.assertIsNone(info['Unknown']['macroInfo']['protein']['value'])
        self.assertIsNone(info['Unknown']['fiberInfo']['knownSum'])
        self.read_only = False
        self.call('POST', '/recipes', dict(self.variant, ingredients=[dict(foodId=unknown['id'], quantity=1)]), 422)
        parts = [dict(foodId=f['id'], quantity=q) for f,q in [(milk,100),(egg,'1.5'),(oil,50),(self.food,10)]]
        saved = self.call('POST', '/recipes', dict(self.variant, ingredients=parts))
        self.assertEqual(saved['nutrients']['kcal'], '450')

    def test_planner_history_is_read_only_frozen_and_excludes_plans(self):
        day = '2026-11-13'
        item = self.call('POST', '/recipes', self.variant)
        for kind, source, quantity in [('recipe', item['versionId'], '1.125'), ('food', self.food['id'], '20')]:
            self.service.log(kind, dict(date=day, meal='lunch', kind=kind, sourceId=source,
                                        quantity=quantity, consumeInventory=False))
        self.service.save_plan(dict(date=day, meal='dinner', recipeVersionId=self.parent['versionId'], portions=2))
        self.call('PATCH', '/recipes/' + item['id'], dict(self.base, name='Changed'))
        self.archive(dict(item, version=2))
        self.read_only = True
        url = f'/analytics?start={day}&end={day}&summary=true&trendDetails=true&intelligence=true'
        default, = self.call('GET', url)
        planned, = self.call('GET', url + '&planner=true')
        self.assertEqual(len(planned['items']), 2)
        fields = ('name', 'unit', 'quantity', 'recipeVersionId')
        rows = {tuple(row.pop(k) for k in fields) for row in planned['items']}
        self.assertEqual(rows, {(item['name'], 'portion', '1.125', item['versionId']), ('Oats', 'g', '20', None)})
        self.assertEqual(default, planned)
