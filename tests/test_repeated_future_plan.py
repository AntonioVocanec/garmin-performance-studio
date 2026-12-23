"""Nutrition regression: repeating a planned recipe into tomorrow must keep its plan semantics."""
from datetime import date
import unittest
from types import SimpleNamespace
from fastapi import FastAPI
from fastapi.testclient import TestClient
import test_nutrition as existing
from nutrition.routes import create_router

class RepeatedPlan(unittest.TestCase):
    def setUp(self):
        ref = existing.NutritionTests()
        ref.setUp()
        self.addCleanup(ref.tearDown)
        self.s = ref.service
        self.con = ref.connection
        self.food = ref.food
        self.recipe = ref.recipe
        self.now = date(2026, 11, 14)
        self.s.today = lambda: self.now
        app = FastAPI()
        app.include_router(create_router(SimpleNamespace(archive_connection=self.con,initialize_archive=lambda:None,iso_today=lambda:self.now, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='qa')))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
    def post(self, url, key, data, ok=True):
        res = self.client.post('/api/nutrition'+url,headers={'Idempotency-Key':key},json=data)
        if ok: self.assertEqual(res.status_code,200,res.text)
        return res
    def test_future_plan_repeat_reaches_planner_shopping_and_realization(self):
        source, target='2026-11-16','2026-11-17'
        plan = dict(date=source,meal='breakfast',recipeVersionId=self.recipe['versionId'],portions='1')
        source_id = self.post('/plan/entries','source',plan).json()['data']['id']
        options=self.client.get('/api/nutrition/diary/previous-meals',params={'date':target,'meal':'breakfast'}).json()['data']
        self.assertEqual(options[0]['entries'][0]['id'],source_id)
        self.assertTrue(options[0]['entries'][0]['repeatable'])
        data=dict(date=target,meal='breakfast',sourceDate=source,entries=[dict(entryId=source_id,quantity='2')],allowShortage=False)
        ack=self.post('/diary/repeat-meal','repeat',data).json()['data']
        self.assertEqual(ack,self.post('/diary/repeat-meal','repeat',data).json()['data'])
        self.assertEqual(len(ack['entries']),1)
        diary=self.client.get('/api/nutrition/diary',params={'date':target}).json()['data']
        self.assertEqual((len(diary['entries']),diary['nutrients']['kcal']),(1,'400'))
        plans=self.client.get('/api/nutrition/plan',params={'week':target,'days':1}).json()['data']
        self.assertEqual(len(plans),1,'A future recipe repeat was saved, but vanished from the planner')
        self.assertEqual(plans[0]['status'],'planned')
        self.assertEqual(plans[0]['id'],diary['entries'][0]['id'])
        with self.con() as db:
            items=self.s.shopping(db,date.fromisoformat(target),date.fromisoformat(target))
            self.assertEqual([(i['foodId'],i['quantity']) for i in items],[(self.food['id'],'100')])
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_food_log_entries').fetchone()[0],0)
        self.now=date.fromisoformat(target)
        self.post('/plan/entries/'+plans[0]['id']+'/consume','realize',dict(expectedVersion=1,allowShortage=True))
        self.assertEqual(self.client.get('/api/nutrition/plan',params={'week':target,'days':1}).json()['data'][0]['status'],'consumed')
        self.assertEqual(len(self.client.get('/api/nutrition/diary',params={'date':target}).json()['data']['entries']),1)
