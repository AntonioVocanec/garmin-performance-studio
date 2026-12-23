from datetime import timedelta
import unittest
from types import SimpleNamespace
from fastapi import HTTPException
from nutrition.models import Cook, LotChange
from nutrition.routes import create_router

class TransferLocationIdentityTests(unittest.TestCase):
    def setUp(self):
        from test_nutrition import NutritionTests
        self.f = NutritionTests()
        self.f.setUp()
        self.addCleanup(self.f.tearDown)
        self.s = self.f.service
        self.day = self.s.today()
        self.old = self.day - timedelta(days=1)
        api = create_router(SimpleNamespace(archive_connection=self.f.connection, iso_today=self.s.today,
            initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='test'))
        self.transfer = next(r.endpoint for r in api.routes if r.name == 'lot_change')

    def at(self, day):
        with self.f.connection() as db:
            return self.s.inventory(db, day)

    def state(self):
        with self.f.connection() as db:
            return tuple(tuple(tuple(r) for r in db.execute('SELECT * FROM '+table+' ORDER BY rowid')) for table in
                ('nutrition_operations','nutrition_inventory_lots','nutrition_inventory_transactions','nutrition_price_history'))

    def attempt(self, lot, quantity, where, key):
        data = LotChange(lotId=lot['id'],quantity=quantity,location=where,expectedVersion=lot['version'],reason='test transfer')
        return self.transfer('transfers',data,key)['data']

    def test_self_transfer_cannot_split_a_receipt_or_rewrite_yesterdays_available_stock(self):
        self.f.receipt('receipt',100,self.old)
        lot = self.at(self.old)[0]
        before = self.state()
        for key in ('repeat','repeat','another'):
            with self.assertRaises(HTTPException) as e:
                self.attempt(lot,40,'pantry',key)
            self.assertEqual(e.exception.status_code,422)
        self.assertEqual(self.state(),before)
        self.assertEqual(self.at(self.old)[0]['availableQuantity'],'100')
        moved = self.attempt(lot,40,'fridge','good')
        self.assertEqual(self.attempt(lot,40,'fridge','good'),moved)
        self.assertEqual({i['location']:i['quantity'] for i in self.at(self.day)},{'pantry':'60','fridge':'40'})
        self.assertEqual({i['location']:i['availableQuantity'] for i in self.at(self.old)},{'pantry':'60','fridge':'0'})
        self.s.reverse('undo',moved['operationId'])
        self.assertEqual([(i['id'],i['availableQuantity']) for i in self.at(self.old)],[(lot['id'],'100')])

    def test_prepared_portions_cannot_be_moved_to_same_location_either(self):
        self.f.receipt('receipt',200,self.old)
        self.s.cook('yesterday',Cook(recipeVersionId=self.f.recipe['versionId'],portions=2,asOf=self.old,location='fridge').model_dump())
        lot = next(i for i in self.at(self.old) if i['batch_id'])
        before = self.state()
        with self.assertRaises(HTTPException) as e:
            self.attempt(lot,1,'fridge','noop')
        self.assertEqual(e.exception.status_code,422)
        self.assertEqual(self.state(),before)
        self.assertEqual(lot['availableQuantity'],'2')
        self.attempt(lot,1,'freezer','real')
        portions=[i for i in self.at(self.day) if i['batch_id']]
        self.assertEqual({i['location']:i['quantity'] for i in portions},{'fridge':'1','freezer':'1'})
        self.assertEqual({i['batch_id'] for i in portions},{lot['batch_id']})
