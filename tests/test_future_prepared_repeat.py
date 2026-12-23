"""Regression: the previous-meals picker must not offer an impossible future portion."""
from datetime import timedelta
import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from types import SimpleNamespace
import test_nutrition as existing
from nutrition.models import Cook,Log
from nutrition.routes import create_router

class PreviousPortion(unittest.TestCase):
    def setUp(self):
        ref=existing.NutritionTests()
        ref.setUp()
        self.addCleanup(ref.tearDown)
        self.s=ref.service
        self.con=ref.connection
        self.day=self.s.today()
        self.prev=self.day-timedelta(days=1)
        self.next=self.day+timedelta(days=1)
        ref.receipt('stock',100,str(self.prev))
        cooked=self.s.cook('cook',Cook(recipeVersionId=ref.recipe['versionId'],portions=2,location='fridge',asOf=self.prev).model_dump())
        self.entry=self.s.log('portion',Log(date=self.prev,meal='lunch',kind='portion',sourceId=cooked['lotId'],quantity=1).model_dump())['entryId']
        self.control=self.s.log('recipe',Log(date=self.prev,meal='breakfast',kind='recipe',sourceId=ref.recipe['versionId'],quantity=1,consumeInventory=False).model_dump())['entryId']
        app=FastAPI()
        app.include_router(create_router(SimpleNamespace(archive_connection=self.con,initialize_archive=lambda:None,iso_today=self.s.today,ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='qa')))
        self.client=TestClient(app)
        self.addCleanup(self.client.close)
    def choice(self,target,meal):
        res=self.client.get('/api/nutrition/diary/previous-meals',params={'date':str(target),'meal':meal})
        self.assertEqual(res.status_code,200)
        return res.json()['data'][0]['entries'][0]
    def repeat(self,target,entry,meal,key):
        return self.client.post('/api/nutrition/diary/repeat-meal',headers={'Idempotency-Key':key},
            json={'date':str(target),'sourceDate':str(self.prev),'meal':meal,'entries':[{'entryId':entry,'quantity':'1'}],'allowShortage':False})
    def test_future_portion_not_offered_or_consumed(self):
        candidate=self.choice(self.next,'lunch')
        self.assertEqual(candidate['id'],self.entry)
        before=self.snapshot()
        response=self.repeat(self.next,self.entry,'lunch','future-click')
        self.assertGreaterEqual(response.status_code,400)
        self.assertEqual(before,self.snapshot())
        self.assertFalse(candidate['repeatable'],f'Picker offered a future prepared portion; submit returned {response.status_code} {response.text}')
    def test_current_portion_and_future_recipe_remain_repeatable(self):
        for target,entry,meal in [(self.day,self.entry,'lunch'),(self.next,self.control,'breakfast')]:
            with self.subTest(target=target):
                candidate=self.choice(target,meal)
                self.assertEqual((candidate['id'],candidate['repeatable']),(entry,True))
                response=self.repeat(target,entry,meal,'ok-'+meal)
                self.assertEqual(response.status_code,200,response.text)
    def snapshot(self):
        with self.con() as db:
            return tuple(db.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in ('nutrition_food_log_entries','nutrition_inventory_transactions','nutrition_operations'))
