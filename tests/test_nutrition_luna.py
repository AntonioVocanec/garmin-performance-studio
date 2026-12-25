"""Offline contracts for the six nutrition AI operations migrated to Luna."""
import base64
from contextlib import closing, contextmanager
from datetime import date
from io import BytesIO
import json
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from nutrition import ai, supplement_ai
from nutrition.migrations import MIGRATIONS
from nutrition.models import Profile
from nutrition.routes import create_router
from nutrition.service import NutritionService


LUNA = 'gpt-6-luna'
LEGACY = 'gpt-4.1-mini'  # A deliberately explicit override, not a default.
ITEM = dict(name='Zob', grams=60, kcal=None, protein=None, carbs=None,
            fat=0, fiber=None, micronutrients=[])
LABEL = dict(productName='Sinteticki uzorak', beverage=None, packaging=None,
             addedSugarsLine=None, energyLine='42 kcal', saltLine=None, sodiumLine=None,
             basis='100g', carbDefinition='unknown', nutrients=dict(kcal=42, protein=None,
             carbs=None, fat=0, fiber=None, sugars=None, addedSugars=None, saturatedFat=None),
             saltGrams=None, sodiumMg=None, micronutrients=[], note=None)
SUPPLEMENT = dict(name='QA', brand=None, unit='capsule', servingSize='1', basis='unit',
                  ingredients=[], needsReview=[])


class NutritionModelContracts(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / 'fixture.sqlite3'
        self.core = SimpleNamespace(ENV={}, archive_connection=self.connection,
                                    iso_today=lambda: date(2026, 11, 14), initialize_archive=lambda: None,
                                    OPENAI_API_KEY='dummy', OPENAI_LAB_MODEL='custom-lab')
        with self.connection() as db:
            for migrate in MIGRATIONS.values():
                migrate(db)
        self.service = NutritionService(self.connection, self.core.iso_today)
        self.service.save_profile(Profile(effectiveDate='2026-11-14', aiDailyRequests=10,
                                          aiDailyTokens=100000).model_dump())
        app = FastAPI()
        app.include_router(create_router(self.core))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        image = BytesIO()
        Image.new('RGB', (32, 32)).save(image, 'JPEG')
        self.jpeg = image.getvalue()
        self.image = base64.b64encode(self.jpeg).decode('ascii')
        self.calls = []
        self.before = self.domain_rows()
        for module in ('ai', 'photo'):
            handle = patch(f'nutrition.{module}.urlopen', side_effect=self.provider)
            handle.start()
            self.addCleanup(handle.stop)

    @contextmanager
    def connection(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('PRAGMA foreign_keys=ON')
            yield db

    def domain_rows(self):
        # Budget/idempotency records are expected; no other nutrition rows may change.
        with self.connection() as db:
            return [line for line in db.iterdump() if line.startswith('INSERT INTO')
                    and not line.startswith('INSERT INTO "nutrition_ai_requests"')]

    def tearDown(self):
        self.assertEqual(self.domain_rows(), self.before)

    def provider(self, req, *, timeout):
        self.assertEqual(req.full_url, 'https://api.openai.com/v1/responses')
        body = json.loads(req.data)
        output = body['text']['format']
        self.assertEqual((output['type'], output['strict'], body['store']), ('json_schema', True, False))
        for obj in [output['schema'], *output['schema'].get('$defs', {}).values()]:
            if obj.get('type') == 'object':
                self.assertIs(obj['additionalProperties'], False)
                self.assertEqual(set(obj['properties']), set(obj['required']))
        name = output['name']
        self.calls.append((name, body, timeout))
        results = {
            'nutrition_photo': dict(readable=True, items=[ITEM], question=None),
            'nutrition_meal_text': dict(items=[dict(name='Zob', searchName='oats', grams=60, note=None)]),
            'nutrition_panel': LABEL,
            'supplement_transcription': SUPPLEMENT, 'supplement_verified_label': SUPPLEMENT,
            'supplement_explanation': dict(explanation='Test.'),
            'supplement_purpose_summary': dict(items=[]),
            'nutrition_recipes': dict(recipes=[dict(portions=1, minutes=5,
                                    ingredients=[dict(name='oats', quantity=5)],
                                    steps=[dict(action='cook', ingredientRefs=[1])])] * 2),
        }
        part = dict(type='output_text', text=json.dumps(results[name]))
        wire = dict(status='completed', output=[dict(type='message', role='assistant', content=[part])])
        return BytesIO(json.dumps(wire).encode())

    def post(self, path, key, **params):
        headers = {'Idempotency-Key': key, **params.pop('headers', {})}
        response = self.client.post('/api/nutrition' + path, headers=headers, **params)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()['data']

    def contract(self, name, model, cap, timeout, *, fast=True, image=None, index=-1):
        called, body, actual_timeout = self.calls[index]
        self.assertEqual((called, body['model'], body['max_output_tokens'], actual_timeout),
                         (name, model, cap, timeout))
        if fast and model == LUNA:
            self.assertEqual(body['reasoning'], {'effort': 'none'})
        else:
            self.assertNotIn('reasoning', body)
        if image is not None:
            images = [p for p in body['input'][0]['content'] if p['type'] == 'input_image']
            self.assertEqual([part['detail'] for part in images], image)

    def test_meal_text_and_explicit_override(self):
        for i, model in enumerate([LUNA, LEGACY]):
            if i:
                self.core.ENV.update(NUTRITION_MEAL_TEXT_MODEL=model, NUTRITION_PHOTO_MODEL='different')
            data = self.post('/ai/meal', str(i), json={'text': 'Zob 60 g'})
            self.assertEqual(data['items'][0]['grams'], 60)
            self.contract('nutrition_meal_text', model, 1500, 21)

    def test_meal_photo_replay_and_override(self):
        for i, model in enumerate([LUNA, LEGACY]):
            if i:
                self.core.ENV['NUTRITION_PHOTO_MODEL'] = model
            body = dict(image=self.image, photoConsent=True)
            data = self.post('/ai/meal', str(i), json=body)
            self.assertEqual(data, self.post('/ai/meal', str(i), json=body))
            self.contract('nutrition_photo', model, 2800, 25, image=['low'])
        self.assertEqual(len(self.calls), 2)

    def test_food_label_precedence(self):
        for i, model in enumerate([LUNA, 'custom-vision', LEGACY]):
            if i == 1:
                self.core.ENV.update(NUTRITION_PHOTO_MODEL=model, NUTRITION_LABEL_MODEL='')
            elif i == 2:
                self.core.ENV['NUTRITION_LABEL_MODEL'] = model
            data = self.post('/ai/nutrition-label', str(i), content=self.jpeg,
                             headers={'Content-Type': 'image/jpeg', 'X-Photo-Consent': '1'})
            self.assertEqual(data['nutrients']['kcal'], 42)
            self.contract('nutrition_panel', model, 2200, 25, image=['high'])

    def test_food_label_hint_is_name_only_and_part_of_idempotency(self):
        from urllib.parse import quote
        hint = 'Grčki jogurt – QA'
        headers = {'Content-Type': 'image/jpeg', 'X-Photo-Consent': '1',
                   'X-Nutrition-Product-Hint': quote(hint)}
        first = self.post('/ai/nutrition-label', 'hint-key', content=self.jpeg, headers=headers)
        self.assertEqual(first['nutrients']['kcal'], 42)
        self.assertEqual(first['productName'], LABEL['productName'])
        self.assertEqual(first, self.post('/ai/nutrition-label', 'hint-key', content=self.jpeg, headers=headers))
        self.assertEqual(len(self.calls), 1)
        _, body, _ = self.calls[0]
        content = body['input'][0]['content']
        self.assertIn(hint, content[0]['text'])
        self.assertIn('iskljucivo za productName', body['instructions'])
        self.assertEqual(content[1]['type'], 'input_image')
        response = self.client.post('/api/nutrition/ai/nutrition-label', content=self.jpeg,
            headers={**headers, 'Idempotency-Key':'hint-key', 'X-Nutrition-Product-Hint':'Other'})
        self.assertNotEqual(response.status_code, 200)
        for invalid in ['%XX', '%FF', '%0Aabc', 'a'*121]:
            response = self.client.post('/api/nutrition/ai/nutrition-label', content=self.jpeg,
                headers={**headers,'Idempotency-Key':'invalid'+invalid,'X-Nutrition-Product-Hint':invalid})
            self.assertEqual(response.status_code, 422)
        response = self.client.post('/api/nutrition/ai/nutrition-label', content=self.jpeg,
            headers={**headers,'Idempotency-Key':'no-consent','X-Photo-Consent':'0'})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(len(self.calls), 1)

    def test_both_supplement_ocr_passes(self):
        for i, model in enumerate([LUNA, 'custom-vision']):
            self.core.ENV['NUTRITION_LABEL_MODEL'] = 'food-label-only'
            if i:
                self.core.ENV['NUTRITION_PHOTO_MODEL'] = model
            data = self.post('/supplements/ai/label', str(i),
                             json=dict(front=self.image, label=self.image, photoConsent=True))
            self.assertTrue(data['verified'])
            for index, name in [(-2, 'supplement_transcription'), (-1, 'supplement_verified_label')]:
                self.contract(name, model, 3300, 25, image=['high', 'high'], index=index)
        self.assertEqual(len(self.calls), 4)

    def test_supplement_explanation(self):
        for i, model in enumerate([LUNA, LEGACY]):
            if i:
                self.core.ENV['NUTRITION_AI_MODEL'] = model
            self.post('/supplements/ai/explanation', str(i), json={'name': 'cink'})
            self.contract('supplement_explanation', model, 500, 21)

    def test_cached_supplement_purpose(self):
        for i, (model, name) in enumerate([(LUNA, 'cink'), (LEGACY, 'bakar')]):
            if i:
                self.core.ENV['NUTRITION_AI_MODEL'] = model
            for _ in range(2):
                supplement_ai.prepare_purpose(self.core, self.service, [{'name': name}])
            self.contract('supplement_purpose_summary', model, 1800, 21)
        self.assertEqual(len(self.calls), 2)

    def test_recipe_contract_separate_even_with_luna(self):
        status = self.client.get('/api/nutrition/ai/status').json()
        self.assertEqual(status['data']['model'], self.core.OPENAI_LAB_MODEL)
        result = ai.request_recipes('dummy', LUNA, [dict(name='oats', quantity=5, unit='g')])
        self.assertEqual(len(result.recipes), 2)
        self.contract('nutrition_recipes', LUNA, 4000, 21, fast=False)
