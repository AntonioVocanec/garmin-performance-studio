import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from datetime import date, timedelta
from pathlib import Path

from nutrition.migrations import MIGRATIONS, migration_19, migration_22
from nutrition.repository import DomainError
from nutrition.service import NutritionService
from nutrition.supplement_micros import diary_micros, supplement_micros
from nutrition.supplement_models import Declaration
from nutrition.supplements import SupplementService, daily_supplements


class SupplementTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = Path(self.temp.name) / 'supplements.sqlite3'
        self.today = date(2026, 10, 25)  # Europe/Zagreb returns to standard time.
        with self.connection() as db:
            for version, migration in MIGRATIONS.items():
                if version < 19:
                    migration(db)
            db.execute("INSERT INTO nutrition_diary_days VALUES ('2026-10-24',1)")
            migration_19(db)
            migration_22(db)
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchall(), [('ok',)])
            self.assertFalse(db.execute('PRAGMA foreign_key_check').fetchall())
            self.assertEqual(db.execute('SELECT * FROM nutrition_diary_days').fetchall(), [('2026-10-24', 1)])
        self.nutrition = NutritionService(self.connection, lambda: self.today)
        self.s = SupplementService(self.nutrition)

    @contextmanager
    def connection(self):
        with closing(sqlite3.connect(self.db, timeout=10)) as db, db:
            db.execute('PRAGMA foreign_keys=ON')
            yield db

    def package(self, key, stock=60, serving=2, amount='100', unit='capsule', old=None, separate=False):
        data = dict(declaration=Declaration(name=key, brand='QA', unit=unit, servingSize=serving,
                   ingredients=[dict(name='Magnezij', amount=amount, unit='mg')]).model_dump(),
                   tracking=True, quantity=stock)
        if old:
            data.update(expectedDeclarationId=old['declarationId'], addBottle=separate)
        return self.s.save_package(key, data, {}, old['id'] if old else None)['bottle']

    def slot(self, key, bottle, meal='breakfast', quantity=1, start=None):
        return self.s.create_slot(key, dict(start=start or self.today, weekdays=set(range(7)),
            bottleId=bottle['id'], meal=meal, quantity=quantity))['slotId']

    def one(self, key, bottle, quantity=1, day=None):
        return self.s.log(key, dict(day=day or self.today, bottleId=bottle['id'], meal='lunch',
            expectedDeclarationId=bottle['declarationId'], quantity=quantity))

    def planned(self, key, slot, bottle, status='taken', day=None):
        item = next(i for i in self.items(day) if i['slotId'] == slot)
        return self.s.log(key, dict(day=day or self.today, status=status, expectedMeal=item['meal'],
            expectedQuantity=item['quantity'], expectedBottleId=bottle['id'],
            expectedDeclarationId=bottle['declarationId']), slot)

    def stock(self, bottle):
        with self.connection() as db:
            return next(item['stock'] for item in self.s.catalogue(db) if item['id'] == bottle['id'])

    def items(self, day=None):
        with self.connection() as db:
            return daily_supplements(db, day or self.today)

    def completion(self, day=None):
        with self.connection() as db:
            return self.nutrition.diary(db, day or self.today, garmin={}).get('supplementCompletion')

    def finish(self, token=None, day=None, complete=True):
        with self.connection() as db:
            return self.nutrition.complete_day(db, day or self.today, complete, {}, token)

    def test_archive_preserves_history_and_reactivation_after_undo(self):
        bottle=self.package('archive test',stock=2)
        dose=self.one('archive-dose',bottle,quantity=2)['dose']
        data={'expectedDeclarationId':bottle['declarationId'],'expectedStock':'0'}
        result=self.s.archive('archive-once',bottle['id'],data)
        self.assertTrue(result['archived'])
        self.assertEqual(self.s.archive('archive-once',bottle['id'],data),result)
        with self.connection() as db:
            self.assertFalse(any(x['id']==bottle['id'] for x in self.s.catalogue(db)))
        self.assertEqual(self.items()[0]['ingredients'][0]['amount'],'100')
        with self.assertRaises(DomainError):self.s.stock('stale-add',bottle['id'],{'mode':'add','quantity':1})
        self.s.change_dose('undo-archive',dose['id'],{'expectedRevision':dose['revision']})
        self.assertEqual(self.stock(bottle),'2')

    def test_archive_rejects_positive_stock_active_plan_and_stale_version(self):
        bottle=self.package('positive test',stock=2)
        with self.assertRaises(DomainError):self.s.archive('pos',bottle['id'],{'expectedDeclarationId':bottle['declarationId'],'expectedStock':'2'})
        empty=self.package('scheduled test',stock=0)
        self.slot('future',empty,'breakfast',1)
        with self.assertRaises(DomainError):self.s.archive('plan',empty['id'],{'expectedDeclarationId':empty['declarationId'],'expectedStock':'0'})
        with self.assertRaises(DomainError):self.s.archive('stale',empty['id'],{'expectedDeclarationId':bottle['declarationId'],'expectedStock':'0'})

    def test_day_toggle_skip_restore_stock_and_declared_energy(self):
        declaration = Declaration(name='QA', unit='capsule', servingSize=3, basis='serving',
            kcal='45', fat='4.5', ingredients=[dict(name='Magnezij', amount='90', unit='mg')])
        bottle = self.s.save_package('batch', dict(declaration=declaration.model_dump(),
            tracking=True, quantity=10), {})['bottle']
        self.slot('morning', bottle, 'breakfast', 2)
        slot = self.slot('evening', bottle, 'dinner', 1)
        skipped = self.planned('skip', slot, bottle, 'skipped')['dose']
        token = self.completion()['token']
        for _ in range(2):
            day = self.finish(token)
            self.assertEqual(self.stock(bottle), '8')
            self.assertEqual(day['nutrients']['kcal'], '30')
            self.assertEqual(day['macroInfo']['fat']['value'], '3')
            self.assertEqual(day['micronutrients'][0]['value'], '60')
        opened = self.finish(complete=False)
        self.assertEqual(self.stock(bottle), '10')
        self.assertIsNone(opened['nutrients']['kcal'])
        self.assertCountEqual([i['status'] for i in opened['supplements']], ['planned', 'skipped'])
        self.assertEqual(self.completion()['count'], 1)
        self.s.change_dose('restore', skipped['id'], dict(expectedRevision=skipped['revision']))
        self.assertEqual(self.stock(bottle), '10')
        self.assertEqual(self.completion()['count'], 2)
        day = self.finish(self.completion()['token'])
        self.assertEqual(day['nutrients']['kcal'], '45')
        self.assertEqual(self.stock(bottle), '7')
        self.assertEqual(self.finish(complete=False)['supplementsReopened'], 2)
        self.assertEqual(self.stock(bottle), '10')

    def test_complete_day_takes_only_pending_slots_once_including_overrides(self):
        bottle = self.package('Main', stock=8)
        replacement = self.package('Replacement', stock=3, amount='200')
        self.package('Catalogue only')
        self.slot('regular', bottle, quantity=2)
        changed = self.slot('changed', bottle)
        self.s.amend_slot('move', changed, dict(day=self.today, scope='today',
                         bottleId=replacement['id'], meal='dinner', quantity=1))
        self.planned('skip', self.slot('skipped', bottle), bottle, 'skipped')
        self.planned('taken', self.slot('previous', bottle), bottle)
        self.one('extra', bottle)
        self.slot('duplicate', bottle, meal='lunch')
        undone = self.planned('undo', self.slot('removed', bottle), bottle)['dose']
        self.s.change_dose('void', undone['id'], {'expectedRevision': undone['revision']})
        plan = self.completion()
        self.assertEqual((plan['count'], plan['manual']), (2, 2))
        day = self.finish(plan['token'])
        self.assertTrue(day['complete'])
        self.assertEqual(day['completionSummary']['supplementsTaken'], 2)
        self.assertEqual(day['micronutrients'][0]['value'], '300')
        self.assertEqual([self.stock(bottle), self.stock(replacement)], ['4', '2'])
        self.assertEqual([d['status'] for d in day['supplements']].count('taken'), 4)
        self.assertEqual([d['status'] for d in day['supplements']].count('skipped'), 1)
        opened = self.finish(complete=False)
        self.assertFalse(opened['complete'])
        self.assertEqual(opened['supplementsReopened'], 2)
        self.assertEqual(opened['micronutrients'][0]['value'], '100')
        self.assertEqual([self.stock(bottle), self.stock(replacement)], ['6', '3'])
        self.assertEqual([d['status'] for d in opened['supplements']].count('taken'), 2)
        self.assertEqual([d['status'] for d in opened['supplements']].count('skipped'), 1)
        self.assertEqual(self.completion()['count'], 2)
        self.assertEqual(self.completion()['manual'], 2)
        self.assertEqual(self.finish(complete=False)['supplementsReopened'], 0)
        with self.assertRaises(DomainError):
            self.finish(plan['token'])  # delayed original close
        self.assertTrue(self.finish(self.completion()['token'])['complete'])
        self.assertEqual([self.stock(bottle), self.stock(replacement)], ['4', '2'])
        self.assertTrue(all(d['status']=='planned' for d in self.items(self.today+timedelta(days=1))))

    def test_reopen_only_releases_unchanged_automatic_revision(self):
        bottle = self.package('Edited', stock=8)
        self.slot('first', bottle)
        self.slot('second', bottle, meal='dinner')
        first, second = self.finish(self.completion()['token'])['supplements']
        self.s.change_dose('increase', first['id'], dict(expectedRevision=first['revision'], quantity=2))
        opened = self.finish(complete=False)
        self.assertEqual(opened['supplementsReopened'], 1)
        self.assertEqual(self.stock(bottle), '6')
        self.assertEqual(opened['micronutrients'][0]['value'], '100')
        self.planned('confirmed', second['slotId'], bottle)
        self.finish(self.completion()['token'])
        self.assertEqual(self.finish(complete=False)['supplementsReopened'], 0)
        self.assertEqual(self.stock(bottle), '5')

    def test_reopen_concurrent_shortage_recount_and_date(self):
        bottle = self.package('Short', stock=1)
        yesterday = self.today-timedelta(days=2)  # Previous day is already complete in the fixture.
        self.slot('slot', bottle, quantity=2, start=yesterday)
        self.finish(self.completion(yesterday)['token'], yesterday)
        self.finish(self.completion()['token'])
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(lambda _: self.finish(day=yesterday, complete=False), range(2)))
        self.assertEqual(sum(r['supplementsReopened'] for r in outcomes), 1)
        self.assertEqual(self.stock(bottle), '1')
        self.assertEqual(self.items()[0]['status'], 'taken')
        self.finish(self.completion(yesterday)['token'], yesterday)
        self.s.stock('count', bottle['id'], dict(mode='set', quantity=7))
        self.finish(day=yesterday, complete=False)
        self.finish(complete=False)
        self.assertEqual(self.stock(bottle), '7')

    def test_reopen_failure_rolls_back_stock_day_and_dose(self):
        bottle = self.package('Atomic', stock=8)
        self.slot('first', bottle)
        self.slot('second', bottle, meal='dinner')
        self.finish(self.completion()['token'])
        with self.connection() as db:
            db.execute("""CREATE TRIGGER fail_reopen BEFORE UPDATE ON supplement_doses
                          WHEN NEW.meal='dinner' BEGIN SELECT RAISE(ABORT,'QA'); END""")
        with self.assertRaises(sqlite3.IntegrityError):
            self.finish(complete=False)
        self.assertIsNone(self.completion())
        self.assertEqual(self.stock(bottle), '6')
        self.assertTrue(all(i['status']=='taken' for i in self.items()))

    def test_completion_day_retries_serialized_and_can_undo_deduction(self):
        bottle = self.package('Two doses', stock=1)
        self.slot('a', bottle)
        self.slot('b', bottle, meal='dinner')
        token = self.completion()['token']
        with ThreadPoolExecutor(max_workers=2) as pool:
            result = list(pool.map(self.finish, [token, token]))
        self.assertEqual(sum(r['completionSummary'].get('supplementsTaken',0) for r in result), 2)
        self.assertEqual(sum(r['completionSummary'].get('supplementShortages',0) for r in result), 1)
        self.assertEqual(self.stock(bottle), '0')
        for d in self.items():
            self.s.change_dose('undo-'+d['id'], d['id'], {'expectedRevision': d['revision']})
        self.assertEqual(self.stock(bottle), '1')
        self.finish(complete=False)
        self.assertEqual(self.completion()['count'], 0)
        self.assertTrue(all(d['status']=='planned' for d in self.finish()['supplements']))

    def test_completion_rejects_stale_schedule_future_and_wrong_date(self):
        day = self.today-timedelta(days=2)
        empty = self.completion(day)['token']
        bottle = self.package('Calendar')
        self.slot('past', bottle, start=day)
        with self.assertRaises(DomainError):
            self.finish(empty, day)
        token = self.completion(day)['token']
        with self.assertRaises(DomainError):
            self.finish(token)
        with self.assertRaises(DomainError):
            self.finish(token, self.today+timedelta(days=1))
        self.package('New version', old=bottle, amount='50')
        with self.assertRaises(DomainError):
            self.finish(token, day)
        self.assertEqual(self.stock(bottle), '60')
        self.assertEqual(self.finish(self.completion(day)['token'], day)['micronutrients'][0]['value'], '25')
        self.assertEqual(self.stock(bottle), '59')
        self.assertEqual(self.items()[0]['status'], 'planned')
        # A legacy tab never showed the confirmation hint.
        self.assertEqual(self.finish()['supplements'][0]['status'], 'planned')

    def test_completion_failure_rolls_back_doses_and_day(self):
        bottle = self.package('Rollback')
        self.slot('one', bottle)
        self.slot('two', bottle, meal='dinner')
        token = self.completion()['token']
        with self.connection() as db:
            db.execute("""CREATE TRIGGER force_failure BEFORE INSERT ON supplement_doses
                          WHEN NEW.meal='dinner' BEGIN SELECT RAISE(ABORT,'QA'); END""")
        with self.assertRaises(sqlite3.IntegrityError):
            self.finish(token)
        self.assertEqual(self.stock(bottle), '60')
        self.assertEqual(self.completion()['count'], 2)
        with self.connection() as db:
            self.assertFalse(self.nutrition.diary(db,self.today,garmin={})['complete'])

    def test_personal_goals_in_range_use_the_diary_and_frozen_doses_without_plans_or_images(self):
        from nutrition.models import Profile, Food, Log
        day = self.today
        tomorrow = day + timedelta(days=1)
        bottle = self.package('Original', serving=2, amount='100')
        self.one('taken', bottle)
        slot = self.slot('planned', bottle, 'dinner')
        self.planned('skip', slot, bottle, 'skipped', day)
        self.slot('pending', bottle)
        self.package('Revised', serving=1, amount='900', old=bottle)
        food = self.nutrition.save_food(Food(name='Oats', source='QA',
            micronutrients={'Magnesium, Mg': {'value': 200, 'unit': 'mg'}}).model_dump())
        from nutrition.models import Recipe
        recipe = self.nutrition.save_recipe(Recipe(name='Plan only', portions=1, ingredients=[
            dict(foodId=food['id'], quantity=100)]).model_dump())
        self.nutrition.save_plan(dict(date=day, meal='dinner', recipeVersionId=recipe['versionId'],
                                      portions='1', status='planned'))
        self.nutrition.log('meal', Log(date=day, meal='lunch', kind='food', sourceId=food['id'],
                                       quantity=50, consumeInventory=False).model_dump())
        with self.connection() as db:
            queries = []
            db.set_trace_callback(queries.append)
            before = self.nutrition.trend_days(db, day, tomorrow, trend_details=True)
            self.assertNotIn('goalMicros', before[0])
            self.assertFalse(any('supplement_doses' in q for q in queries))
        self.nutrition.save_profile(Profile(effectiveDate=day,
            micronutrientGoals={'magnesium': 275, 'vitamin-b12': '2.5'}).model_dump())
        self.nutrition.save_profile(Profile(effectiveDate=tomorrow+timedelta(days=1),
            expectedVersion=1, micronutrientGoals={}).model_dump())
        with self.connection() as db:
            expected = self.nutrition.diary(db,day,include_plans=False)['micronutrients']
            diary = self.nutrition.diary(db, day)
            self.assertEqual(diary['entries'][-1]['micronutrients'][0]['value'], '200')
            self.assertEqual(diary['micronutrients'][0]['value'], '350')  # planner projection
            self.assertEqual(diary['recorded']['micronutrients'], expected)
            queries = []
            db.set_trace_callback(queries.append)
            result = self.nutrition.trend_days(db, day-timedelta(days=1), tomorrow+timedelta(days=1),
                                               trend_details=True)
            self.assertEqual(db.total_changes, 0)
            self.assertNotIn('goalMicros', result[0])
            self.assertNotIn('goalMicros', result[-1])
            self.assertEqual(result[2]['goalMicros'], [])
            self.assertEqual(result[1]['micronutrientGoals']['vitamin-b12'], '2.5')
            micro = result[1]['goalMicros'][0]
            self.assertEqual(micro['value'], expected[0]['value'])
            self.assertEqual((micro['value'], micro['food'], micro['supplements']), ('150','100','50'))
            self.assertEqual(sum('supplement_doses' in q for q in queries), 1)
            self.assertFalse(any('thumbnail' in q or 'label_image' in q for q in queries))
            self.assertNotIn('goalMicros', self.nutrition.trend_days(db, day, day)[0])

    def test_skip_one_click_and_repeated_confirmation_posted_to_yesterday(self):
        bottle = self.package('Multi', stock=10, serving=1)
        yesterday = self.today - timedelta(days=1)
        slot = self.slot('večera', bottle, 'dinner', start=yesterday)
        self.planned('skip', slot, bottle, 'skipped', yesterday)
        self.assertEqual(self.items(yesterday)[0]['status'], 'skipped')
        self.assertEqual(self.stock(bottle), '10')
        with ThreadPoolExecutor(4) as pool:
            result = list(pool.map(lambda i: self.planned(f'confirm{i}', slot, bottle, day=yesterday), range(4)))
        self.assertEqual(len({r['dose']['id'] for r in result}), 1)
        self.assertEqual(self.items(yesterday)[0]['meal'], 'dinner')
        self.assertEqual(self.items()[0]['status'], 'planned')
        self.assertEqual(self.stock(bottle), '9')
        with self.connection() as db:
            diary = self.nutrition.diary(db, yesterday)
        self.assertEqual(diary['micronutrients'][0]['value'], '100')
        self.assertEqual(diary['entries'], [])

    def test_confirmed_supplement_energy_and_fat_in_day_meal_and_range(self):
        from decimal import Decimal
        from nutrition.models import Food, Log, Recipe
        day = self.today
        declaration = Declaration(name='QA oil', unit='capsule', servingSize=3, basis='serving',
            kcal='45', fat='4.5', ingredients=[dict(name='Omega-3', amount='900', unit='mg')])
        bottle = self.s.save_package('oil', dict(declaration=declaration.model_dump(),
            tracking=True, quantity=60), {})['bottle']
        slot = self.slot('oil-plan', bottle, 'dinner', 2)
        with self.connection() as db:
            self.assertIsNone(self.nutrition.diary(db, day)['nutrients']['kcal'])
        dose = self.planned('oil-dose', slot, bottle)['dose']
        with self.connection() as db:
            diary = self.nutrition.diary(db, day)
            self.assertEqual(diary['nutrients']['kcal'], '30')
            self.assertIsNone(diary['nutrients']['carbs'])
            self.assertEqual(diary['supplementMeals'], {'dinner': {'kcal': '30', 'fat': '3'}})
            self.assertEqual(diary['macroInfo']['fat']['value'], '3')
        food = self.nutrition.save_food(Food(name='Oats', source='QA',
            nutrients=dict(kcal=300, fat=6, protein=12, carbs=49, fiber=5)).model_dump())
        self.nutrition.log('meal', Log(date=day, meal='dinner', kind='food', sourceId=food['id'],
                                        quantity=100, consumeInventory=False).model_dump())
        recipe = self.nutrition.save_recipe(Recipe(name='Plan only', portions=1, ingredients=[
            dict(foodId=food['id'], quantity=100)]).model_dump())
        self.nutrition.save_plan(dict(date=day, meal='lunch', recipeVersionId=recipe['versionId'],
                                      portions='1', status='planned'))
        self.package('Updated', old=bottle)
        with self.connection() as db:
            diary = self.nutrition.diary(db, day)
            self.assertEqual(diary['nutrients']['kcal'], '630')
            self.assertEqual(diary['recorded']['nutrients']['kcal'], '330')
            self.assertEqual(diary['recorded']['mealMacros']['dinner']['fat']['value'], '9')
            self.assertEqual(diary['recorded']['comparableNutrients']['fat'], '9')
            for opts in ({}, {'trend_details':True}, {'recorded_only':True,'contribution_day':str(day)}):
                summary, = self.nutrition.trend_days(db, day, day, **opts)
                self.assertEqual(summary['nutrients']['kcal'], '330' if opts else '630')
                if not opts:
                    self.assertEqual(summary['recordedKcal'], '330')
                if 'recorded_only' in opts:
                    self.assertEqual(summary['metrics']['kcal']['knownSum'], '330')
                    self.assertEqual(sum(Decimal(i['kcal']) for i in summary['contributions']['kcal']), 330)
                if 'trend_details' in opts:
                    self.assertEqual(summary['macroInfo']['fat']['value'], '9')
        self.s.change_dose('undo-oil', dose['id'], dict(expectedRevision=1))
        with self.connection() as db:
            diary = self.nutrition.diary(db, day)
            self.assertEqual(diary['recorded']['nutrients']['kcal'], '300')
            self.assertNotIn('supplementMeals', diary)


    def test_one_off_edit_undo_add_and_independent_meals(self):
        bottle = self.package('Multi')
        self.slot('breakfast', bottle)
        item = self.one('log', bottle, 2)['dose']
        self.assertEqual(item['ingredients'][0]['amount'], '100')
        self.assertEqual(self.one('log', bottle, 2)['dose']['id'], item['id'])
        self.assertEqual(self.stock(bottle), '58')
        changed = self.s.change_dose('edit', item['id'], dict(quantity=1, expectedRevision=1))
        self.assertEqual(changed['dose']['ingredients'][0]['amount'], '50')
        self.assertEqual(self.stock(bottle), '59')
        for key in ('undo', 'undo', 'undo-again'):
            self.s.change_dose(key, item['id'], dict(expectedRevision=2))
        self.assertEqual(self.stock(bottle), '60')
        self.assertEqual([x['meal'] for x in self.items()], ['breakfast'])
        self.s.stock('receipt', bottle['id'], dict(mode='add', quantity=90))
        self.assertEqual(self.stock(bottle), '150')

    def test_preference_and_actual_deduction(self):
        for food in (False, True):
            for ignore in (False, True):
                with self.connection() as db:
                    profile = self.nutrition.profile(db)
                saved = self.nutrition.save_diary_stock_preference(dict(expectedVersion=profile['version'], ignoreDiaryStockShortages=food))
                self.nutrition._update_profile_settings(saved['version'], ignoreSupplementStockShortages=ignore)
                bottle = self.package(f'Min {food} {ignore}', stock=0 if food else 1)
                result = self.one(f'log {food} {ignore}', bottle, 2)
                self.assertEqual(result['stockShortage'], not ignore)
                change = self.s.change_dose(f'edit {food} {ignore}', result['dose']['id'], dict(quantity=1, expectedRevision=1))
                self.assertEqual(self.stock(bottle), '0')
                self.s.change_dose(f'undo {food} {ignore}', result['dose']['id'], dict(expectedRevision=change['dose']['revision']))
                self.assertEqual(self.stock(bottle), '0' if food else '1')
                with self.connection() as db:
                    profile = self.nutrition.profile(db)
                self.assertEqual(profile['ignoreDiaryStockShortages'], food)
                self.assertEqual(profile['ignoreSupplementStockShortages'], ignore)

    def test_move_and_switch_bottles_without_rewriting_history(self):
        first = self.package('Stara', stock=5, serving=1)
        slot = self.slot('breakfast', first)
        other_slot = self.slot('dinner', first, 'dinner')
        second = self.package('Nova', serving=1, amount='150', old=first, separate=True)
        self.assertEqual(self.items()[0]['bottle']['id'], first['id'])
        self.s.amend_slot('move', slot, dict(day=self.today, scope='today', bottleId=None, meal='lunch', quantity=None))
        self.s.amend_slot('change', slot, dict(day=self.today, scope='future', bottleId=second['id'], meal=None, quantity=1))
        tomorrow = self.today + timedelta(days=1)
        self.assertEqual(self.items()[0]['meal'], 'lunch')
        self.assertEqual(self.items(tomorrow)[0]['meal'], 'breakfast')
        self.assertEqual(self.items(tomorrow)[0]['bottle']['id'], second['id'])
        old_dose = self.planned('old', other_slot, first)['dose']
        new_dose = self.planned('new', slot, second)['dose']
        self.assertEqual([self.stock(first), self.stock(second)], ['4', '59'])
        self.assertEqual([old_dose['ingredients'][0]['amount'], new_dose['ingredients'][0]['amount']], ['100', '150'])
        self.s.change_dose('undo-old', old_dose['id'], dict(expectedRevision=1))
        self.assertEqual([self.stock(first), self.stock(second)], ['5', '59'])
        self.s.end_slot('end', slot, tomorrow)
        self.assertEqual([item['slotId'] for item in self.items(tomorrow)], [other_slot])
        later = self.package('Nova deklaracija', amount='200', serving=1, old=second)
        self.assertEqual(self.stock(later), '59')
        self.assertEqual(next(i for i in self.items() if i['id'] == new_dose['id'])['ingredients'][0]['amount'], '150')
        with self.assertRaises(DomainError):
            self.one('future', later, day=tomorrow)

    def test_shared_food_and_dose_aliases_with_partial_and_unmatched_forms(self):
        old = [dict(name='Zinc', group='other', unit='g', value='0.002', partial=False),
               dict(name='Cink', group='minerals', unit='mg', value='2', partial=False)]
        dose = dict(status='taken', meal='lunch', id='1', bottle={'declaration': {'name':'Test'}},
                    ingredients=[dict(name='Zinc (as zinc gluconate)', amount='15', unit='mg'),
                                 dict(name='Copper', amount='0', unit='mg'),
                                 dict(name='Biotin', amount='0.04', unit='mg'),
                                 dict(name='Vitamin B2', amount=None, unit='mg'),
                                 dict(name='Zinc gluconate', amount='20', unit='mg')])
        rows = {r['key']: r for r in diary_micros([old], [dose])}
        self.assertEqual(len(rows), 4)
        self.assertEqual(rows['cink:mg']['value'], '17')
        self.assertEqual(rows['cink:mg']['sources']['food'], '2')
        self.assertEqual(rows['bakar:mg']['sources']['supplements'], '0')
        self.assertEqual(rows['vitamin b7 (biotin):ug']['value'], '40')
        self.assertTrue(rows['vitamin b2 (riboflavin):mg']['unknownAmount'])

    def test_unknown_micro_amount_merges_only_equivalent_values(self):
        source = [[dict(name='Magnezij', unit='mg', value='210', group='minerals', partial=False)]]
        unknown = self.package('Nepoznata količina', amount=None)
        known = self.package('Poznata količina')
        self.one('log1', unknown)
        self.one('log2', known)
        row = diary_micros(source, self.items())[0]
        self.assertEqual(row['value'], '260')
        self.assertTrue(row['partial'])
        self.assertTrue(row['sources']['supplementUnknown'])
        self.assertEqual(row['sources']['food'], '210')
        self.assertEqual(row['sources']['supplements'], '50')
        self.assertEqual(self.stock(unknown), '59')
        micros = supplement_micros([
            dict(name='Vitamin B12', amount='0.005', unit='mg'),
            dict(name='Magnezijev citrat', amount='100', unit='mg'),
            dict(name='Vitamin A', amount='500', unit='ug RAE'),
            dict(name='Vitamin A (IU)', amount='200', unit='IU'),
        ])
        self.assertEqual([(x['name'], x['value'], x['unit']) for x in micros],
                         [('Vitamin B12','5','ug'), ('Vitamin A (RAE)','500','ug'), ('Vitamin A (IU)','200','IU')])

    def test_label_names_reach_diary_after_scaling(self):
        ingredients = [
            ('Zinc (as zinc gluconate)', '30', 'mg'),
            ('Copper (as copper bisglycinate)', '0.004', 'g'),
            ('Vitamin D3 (as Cholecalciferol)', '250', 'ug'),
            ('Vitamin K2 (as Menaquinone-7) (MK-7)', '200', 'ug'),
            ('Zinc gluconate', '80', 'mg'),
        ]
        decl = Declaration(name='QA', unit='capsule', servingSize=2, ingredients=[
            dict(name=n, amount=v, unit=u) for n, v, u in ingredients])
        bottle = self.s.save_package('mix', dict(declaration=decl.model_dump(),
                                     tracking=False, quantity=0), {})['bottle']
        self.one('taken', bottle)
        with self.connection() as db:
            rows = self.nutrition.diary(db, self.today)['micronutrients']
        self.assertEqual({r['name']: r['sources']['supplements'] for r in rows}, {
            'Cink': '15', 'Bakar': '2', 'Vitamin D (D2 + D3)': '125', 'Vitamin K2 (MK-7)': '100'})
        self.assertIn('microNote', self.items()[0]['ingredients'][-1])
        for unit in ('mcg', 'µg', 'μg'):
            zero, = supplement_micros([dict(name='Vitamin D3', amount='0', unit=unit)])
            self.assertEqual((zero['unit'], zero['value']), ('ug', '0'))

    def test_transparent_package_and_legacy_display_only(self):
        from base64 import b64encode
        from io import BytesIO
        from PIL import Image
        from types import SimpleNamespace
        from nutrition.supplement_routes import package_images, display_photo
        from nutrition.supplement_ai import model_photo

        def encode(image, fmt):
            output = BytesIO()
            image.save(output, fmt)
            return output.getvalue()

        for background, fmt in [('transparent', 'PNG'), ('white', 'JPEG')]:
            image = Image.new('RGBA' if fmt == 'PNG' else 'RGB', (160, 320),
                              (0, 0, 0, 0) if fmt == 'PNG' else background)
            image.paste('red', (60, 60, 100, 100))
            image.paste('blue', (40, 100, 120, 260))
            image.paste('white', (50, 130, 110, 190))
            raw = encode(image, fmt)
            data = b64encode(raw).decode()
            result = package_images(SimpleNamespace(front=data, label=data))
            self.assertEqual(result['front'], raw)
            self.assertEqual(result['label'], raw)
            for preview in [result['thumbnail'], display_photo(raw)]:
                with Image.open(BytesIO(preview)) as render:
                    self.assertLess(render.width, 160)
                    self.assertEqual(render.mode, 'RGBA')
                    self.assertEqual(render.getpixel((0, 0))[3], 0)
                    self.assertEqual(render.getpixel((render.width//2, render.height//2))[3], 255)
            with Image.open(BytesIO(model_photo(raw))) as ai:
                self.assertEqual(ai.format, 'JPEG')
                self.assertGreater(min(ai.getpixel((0, 0))), 245)

        camera = encode(Image.new('RGB', (180, 320), 'gray'), 'JPEG')
        self.assertEqual(display_photo(camera), camera)

    def test_exact_package_photos_are_bound_to_declaration_revision(self):
        import base64
        from io import BytesIO
        from PIL import Image
        from nutrition.supplement_models import Package
        from nutrition.supplement_routes import package_images

        def jpeg(color):
            output = BytesIO()
            Image.new('RGB', (120, 80), color).save(output, 'JPEG')
            return output.getvalue()

        front, label = jpeg('green'), jpeg('white')
        data = Package(declaration={'name':'Foto','unit':'capsule','servingSize':2,'ingredients':[
            {'name':'Magnezij','amount':'100','unit':'mg'}]},
            front=base64.b64encode(front).decode(),label=base64.b64encode(label).decode())
        saved = self.s.save_package('photos', data.model_dump(), package_images(data))['bottle']
        self.assertTrue(saved['hasFront'] and saved['hasLabel'])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT front_image,label_image FROM supplement_declarations').fetchone(),
                             (front,label))
        changed = self.package('Foto potvrđeno ručno', amount='150', old=saved)
        self.assertTrue(changed['hasFront'])
        self.assertFalse(changed['hasLabel'])
        with self.connection() as db:
            old_label = db.execute('SELECT label_image FROM supplement_declarations WHERE id=?',(saved['declarationId'],)).fetchone()
        self.assertEqual(old_label[0],label)

    def test_label_second_pass_uses_both_images_and_preserves_partial_draft_on_failure(self):
        from io import BytesIO
        from types import SimpleNamespace
        from unittest.mock import patch

        from PIL import Image
        from nutrition.supplement_ai import Transcription, review_label, explain
        default = dict(name='Foto',brand='QA',unit='capsule',servingSize='2',basis='serving',
                       needsReview=['Cink · količina nečitka'])
        raw = Transcription(**default, ingredients=[dict(name='Vitamin B12',amount='2,5',unit='mg'),
                                                    dict(name='Cink',amount=None,unit='mg')])
        corrected = Transcription(**default, ingredients=[dict(name='Vitamin B12',amount='2.5',unit='ug'),
                                                          dict(name='Cink',amount=None,unit='mg')])
        def jpeg(color):
            output = BytesIO()
            Image.new('RGB', (120, 80),color).save(output, 'JPEG')
            return output.getvalue()

        core=SimpleNamespace(OPENAI_API_KEY='synthetic-key',ENV={})
        front,label=jpeg('green'),jpeg('white')
        with patch('nutrition.supplement_ai.budgeted_analysis', side_effect=lambda *args: args[-1]()):
            with patch('nutrition.supplement_ai.request_image', side_effect=[raw,corrected]) as adapter:
                result=review_label(core,self.nutrition,'two-photo',front,label)
            self.assertEqual(adapter.call_count,2)
            self.assertEqual(len(adapter.call_args.args[2]),2)
            self.assertEqual(result['draft']['basis'],'serving')
            self.assertEqual(result['draft']['servingSize'],'2')
            self.assertEqual(result['draft']['ingredients'][0]['unit'],'ug')
            self.assertEqual(len(result['draft']['ingredients']), 1)
            self.assertIn({'field':'ingredients.0.unit','original':'mg','corrected':'ug'},result['corrections'])
            with patch('nutrition.supplement_ai.request_image',side_effect=[raw,DomainError('synthetic unavailable')]):
                fallback=review_label(core,self.nutrition,'fallback',front,label)
            self.assertFalse(fallback['verified'])
            self.assertEqual(fallback['draft']['ingredients'][0]['amount'],'2.5')
            with patch('nutrition.supplement_ai.request_ai_output') as adapter:
                self.assertEqual(explain(core,self.nutrition,'unknown','QA tvar bez javnog izvora'),
                                 {'explanation':None,'sources':[]})
                adapter.assert_not_called()

    def test_label_serving_normalizes_only_unambiguous_amounts(self):
        from nutrition.supplement_ai import _clean_numbers

        cases = [
            ('2 kapsule', 'capsule', '2', 'capsule'),
            ('2 kapsule', None, '2', 'capsule'),
            ('2 CAPSULES', None, '2', 'capsule'),
            ('2 tablete', 'capsule', None, None),
            ('2 ili 3 kapsule', 'capsule', None, 'capsule'),
            ('2 kapsule (60 u pakiranju)', 'capsule', None, 'capsule'),
            ('2,5 ml', None, '2.5', 'ml'),
            ('0 kapsula', None, None, 'capsule'),
            (None, 'capsule', None, 'capsule'),
            ('? kapsule', None, None, None),
        ]
        for raw, unit, expected_amount, expected_unit in cases:
            with self.subTest(raw=raw, unit=unit):
                draft = _clean_numbers(dict(servingSize=raw, unit=unit, needsReview=[],
                                            ingredients=[dict(name='Cink', amount=None)]))
                self.assertEqual(draft['servingSize'], expected_amount)
                self.assertEqual(draft['unit'], expected_unit)
                self.assertIsNone(draft['ingredients'][0]['amount'])
                if raw is not None and expected_amount is None:
                    self.assertTrue(draft['needsReview'])

    def test_label_draft_keeps_only_quantified_rows_and_normalizes_micrograms(self):
        from nutrition.supplement_ai import Transcription, _label_draft
        draft = _label_draft(Transcription(
            name='D3 + K2', brand='QA', unit='capsule', servingSize='1', basis='serving', needsReview=[],
            ingredients=[
                {'name':'D3', 'amount':'125', 'unit':'mcg'},
                {'name':'Celuloza', 'amount':None, 'unit':None},
                {'name':'K2', 'amount':'100', 'unit':'µg'},
                {'name':'Ovojnica', 'amount':'nečitko', 'unit':'mg'},
                {'name':'Nepoznata jedinica', 'amount':'10', 'unit':None},
            ],
        ))
        self.assertEqual(draft['ingredients'], [
            {'name':'D3', 'amount':'125', 'unit':'ug'},
            {'name':'K2', 'amount':'100', 'unit':'ug'},
        ])

    def test_supplement_purpose_uses_cited_forms_and_reuses_saved_summary(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        from nutrition.supplement_ai import PurposeSummary, cached_purpose, ingredient_info, prepare_purpose

        ingredients = [{'name':'Zinc (as zinc gluconate)'}, {'name':'Copper (as copper bisglycinate)'}]
        self.assertIn('Copper-Consumer', ingredient_info(ingredients[1]['name'])['source'])
        self.assertIsNotNone(ingredient_info('Vitamin K2 (as Menaquinone-7) (MK-7)'))
        self.assertIsNone(ingredient_info('Nepoznati ekstrakt'))
        core = SimpleNamespace(OPENAI_API_KEY='qa', ENV={}, archive_connection=self.connection,
                               iso_today=lambda: self.today)
        output = PurposeSummary(items=[{'ingredient':'bakar','description':'Bakar sudjeluje u stvaranju energije.'},
                                       {'ingredient':'nepoznato','description':'Ovo se zanemaruje.'}])
        with patch('nutrition.photo.check_ai_budget'), patch('nutrition.supplement_ai.request_ai_output', return_value=output) as ai:
            prepare_purpose(core, self.nutrition, ingredients)
            prepare_purpose(core, self.nutrition, list(reversed(ingredients)))
            ai.assert_called_once()
        with self.connection() as db:
            self.assertEqual(cached_purpose(db, ingredients), {'bakar':'Bakar sudjeluje u stvaranju energije.'})

    def test_scoped_replacement_preserves_quantity_and_future_weekdays(self):
        old = self.package('Prva marka', stock=10, serving=1)
        new = self.package('Druga marka', stock=7, serving=2, amount='150')
        powder = self.package('Prah', stock=20, serving=5, unit='g')
        slot = self.slot('morning', old)
        tomorrow = self.today + timedelta(days=1)
        self.s.amend_slot('only', slot, dict(day=self.today, scope='today',
                         bottleId=new['id'], meal=None, quantity=1))
        self.assertEqual(self.items()[0]['ingredients'][0]['amount'], '75')
        self.assertEqual(self.items(tomorrow)[0]['bottle']['id'], old['id'])
        self.assertEqual([self.stock(old),self.stock(new)], ['10','7'])
        self.s.amend_slot('future-powder', slot, dict(day=self.today, scope='future',
                         bottleId=powder['id'], meal=None, quantity=4))
        self.s.amend_slot('future-meal', slot, dict(day=self.today, scope='future',
                         bottleId=None, meal='lunch', quantity=None))
        self.assertEqual(self.items(tomorrow)[0]['meal'], 'lunch')
        self.assertEqual(self.items(tomorrow)[0]['quantity'], '4')
        self.assertEqual(self.items(tomorrow)[0]['bottle']['id'], powder['id'])
        dose=self.planned('powder-dose',slot,powder)['dose']
        self.assertEqual(dose['ingredients'][0]['amount'],'80')
        self.assertEqual(self.stock(powder),'16')
        self.s.change_dose('undo-powder',dose['id'],dict(expectedRevision=dose['revision']))
        self.assertEqual(self.items()[0]['status'],'planned')
        self.assertEqual(self.stock(powder),'20')

    def test_recount_conflict_and_undo_before_and_after_count(self):
        bottle = self.package('Absolute count', stock=10)
        before = self.one('before', bottle, 2)['dose']
        expected = dict(mode='set', expectedDeclarationId=bottle['declarationId'], quantity=0)
        with self.assertRaises(DomainError):
            self.s.stock('stale-count', bottle['id'], dict(expected, expectedStock=10))
        self.assertEqual(self.stock(bottle), '8')
        self.s.stock('count', bottle['id'], dict(expected, expectedStock=8))
        self.s.change_dose('undo-before', before['id'], dict(expectedRevision=1))
        self.assertEqual(self.stock(bottle), '0')
        self.s.stock('add', bottle['id'], dict(mode='add', quantity=5))
        after = self.one('after', bottle, 2)['dose']
        self.s.stock('more', bottle['id'], dict(mode='add', quantity=1))
        self.s.change_dose('undo-after', after['id'], dict(expectedRevision=1))
        self.assertEqual(self.stock(bottle), '6')

    def test_roundtrip_dose_edit_after_physical_count(self):
        bottle = self.package('Roundtrip count', stock=10)
        dose = self.one('before-count', bottle, 2)['dose']
        self.s.stock('physical-seven', bottle['id'], dict(mode='set', expectedStock=8, quantity=7))
        def edit(key, amount, version):
            return self.s.change_dose(key, dose['id'], dict(quantity=amount, expectedRevision=version))
        self.assertEqual(edit('increase', 3, 1)['dose']['revision'], 2)
        self.assertEqual(self.stock(bottle), '6')
        self.assertEqual(edit('restore', 2, 2)['dose']['revision'], 3)
        self.assertEqual(self.stock(bottle), '7')
        self.assertEqual(edit('restore', 2, 2)['dose']['revision'], 3)
        self.s.change_dose('undo-old', dose['id'], dict(expectedRevision=3))
        self.assertEqual(self.stock(bottle), '7')

    def test_partial_dose_debit_ranges_survive_restock_and_second_count(self):
        bottle = self.package('Sparse corrections', stock=1)
        dose = self.one('initial-shortage', bottle, 3)['dose']
        def edit(key, amount, version, remaining):
            self.s.change_dose(key, dose['id'], dict(quantity=amount, expectedRevision=version))
            self.assertEqual(self.stock(bottle), remaining)
        self.s.stock('plus-two', bottle['id'], dict(mode='add', quantity=2))
        edit('four', 4, 1, '1')
        edit('three', 3, 2, '2')
        edit('two', 2, 3, '2')
        edit('four-again', 4, 4, '0')
        self.s.stock('recount', bottle['id'], dict(mode='set', quantity=4))
        edit('five', 5, 5, '3')
        edit('back-to-one', 1, 6, '4')
        self.s.change_dose('remove-counted', dose['id'], dict(expectedRevision=7))
        self.assertEqual(self.stock(bottle), '4')

    def test_taken_slot_replay_must_match_the_actual_dose(self):
        bottle = self.package('One', stock=3)
        slot = self.slot('morning', bottle)
        first = self.planned('initial', slot, bottle)['dose']
        self.assertEqual(self.planned('same', slot, bottle)['dose']['id'], first['id'])
        expected = dict(day=self.today, status='taken', expectedMeal='breakfast', expectedQuantity=1,
                        expectedBottleId=bottle['id'], expectedDeclarationId=bottle['declarationId'])
        for key, wrong in [('expectedQuantity', 2), ('expectedMeal', 'dinner'),
                           ('expectedBottleId', 'other'), ('expectedDeclarationId', 'updated')]:
            with self.assertRaises(DomainError):
                self.s.log('stale-' + key, {**expected, key: wrong}, slot)
        self.assertEqual(self.stock(bottle), '2')

    def test_correct_stock_after_confirming_when_bottle_is_empty(self):
        bottle=self.package('Correct-stock', stock=7, serving=1)
        first=self.one('first-stock',bottle)['dose']
        self.assertEqual(self.stock(bottle),'6')
        self.s.stock('set-five',bottle['id'],dict(mode='set',quantity=5))
        second=self.one('second-stock',bottle)['dose']
        self.assertEqual(self.stock(bottle),'4')
        self.assertEqual(first['ingredients'],second['ingredients'])
        self.s.stock('set-zero',bottle['id'],dict(mode='set',quantity=0))
        result=self.one('zero-stock',bottle)
        self.assertTrue(result['stockShortage'])
        self.assertEqual(self.stock(bottle),'0')
        self.s.stock('known-four-after-dose',bottle['id'],dict(mode='set',quantity=4))
        zero_dose=result['dose']
        self.s.change_dose('undo-zero-stock',zero_dose['id'],dict(expectedRevision=1))
        self.assertEqual(self.stock(bottle),'4')
        self.assertEqual(len(self.items()),2)


    def test_confirm_rejects_outdated_meal_before_changing_stock(self):
        bottle = self.package('Promijenjeni plan', stock=2)
        slot = self.slot('move', bottle)
        self.s.amend_slot('move-lunch',slot,dict(day=self.today,scope='today',bottleId=None,meal='lunch',quantity=None))
        with self.assertRaises(DomainError):
            self.s.log('stale-breakfast',dict(day=self.today,status='taken',expectedMeal='breakfast',
                expectedQuantity='1',expectedBottleId=bottle['id'],expectedDeclarationId=bottle['declarationId']),slot)
        self.assertEqual(self.stock(bottle),'2')
        self.assertEqual(self.items()[0]['status'],'planned')

    def test_application_rollback_and_reupgrade_keep_records_entered_on_v19(self):
        from scripts.rollback_supplements import downgrade
        bottle = self.package('Bočica tijekom v19', stock=8)
        self.one('before-rollback', bottle, quantity=2)
        with self.connection() as db:
            db.execute('PRAGMA user_version=19')
        with self.connection() as db:
            downgrade(db)
        with self.connection() as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone(), (18,))
            db.execute("INSERT INTO nutrition_diary_days VALUES ('2026-10-25',1)")
            migration_19(db)
            db.execute('PRAGMA user_version=19')
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchall(), [('ok',)])
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
            self.assertEqual(db.execute("SELECT complete FROM nutrition_diary_days WHERE entry_date='2026-10-25'").fetchone(), (1,))
        self.assertEqual(self.stock(bottle), '6')
        self.assertEqual(self.items()[0]['ingredients'][0]['amount'], '100')
