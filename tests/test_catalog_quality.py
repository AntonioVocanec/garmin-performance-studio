import json
import sqlite3
import tempfile
import unittest
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from nutrition import catalog_quality as quality
from nutrition.migrations import MIGRATIONS
from nutrition.models import Log, Recipe
from nutrition.providers.usda import food_from_usda
from nutrition.repository import DomainError, dumps
from nutrition.service import NutritionService


def fixture(ref=False):
    food = dict(fdcId=168894 if ref else 789890, dataType='SR Legacy' if ref else 'Foundation',
                description=quality.AUDITED[168894] if ref else 'Flour, wheat, all-purpose, enriched, bleached')
    values = [(1003, 'Protein', 10), (1004, 'Fat', 1), (1005, 'Carbohydrates', 77),
              (1051, 'Water', 11), (1087, 'Calcium, Ca', 2 if ref else 0)]
    if ref:
        values.extend([(1079,'Fiber',2.7), (1098,'Copper, Cu',0.3)])
    food['foodNutrients'] = [dict(nutrient=dict(id=k, name=n, unitName='mg' if k in (1087,1098) else 'g'),
                                  amount=v) for k,n,v in values]
    return food


class QualityTests(unittest.TestCase):
    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path)
        db.execute('PRAGMA foreign_keys=ON')
        try:
            with db:
                yield db
        finally:
            db.close()

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/'catalog.db'
        with self.connect() as db:
            for migration in MIGRATIONS.values():
                migration(db)
        self.today = date(2026,12,14)
        self.service = NutritionService(self.connect, lambda: self.today)
        self.raw = food_from_usda(fixture(),789890,'label').model_dump()
        self.food = self.service.save_food(self.raw)
        self.id = self.food['id']
        self.path_api = '/foods/'+self.id+'/reference'
        app = FastAPI()
        def run(action):
            try:
                return json.loads(dumps(action()))
            except DomainError as exc:
                from fastapi import HTTPException
                raise HTTPException(exc.status,'conflict') from exc
        def read(action):
            with self.connect() as db:
                return run(lambda: action(db))
        quality.attach(app, self.service, None, read, run)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def offer(self):
        with patch('nutrition.catalog_quality.fetch_usda',return_value=fixture(True)) as call:
            response = self.client.get(self.path_api)
            self.assertEqual(call.call_args.args[1], 'food/168894')
            self.assertEqual(response.status_code,200)
            return response.json()

    def choose(self, data, key='choose'):
        return self.client.post(self.path_api,json=data,headers={'Idempotency-Key':key})

    def log(self, key, day, source=None):
        data = Log(date=day,meal='lunch',kind='recipe' if source else 'food',sourceId=source or self.id,
                   quantity='1' if source else '50', consumeInventory=False)
        self.service.log(key, data.model_dump())

    def test_separate_version_and_idempotent_decision(self):
        self.log('early', self.today)
        result = self.offer()
        self.assertIn({'name':'Vlakna','unit':'g','value':'2.7'},result['offer']['items'])
        self.assertNotIn('Kalcij',[i['name'] for i in result['offer']['items']])
        body = dict(version=result['version'],token=result['token'])
        self.assertEqual(self.choose(dict(body,token='a'*64),'bad').status_code,409)
        saved = self.choose(body)
        self.assertEqual(saved.status_code,200)
        self.assertEqual(self.choose(body).json(),saved.json())
        self.assertEqual(self.choose(body,'stale').status_code,409)
        self.log('late', self.today)
        with self.connect() as db:
            current = self.service.food(db,self.id)
            self.assertEqual(current['version'],2)
            self.assertEqual(current['nutrients'], self.food['nutrients'])
            self.assertEqual(current['micronutrients'], self.food['micronutrients'])
            self.assertEqual(current['fiberReference']['per100g'],'2.7')
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_nutrition_versions').fetchone()[0],2)
            diary = self.service.diary(db,self.today)
            self.assertNotIn('withReferences',diary['entries'][0]['fiberInfo'])
            self.assertEqual(diary['entries'][1]['fiberInfo']['withReferences'],'1.35')
        self.assertEqual(self.choose(dict(version=2, remove=True),'remove').status_code,200)
        with self.connect() as db:
            self.assertNotIn('fiberReference',self.service.food(db,self.id))
            self.assertEqual(self.service.diary(db,self.today)['entries'][1]['fiberInfo']['withReferences'],'1.35')

    def test_usage_counts_real_food_and_recipe_once(self):
        recipe=self.service.save_recipe(Recipe(name='Bread',portions=2,minutes=5,steps=['Mix'],
              ingredients=[{'foodId':self.id,'quantity':100}]).model_dump())
        self.log('a',date(2026,11,14))
        self.log('b',date(2026,11,15))
        self.log('c',self.today,recipe['versionId'])
        self.log('void',self.today)
        with self.connect() as db:
            db.execute('UPDATE nutrition_food_log_entries SET voided=1 WHERE rowid=(SELECT max(rowid) FROM nutrition_food_log_entries)')
        result = self.client.get('/catalog-quality/usage').json()
        self.assertEqual(result['counts'],{self.id:2})

    def test_reject_incompatible_profile_brand_and_source_changes(self):
        alt=food_from_usda(fixture(True),168894,'label').model_dump()
        for change in (dict(state='cooked'),dict(unit='ml'),dict(barcodeLinked=True),dict(sourceId='999')):
            self.assertIsNone(quality.compare({**self.food,**change},alt))
        for key in ('protein','fat','carbs'):
            self.assertIsNone(quality.original(dict(self.food,nutrients={**self.food['nutrients'],key:12})))
        alt['nutritionData']['originalValues'][3]['value']=45
        self.assertIsNone(quality.compare(self.food,alt))
        self.food['nutritionData']['usda']['dataType']='Branded'
        with patch('nutrition.catalog_quality.fetch_usda') as fetch:
            with self.assertRaises(DomainError):
                quality.alternatives(None,self.food)
            fetch.assert_not_called()

    def test_no_replacing_zero_or_relying_on_similar_names(self):
        candidate=food_from_usda(fixture(True),168894,'label').model_dump()
        self.food['nutrients']['fiber']='0'
        result=quality.compare(self.food,candidate)
        self.assertNotIn('Vlakna',[x['name'] for x in result['items']])
        candidate['nutritionData']['usda']['description']='Flour, cooked'
        self.assertIsNone(quality.compare(self.food,candidate))

    def test_generic_search_uses_public_description_and_keeps_micros_separate(self):
        raw = fixture()
        raw.update(fdcId=123,description='QA raw flour')
        food = self.service.save_food(food_from_usda(raw,123,'label').model_dump())
        alt = fixture(True)
        alt.update(fdcId=456,description=raw['description'])
        search = dict(foods=[alt,dict(alt,fdcId=457,description='QA cooked flour')])
        with patch('nutrition.catalog_quality.fetch_usda',side_effect=[raw,search,alt]) as fetch:
            result = self.client.get('/foods/'+food['id']+'/reference').json()
        self.assertEqual(fetch.call_count,3)
        self.assertIn('Bakar',[i['name'] for i in result['offer']['items']])
        self.assertEqual(result['offer']['fdcId'],456)
        self.assertNotIn('Kalcij',[i['name'] for i in result['offer']['items']])
        self.path_api='/foods/'+food['id']+'/reference'
        body=dict(version=1,token=result['token'])
        self.assertEqual(self.choose(body).status_code,200)
        with self.connect() as db:
            current=self.service.food(db,food['id'])
            self.assertEqual(current['usdaReference']['fdcId'],456)
            self.assertEqual(len(current['usdaReference']['items']),1)
            rows=quality.food_micros(current,quality.Decimal(50),linked=True)
            self.assertEqual([x['value'] for x in rows if x['name']=='Bakar'],['0.15'])
        change=food_from_usda(raw,123,'label').model_dump()
        change['expectedVersion']=2
        change['nutrients']['fiber']=0
        change['micronutrients']['Bakar']={'unit':'mg','value':0}
        changed=self.service.save_food(change,food['id'])
        self.assertNotIn('acceptedReference',changed['nutritionData'])
        self.assertNotIn('usdaReference',changed)

    def test_manual_change_is_attributed(self):
        updated={**self.raw,'expectedVersion':1,'nutrients':{**self.raw['nutrients'],'fiber':'0'}}
        food=self.service.save_food(updated,self.id)
        self.assertEqual(food['nutritionData']['fieldOrigins']['fiber'],'manual')
