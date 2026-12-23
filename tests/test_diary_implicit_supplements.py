import sqlite3
import unittest
from datetime import date, timedelta
import test_nutrition
from nutrition.models import Log
from nutrition.supplements import SupplementService
from nutrition.supplement_models import Declaration

class ImplicitFoodReopenTests(unittest.TestCase):
    def setUp(self):
        case = test_nutrition.NutritionTests('runTest')
        case.setUp()
        self.addCleanup(case.tearDown)
        self.n, self.conn, self.food = case.service, case.connection, case.food
        self.s = SupplementService(self.n)
        self.day = date(2026, 11, 14)
        self.b = self.s.save_package('sample', dict(declaration=Declaration(name='QA',
            unit='capsule', servingSize=1, ingredients=[dict(name='Magnezij', amount=30, unit='mg')]).model_dump(),
            tracking=True, quantity=10), {})['bottle']
        self.slots = {}
        for meal, status in (('breakfast', None), ('lunch', 'taken'), ('dinner', 'skipped')):
            slot = self.s.create_slot(meal, dict(start=self.day-timedelta(days=1), weekdays=set(range(7)),
                bottleId=self.b['id'], meal=meal, quantity=1))['slotId']
            self.slots[meal] = slot
            if status:
                self.s.log(meal, dict(day=self.day, status=status, expectedMeal=meal, expectedQuantity=1,
                    expectedBottleId=self.b['id'], expectedDeclarationId=self.b['declarationId']), slot)
    def close(self, day=None):
        day = day or self.day
        with self.conn() as db: tok = self.n.diary(db,day,garmin={})['supplementCompletion']['token']
        with self.conn() as db: self.n.complete_day(db,day,True,{},tok)
    def state(self, day=None):
        with self.conn() as db:
            d = self.n.diary(db,day or self.day,garmin={})
            return (d['complete'],self.s.catalogue(db)[0]['stock'],{e['meal']:e['status'] for e in d['supplements']},len(d['entries']))
    def entry(self, key, day=None):
        return self.n.log(key,Log(date=day or self.day,meal='dinner',kind='food',sourceId=self.food['id'],
            quantity=10,consumeInventory=False).model_dump())
    closed_doses = dict(breakfast='taken',lunch='taken',dinner='skipped')
    open_doses = dict(breakfast='planned',lunch='taken',dinner='skipped')

    def test_create_and_repeat_reopen_once_then_reclose_once(self):
        self.close()
        self.assertEqual(self.state(),(True,'8',self.closed_doses,0))
        first = self.entry('new')
        self.assertEqual(self.state(),(False,'9',self.open_doses,1))
        self.assertEqual(self.entry('new'),first)
        with self.conn() as db:
            self.assertEqual(self.n.complete_day(db,self.day,False,{})['supplementsReopened'],0)
        self.assertEqual(self.state(),(False,'9',self.open_doses,1))
        self.close()
        self.assertEqual(self.state(),(True,'8',self.closed_doses,1))

    def test_reverse_is_atomic_idempotent_and_isolated_to_entry_date(self):
        first = self.entry('new')
        yesterday = self.day-timedelta(days=1)
        self.close(yesterday)
        self.close()
        self.assertEqual(self.state(),(True,'5',self.closed_doses,1))
        with self.conn() as db:
            db.execute("""CREATE TRIGGER fail_auto_reopen BEFORE UPDATE ON supplement_doses
                          WHEN NEW.status='voided' BEGIN SELECT RAISE(ABORT,'QA rollback'); END""")
        with self.assertRaises(sqlite3.IntegrityError):
            self.n.reverse('undo',first['operationId'])
        self.assertEqual(self.state(),(True,'5',self.closed_doses,1))
        with self.conn() as db: db.execute('DROP TRIGGER fail_auto_reopen')
        done=self.n.reverse('undo',first['operationId'])
        self.assertEqual(self.n.reverse('undo',first['operationId']),done)
        self.assertEqual(self.state(),(False,'6',self.open_doses,0))
        self.assertTrue(self.state(yesterday)[0])
        self.assertEqual(set(self.state(yesterday)[2].values()),{'taken'})

    def test_food_reopen_preserves_later_dose_revision_and_bottle_recount(self):
        self.close()
        with self.conn() as db:
            dose=next(d for d in self.n.diary(db,self.day,garmin={})['supplements'] if d['meal']=='breakfast')
        self.s.change_dose('edit',dose['id'],dict(expectedRevision=dose['revision'],quantity=2))
        self.s.stock('count',self.b['id'],dict(mode='set',quantity=20))
        self.entry('after-edit')
        self.assertEqual(self.state(),(False,'20',self.closed_doses,1))

    def test_food_reopen_does_not_restore_superseded_inventory_after_recount(self):
        self.close()
        self.s.stock('count',self.b['id'],dict(mode='set',quantity=20))
        self.entry('after-count')
        self.assertEqual(self.state(),(False,'20',self.open_doses,1))
