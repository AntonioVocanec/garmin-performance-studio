import json
import unittest
from types import SimpleNamespace
from fastapi import HTTPException


class PurchaseFlagUndoTests(unittest.TestCase):
    def setUp(self):
        from test_nutrition import NutritionTests
        from nutrition.routes import create_router
        f = self.fixture = NutritionTests()
        f.setUp()
        self.addCleanup(f.tearDown)
        core = SimpleNamespace(archive_connection=f.connection, iso_today=f.service.today,
            initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='test')
        self.routes = {r.name:r.endpoint for r in create_router(core).routes}

    def item(self, item_id):
        return next(i for l in self.routes['shopping_lists']()['data'] for i in l['items'] if i['id'] == item_id)

    def workflow(self, checked, legacy=False, with_debit=False):
        from nutrition.models import ShoppingManual, ShoppingEdit, Purchase, LotChange
        f, r = self.fixture, self.routes
        list_id = r['shopping_empty']('list')['data']['id']
        item_id = r['shopping_manual'](list_id, ShoppingManual(foodId=f.food['id'],quantity='60',packageSize='15'), 'manual')['data']['id']
        original = self.item(item_id)
        if checked:
            r['shopping_edit'](item_id, ShoppingEdit(quantity='60',packageSize='15',checked=True,expectedVersion=original['version']))
        original = self.item(item_id)
        body = Purchase(itemId=item_id,quantity='55',expectedVersion=original['version'],location='pantry',cost='4.5')
        received = r['purchase'](body,'receive')['data']
        self.assertEqual(received, r['purchase'](body,'receive')['data'])
        self.assertEqual((self.item(item_id)['checked'],self.item(item_id)['received']), (1,1))
        if legacy:
            # Simulate the untouched result shape produced by an older release.
            with f.connection() as db:
                saved = json.loads(db.execute('SELECT result_json FROM nutrition_operations WHERE id=?',(received['operationId'],)).fetchone()[0])
                saved.pop('previouslyChecked',None)
                db.execute('UPDATE nutrition_operations SET result_json=? WHERE id=?',(json.dumps(saved),received['operationId']))
        if with_debit:
            with f.connection() as db:
                lot=next(l for l in f.service.inventory(db) if l['id']==received['lotId'])
            debit=f.service.lot_change('waste','waste',dict(lotId=lot['id'],quantity='5',expectedVersion=lot['version'],reason='test'))
            with self.assertRaises(HTTPException) as problem:r['reverse'](received['operationId'],'undo')
            self.assertEqual(problem.exception.status_code,409)
            self.assertEqual((self.item(item_id)['checked'],self.item(item_id)['received']), (1,1))
            r['reverse'](debit['operationId'],'undo-debit')
        undone = r['reverse'](received['operationId'],'undo')['data']
        self.assertEqual(undone,r['reverse'](received['operationId'],'undo')['data'])
        with self.assertRaises(HTTPException) as problem:r['reverse'](received['operationId'],'undo-again')
        self.assertEqual(problem.exception.status_code,409)
        end = self.item(item_id)
        self.assertEqual((end['received'],end['checked'],end['quantity'],end['packageSize'],end['version']),
            (0,0 if legacy else int(checked),'60','15',original['version']+2))
        with f.connection() as db:
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots WHERE id=?',(received['lotId'],)).fetchone()[0],0)
            history = db.execute('SELECT delta FROM nutrition_inventory_transactions WHERE lot_id=? ORDER BY rowid',(received['lotId'],)).fetchall()
            self.assertEqual(sum(row[0] for row in history),0)
            prices = db.execute('SELECT quantity,cost FROM nutrition_price_history WHERE operation_id=?',(received['operationId'],)).fetchall()
            self.assertEqual([tuple(row) for row in prices],[(55000,45000)])
    def test_manually_checked_item_stays_checked_after_undo(self):self.workflow(True)
    def test_unchecked_item_is_not_marked_bought_after_undo(self):self.workflow(False)
    def test_refused_undo_does_not_change_item_or_stock(self):self.workflow(True,with_debit=True)
    def test_legacy_purchase_without_prior_state_keeps_existing_fallback(self):self.workflow(True,legacy=True)
