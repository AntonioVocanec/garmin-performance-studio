"""Calendar-day posting uses only the local test diary, never an external account."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import Decimal
import sqlite3
from threading import Barrier
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

from nutrition.models import Cook, Food, Log, Recipe
from nutrition.repository import DomainError
import test_nutrition as existing


class PlannedMealRollover(unittest.TestCase):
    def setUp(self):
        ref = self.ref = existing.NutritionTests()
        ref.setUp()
        self.addCleanup(ref.tearDown)
        self.service = ref.service
        self.zone = ZoneInfo('Europe/Zagreb')
        self.day = date(2026, 12, 31)
        self.tomorrow = self.day + timedelta(days=1)
        self.service.today = lambda: self.day
        self.utc = '2026-12-31T22:59:59+00:00'
        clock = patch('nutrition.repository.now', side_effect=lambda: self.utc)
        clock.start()
        self.addCleanup(clock.stop)

    def plan(self, *, status='planned', portions=1, day=None, key=None):
        return self.service.save_plan(dict(date=day or self.tomorrow, meal='breakfast',
            recipeVersionId=self.ref.recipe['versionId'], portions=portions, status=status), key=key)['id']

    def open_day(self):
        self.day = self.tomorrow
        self.utc = '2026-12-31T23:00:00+00:00'

    def post(self):
        return self.service.record_due_meals(self.day, self.zone)

    def report(self, day=None):
        with self.ref.connection() as db:
            return self.service.diary(db, day or self.day)

    def stock(self):
        with self.ref.connection() as db:
            return dict(db.execute('SELECT id, quantity FROM nutrition_inventory_lots'))

    def test_existing_recipe_counts_once_with_full_macros_and_only_available_stock(self):
        self.ref.food = self.service.save_food(Food(name='Višnje u tijestu', source='Proba',
            nutrients={'kcal':283, 'protein':4, 'carbs':50, 'fiber':'1.3', 'fat':7}).model_dump())
        self.ref.recipe = self.service.save_recipe(Recipe(name='Pita od višanja', portions=1,
            ingredients=[{'foodId':self.ref.food['id'], 'quantity':100}]).model_dump())
        lot = self.ref.receipt('stock', '60', str(self.day))['lotId']
        plan = self.plan(key='dinner-plan')
        self.assertEqual(self.post(), 0)
        self.assertEqual(self.stock()[lot], 60000)
        self.assertIn('recorded', self.report(self.tomorrow))
        self.open_day()
        for _ in range(3):
            self.assertEqual(self.post(), 0)
            report = self.report()
            self.assertEqual(len(report['entries']), 1)
            self.assertFalse(report['complete'])
            self.assertNotIn('recorded', report)
            self.assertNotIn('planHistory', report)
            self.assertEqual([report['nutrients'][key] for key in ('kcal','protein','carbs','fiber','fat')],
                             ['283','4','50','1.3','7'])
            entry = report['entries'][0]
            self.assertTrue(entry['nutrients']['automaticPlan'])
            self.assertEqual(entry['nutrients']['planId'], plan)
            self.assertEqual(entry['nutrients']['stockShortages'][0]['quantity'], '40')
            self.assertEqual(self.stock()[lot], 0)
        self.service.reverse('undo', entry['operation_id'])
        self.post()
        self.assertEqual(self.stock()[lot], 60000)
        self.assertEqual(self.report()['entries'], [])

    def test_only_advance_plans_for_open_local_day(self):
        old = self.plan(day=self.day)
        next_day = self.plan(day=self.tomorrow + timedelta(days=1))
        self.plan(status='skipped')
        self.plan(status='consumed')
        due = self.plan()
        self.open_day()
        same_day = self.plan(key='just-created')
        unkeyed = self.plan()
        self.post()
        self.assertEqual(self.report(self.tomorrow - timedelta(days=1))['entries'][0]['id'], old)
        self.assertEqual(self.report(self.tomorrow + timedelta(days=1))['entries'][0]['id'], next_day)
        report = self.report()
        self.assertEqual({e['id'] for e in report['entries'] if e.get('plan')}, {same_day, unkeyed})
        self.assertEqual({e['nutrients']['planId'] for e in report['entries'] if not e.get('plan')}, {due})
        self.assertEqual(report['recorded']['nutrients']['kcal'], '200')
        self.assertEqual(len(report['planHistory']), 2)

    def test_closed_day_stays_closed_and_supplements_are_not_confirmed(self):
        self.plan()
        self.open_day()
        with self.ref.connection() as db:
            db.execute('INSERT INTO nutrition_diary_days VALUES (?,1)', (str(self.day),))
        with patch('nutrition.supplements.SupplementService.confirm_for_day') as take, \
                patch('nutrition.supplements.SupplementService.reopen_day') as reopen:
            self.post()
            take.assert_not_called()
            reopen.assert_not_called()
        self.assertTrue(self.report()['complete'])
        self.assertEqual(self.report()['entries'][0]['plan']['status'], 'planned')

    def test_prepared_portions_never_charge_raw_ingredients_again(self):
        raw = self.ref.receipt('raw', '200', str(self.day))['lotId']
        cooked = self.service.cook('prepare', Cook(recipeVersionId=self.ref.recipe['versionId'],
            portions=2, location='fridge', asOf=self.day).model_dump())['lotId']
        self.plan(status='prepared', portions='3')
        self.open_day()
        self.post()
        self.post()
        report = self.report()
        self.assertEqual(report['nutrients']['kcal'], '600')
        self.assertEqual(self.stock(), {raw:100000, cooked:0})
        self.assertEqual([(i['quantity'], i['unit']) for e in report['entries']
                          for i in e['nutrients']['stockShortages']], [('1','portion')])
        self.assertTrue(all(e['nutrients']['automaticPlan'] for e in report['entries']))

    def test_future_food_preserves_edited_amount_and_snapshot_without_double_counting(self):
        lot = self.ref.receipt('food', '20', str(self.day))['lotId']
        food_id = self.ref.food['id']
        item = self.service.log('advance', Log(date=self.tomorrow, meal='lunch',
            kind='food', sourceId=food_id, quantity='25').model_dump())
        self.service.edit_log_quantity('resize', item['entryId'], {'quantity':Decimal('30.5')})
        self.service.log('no-debit', Log(date=self.tomorrow, meal='dinner',
            kind='food', sourceId=food_id, quantity=10, consumeInventory=False).model_dump())
        self.assertEqual(self.stock()[lot], 20000)
        self.assertEqual(self.report(self.tomorrow)['nutrients']['kcal'], '162')
        self.service.save_food(Food(name='New label', source='Test', nutrients={'kcal':900},
            expectedVersion=self.ref.food['version']).model_dump(), food_id)
        self.open_day()
        self.post()
        self.post()
        report = self.report()
        self.assertEqual(len(report['entries']), 2)
        self.assertEqual(report['nutrients']['kcal'], '162')
        entry, = [e for e in report['entries'] if e['nutrients'].get('automaticPlan')]
        self.assertEqual(entry['quantity'], '30.5')
        self.assertEqual(entry['nutrients']['stockShortages'][0]['quantity'], '10.5')
        self.assertNotIn('inventoryOnDate', entry['nutrients'])
        self.assertEqual(self.stock()[lot], 0)
        self.service.reverse('undo', entry['operation_id'])
        self.post()
        self.assertEqual(self.stock()[lot], 20000)
        self.assertEqual(self.report()['nutrients']['kcal'], '40')

    def test_recover_after_interrupted_batch_and_late_customer_edit(self):
        lot = self.ref.receipt('stock', 200, str(self.day))['lotId']
        self.plan()
        self.plan()
        self.open_day()
        consume = self.service.consume_plan
        calls = 0

        def interrupted(*args, **kwargs):
            nonlocal calls
            calls += 1
            if calls == 2:
                raise sqlite3.OperationalError('busy')
            return consume(*args, **kwargs)

        with patch.object(self.service, 'consume_plan', side_effect=interrupted):
            with self.assertRaises(sqlite3.OperationalError):
                self.post()
        self.assertEqual(self.stock()[lot], 150000)
        self.post()
        self.assertEqual(self.stock()[lot], 100000)
        entry = self.report()['entries'][0]
        self.service.edit_log_quantity('changed', entry['id'], {'quantity':Decimal('0.5')})
        self.post()
        self.assertEqual(self.stock()[lot], 125000)
        self.assertEqual(self.report()['nutrients']['kcal'], '300')

    def test_concurrent_manual_and_automatic_confirmation_debit_once(self):
        lot = self.ref.receipt('stock', 200, str(self.day))['lotId']
        plan = self.plan()
        self.open_day()
        start = Barrier(3)

        def post(n):
            start.wait(timeout=5)
            if n:
                return self.post()
            try:
                return self.service.consume_plan('manual', plan, {'expectedVersion':1, 'allowShortage':True})
            except DomainError as exc:
                self.assertEqual(exc.status, 409)

        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(post, range(3)))
        self.assertEqual(len(self.report()['entries']), 1)
        self.assertEqual(self.stock()[lot], 150000)
        with self.ref.connection() as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_preexisting_legacy_plan_and_same_day_reassignment(self):
        older = self.plan(key='older')
        changed = self.plan(day=self.tomorrow + timedelta(days=1), key='another-day')
        # A legacy, keyless plan has no creation operation. It is still due.
        with self.ref.connection() as db:
            db.execute("DELETE FROM nutrition_operations WHERE operation_type='create-plan' AND idempotency_key='older'")
        self.open_day()
        self.service.save_plan(dict(date=self.day, meal='breakfast', portions=2,
            recipeVersionId=self.ref.recipe['versionId'], expectedVersion=1), changed)
        for _ in range(2):
            self.post()
        diary = self.report()
        self.assertEqual([e['id'] for e in diary['entries'] if e.get('plan')], [changed])
        self.assertEqual([e['nutrients']['planId'] for e in diary['entries'] if not e.get('plan')], [older])
        self.assertEqual(diary['recorded']['nutrients']['kcal'], '200')

    def test_two_meals_with_shared_stock_have_independent_shortages_and_undo(self):
        lot = self.ref.receipt('shared', '75', str(self.day))['lotId']
        first = self.plan()
        second = self.plan()
        self.open_day()
        for _ in range(2):
            self.post()
        entries = {e['nutrients']['planId']: e for e in self.report()['entries']}
        self.assertEqual(self.stock()[lot], 0)
        self.assertFalse(entries[first]['nutrients']['stockShortages'])
        self.assertEqual(entries[second]['nutrients']['stockShortages'][0]['quantity'], '25')
        self.assertEqual(self.report()['nutrients']['kcal'], '400')
        self.service.reverse('undo-second', entries[second]['operation_id'])
        self.post()
        self.assertEqual(self.stock()[lot], 25000)
        self.assertEqual(self.report()['nutrients']['kcal'], '200')

    def test_summer_local_midnight_and_late_start(self):
        self.day = date(2027, 6, 29)
        self.tomorrow = self.day + timedelta(days=1)
        self.utc = '2027-06-29T21:59:59+00:00'
        earlier = self.plan()
        self.day = self.tomorrow
        self.utc = '2027-06-29T22:00:00+00:00'
        today = self.plan()
        self.post()
        self.assertEqual([entry.get('plan', {}).get('status') for entry in self.report()['entries']], [None, 'planned'])
        self.assertEqual(self.report()['entries'][0]['nutrients']['planId'], earlier)
        self.assertEqual(self.report()['entries'][1]['id'], today)

    def test_server_posts_without_a_browser_and_retries_only_an_unfinished_day(self):
        import app
        self.plan()
        with patch.object(app.core, 'archive_connection', self.ref.connection), \
                patch.object(app.core, 'iso_today', self.service.today), patch.object(app.core, 'LOCAL_TZ', self.zone):
            done = asyncio.run(app._record_planned_meals())
            self.assertEqual(done, self.day)
            self.open_day()
            calls = 0

            async def tick(_):
                nonlocal calls
                calls += 1
                if calls > 3:
                    raise asyncio.CancelledError

            real = app._record_planned_meals
            async def run():
                if calls == 1:
                    return None
                return await real()

            with patch.object(app, '_record_planned_meals', side_effect=run) as process, \
                    patch.object(app.asyncio, 'sleep', side_effect=tick):
                with self.assertRaises(asyncio.CancelledError):
                    asyncio.run(app._watch_meal_day(done))
            self.assertEqual(process.await_count, 2)
            self.assertEqual(self.report()['nutrients']['kcal'], '200')
            self.assertNotIn('recorded', self.report())
