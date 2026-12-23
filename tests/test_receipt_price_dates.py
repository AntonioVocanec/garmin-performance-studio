from datetime import date
import unittest
from types import SimpleNamespace
from fastapi import FastAPI
from fastapi.testclient import TestClient
from nutrition.routes import create_router
import test_nutrition as existing


class ReceiptPriceDate(unittest.TestCase):
    def setUp(self):
        ref = existing.NutritionTests()
        ref.setUp()
        self.addCleanup(ref.tearDown)
        self.connection = ref.connection
        self.version = ref.recipe['versionId']
        self.now = date(2026, 11, 14)
        self.food = ref.food['id']
        self.recipe = ref.recipe['id']
        app = FastAPI()
        app.include_router(create_router(SimpleNamespace(archive_connection=self.connection,
            initialize_archive=lambda:None, iso_today=lambda:self.now, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='qa')))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def post(self, url, key, data):
        res = self.client.post('/api/nutrition'+url,headers={'Idempotency-Key':key},json=data)
        self.assertEqual(res.status_code,200,res.text)
        return res.json()['data']

    def receipt(self,key,cost,day=None):
        data=dict(foodId=self.food,quantity=100,location='pantry',cost=cost)
        if day is not None:data['receivedOn']=day
        return self.post('/inventory/receipts',key,data)

    def price(self):
        view=self.client.get('/api/nutrition/recipes/'+self.recipe).json()['data']
        return view['cost'],view['priceSources'][0]['date']

    def test_entering_older_receipt_last_does_not_replace_actual_latest_price(self):
        self.receipt('recent',4,'2026-11-12')
        self.receipt('older',8,'2026-11-01')
        self.assertEqual(self.price(),('4','2026-11-12'))
        self.post('/plan/entries','future',dict(date='2026-11-17',meal='lunch',recipeVersionId=self.version,portions=6))
        preview=self.post('/shopping/preview','preview',dict(start='2026-11-17',end='2026-11-17'))
        self.assertEqual([(i['quantity'],i['cost'],i['priceDate']) for i in preview],
                         [('100','4','2026-11-12')])

    def test_shopping_receipt_date_supplements_current_price_and_undo(self):
        self.receipt('without-date',2)
        self.assertEqual(self.price(),('2','2026-11-14'))
        shopping=self.post('/shopping/lists/empty','empty',{})['id']
        item=self.post('/shopping/lists/'+shopping+'/items','manual',dict(foodId=self.food,quantity=100))['id']
        res=self.post('/shopping/receive','store',dict(itemId=item,expectedVersion=1,quantity=100,location='pantry',cost=5,receivedOn='2026-11-10'))
        self.assertEqual(self.price(),('2','2026-11-14'))
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT purchased_on FROM nutrition_price_history WHERE operation_id=?',(res['operationId'],)).fetchone()[0],'2026-11-10')
        self.post('/operations/'+res['operationId']+'/reverse','undo-store',{})
        self.assertEqual(self.price(),('2','2026-11-14'))


    def test_existing_receipts_resolve_actual_ledger_day_without_rewriting_history(self):
        new=self.receipt('recent',4,'2026-11-12')
        self.receipt('older',8,'2026-11-01')
        with self.connection() as db:
            # Simulate the original on-disk write; the ledger has the user's confirmed dates.
            db.execute("UPDATE nutrition_price_history SET purchased_on='2026-11-14'")
        self.assertEqual(self.price(),('4','2026-11-12'))
        self.post('/operations/'+new['operationId']+'/reverse','reverse',{})
        self.assertEqual(self.price(),('8','2026-11-01'))
        with self.connection() as db:
            self.assertEqual([x[0] for x in db.execute('SELECT DISTINCT purchased_on FROM nutrition_price_history')],['2026-11-14'])

    def test_undated_legacy_price_still_works_and_free_receipt_is_not_unknown(self):
        with self.connection() as db:
            db.execute('INSERT INTO nutrition_price_history VALUES (?,?,?,?,?,?,?,NULL)',
                ('fallback',self.food,100000,'g',10000,'EUR','2026-11-06'))
        self.assertEqual(self.price(),('1','2026-11-06'))
        self.receipt('free',0,'2026-11-10')
        self.assertEqual(self.price(),('0','2026-11-10'))
