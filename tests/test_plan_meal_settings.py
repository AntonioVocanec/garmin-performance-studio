from datetime import date
import unittest
from types import SimpleNamespace
from fastapi import FastAPI
from fastapi.testclient import TestClient
import test_nutrition as existing
from nutrition.routes import create_router

class PlanMealSettings(unittest.TestCase):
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

    def set_breakfast(self,enabled):
        old=self.client.get('/api/nutrition/profile').json()['data']
        meals=dict(breakfast={'name':'Dorucak','enabled':enabled},lunch={'name':'Rucak','enabled':True},snack={'name':'Meduobrok','enabled':True},dinner={'name':'Vecera','enabled':True})
        put=self.client.put('/api/nutrition/profile/meal-settings',json=dict(meals=meals,expectedVersion=old['version']))
        self.assertEqual(put.status_code,200,put.text)

    def test_stale_future_recipe_form_cannot_create_plan_in_disabled_meal(self):
        day='2026-11-18'
        data=dict(date=day,meal='breakfast',recipeVersionId=self.recipe['versionId'],portions='1')
        old=self.post('/plan/entries','old',data).json()['data']['id']
        self.set_breakfast(False)
        spent=self.post('/diary/entries','manual',dict(date=day,meal='breakfast',kind='recipe',sourceId=self.recipe['versionId'],quantity='1'),False)
        self.assertEqual(spent.status_code,409)
        denied=self.post('/plan/entries','new',data,False)
        self.assertEqual(denied.status_code,409,'Stale form added a newly disabled meal: '+denied.text)
        plans=self.client.get('/api/nutrition/plan',params={'week':day,'days':1}).json()['data']
        self.assertEqual([p['id'] for p in plans],[old])
        # Existing records remain editable under their original meal after disabling it.
        restored=self.client.patch('/api/nutrition/plan/entries/'+old,json=dict(**data,expectedVersion=1,status='planned'))
        self.assertEqual(restored.status_code,200,restored.text)
        self.set_breakfast(True)
        allowed=self.post('/plan/entries','new',data)
        self.assertNotEqual(allowed.json()['data']['id'],old)

    def test_moving_a_plan_into_a_disabled_meal_is_blocked_then_reenabled(self):
        day='2026-11-18'
        data=dict(date=day,meal='lunch',recipeVersionId=self.recipe['versionId'],portions='1')
        old=self.post('/plan/entries','old',data).json()['data']['id']
        self.set_breakfast(False)
        edit={**data,'meal':'breakfast','expectedVersion':1,'status':'planned'}
        denied=self.client.patch('/api/nutrition/plan/entries/'+old,json=edit)
        self.assertEqual(denied.status_code,409,denied.text)
        plans=self.client.get('/api/nutrition/plan',params={'week':day,'days':1}).json()['data']
        self.assertEqual([(p['id'],p['meal'],p['version']) for p in plans],[(old,'lunch',1)])
        self.set_breakfast(True)
        self.assertEqual(self.client.patch('/api/nutrition/plan/entries/'+old,json=edit).status_code,200)
