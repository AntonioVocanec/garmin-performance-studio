import json
import sqlite3
import tempfile
import unittest
from unittest.mock import MagicMock, patch
from types import SimpleNamespace
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, timedelta, timezone
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from nutrition.migrations import MIGRATIONS
from fastapi import HTTPException
from nutrition.models import Food, Recipe, Cook, Log, Profile, AIGenerate
from nutrition.repository import DomainError
from nutrition.service import NutritionService
from nutrition.garmin_adapter import energy_context


def local_summary_evidence(result):
    fields={'burnedActive':'activeCalories','burnedResting':'restingCalories','burnedTotal':'totalCalories'}
    evidence={}
    for row in result.get('data',[]):
        day=row.get('calendarDate')
        checked=(date.fromisoformat(day)+timedelta(days=1)).isoformat()+'T01:00:00+00:00'
        evidence[day]={fields[k]:checked for k in row.get('calories',{}) if k in fields}
    return {**result,'_dailyEvidence':evidence}


class NutritionTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.path=Path(self.temp.name)/'test.sqlite3'
        with self.connection() as db:
            for migration in MIGRATIONS.values():migration(db)
        self.service=NutritionService(self.connection,lambda:date(2026,11,14))
        self.food=self.service.save_food(Food(name='Test oats',source='Synthetic label',sourceId='label-A',nutrients={'kcal':'400','protein':'10','carbs':'60','fat':'8','fiber':'5'}).model_dump())
        self.recipe=self.service.save_recipe(Recipe(name='Test meal',portions='2',minutes=10,ingredients=[{'foodId':self.food['id'],'quantity':'100'}],steps=['Cook synthetic sample.']).model_dump())

    def tearDown(self):self.temp.cleanup()

    def local_daily(self, callback):
        mocked=patch('nutrition.local_garmin.daily_summaries',side_effect=lambda core,lo,hi:local_summary_evidence(callback(core,lo,hi)))
        value=mocked.start();self.addCleanup(mocked.stop)
        return value

    def local_weights(self, callback, latest=None):
        mocked=patch('nutrition.local_garmin.weight_history',side_effect=callback)
        value=mocked.start();self.addCleanup(mocked.stop)
        if latest is not None:
            fallback=patch('nutrition.local_garmin.latest_weight',side_effect=latest)
            fallback.start();self.addCleanup(fallback.stop)
        return value

    def test_meal_photo_retries_concurrent_capacity_and_group_reversal(self):
        from PIL import Image
        from nutrition.meal_photos import change
        day=date(2026,11,14)
        buf=BytesIO()
        Image.new('RGB',(140,200)).save(buf,'JPEG')
        jpeg=buf.getvalue()
        def add(key):
            try:return change(self.service, day, 'lunch', key, jpeg=jpeg)['photoId']
            except DomainError:return None
        first=add('first')
        self.assertEqual(add('first'),first)
        with ThreadPoolExecutor(5) as pool:
            result=list(pool.map(add,map(str,range(5))))
        self.assertEqual(sum(bool(x) for x in result),2)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_meal_photos').fetchone()[0],3)
        self.receipt('gallery-oats',100)
        self.service.log('test-entry',Log(date=day,meal='lunch',kind='food',sourceId=self.food['id'],quantity=10).model_dump())
        with self.connection() as db:
            diary=self.service.diary(db,day)
        expected={e['id']:0 for e in diary['entries']}
        with self.assertRaises(DomainError):self.service.clear_meal('stale',day,'lunch',{})
        self.service.clear_meal('clear',day,'lunch',expected)
        with self.connection() as db:
            cleared=self.service.diary(db,day)
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '100')
            self.assertEqual(cleared['entries'],[])
            self.assertEqual(cleared['mealPhotoGallery'],diary['mealPhotoGallery'])


    def test_recipe_details_use_frozen_nutrient_readings_and_preserve_missing_values(self):
        fat_food = self.service.save_food(Food(name='Synthetic oil', source='Synthetic declaration',
            nutritionData={'originalValues':[
                {'nutrientId':'1292','unit':'g','value':'20'},
                {'nutrientId':'1293','unit':'mg','value':'4000'},
                {'nutrientId':'1257','unit':'g','value':'0'},
                {'nutrientId':'1093','unit':'mg','value':'12'},
            ]}).model_dump())
        recipe = self.service.save_recipe(Recipe(name='Test fats', portions=2, ingredients=[
            {'foodId':fat_food['id'],'quantity':50}, {'foodId':self.food['id'],'quantity':50},
        ]).model_dump())
        with self.connection() as db:
            data = self.service.recipe(db, recipe['id'])['nutritionPerPortion']['additional']
        self.assertEqual(data, {
            'monounsaturatedFat':{'value':'5','partial':True},
            'polyunsaturatedFat':{'value':'1','partial':True},
            'transFat':{'value':'0','partial':True},
            'sodium':{'value':'3','partial':True},
        })
        updated=Food(name='Synthetic oil edited', source='Synthetic declaration', expectedVersion=fat_food['version'])
        self.service.save_food(updated.model_dump(), fat_food['id'])
        with self.connection() as db:
            self.assertEqual(self.service.recipe(db, version_id=recipe['versionId'])['nutritionPerPortion']['additional'], data)

    def fiber_recipe(self, values, portions=1):
        ingredients = []
        for i, value in enumerate(values):
            food = self.service.save_food(Food(name=f'Synthetic ingredient {i}', source='Label',
                nutrients={'kcal':100, 'carbs':20, 'fiber':value}).model_dump())
            ingredients.append(dict(foodId=food['id'], quantity=100))
            data = dict(foodId=food['id'], quantity=500, location='pantry', cost=None,
                        receivedOn=str(self.service.today()-timedelta(days=2)))
            self.service.repo.operation('receipt', f'fiber-stock-{i}', data,
                lambda db,op:self.service.receive(db,op,data))
        return self.service.save_recipe(Recipe(name='Fiber example', portions=portions,
                                               ingredients=ingredients).model_dump())

    def test_macro_display_stays_additive_for_mixed_definitions_and_plans(self):
        day = self.service.today()
        def ingredient(name, definition, carbs, fiber, protein, fat):
            return self.service.save_food(Food(name=name, source='Test',
                nutrients={'carbs': carbs,'fiber':fiber,'protein':protein,'fat':fat,'kcal':300},
                nutritionData={'basis':'100g','carbDefinition':definition}).model_dump())['id']
        a = ingredient('Total', 'total_including_fiber', 70, 10, 4, 0)
        b = ingredient('EU', 'eu_available', 15, 5, 0, 3)
        c = ingredient('Unknown', 'unknown', 5, 2, None, 2)
        recipe = self.service.save_recipe(Recipe(name='Mixed', portions=2, ingredients=[
            dict(foodId=i,quantity=100) for i in [a,b,c]]).model_dump())
        self.service.save_plan(dict(date=day,meal='dinner',recipeVersionId=recipe['versionId'],
                                    portions='1',status='planned'))
        with self.connection() as db:
            planned = self.service.diary(db,day)
            displayed = {**planned, **planned['recorded']}
            self.assertEqual(planned['macroInfo']['carbs']['value'],'40')
            self.assertEqual(displayed['macroInfo'],{})
            self.assertEqual(displayed['mealMacros'],{})
            self.assertIsNone(displayed['nutrients']['carbs'])
        for food, meal in [(a,'lunch'),(b,'lunch'),(c,'dinner')]:
            self.service.log('mixed-'+food,Log(date=day,meal=meal,kind='food',sourceId=food,
                quantity=100,consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute('PRAGMA query_only=ON')
            diary = self.service.diary(db,day)
            logged = diary['recorded']
            trend = self.service.trend_days(db,day,day,recorded_only=True,trend_details=True)[0]
            self.assertEqual(logged['macroInfo'],trend['macroInfo'])
            self.assertEqual(logged['macroInfo']['carbs']['value'],'80')
            self.assertTrue(logged['macroInfo']['carbs']['reported'])
            self.assertEqual(logged['mealMacros']['lunch']['carbs']['value'],'75')
            self.assertEqual(logged['mealMacros']['dinner']['carbs']['value'],'5')
            self.assertEqual(logged['macroInfo']['protein']['value'],'4')
            self.assertTrue(logged['macroInfo']['protein']['partial'])
            self.assertEqual(logged['macroInfo']['fat']['value'],'5')
            self.assertFalse(logged['macroInfo']['fat'].get('partial'))
            self.assertEqual(logged['nutrients']['carbs'],'90')
            self.assertIsNone(logged['comparableNutrients']['carbs'])
            self.assertIsNone(trend['metrics']['carbs']['value'])
            self.assertEqual(trend['metrics']['carbs']['recorded']['value'],'90')
            self.assertEqual(diary['macroInfo']['carbs']['value'],'120')
            self.assertEqual(recipe['nutritionPerPortion']['macroInfo']['carbs']['value'],'40')
            self.assertEqual(diary['entries'][-1]['macroInfo'],recipe['nutritionPerPortion']['macroInfo'])
            body = self.cooking_body(recipe)
            self.assertEqual(Decimal(self.service.preview_cook(db,body)['macroInfo']['carbs']['value']),
                             40 * Decimal(str(body['portions'])))

    def test_fiber_zero_and_same_usda_source(self):
        from decimal import Decimal
        from nutrition.fiber import declared, recipe_references
        from nutrition.providers.usda import food_from_usda
        base = dict(description='Food', fdcId=123, dataType='Branded', servingSize=20, servingSizeUnit='g')
        label = dict(labelNutrients={'fiber': {'value': 0}})
        def read(rows, **extra):
            return food_from_usda(dict(base, foodNutrients=rows, **extra), 123, 'label').nutrients.fiber
        zero = dict(nutrient=dict(id=1079, name='Fiber', unitName='g'), amount=0)
        self.assertEqual(read([zero]), 0)
        self.assertEqual(read([], **label), 0)
        self.assertIsNone(read([]))
        self.assertIsNone(read([zero, dict(zero, amount=3)], **label))
        self.assertEqual(read([dict(zero, amount=3)], **label), 3)
        info = dict(basis='100g', usda={'description':'SALT','dataType':'Branded'},
                    originalValues=[dict(nutrientId='1079', value=0, unit='g')])
        self.assertEqual(declared({}, info), '0')
        food = dict(nutritionData=info, unit='g', name='Test', sourceId='2120877')
        self.assertEqual(recipe_references([food], [Decimal(4)], [{'fiber':None}], 2), {})
        info['originalValues'] = []
        self.assertIsNone(declared({}, info))
        estimate = recipe_references([food], [Decimal(4)], [{'fiber':None}], 2)
        self.assertEqual(estimate['withReferences'], '0')
        self.assertEqual(estimate['references'][0]['fdcId'], 173468)
        self.assertEqual(recipe_references([dict(food, sourceId='111')], [Decimal(4)], [{'fiber':None}], 2), {})
        self.assertEqual(recipe_references([food], [Decimal(4)], [{'fiber':'0'}], 2), {})

    def test_fiber_zero_is_complete_in_meal_and_trends(self):
        day = self.service.today()-timedelta(days=1)
        recipe = self.fiber_recipe([0, 0], portions=2)
        preview = recipe['nutritionPerPortion']
        self.assertFalse(preview['partial']['fiber'])
        self.assertEqual(preview['fiberInfo']['covered'], 2)
        self.assertEqual(preview['nutrients']['fiber'], '0')
        self.service.log('fiber-zero', Log(date=day,meal='lunch',kind='recipe',
            quantity=1,sourceId=recipe['versionId'],consumeInventory=False).model_dump())
        with self.connection() as db:
            meal = self.service.diary(db,day)['mealFiber']['lunch']
            point = self.service.trend_days(db,day,day,trend_details=True)[0]
            self.assertEqual(meal['knownSum'], '0')
            self.assertFalse(meal['partial'])
            self.assertEqual(point['nutrients']['fiber'], '0')
            self.assertEqual(point['items'][0]['missingFiber'], [])

    def test_fiber_frozen_recipe_edit_repeat_and_reversal(self):
        day = self.service.today()-timedelta(days=1)
        recipe = self.fiber_recipe([8,3,2,None])
        self.assertEqual(recipe['nutritionPerPortion']['fiberInfo']['knownSum'], '13')
        entry = self.service.log('fiber', Log(date=day,meal='lunch',kind='recipe',
            quantity=1,sourceId=recipe['versionId'],consumeInventory=False).model_dump())
        self.service.save_recipe(Recipe(name='Different',portions=2,expectedVersion=1,
            ingredients=[dict(foodId=self.food['id'],quantity=100)]).model_dump(),recipe['id'])
        with self.connection() as db:
            before = db.total_changes
            diary = self.service.diary(db,day)
            self.assertEqual(db.total_changes,before)
            self.assertIsNone(diary['nutrients']['fiber'])
            self.assertIsNone(diary['comparableNutrients']['carbs'])
            self.assertEqual(diary['mealFiber']['lunch']['knownSum'],'13')
            self.assertEqual(diary['entries'][0]['fiberInfo']['covered'],3)
            self.assertEqual(diary['fiberInfo']['incomplete'],1)
            self.assertTrue(diary['fiberInfo']['partial'])
        updated = self.service.edit_log_quantity('half',entry['entryId'],dict(quantity=Decimal('0.5')))
        self.service.repeat_meal('copy',dict(date=self.service.today(),meal='lunch',sourceDate=day,
            entries=[dict(entryId=updated['entryId'],quantity=2)],allowShortage=True))
        with self.connection() as db:
            a,b = self.service.trend_days(db,day,self.service.today(),recorded_only=True)
            self.assertEqual(a['metrics']['fiber']['knownSum'],'6.5')
            self.assertEqual(b['partialNutrients']['fiber'],'26')
            self.assertIsNone(b['metrics']['fiber']['value'])
            self.assertEqual(b['nutrients']['kcal'],'800')
        self.service.reverse('remove-half',updated['operationId'])
        with self.connection() as db:
            self.assertIsNone(self.service.diary(db,day)['fiberInfo']['knownSum'])

    def test_trend_fiber_references_are_separate_and_use_frozen_servings(self):
        from nutrition.providers.usda import food_from_usda

        def reference(fdc, name, fiber=None):
            nutrients = [{'nutrient': {'id': 1005, 'unitName': 'g'}, 'amount': 40}]
            if fiber is not None:
                nutrients.append({'nutrient': {'id': 1079, 'unitName': 'g'}, 'amount': fiber})
            item = food_from_usda(dict(fdcId=fdc, description=name, dataType='Foundation',
                                      foodNutrients=nutrients), fdc, 'label')
            return self.service.save_food(item.model_dump())

        lentils = reference(2644283, 'Lentils, dry')
        lettuce = reference(2346388, 'Lettuce, iceberg, raw')
        zero = reference(2346388, 'Lettuce, iceberg, raw', 0)
        other = reference(9999, 'Lentils, dry')
        day = self.service.today()
        recipe = self.service.save_recipe(Recipe(name='Test servings', portions=2, ingredients=[
            dict(foodId=lentils['id'], quantity=120), dict(foodId=self.food['id'], quantity=40)
        ]).model_dump())
        self.service.save_plan(dict(date=day, meal='dinner', recipeVersionId=recipe['versionId'],
                                    portions='1', status='planned'))
        for source, kind, amount in [(recipe['versionId'],'recipe',1.5), (lettuce['id'],'food',250),
                                     (zero['id'],'food',50), (other['id'],'food',100)]:
            self.service.log('test-'+source, Log(date=day, meal='lunch', kind=kind, sourceId=source,
                             quantity=amount, consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute('PRAGMA query_only=ON')
            normal = self.service.trend_days(db,day,day)[0]
            self.assertNotIn('items',normal)
            report = self.service.trend_days(db,day,day,trend_details=True)[0]
            self.assertEqual(len(report['items']),4)
            self.assertEqual(report['fiberInfo']['knownSum'],'1.5')
            self.assertIsNone(report['nutrients']['fiber'])
            self.assertIsNone(report['comparableNutrients']['carbs'])
            self.assertEqual(normal['fiberInfo']['knownSum'],'2.5')
            self.assertEqual([it['nutrients']['fiber'] for it in report['items']].count('0'),1)
            gaps = [p for it in report['items'] for p in it['missingFiber']]
            self.assertEqual(len(gaps),3)
            self.assertEqual({p['reference']['fdcId']: p['reference']['fiber'] for p in gaps if 'reference' in p},
                             {172420:'9.63',169248:'3'})
            self.assertEqual(normal,self.service.trend_days(db,day,day)[0])
            mixed = self.service.diary(db,day,include_plans=False)['fiberInfo']
            self.assertEqual(mixed['withReferences'],'14.13')
            self.assertTrue(mixed['referencesPartial'])

    def test_diary_fiber_uses_same_frozen_references_as_trend_details(self):
        from nutrition.providers.usda import food_from_usda

        def food(fdc, name, fiber=None):
            nutrients = [{'nutrient': {'id': 1005, 'unitName': 'g'}, 'amount': 40}]
            if fiber is not None:
                nutrients.append({'nutrient': {'id': 1079, 'unitName': 'g'}, 'amount': fiber})
            item = food_from_usda(dict(fdcId=fdc, description=name, dataType='Foundation',
                                      foodNutrients=nutrients), fdc, 'label')
            return self.service.save_food(item.model_dump())['id']

        day = self.service.today()
        lentils = food(2644283, 'Lentils, dry')
        sugar = food(746784, 'Sugars, granulated')
        zero = food(2346388, 'Lettuce, iceberg, raw', 0)
        recipe = self.service.save_recipe(Recipe(name='Reference portions', portions=2, ingredients=[
            dict(foodId=lentils, quantity=120), dict(foodId=self.food['id'], quantity=40)
        ]).model_dump())
        self.service.save_plan(dict(date=day, meal='lunch', recipeVersionId=recipe['versionId'],
                                    portions='1', status='planned'))
        for meal, source, kind, amount in [('lunch',recipe['versionId'],'recipe',1.5),
                                           ('dinner',lentils,'food',50),
                                           ('breakfast',sugar,'food',10), ('snack',zero,'food',80)]:
            self.service.log('test-'+source, Log(date=day, meal=meal, kind=kind, sourceId=source,
                             quantity=amount, consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute('PRAGMA query_only=ON')
            diary = self.service.diary(db,day)
            logged = self.service.diary(db,day,include_plans=False)
            trend = self.service.trend_days(db,day,day,recorded_only=True,trend_details=True)[0]
            self.assertEqual(logged['fiberInfo'], trend['fiberInfo'])
            self.assertEqual(diary['recorded']['fiberInfo'], logged['fiberInfo'])
            self.assertEqual(diary['recorded']['mealFiber'], logged['mealFiber'])
            self.assertEqual(logged['fiberInfo']['knownSum'], '1.5')
            self.assertEqual(logged['fiberInfo']['withReferences'], '16.48')
            # Only the lentil carbohydrate totals include the missing fiber (10.7 g/100 g).
            self.assertEqual(logged['mealMacros']['dinner']['carbs']['value'],'14.65')
            self.assertTrue(logged['mealMacros']['dinner']['carbs']['estimated'])
            self.assertIsNone(logged['mealMacros']['breakfast']['protein']['value'])
            self.assertEqual(logged['mealMacros']['snack']['carbs']['value'],'32')
            self.assertEqual(logged['macroInfo'],trend['macroInfo'])
            self.assertIsNone(logged['nutrients']['fiber'])
            self.assertIsNone(logged['comparableNutrients']['carbs'])
            self.assertEqual(diary['fiberInfo']['withReferences'], '23.9')
            self.assertEqual(diary['mealFiber']['lunch']['withReferences'], '18.55')
            meals = logged['mealFiber']
            self.assertEqual(meals['lunch']['withReferences'], '11.13')
            self.assertEqual(meals['dinner']['withReferences'], '5.35')
            self.assertEqual(meals['breakfast']['withReferences'], '0')
            self.assertIsNone(meals['breakfast']['knownSum'])
            self.assertEqual(meals['snack']['knownSum'], '0')
            self.assertNotIn('withReferences', meals['snack'])
            self.assertFalse(meals['snack']['partial'])
            entry = next(e for e in logged['entries'] if e['meal']=='lunch')
            self.assertEqual(entry['fiberInfo']['withReferences'], '11.13')
            self.assertIsNone(entry['nutrients']['fiber'])

    def test_trend_reference_never_matches_by_name_or_unverified_basis(self):
        from nutrition.fiber import _reference
        meta = dict(basis='100g', usda=dict(description='Lentils, dry',dataType='Foundation'))
        def read(data, unit='g'):
            return _reference(dict(sourceId='2644283',nutritionData=data), Decimal(100), unit)
        self.assertEqual(read(meta)['fiber'],'10.7')
        self.assertIsNone(read(meta,'ml'))
        self.assertIsNone(read(dict(meta,state='cooked')))
        self.assertIsNone(read(dict(meta,basis='100ml')))
        self.assertIsNone(read(dict(meta,usda=dict(meta['usda'],dataType='Branded'))))
        self.assertIsNone(read(dict(meta,usda=dict(meta['usda'],description='Lentils, cooked'))))
        self.assertIsNone(read(dict(meta,originalValues=[dict(nutrientId='1079',value=0)])))

    def test_fiber_batch_consumed_once_and_estimate(self):
        recipe=self.fiber_recipe([8,3,2,None], portions=2)
        day=self.service.today()
        self.service.cook('prepare', Cook(recipeVersionId=recipe['versionId'],portions=4,
            location='fridge',asOf=day).model_dump())
        plan=dict(date=day,meal='dinner',recipeVersionId=recipe['versionId'],portions='2')
        prepared=self.service.save_plan({**plan,'status':'prepared'})['id']
        self.service.save_plan({**plan,'status':'skipped'})
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,day)['fiberInfo']['knownSum'],'13')
            self.assertIsNone(self.service.trend_days(db,day,day,recorded_only=True)[0]['fiberInfo']['knownSum'])
            self.assertEqual(self.service.trend_days(db,day,day,trend_details=True)[0]['items'], [])
        self.service.consume_plan('eat',prepared,dict(expectedVersion=1,allowShortage=False))
        self.service.log('estimated',dict(kind='estimate',date=day,meal='breakfast',quantity=100,sourceId=None,
            estimatedName='Sample',estimatedNutrients={'fiber':'0.02','kcal':'40'}))
        with self.connection() as db:
            diary=self.service.diary(db,day)
            self.assertEqual(diary['mealFiber']['dinner']['knownSum'],'13')
            details = self.service.trend_days(db,day,day,trend_details=True)[0]['items']
            self.assertEqual(len(details),2)
            self.assertEqual([item['nutrients']['fiber'] for item in details if item['meal']=='dinner'],['13'])
            self.assertEqual(diary['fiberInfo']['knownSum'],'13.02')
            self.assertTrue(diary['fiberInfo']['estimated'])
            self.assertEqual(diary['fiberInfo']['total'],2)
            self.assertEqual(self.service.trend_days(db,day,day,recorded_only=True)[0]['fiberInfo'],diary['fiberInfo'])

    def test_completion_and_trends_compare_only_logged_energy_in_each_window(self):
        day = self.service.today()
        self.service.save_profile(Profile(effectiveDate=day-timedelta(days=29), calories=2000).model_dump())
        for offset, kcal in [(0, 2300), (6, 2306), (7, 1000), (27, 0), (28, 9000), (4, 5000)]:
            when = day-timedelta(days=offset)
            self.service.log('kcal-'+str(offset), dict(kind='estimate',date=when,meal='breakfast',quantity=100,
                sourceId=None,estimatedName='Sample',estimatedNutrients={'kcal':str(kcal)}))
        for offset in (0, 1):
            self.service.save_plan(dict(date=day-timedelta(days=offset),meal='dinner',
                recipeVersionId=self.recipe['versionId'],portions='1',status='planned'))
        with self.connection() as db:
            for offset in (0, 1, 2, 6, 7, 27, 28):
                db.execute('INSERT OR REPLACE INTO nutrition_diary_days VALUES (?,1)',(str(day-timedelta(days=offset)),))
            report = self.service.diary_completion_summary(db, day)
            self.assertEqual(report['weeklyCalories'], dict(windowDays=7, days=2, averageDelta='303'))
            self.assertEqual(report['calories'], dict(windowDays=28, days=4, averageDelta='-598.5'))
            trends = self.service.trend_days(db,day-timedelta(days=27),day,trend_details=True)
            for summary in (report['weeklyCalories'],report['calories']):
                totals = [d.get('recordedKcal',d['nutrients']['kcal']) for d in trends[-summary['windowDays']:] if d['complete']]
                values = [Decimal(x)-2000 for x in totals if x is not None]
                self.assertEqual(len(values),summary['days'])
                self.assertEqual(sum(values)/len(values),Decimal(summary['averageDelta']))

    def test_fiber_complete_planned_and_recorded_have_separate_totals(self):
        day = self.service.today()
        recipe = self.fiber_recipe([8,3,2,0], portions=2)
        self.service.save_plan(dict(date=day,meal='dinner',recipeVersionId=recipe['versionId'],
                                    portions='1',status='planned'))
        self.service.log('record', Log(date=day,meal='breakfast',kind='recipe',
            quantity=2,sourceId=recipe['versionId'],consumeInventory=False).model_dump())
        with self.connection() as db:
            diary = self.service.diary(db,day)
            self.assertFalse(diary['fiberInfo']['partial'])
            self.assertEqual(diary['fiberInfo']['knownSum'],'19.5')
            self.assertEqual(diary['nutrients']['fiber'],'19.5')
            recorded = self.service.diary(db,day,include_plans=False)
            self.assertEqual(diary['recorded']['nutrients'], recorded['nutrients'])
            self.assertEqual(diary['recorded']['fiberInfo']['knownSum'], '13')
            self.assertEqual(self.service.trend_days(db,day,day)[0]['recordedKcal'], recorded['nutrients']['kcal'])
            self.assertEqual(self.service.diary(db,day,include_plans=False)['fiberInfo']['knownSum'],'13')
            self.assertEqual(self.service.trend_days(db,day,day,recorded_only=True)[0]['metrics']['fiber']['value'],'13')

    def test_fiber_unknown_recipe_remains_unknown(self):
        recipe=self.fiber_recipe([None,None])
        day=self.service.today()
        self.service.log('unknown',Log(date=day,meal='lunch',kind='recipe',
            quantity=1,sourceId=recipe['versionId']).model_dump())
        with self.connection() as db:
            diary=self.service.diary(db,day)
            self.assertIsNone(diary['fiberInfo']['knownSum'])
            self.assertEqual(len(diary['entries'][0]['fiberInfo']['missing']),2)

    def test_intelligence_reads_frozen_servings_once_without_sync_or_database_writes(self):
        day = date(2026, 11, 12)
        self.service.log('taken', Log(date=day,meal='lunch',kind='recipe',
            sourceId=self.recipe['versionId'],quantity='1.5',consumeInventory=False).model_dump())
        self.service.log('void', Log(date=day,meal='lunch',kind='food',
            sourceId=self.food['id'],quantity='300',consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute("UPDATE nutrition_food_log_entries SET voided=1 WHERE rowid=(SELECT max(rowid) FROM nutrition_food_log_entries)")
            db.execute("UPDATE nutrition_diary_days SET complete=1 WHERE entry_date=?", (str(day),))
        self.service.garmin_goals = MagicMock(side_effect=AssertionError('unexpected fetch'))
        with self.connection() as db:
            db.execute('PRAGMA query_only=ON')
            row, = self.service.intelligence_history(db, day, day)
            self.assertTrue(row['complete'])
            self.assertIsNone(row['training'])
            self.assertEqual(len(row['items']),1)
            self.assertEqual(row['items'][0]['recipeId'], self.recipe['id'])
            self.assertEqual(Decimal(row['macroInfo']['protein']['value']),Decimal('7.5'))
            self.assertEqual(Decimal(row['fiberInfo']['knownSum']),Decimal('3.75'))
            self.assertFalse(db.total_changes)

    def test_intelligence_training_skips_sauna_and_does_not_infer_rest_from_missing_data(self):
        with self.connection() as db:
            db.executescript("""
            CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT, sport TEXT, is_run INTEGER,
              distance_meters REAL,duration_seconds REAL,pace_seconds_per_km REAL,average_heart_rate REAL,training_load REAL,elevation_gain REAL);
            CREATE TABLE analytics_activity_coverage(activity_date TEXT, complete INTEGER);
            CREATE TABLE analytics_activity_snapshots(activity_id TEXT, data_json TEXT, fetched_at TEXT);
            INSERT INTO activities(activity_id,activity_date,name) VALUES ('1','2026-11-10','Run'),('2','2026-11-11','Sauna');
            INSERT INTO analytics_activity_coverage VALUES ('2026-11-11',1),('2026-11-12',0);
            """)
            factory = db.row_factory
            days = self.service.intelligence_history(db,date(2026,11,10),date(2026,11,13))
            self.assertEqual([row['training'] for row in days],[True,False,None,None])
            self.assertIs(factory, db.row_factory)

    def test_trend_days_preserve_missing_zero_and_historical_targets(self):
        first = date(2026, 11, 12)
        second = date(2026, 11, 13)
        self.service.save_profile(Profile(effectiveDate='2026-10-01', calories=2000).model_dump())
        with self.connection() as db:
            version = self.service.profile(db)['version']
        self.service.save_profile(Profile(effectiveDate=second, calories=2300, expectedVersion=version).model_dump())
        with self.connection() as db:
            db.execute("INSERT INTO nutrition_diary_days(entry_date,complete) VALUES (?,1)", (str(second),))
            summary = self.service.trend_days(db, first, second)
            for measured, day in zip(summary, (first, second)):
                diary = self.service.diary(db, day)
                # The schedule token belongs only to the form for an open day.
                self.assertNotIn('supplementCompletion', measured)
                self.assertEqual('supplementCompletion' in diary, not diary['complete'] and day <= self.service.today())
                self.assertEqual(measured, {k: v for k, v in diary.items()
                                            if k not in ('entries', 'micronutrients', 'mealPhotos', 'mealPhotoGallery',
                                                         'mealPhotoLimit', 'supplementCompletion')})
        self.assertIsNone(summary[0]['nutrients']['kcal'])
        self.assertEqual(summary[1]['nutrients']['kcal'], '0')
        self.assertEqual([row['targets']['calories'] for row in summary], ['2000', '2300'])

        from nutrition.routes import create_router
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
                               initialize_archive=lambda: None, ENV={}, OPENAI_LAB_MODEL='test')
        analytics = next(route.endpoint for route in create_router(core).routes if route.name == 'analytics')
        year = analytics(date(2023, 3, 1), date(2024, 2, 29), summary=True)['data']
        self.assertEqual(len(year), 366)
        self.assertEqual((year[0]['date'], year[-1]['date']), ('2023-03-01', '2024-02-29'))
        with self.assertRaises(HTTPException) as error:
            analytics(date(2023, 2, 28), date(2024, 2, 29), summary=True)
        self.assertEqual(error.exception.status_code, 422)

    def test_interactive_diary_releases_slow_garmin_goal_without_inventing_calories(self):
        from threading import Event
        from nutrition.routes import create_router
        day = self.service.today()
        self.service.save_profile(Profile(effectiveDate=day, expectedVersion=0, calorieGoalMode='garmin').model_dump())
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
                               initialize_archive=lambda: None, ENV={}, OPENAI_LAB_MODEL='test')
        release, finished = Event(), Event()
        def slow(*args):
            try:
                release.wait(5)
                return {day: {'targetCalories': 2200}}
            finally:
                finished.set()
        try:
            with patch('nutrition.garmin_adapter.garmin_calorie_goals', side_effect=slow) as fetch:
                diary = next(r.endpoint for r in create_router(core).routes if r.name == 'diary')
                result = diary(day)['data']
                self.assertEqual(result['date'], str(day))
                self.assertIsNone(result['targets']['calories'])
                self.assertFalse(finished.is_set())
                self.assertIsNone(diary(day+timedelta(days=1))['data']['targets']['calories'])
                self.assertEqual(fetch.call_count, 1)
        finally:
            release.set()
            finished.wait(5)

    def test_completion_uses_same_current_goal_as_diary_and_planner(self):
        from nutrition.models import Day
        from nutrition.routes import create_router
        from server import normalize_daily_summary
        day = self.service.today()
        yesterday = str(day - timedelta(days=1))
        self.service.save_profile(Profile(effectiveDate=day-timedelta(days=30), calorieGoalMode='garmin').model_dump())
        self.service.log('sample', dict(kind='estimate',date=day,meal='breakfast',quantity=100,
            sourceId=None,estimatedName='Sample',estimatedNutrients={'kcal':'2150'}))

        def cached_summary(_core,first,last):
            # The selected date's local reading wins over an older longer range.
            active = 350 if str(first) == yesterday else 50
            return {'ok':True, 'data':[
                {'calendarDate':yesterday,'calories':{'burnedResting':2000}},
                {'calendarDate':str(day),'calories':{'burnedActive':active,'burnedResting':600}}]}

        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
            LOCAL_TZ=timezone.utc, normalize_daily_summary=normalize_daily_summary,
            initialize_archive=lambda:None, ENV={}, OPENAI_LAB_MODEL='test')
        self.local_daily(cached_summary)
        routes = {route.name:route.endpoint for route in create_router(core).routes}
        diary = routes['diary'](day, False)['data']
        self.assertEqual(diary['targets']['calories'], '2350')
        completed = routes['complete_day'](day, Day(complete=True))['data']
        self.assertEqual(completed['targets'], diary['targets'])
        for key in ('weeklyCalories', 'calories'):
            self.assertEqual(completed['completionSummary'][key]['averageDelta'], '-200')

    def test_garmin_calorie_goal_uses_previous_day_resting_and_adds_activity_once(self):
        from nutrition.garmin_adapter import garmin_calorie_goal
        from server import normalize_daily_summary
        day=date(2026,11,14)
        records=[
            {'calendarDate':'2026-11-06','calories':{'burnedResting':100}},
            {'calendarDate':'2026-11-10','calories':{'burnedResting':1900}},
            {'calendarDate':'2026-11-11','calories':{'burnedResting':1800}},
            {'calendarDate':'2026-11-13','calories':{'burnedResting':2000}},
            {'calendarDate':'2026-11-14','calories':{'burnedResting':120,'burnedActive':350,'burnedTotal':470}},
        ]
        fetch=SimpleNamespace(response={'ok':True,'data':records,'_fetchedAt':'test'})
        with patch('nutrition.local_garmin.daily_summaries',side_effect=lambda *_:local_summary_evidence(fetch.response)) as safe:
            core=SimpleNamespace(iso_today=lambda:day,LOCAL_TZ=timezone.utc,normalize_daily_summary=normalize_daily_summary)
            computed=garmin_calorie_goal(core,day,force=True)
            safe.assert_called_once_with(core,date(2026,11,13),day)
            self.assertEqual(computed['restingCalories'],2000)
            self.assertEqual(computed['targetCalories'],2350)
            self.assertEqual(computed['daysUsed'],1)
            trend=energy_context({'date':str(day),'normalized':{'dailySummary':normalize_daily_summary(records,day)}},day)
            self.assertEqual(computed['targetCalories'],trend['localEstimate'])
            self.assertTrue(computed['provisional'])
            records[-1]['calories']['burnedActive']=0
            self.assertEqual(garmin_calorie_goal(core,day)['targetCalories'],2000)
            del records[-1]['calories']['burnedActive']
            missing=garmin_calorie_goal(core,day)
            self.assertEqual(missing['status'],'missingActivity')
            self.assertIsNone(missing['targetCalories'])
            old=garmin_calorie_goal(core,date(2026,11,13))
            self.assertIsNone(old['restingCalories'])
            self.assertFalse(old['provisional'])
            fetch.response={'ok':True,'data':[]}
            self.assertEqual(garmin_calorie_goal(core,day)['status'],'missingBase')
            fetch.response={'ok':False}
            self.assertEqual(garmin_calorie_goal(core,day)['status'],'unavailable')

    def test_duplicate_expenditure_dates_remain_unavailable(self):
        from nutrition.routes import create_router
        day = date(2026, 11, 14)
        rows = [{'calendarDate':str(day),'calories':{'burnedTotal':t}} for t in (2000,2400,2200)]
        core = SimpleNamespace(archive_connection=self.connection, iso_today=lambda:date(2026,11,15),
                               LOCAL_TZ=timezone.utc,
                               as_number=lambda x:x, records=lambda x:x, initialize_archive=lambda:None,
                               ENV={}, OPENAI_LAB_MODEL='test')
        local_read=self.local_daily(lambda *_:{'ok':True,'data':rows})
        routes = {route.name:route.endpoint for route in create_router(core).routes}
        for components in (False,True):
            history=routes['trend_expenditure'](day,day,sumComponents=components)['data']['history']
            self.assertEqual(len(history),1)
            self.assertTrue(history[0]['stale'])
            self.assertIsNone(history[0]['totalCalories'])

    def test_energy_refresh_propagates_force_and_preserves_frozen_goals(self):
        from nutrition.routes import create_router
        from server import normalize_daily_summary
        day = date(2026, 11, 14)
        rows = [{'calendarDate':'2026-11-13','calories':{'burnedResting':1900}},
                {'calendarDate':str(day),'calories':{'burnedResting':500,'burnedActive':200}}]
        core = SimpleNamespace(archive_connection=self.connection, iso_today=lambda:day, normalize_daily_summary=normalize_daily_summary,
                               LOCAL_TZ=timezone.utc,
                               as_number=lambda x:x, records=lambda x:x, initialize_archive=lambda:None,
                               ENV={}, OPENAI_LAB_MODEL='test')
        local_read=self.local_daily(lambda *_:{'ok':True,'data':rows})
        routes = {route.name:route.endpoint for route in create_router(core).routes}
        self.service.save_profile(Profile(effectiveDate='2026-11-01', calories=2200, calorieGoalMode='garmin',
                                  macroShares={'protein':20,'fat':30,'carbs':50}).model_dump())
        today = routes['diary'](day, True)['data']
        self.assertEqual(local_read.call_args.args,(core,date(2026,11,13),day))
        self.assertEqual(today['targets']['calories'], '2100')
        self.assertEqual(today['targets']['protein'], '105')
        self.assertEqual(today['goalParts'],dict(restingCalories=1900,activeCalories=200,daysUsed=1))
        self.assertTrue(today['calorieGoalProvisional'])
        self.assertIsNone(routes['trend_expenditure'](day,day)['data']['history'][0]['totalCalories'])
        history = routes['trend_expenditure'](day,day,sumComponents=True)['data']['history']
        self.assertEqual(history[0]['totalCalories'],700)
        prior = date(2026, 11, 13)
        with self.connection() as db:
            db.execute('INSERT INTO nutrition_final_garmin_targets VALUES (?,?)', (str(prior),'2222'))
        local_read.reset_mock()
        old = routes['diary'](prior, True)['data']
        self.assertEqual(old['targets']['calories'],'2222')
        self.assertNotIn('goalParts',old)
        self.assertFalse(old['calorieGoalProvisional'])
        local_read.assert_not_called()

    def test_profile_calorie_mode_keeps_manual_goal_and_dated_preferences(self):
        from nutrition.routes import create_router
        core=SimpleNamespace(archive_connection=self.connection,iso_today=self.service.today,
                             initialize_archive=lambda:None,ENV={},OPENAI_LAB_MODEL='test')
        save=next(route.endpoint for route in create_router(core).routes if route.name=='save_profile')
        a=save(Profile(effectiveDate='2026-11-10',calories=2200))['data']
        b=save(Profile(effectiveDate='2026-11-11',expectedVersion=a['version'],
                       calories=2200,calorieGoalMode='garmin'))['data']
        old_client=save(Profile(effectiveDate='2026-11-12',expectedVersion=b['version'],calories=2200))['data']
        self.assertEqual(old_client['calorieGoalMode'],'garmin')
        self.assertEqual(old_client['calories'],'2200')
        c=save(Profile(effectiveDate='2026-11-14',expectedVersion=old_client['version'],
                       calories=2200,calorieGoalMode='manual'))['data']
        self.assertEqual(c['calorieGoalMode'],'manual')
        with self.connection() as db:
            days=self.service.trend_days(db,date(2026,11,10),date(2026,11,14))
            self.assertEqual([item['targets'].get('calorieGoalMode','manual') for item in days],
                             ['manual','garmin','garmin','garmin','manual'])
            self.assertEqual([item['targets']['calories'] for item in days],['2200', None, None, None, '2200'])

    def test_dated_calorie_adjustment_freezes_base_once_and_keeps_real_expenditure(self):
        day = self.service.today()
        prior, later = day-timedelta(days=1), day+timedelta(days=1)
        self.service.save_profile(Profile(effectiveDate=prior, calorieGoalMode='garmin').model_dump())
        self.service.save_profile(Profile(effectiveDate=day, expectedVersion=1, calorieGoalMode='garmin',
            calorieAdjustment=-300, macroShares={'protein':20,'fat':30,'carbs':50}).model_dump())
        self.service.save_profile(Profile(effectiveDate=later, expectedVersion=2, calorieGoalMode='garmin',
            calorieAdjustment=300).model_dump())
        def source():
            return {d: dict(targetCalories=2817, restingCalories=2087, activeCalories=730) for d in (prior,day,later)}
        garmin = source()
        with self.connection() as db:
            days = self.service.trend_days(db, prior, later, garmin=garmin)
            self.assertEqual([x['targets']['calories'] for x in days], ['2817','2517','3117'])
            self.assertEqual(days[1]['targets']['protein'], '125.85')
            self.assertEqual(days[1]['targets']['maintenanceCalories'], '2817')
            self.assertEqual(days[1]['targets']['calorieAdjustment'], '-300')
            self.assertTrue(days[1]['calorieGoalProvisional'])
            self.assertEqual(garmin, source())
        self.service.today = lambda: later + timedelta(days=1)
        with self.connection() as db:
            past = self.service.trend_days(db, prior, later, garmin=garmin)
            self.service.freeze_completed_goal(db, day, past[1]['targets'])
        self.service.finalize_resolved_goals([{**past[2], 'complete': True}])
        with self.connection() as db:
            stored = db.execute('SELECT calories FROM nutrition_final_garmin_targets ORDER BY entry_date').fetchall()
            self.assertEqual([r[0] for r in stored], ['2817','2817'])
            for index in range(2):
                full = self.service.diary(db,day,garmin={})
                self.assertEqual(full['targets']['calories'],'2517')
                self.assertFalse(full['calorieGoalProvisional'])
                self.assertEqual(self.service.diary(db,later,garmin={})['targets']['calories'],'3117')
        with self.assertRaises(DomainError):
            self.service.save_profile(Profile(effectiveDate=prior, expectedVersion=3, calorieGoalMode='garmin',
                calorieAdjustment=-500).model_dump())
        self.service.save_profile(Profile(effectiveDate=day, expectedVersion=3, calorieGoalMode='garmin',
            calorieAdjustment=300, fiber=30).model_dump())
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,day,garmin={})['targets']['calories'],'2517')

    def test_adjustment_profile_compatibility_missing_and_reset(self):
        from nutrition.routes import create_router
        day = self.service.today()
        core = SimpleNamespace(archive_connection=self.connection,iso_today=self.service.today,
            initialize_archive=lambda:None,ENV={},OPENAI_LAB_MODEL='test')
        save = next(route.endpoint for route in create_router(core).routes if route.name=='save_profile')
        for bad in (-1010,1001,15,-2.5,'-300',True,None):
            with self.assertRaises(ValueError):
                Profile(effectiveDate=day, calorieAdjustment=bad)
        automatic = dict(effectiveDate=day, calories=2200, calorieGoalMode='garmin')
        save(Profile(**automatic, calorieAdjustment=-300))
        legacy = save(Profile(effectiveDate=day, calories=2200, expectedVersion=1))['data']
        self.assertEqual(legacy['calorieAdjustment'], -300)
        with self.connection() as db:
            for n in (None, 200, 300):
                data = self.service.diary(db,day,garmin={day:{'targetCalories':n}})
                self.assertIsNone(data['targets']['calories'])
                self.assertEqual(data['targets']['maintenanceCalories'], str(n) if n is not None else None)
        save(Profile(effectiveDate=day, calories=2200, calorieGoalMode='manual', expectedVersion=2))
        with self.connection() as db:
            manual = self.service.diary(db,day,garmin={})['targets']
            self.assertNotIn('calorieAdjustment',manual)
            self.assertEqual(manual['calories'],'2200')
        save(Profile(**automatic, calorieAdjustment=0, expectedVersion=3))
        with self.connection() as db:
            target = self.service.diary(db,day,garmin={day:{'targetCalories':2817}})['targets']
            self.assertEqual(target['calories'],'2817')
            self.assertNotIn('calorieAdjustment',target)
            self.assertEqual(self.service.profile(db)['calorieAdjustment'],0)

    def test_automatic_targets_macros_and_micronutrients_use_the_selected_day(self):
        day = date(2026, 11, 12)
        next_day = day + timedelta(days=1)
        self.service.today = lambda: date(2026, 11, 14)
        self.service.garmin_goals = MagicMock(return_value={
            day: {'targetCalories': 2000}, next_day: {'targetCalories': 2400}
        })
        profile = Profile(effectiveDate=day, calories=2100, calorieGoalMode='garmin',
                          macroShares={'carbs': 55, 'fat': 20, 'protein': 25},
                          micronutrientGoals={'vitamin-c': 95})
        self.service.save_profile(profile.model_dump())
        with self.connection() as db:
            days = self.service.trend_days(db, day, next_day)
            self.service.garmin_goals.assert_called_once_with([day, next_day])
            self.assertEqual(days[0]['targets']['carbs'], '275')
            self.assertEqual(days[0]['targets']['protein'], '125')
            self.assertEqual(days[0]['targets']['fat'], '44.444')
            self.assertEqual(days[1]['targets']['carbs'], '330')
            self.assertEqual(days[1]['micronutrientGoals'], {'vitamin-c': '95'})
            self.service.freeze_completed_goal(db, day, days[0]['targets'])
        self.service.garmin_goals.reset_mock()
        self.service.garmin_goals.return_value = {}
        with self.connection() as db:
            self.assertEqual(self.service.diary(db, day)['targets']['calories'], '2000')
            self.service.garmin_goals.assert_not_called()
            self.assertIsNone(self.service.diary(db, next_day)['targets']['protein'])
        with self.assertRaises(ValueError):
            Profile(effectiveDate=day, macroShares={'carbs': 55, 'fat': 20, 'protein': 20})

    def test_trend_weight_keeps_multiple_measurements_and_deduplicates_samples(self):
        import server
        end = date(2026, 11, 14)
        start = date(2025, 11, 15)
        earlier = {'calendarDate': str(end), 'samplePk': 1, 'timestampGMT': 20, 'weight': 80100}
        later = {'calendarDate': str(end), 'samplePk': 2, 'timestampGMT': 30, 'weight': 79900}
        api = SimpleNamespace(get_weight_snapshot=lambda *_: {'dateWeightList': [
            later, earlier, earlier, {'calendarDate': '2025-11-14', 'weight': 85000},
            {'calendarDate': str(start), 'weight': 0},
            {'calendarDate': str(start), 'weight': 84500},
        ]})
        with patch.object(server, '_get_garmin_connect_client', return_value=api), \
                patch.object(server, 'cached_call', side_effect=lambda _, fetch, __: fetch()):
            result = server.garmin_weight_history(start, end)
        self.assertEqual(result, {'ok': True, 'data': [
            {'date': str(start), 'weightKg': 84.5, 'measuredAtMs': None},
            {'date': str(end), 'weightKg': 80.1, 'measuredAtMs': 20000},
            {'date': str(end), 'weightKg': 79.9, 'measuredAtMs': 30000},
        ]})

    def test_latest_weight_uses_measurement_date_and_rejects_future_values(self):
        import server
        from datetime import datetime, timezone
        from nutrition.routes import create_router

        end = date(2026, 11, 14)
        measured = datetime(2024, 6, 5, 9, tzinfo=timezone.utc)
        reading = {'date':int(measured.timestamp()*1000),'weight':80500}
        api = SimpleNamespace(get_latest_weight=lambda day: reading)
        with patch.object(server,'_get_garmin_connect_client',return_value=api), \
             patch.object(server,'cached_call',side_effect=lambda _,fetch,__ : fetch()):
            expected = {'date':'2024-06-05','measuredAtMs':None,'weightKg':80.5}
            self.assertEqual(server.garmin_latest_weight(end),{'ok':True,'data':expected})
            reading['calendarDate'] = '2026-11-15'
            self.assertEqual(server.garmin_latest_weight(end),{'ok':False})
            reading.pop('calendarDate')
            core = SimpleNamespace(archive_connection=self.connection,iso_today=lambda:end,
                                   ARCHIVE_PATH=self.path,ROOT=self.path.parent,LOCAL_TZ=timezone.utc,
                                   initialize_archive=lambda:None,ENV={},OPENAI_LAB_MODEL='test',
                                   garmin_weight_history=lambda *_:{'ok':True,'data':[]},
                                   garmin_latest_weight=server.garmin_latest_weight)
            self.local_weights(lambda _,lo,hi:core.garmin_weight_history(lo,hi),
                               lambda _,through: {'ok':True,'data':expected})
            trend = next(route.endpoint for route in create_router(core).routes if route.name=='trend_weight')
            response = trend(date(2026,11,8),date(2026,11,15))['data']
            self.assertEqual(response,{'status':'available','history':[],'latest':expected,'historyAvailable':True})
            core.garmin_weight_history=lambda *_:{'ok':False}
            response = trend(date(2026,11,8),end)['data']
            self.assertEqual(response,{'status':'partial','history':[],'latest':expected,'historyAvailable':False})

    def test_shared_profile_summary_reads_existing_automatic_goal_without_writing(self):
        from nutrition.routes import create_router
        from fastapi import Response
        day=date(2026,11,14)
        core=SimpleNamespace(archive_connection=self.connection,iso_today=lambda:day,
            initialize_archive=lambda:None,ENV={},OPENAI_LAB_MODEL='test',ARCHIVE_PATH=self.path,ROOT=self.path.parent,LOCAL_TZ=timezone.utc)
        self.service.save_profile(Profile(effectiveDate='2026-11-01',calories=2200,calorieGoalMode='garmin',
            macroShares={'protein':20,'fat':30,'carbs':50}).model_dump())
        with patch('nutrition.garmin_adapter.garmin_calorie_goals',return_value={day:{'targetCalories':2400,'status':'available','provisional':True}}) as source:
            routes={route.name:route.endpoint for route in create_router(core).routes}
            headers=Response();result=routes['profile_summary'](headers,day)['data']
            self.assertEqual(headers.headers['cache-control'],'private, no-store')
            self.assertEqual(result['targets']['calorieGoalMode'],'garmin');self.assertEqual(float(result['targets']['calories']),2400)
            self.assertEqual(float(result['targets']['protein']),120);self.assertEqual(float(result['targets']['carbs']),300)
            self.assertTrue(result['provisional']);source.assert_called_once()
        with self.connection() as db:
            self.assertEqual(self.service.profile(db)['version'],1)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_final_garmin_targets').fetchone()[0],0)

    def test_run_context_distinguishes_stale_garmin_snapshots(self):
        from nutrition.routes import create_router
        day = date(2026, 11, 14)
        item = {'date': str(day), 'weightKg': 70}
        core = SimpleNamespace(archive_connection=self.connection, iso_today=lambda: day,
                               ARCHIVE_PATH=self.path,ROOT=self.path.parent,LOCAL_TZ=timezone.utc,
                               initialize_archive=lambda: None, ENV={}, OPENAI_LAB_MODEL='test',
                               as_number=lambda x:x, records=lambda x:x,
                               garmin_weight_history=lambda *_: {'ok': True, 'data': [item], 'freshness':'stale'},
                               garmin_latest_weight=lambda *_: {'ok': True, 'data': item, 'partial':True},
                               safe_call=lambda *_: {'ok':True, 'freshness':'stale', 'data':[
                                   {'calendarDate':str(day), 'calories':{'burnedTotal':2100}}]})
        self.local_weights(lambda _,lo,hi:core.garmin_weight_history(lo,hi),lambda _,through:core.garmin_latest_weight(through))
        self.local_daily(lambda *_:core.safe_call())
        routes = {route.name:route.endpoint for route in create_router(core).routes}
        self.assertTrue(routes['trend_weight'](day,day)['data']['stale'])
        core.garmin_weight_history=lambda *_: {'ok':False}
        self.assertTrue(routes['trend_weight'](day,day)['data']['stale'])
        self.assertTrue(routes['trend_expenditure'](day,day)['data']['history'][0]['stale'])

    def test_weight_goals_record_baseline_and_first_eligible_completion_only_once(self):
        from nutrition.models import WeightGoal
        from nutrition.routes import create_router
        from datetime import datetime, timezone
        today = date(2026, 11, 14)
        history = []
        core = SimpleNamespace(archive_connection=self.connection, iso_today=lambda: today,
                               initialize_archive=lambda: None, ENV={}, OPENAI_LAB_MODEL='test',
                               garmin_weight_history=lambda *_: {'ok': True, 'data': history})
        self.local_weights(lambda _,lo,hi:{'ok':True,'data':history,
            'coveredDays':[str(lo+timedelta(days=i)) for i in range((hi-lo).days+1)]})
        endpoints = {route.name:route.endpoint for route in create_router(core).routes}
        start = endpoints['start_weight_goal']
        sync = endpoints['sync_weight_goals']
        with self.assertRaises(HTTPException) as missing:
            start(WeightGoal(targetKg=75))
        self.assertEqual(missing.exception.status_code, 422)
        history.extend([{'date':'2026-11-12','weightKg':74}, {'date':'2026-11-13','weightKg':80}])
        started = datetime(2026, 11, 14, 10, tzinfo=timezone.utc)
        with patch('nutrition.weight_goals.datetime') as clock:
            clock.now.return_value = started
            goal = start(WeightGoal(targetKg=75))['data']
        self.assertEqual((goal['startKg'], goal['startedOn'], goal['startMeasurementOn']), ('80','2026-11-14','2026-11-13'))
        with self.assertRaises(HTTPException) as duplicate:
            start(WeightGoal(targetKg=74))
        self.assertEqual(duplicate.exception.status_code, 409)
        prior_ms = int(started.timestamp()*1000)-1000
        history.append({'date':'2026-11-14','weightKg':74,'measuredAtMs':prior_ms})
        self.assertIsNone(sync()['data'][0]['completedOn'])
        today = date(2026, 11, 16)
        history.extend([{'date':'2026-11-15','weightKg':75}, {'date':'2026-11-16','weightKg':74}])
        completed = sync()['data'][0]
        self.assertEqual((completed['completedOn'], completed['completedKg']), ('2026-11-15','75'))
        self.assertEqual(sync()['data'], [completed])
        next_goal = start(WeightGoal(targetKg=76))['data']
        cancelled = endpoints['cancel_weight_goal'](next_goal['id'])['data']
        self.assertEqual(cancelled['cancelledOn'], '2026-11-16')
        self.assertEqual(len(endpoints['list_weight_goals']()['data']), 2)

    def test_trend_label_nutrients_keep_sugar_types_distinct_through_recipe_and_quantity_edit(self):
        from nutrition.providers.usda import food_from_usda
        from nutrition.providers.open_food_facts import parse_product
        source = {'fdcId': 7, 'description': 'Test label', 'dataType': 'Foundation', 'foodNutrients': [
            {'nutrient': {'id': key, 'unitName': 'g'}, 'amount': amount}
            for key, amount in [(1005, 50), (1079, 8), (2000, 14), (1063, 14), (1235, 0), (1258, 2)]
        ]}
        parsed = food_from_usda(source, 7, 'label')
        self.assertEqual((parsed.nutrients.sugars, parsed.nutrients.addedSugars, parsed.nutrients.saturatedFat), (14, 0, 2))
        product = parse_product({'product': {'code': '3017620422003', 'nutriments': {
            'sugars_100g': 9, 'saturated-fat_100g': 0,
        }}}, '03017620422003')
        self.assertEqual(product['nutrients'], {'sugars':'9', 'saturatedFat':'0'})
        food = self.service.save_food(parsed.model_dump())
        recipe = self.service.save_recipe(Recipe(name='Test label recipe', portions=2,
            ingredients=[{'foodId':food['id'],'quantity':100}]).model_dump())
        day = date(2026, 11, 14)
        entry = self.service.log('label-recipe', Log(date=day, meal='lunch', kind='recipe',
            sourceId=recipe['versionId'], quantity=1, consumeInventory=False).model_dump())
        self.service.edit_log_quantity('label-recipe-edit', entry['entryId'], {'quantity': 2})
        with self.connection() as db:
            nutrients = self.service.trend_days(db, day, day)[0]['nutrients']
            self.assertEqual([nutrients[key] for key in ('sugars','addedSugars','saturatedFat')], ['14','0','2'])
        self.service.log('other-food', Log(date=day,meal='dinner',kind='food',sourceId=self.food['id'],
                                             quantity=10,consumeInventory=False).model_dump())
        with self.connection() as db:
            trend = self.service.trend_days(db, day, day, trend_details=True)[0]
            self.assertEqual(trend['partialNutrients']['addedSugars'],'0')
            self.assertEqual(trend['partialNutrients']['sugars'],'14')
            self.assertEqual(trend['items'][0]['nutrients']['addedSugars'],'0')
        source['foodNutrients'][-3]['amount'] = 1
        self.assertIsNone(food_from_usda(source, 7, 'label').nutrients.sugars)

    @contextmanager
    def connection(self):
        db=sqlite3.connect(self.path);db.execute('PRAGMA foreign_keys=ON')
        try:
            yield db;db.commit()
        except Exception:
            db.rollback();raise
        finally:db.close()

    def receipt(self,key,quantity,received_on=None):
        data={'foodId':self.food['id'],'quantity':quantity,'location':'pantry','cost':None,'receivedOn':received_on}
        return self.service.repo.operation('receipt',key,data,lambda db,op:self.service.receive(db,op,data))

    def test_recipe_list_shares_prices_only_within_one_read(self):
        self.service.save_recipe(Recipe(name='Another meal', portions='1', minutes=10,
            ingredients=[{'foodId':self.food['id'], 'quantity':'25'}], steps=['Mix.']).model_dump())
        with self.connection() as db:
            queries = []
            db.set_trace_callback(queries.append)
            recipes = self.service.active_recipes(db)
            self.assertEqual(len(queries), 3)
            self.assertEqual([r['cost'] for r in recipes], [None, None])
            db.execute("INSERT INTO nutrition_price_history VALUES ('price',?,100000,'g',10000,'EUR','2026-10-10',NULL)", (self.food['id'],))
            queries.clear()
            priced = self.service.active_recipes(db)
            self.assertEqual(len(queries), 3)
            self.assertTrue(db.in_transaction)
            self.assertEqual([r['cost'] for r in priced], ['0.25','1'])

    def test_bulk_recipe_details_match_current_versions_with_frozen_variant_parent(self):
        for i in range(8):
            food = self.service.save_food(Food(name=f'Sample {i}',source='Synthetic label',
                                               nutrients={'kcal':str(i)}).model_dump())
            variant=Recipe(name=f'Variant {i}',portions=2,
                ingredients=[{'foodId':food['id'],'quantity':'100'},{'foodId':self.food['id'],'quantity':'25'}],
                steps=['Mix.']).model_dump()
            self.service.save_recipe(dict(variant,variantOf=self.recipe['versionId']))
        self.service.save_recipe(Recipe(name='Updated',expectedVersion=1,portions=2,
            ingredients=[{'foodId':self.food['id'],'quantity':'150'}],steps=['Mix.']).model_dump(), self.recipe['id'])
        with self.connection() as db:
            db.execute("UPDATE nutrition_recipes SET archived=1 WHERE name='Variant 2'")
            expected=[self.service.recipe(db, key) for key, in db.execute(
                'SELECT id FROM nutrition_recipes WHERE archived=0 ORDER BY name')]
            self.assertEqual(len(expected),8)
            self.assertEqual(expected[1]['variantSourceName'],'Test meal')
            queries=[]
            db.set_trace_callback(queries.append)
            self.assertEqual(self.service.active_recipes(db),expected)
            self.assertEqual(len(queries),3)
            queries.clear()
            choices=self.service.active_recipes(db,choices=True)
            self.assertEqual(len(queries),2)
            self.assertEqual(choices,[{k:r[k] for k in ('versionId','name','portions','perPortion')} for r in expected])
            self.assertLess(len(json.dumps(choices)), len(json.dumps(expected))//4)

    def test_recipe_choices_route_precedes_recipe_id(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from nutrition.routes import create_router
        core=SimpleNamespace(archive_connection=self.connection,iso_today=lambda:date(2026,11,14),
            initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='synthetic')
        app=FastAPI()
        app.include_router(create_router(core))
        with TestClient(app) as client:
            base='/api/nutrition/recipes'
            choice=client.get(base+'/choices').json()['data'][0]
            recipe=client.get(base+'/'+self.recipe['id']).json()['data']
            self.assertEqual(choice,{k:recipe[k] for k in ('versionId','name','portions','perPortion')})
            self.assertEqual(client.get(base+'/versions/'+choice['versionId']).json()['data'],recipe)

    def test_bulk_catalogue_and_inventory_preserve_data_and_transaction(self):
        for i in range(6):
            self.service.save_food(Food(name=f'Sample {i}',source='Synthetic label',
                                        nutrients={'kcal':str(i)}).model_dump())
            self.receipt(f'read-{i}', 100)
        with self.connection() as db:
            expected = [self.service.food(db, row[0]) for row in
                        db.execute('SELECT id FROM nutrition_foods WHERE archived=0 ORDER BY name')]
            for read, limit in [(self.service.foods, 3), (self.service.inventory, 2)]:
                queries = []
                db.set_trace_callback(queries.append)
                result = read(db)
                db.set_trace_callback(None)
                self.assertFalse(db.in_transaction)
                self.assertLessEqual(sum(q.startswith('SELECT') for q in queries), limit)
                if read == self.service.foods:
                    self.assertEqual(expected, result)
                else:
                    self.assertEqual(['100'] * 6, [lot['availableQuantity'] for lot in result])
                    self.assertFalse(any('batch_snapshot' in lot or 'batch_recipe' in lot for lot in result))
            db.execute('BEGIN IMMEDIATE')
            self.service.inventory(db)
            self.service.foods(db, planner=True)
            self.assertTrue(db.in_transaction)

    def test_transfer_unknown_ledger(self):
        lot = self.receipt('receipt', 100)['lotId']
        with self.connection() as db:
            db.execute('UPDATE nutrition_inventory_transactions SET event_date=NULL WHERE lot_id=?', (lot,))
            db.execute('UPDATE nutrition_inventory_lots SET cost=100000 WHERE id=?', (lot,))
            version = self.service.inventory(db)[0]['version']
        move = dict(lotId=lot, quantity=40, location='fridge', expectedVersion=version)
        result = self.service.lot_change('transfer', 'move', move)
        self.assertEqual(result, self.service.lot_change('transfer', 'move', move))
        with self.connection() as db:
            stock = self.service.inventory(db)
            self.assertEqual([row['availableQuantity'] for row in stock], ['0','0'])
            moved = next(row for row in stock if row['id'] != lot)
            self.assertEqual((moved['quantity'], moved['cost']), ('40', '4'))
        self.service.reverse('undo', result['operationId'])
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '100')

    def test_upgrade_removes_expiry_and_preserves_stock(self):
        lot = self.receipt('receipt', 100)['lotId']
        with self.connection() as db:
            db.execute('DROP INDEX nutrition_lot_received')
            db.execute('ALTER TABLE nutrition_inventory_lots ADD COLUMN expires_on TEXT')
            db.execute('CREATE INDEX nutrition_lot_fefo ON nutrition_inventory_lots(food_id,expires_on,received_at)')
            db.execute('UPDATE nutrition_inventory_lots SET expires_on=? WHERE id=?', ('2026-11-01', lot))
            before = db.execute('SELECT * FROM nutrition_inventory_transactions').fetchall()
            MIGRATIONS[13](db)
            self.assertNotIn('expires_on', {row[1] for row in db.execute('PRAGMA table_info(nutrition_inventory_lots)')})
            self.assertEqual(db.execute('SELECT * FROM nutrition_inventory_transactions').fetchall(), before)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
            stock = self.service.inventory(db)[0]
            self.assertEqual((stock['id'], stock['quantity'], stock['availableQuantity']), (lot, '100', '100'))

    def test_barcode_upgrade_and_volume_snapshots(self):
        from nutrition.providers.open_food_facts import gtin

        lot = self.receipt('v13-stock', 50)['lotId']
        with self.connection() as db:
            db.execute('DROP TABLE nutrition_food_barcodes')
            before = db.execute('SELECT * FROM nutrition_inventory_lots WHERE id=?', (lot,)).fetchone()
            MIGRATIONS[14](db)
            self.assertEqual(before, db.execute('SELECT * FROM nutrition_inventory_lots WHERE id=?', (lot,)).fetchone())
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
        code = gtin('036000291452')
        self.assertEqual(code, gtin('0036000291452'))
        drink = Food(name='Testni napitak', unit='ml', source='Deklaracija',
                     nutrients={'kcal':44,'carbs':0}, nutritionData={'basis':'100ml'},
                     micronutrients={'Vitamin C':{'value':4,'unit':'mg'}}).model_dump()
        created = self.service.save_barcode_food(code, drink, 'create')
        self.assertEqual(created, self.service.save_barcode_food(code, drink, 'create'))
        with self.assertRaises(DomainError):
            self.service.save_barcode_food(code, {'foodId':self.food['id']}, 'duplicate', existing=True)
        log = Log(date='2026-11-14', meal='lunch', kind='food', quantity=250,
                  sourceId=created['id'], consumeInventory=False).model_dump()
        result = self.service.log('drink-log', log)
        recipe = self.service.save_recipe(Recipe(name='Test', portions=2, minutes=1,
                    ingredients=[{'foodId':created['id'],'quantity':500}], steps=['Posluži.']).model_dump())
        drink['nutrients']['kcal'] = Decimal(80)
        self.service.save_food(drink, created['id'])
        self.service.edit_log_quantity('edit-drink', result['entryId'], {'quantity':500})
        with self.connection() as db:
            self.assertEqual(self.service.barcode_food(db, code)['id'], created['id'])
            entry = self.service.diary(db, date(2026,11,14))['entries'][0]
            self.assertEqual(entry['nutrients']['kcal'], '220')
            self.assertEqual(entry['nutrients']['carbs'], '0')
            self.assertEqual(entry['micronutrients'][0]['value'], '20')
            self.assertEqual(self.service.recipe(db, version_id=recipe['versionId'])['perPortion']['kcal'], '110')
        unconfirmed = self.service.save_food(Food(name='Nepoznata gustoća', unit='ml', source='Deklaracija',
                                                  nutrients={'kcal':44}).model_dump())
        self.service.log('unknown-mass', {**log, 'sourceId':unconfirmed['id']})
        with self.connection() as db:
            entries = self.service.diary(db, date(2026,11,14))['entries']
            self.assertIsNone(next(e for e in entries if e['name']=='Nepoznata gustoća')['nutrients']['kcal'])

    def test_open_food_facts_validates_barcode_and_preserves_missing_data(self):
        from urllib.error import HTTPError, URLError
        from nutrition.providers import open_food_facts as provider
        from nutrition.providers.open_food_facts import gtin, parse_product

        code = gtin('3017620422003')
        with self.assertRaises(DomainError):
            gtin('3017620422004')
        product = {'product':{'code':'3017620422003', 'product_name_hr':'Test', 'brands':'Primjer',
                              'nutriments':{'energy-kcal_100g':44, 'fiber_100g':0, 'proteins_100g':'NaN'}}}
        draft = parse_product(product, code)
        self.assertEqual(draft['nutrients'], {'kcal':'44','fiber':'0'})
        self.assertEqual(draft['brand'], 'Primjer')
        with self.assertRaises(ValueError):
            parse_product(product, gtin('036000291452'))
        with patch.dict(provider._CACHE, clear=True), patch.object(provider, 'urlopen') as get:
            get.return_value = BytesIO(json.dumps(product).encode())
            self.assertEqual(provider.lookup('3017620422003', code), draft)
            self.assertEqual(provider.lookup('3017620422003', code), draft)
            requested = get.call_args.args[0]
            self.assertIn('/api/v3/product/3017620422003?product_type=food', requested.full_url)
            self.assertIn('GarminPerformanceStudio', requested.get_header('User-agent'))
            get.assert_called_once()
            get.side_effect = HTTPError(requested.full_url, 404, 'Missing', {}, BytesIO())
            self.assertIsNone(provider.lookup('036000291452', gtin('036000291452')))
            get.side_effect = URLError('Offline')
            with self.assertRaises(DomainError) as unavailable:
                provider.lookup('0300000000124', gtin('0300000000124'))
            self.assertEqual(unavailable.exception.status, 503)

    def test_diary_deducts_recipe_and_food_with_confirmed_shortage(self):
        self.receipt('stock', 60)
        body = Log(date='2026-11-14', meal='lunch', kind='recipe',
                   sourceId=self.recipe['versionId'], quantity=1).model_dump()
        self.service.log('recipe', body)
        food = dict(body, kind='food', sourceId=self.food['id'], quantity='15')
        with self.assertRaises(DomainError) as error:
            self.service.log('unconfirmed', food)
        self.assertEqual(error.exception.details['shortages'][0]['quantity'], '5')
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '10')
        food['allowShortage'] = True
        result = self.service.log('confirmed', food)
        self.assertEqual(result, self.service.log('confirmed', food))
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db), [])
            self.assertEqual(self.service.diary(db, self.service.today())['entries'][-1]['nutrients']['stockShortages'],
                             result['shortages'])
        self.service.reverse('reverse-food', result['operationId'])
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '10')

    def test_consumption_reports_ledger_quantities_for_30_business_days(self):
        lot = self.receipt('stock', '200', '2026-10-01')['lotId']
        end = date(2026, 11, 14)
        def log(key, day, amount, kind='food', source=None, allow_shortage=False):
            return self.service.log(key, Log(date=day, meal='lunch', kind=kind,
                sourceId=source or self.food['id'], quantity=amount, allowShortage=allow_shortage).model_dump())
        log('outside', '2026-10-15', '10')
        first = log('first', '2026-10-16', '20.125')
        log('direct-recipe', '2026-11-12', '1', 'recipe', self.recipe['versionId'])
        cook = self.service.cook('batch', Cook(recipeVersionId=self.recipe['versionId'],
            portions='2', location='fridge', asOf='2026-11-13').model_dump())
        log('portion', '2026-11-14', '0.5', 'portion', cook['lotId'])
        with self.connection() as db:
            version = next(item['version'] for item in self.service.inventory(db) if item['id']==lot)
        self.service.lot_change('waste','waste',dict(lotId=lot,quantity='2',reason='test',expectedVersion=version))
        log('short', '2026-11-14', '30', allow_shortage=True)
        with self.connection() as db:
            report = self.service.consumption(db, end)
            self.assertEqual(report, {'start':'2026-10-16', 'end':'2026-11-14', 'items':[{
                'foodId':self.food['id'], 'name':self.food['name'], 'unit':'g',
                'quantity':'188', 'lastUsed':'2026-11-14'}]})
            self.assertEqual(self.service.consumption(db, date(2026, 11, 12))['items'][0]['quantity'], '80.125')
            db.execute('UPDATE nutrition_foods SET archived=1 WHERE id=?',(self.food['id'],))
        self.service.reverse('undo-first', first['operationId'])
        with self.connection() as db:
            self.assertEqual(self.service.consumption(db, end)['items'][0]['quantity'], '167.875')
            self.assertEqual(self.service.consumption(db, date(2026, 10, 14))['items'], [])

    def test_consumption_shopping_snapshots_selected_quantities_and_rejects_stale_totals(self):
        day = date(2026, 11, 14)
        self.receipt('stock', '100')
        entry = self.service.log('lunch', Log(date=day, meal='lunch', kind='food',
            sourceId=self.food['id'], quantity='20.125').model_dump())
        body = {'end':day, 'items':[{'foodId':self.food['id'], 'quantity':Decimal('20.125')}]}
        with self.connection() as db:
            db.execute('UPDATE nutrition_foods SET archived=1 WHERE id=?',(self.food['id'],))
        first = self.service.shopping_from_consumption('list', body)
        self.assertEqual(self.service.shopping_from_consumption('list', body), first)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT food_id, required, quantity FROM nutrition_shopping_items '
                'WHERE list_id=?',(first['id'],)).fetchall(), [(self.food['id'], 20125, 20125)])
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '79.875')
            self.assertEqual(self.service.foods(db), [])
        self.service.reverse('undo', entry['operationId'])
        with self.assertRaisesRegex(DomainError, 'Potrošnja se promijenila'):
            self.service.shopping_from_consumption('stale', body)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_shopping_lists').fetchone()[0],1)
            self.assertEqual(db.execute("SELECT count(*) FROM nutrition_operations "
                "WHERE idempotency_key='stale'").fetchone()[0],0)
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '100')

    def test_consumption_shopping_receipt_reactivates_historical_food_once(self):
        from nutrition.models import Purchase
        from nutrition.routes import create_router

        day = self.service.today()
        self.receipt('stock', '10')
        self.service.log('eat', Log(date=day, meal='lunch', kind='food',
            sourceId=self.food['id'], quantity='10').model_dump())
        with self.connection() as db:
            db.execute('UPDATE nutrition_foods SET archived=1 WHERE id=?',(self.food['id'],))
        saved = self.service.shopping_from_consumption('list', {'end':day, 'items':[
            {'foodId':self.food['id'], 'quantity':Decimal('10')}]})
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
            initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='')
        endpoints = {route.name:route.endpoint for route in create_router(core).routes}
        item = endpoints['shopping_lists']()['data'][0]['items'][0]
        self.assertEqual((item['list_id'], item['archived'], item['quantity']), (saved['id'], 1, '10'))
        body = Purchase(itemId=item['id'], quantity='12.5', location='pantry', expectedVersion=item['version'])
        receipt = endpoints['purchase'](body, 'purchase')
        self.assertEqual(endpoints['purchase'](body, 'purchase'), receipt)
        with self.assertRaises(HTTPException) as repeat:
            endpoints['purchase'](body, 'different-key')
        self.assertEqual(repeat.exception.status_code, 409)
        with self.connection() as db:
            self.assertEqual([food['id'] for food in self.service.foods(db)], [self.food['id']])
            self.assertEqual([lot['quantity'] for lot in self.service.inventory(db)], ['12.5'])

    def test_reversing_diary_entry_does_not_override_later_stock_count(self):
        lot = self.receipt('stock', 60)['lotId']
        entry = self.service.log('food', Log(date='2026-11-14', meal='lunch', kind='food',
            sourceId=self.food['id'], quantity=10).model_dump())
        with self.connection() as db:
            version = self.service.inventory(db)[0]['version']
        self.service.lot_change('adjustment', 'count', dict(lotId=lot, quantity=40,
            expectedVersion=version, reason='Testni fizički popis'))
        with self.assertRaisesRegex(DomainError, 'naknadno je ručno postavljeno'):
            self.service.reverse('undo', entry['operationId'])
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '40')
            self.assertEqual(len(self.service.diary(db, self.service.today())['entries']), 1)

    def test_edit_diary_quantity_preserves_nutrition_and_rolls_back_unconfirmed_shortage(self):
        day = self.service.today()
        self.receipt('stock', 100)
        original = self.service.log('original', Log(date=day, meal='snack', kind='food',
            sourceId=self.food['id'], quantity=1).model_dump())
        self.service.save_food(Food(name='Updated label', source='New declaration',
            nutrients={'kcal':800}).model_dump(), self.food['id'])
        with self.assertRaises(DomainError) as error:
            self.service.edit_log_quantity('edit', original['entryId'], {'quantity':120})
        self.assertEqual(error.exception.details['shortages'][0]['quantity'], '20')
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '99')
            self.assertEqual(self.service.diary(db, day)['entries'][0]['id'], original['entryId'])
        request = {'quantity':120, 'allowShortage':True}
        updated = self.service.edit_log_quantity('edit', original['entryId'], request)
        self.assertEqual(updated, self.service.edit_log_quantity('edit', original['entryId'], request))
        with self.assertRaises(DomainError):
            self.service.edit_log_quantity('stale-edit', original['entryId'], {'quantity':5})
        with self.connection() as db:
            entries = self.service.diary(db, day)['entries']
            self.assertEqual(len(entries), 1)
            self.assertEqual((entries[0]['name'], entries[0]['quantity'], entries[0]['nutrients']['kcal']),
                             ('Test oats', '120', '480'))
            self.assertEqual(entries[0]['nutrients']['provenance']['nutritionVersionId'], self.food['nutritionVersionId'])
            self.assertEqual(self.service.inventory(db), [])
        self.service.reverse('undo-edited', updated['operationId'])
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '100')
            self.assertEqual(self.service.diary(db, day)['entries'], [])

    def test_micronutrients_use_recorded_amounts_versions_and_coverage(self):
        day = self.service.today()
        food = self.service.save_food(Food(name='Berries', source='Test', micronutrients={
            'Vitamin C, total ascorbic acid':{'value':40,'unit':'mg'},
            'Iron, Fe':{'value':0,'unit':'mg'},
            'Folate, total':{'value':20,'unit':'ug'},
            'Folate, DFE':{'value':50,'unit':'ug'},
        }).model_dump())
        second = self.service.save_food(Food(name='Other berries', source='Test', micronutrients={
            'Vitamin C':{'value':'.02','unit':'g'},
        }).model_dump())
        first_log = self.service.log('berries', Log(date=day, meal='lunch', kind='food', sourceId=food['id'],
                                             quantity=50, consumeInventory=False).model_dump())
        other_log = self.service.log('other', Log(date=day, meal='lunch', kind='food', sourceId=second['id'],
                                            quantity=100, consumeInventory=False).model_dump())
        self.service.save_food(Food(name='Berries', source='Revised label', micronutrients={
            'Vitamin C':{'value':90,'unit':'mg'},
        }).model_dump(), food['id'])
        # Simulate a prior-version diary record without the new snapshot field.
        with self.connection() as db:
            db.execute("UPDATE nutrition_food_log_entries SET snapshot_json=json_remove(snapshot_json,'$.micronutrients') WHERE id=?",
                       (first_log['entryId'],))
        with self.connection() as db:
            diary = self.service.diary(db, day)
            historical = next(entry for entry in diary['entries'] if entry['id']==first_log['entryId'])
            self.assertEqual(next(row['value'] for row in historical['micronutrients'] if row['key']=='vitamin c:mg'), '20')
        self.service.edit_log_quantity('change', first_log['entryId'], {'quantity':100})
        with self.connection() as db:
            diary = self.service.diary(db, day)
            micros = {item['name']:item for item in diary['micronutrients']}
            self.assertEqual((micros['Vitamin C']['value'], micros['Vitamin C']['partial']), ('60', False))
            contributions = [item['value'] for entry in diary['entries'] for item in entry['micronutrients']
                             if item['key']==micros['Vitamin C']['key']]
            self.assertCountEqual(contributions, ['20', '40'])
            self.assertEqual((micros['Željezo']['value'], micros['Željezo']['partial']), ('0', True))
            self.assertEqual(micros['Folat (ukupno)']['value'], '20')
            self.assertEqual(micros['Folat (DFE)']['value'], '50')
        self.service.reverse('undo-other', other_log['operationId'])
        with self.connection() as db:
            micros = {item['name']:item for item in self.service.diary(db, day)['micronutrients']}
            self.assertEqual((micros['Željezo']['value'], micros['Željezo']['partial']), ('0', False))

    def test_legacy_piece_uses_only_the_matching_version_mass(self):
        day = self.service.today()
        food = self.service.save_food(Food(name='Piece', source='Test', unit='piece', gramsPerUnit=20,
            micronutrients={'Calcium':{'value':0,'unit':'mg'},'Zinc':{'value':10,'unit':'mg'}}).model_dump())
        self.service.log('piece', Log(date=day, meal='lunch', kind='food', sourceId=food['id'],
                                     quantity=2, consumeInventory=False).model_dump())
        self.service.save_profile(Profile(effectiveDate=day, micronutrientGoals={'zinc':10}).model_dump())
        def check():
            with self.connection() as db:
                diary = self.service.diary(db,day)
                trend, = self.service.trend_days(db,day,day,trend_details=True)
                for items in (diary['micronutrients'], trend['goalMicros']):
                    self.assertEqual({row['name']:row['value'] for row in items}, {'Cink':'4','Kalcij':'0'})
        with self.connection() as db:
            db.execute("UPDATE nutrition_food_log_entries SET snapshot_json=json_remove(snapshot_json,'$.micronutrients','$.provenance.gramsPerUnit')")
        check()
        self.service.save_recipe(Recipe(name='Version witness', portions=1, ingredients=[
            dict(foodId=food['id'],quantity=1)]).model_dump())
        self.service.save_food(Food(name='New piece', source='Test', unit='piece', gramsPerUnit=60,
            expectedVersion=food['version']).model_dump(), food['id'])
        check()

    def test_quality_branded_signature_and_historical_mixed_recipe(self):
        from nutrition.providers.usda import food_from_usda
        from nutrition.micronutrients import catalogue_reference
        records = [(1008, 'Energy', 'kcal', 375), (1003, 'Protein', 'g', 0),
                   (1004, 'Total lipid (fat)', 'g', 0), (1005, 'Carbohydrate, by difference', 'g', 100),
                   (1093, 'Sodium, Na', 'mg', 0), (1095, 'Zinc, Zn', 'mg', 0)]
        parsed = food_from_usda(dict(fdcId=2021609, description='SUGAR', dataType='Branded',
            foodNutrients=[dict(nutrient=dict(id=i, name=n, unitName=u), amount=v)
                           for i, n, u, v in records]), 2021609, 'label')
        day = self.service.today()
        with patch('nutrition.micronutrients.BRANDED_SIGNATURES', {}):
            food = self.service.save_food(parsed.model_dump())
            self.assertNotIn('usdaReference', food)
            chicken = self._usda_chicken()
            recipe = self.service.save_recipe(Recipe(name='Coverage', portions=2, ingredients=[
                dict(foodId=f['id'], quantity=100) for f in (chicken, food)]).model_dump())
            self.service.log('mixed', Log(date=day, meal='lunch', kind='recipe',
                sourceId=recipe['versionId'], quantity=1, consumeInventory=False).model_dump())
        ref = catalogue_reference(food)
        self.assertEqual(ref['fdcId'], 169655)
        values = {row['name']:row['value'] for row in ref['items']}
        self.assertEqual(values['Bakar'], '0.007')
        self.assertEqual(values['Magnezij'], '0')
        self.assertNotIn('Cink', values)
        self.assertIsNone(catalogue_reference(dict(food, barcodeLinked=True)))
        changed = dict(food['nutritionData'])
        changed['originalValues'] = [dict(o, value='1') if str(o['nutrientId'])=='1093' else o
                                     for o in changed['originalValues']]
        self.assertIsNone(catalogue_reference(dict(food, nutritionData=changed)))
        with self.connection() as db:
            db.execute('pragma query_only=ON')
            diary = self.service.diary(db, day)
            trend, = self.service.trend_days(db, day, day, recorded_only=True, trend_details=True)
            for rows in (diary['micronutrients'], trend['micronutrients']):
                selenium, = [r for r in rows if r['name']=='Selen']
                self.assertEqual(Decimal(selenium['value']), Decimal('11.7'))
                self.assertFalse(selenium['partial'])
                self.assertEqual(set(selenium['usdaRefs']), {171077, 169655})

    def test_quality_canola_distinguishes_nlea_and_total_lipids(self):
        from nutrition.providers.usda import food_from_usda
        from nutrition.usda_quality import resolved_food
        parsed = food_from_usda(dict(fdcId=748278, description='Oil, canola', dataType='Foundation',
            foodNutrients=[dict(nutrient=dict(id=1085, name='Fatty acids, total NLEA', unitName='g'),
                                amount=94.5)]), 748278, 'label')
        food = self.service.save_food(parsed.model_dump())
        self.assertEqual(food['nutrients']['fat'], '100')
        self.assertIsNone(food['declaredNutrients']['fat'])
        raw = dict(food, nutrients=dict(food['declaredNutrients'], fat='0'))
        self.assertEqual(resolved_food(raw)['nutrients']['fat'], '0')
        day = self.service.today()
        self.service.log('oil', Log(date=day, meal='lunch', kind='food', sourceId=food['id'],
                                   quantity=10, consumeInventory=False).model_dump())
        with self.connection() as db:
            self.assertIsNone(self.service.food(db, food['id'])['declaredNutrients']['kcal'])
            row, = self.service.diary(db, day)['entries']
            self.assertEqual(Decimal(row['nutrients']['kcal']), Decimal('88.4'))
            self.assertTrue(row['macroInfo']['fat']['estimated'])
            self.assertTrue(row['fiberInfo']['estimated'])

    def _carb_food(self, source, name, carbs, fiber, kind='Branded'):
        from nutrition.providers.usda import food_from_usda
        obs = [(1005, 'Carbohydrate, by difference', carbs), (1079, 'Fiber, total dietary', fiber)]
        return food_from_usda(dict(fdcId=source, description=name, dataType=kind,
            foodNutrients=[dict(nutrient=dict(id=i, name=n, unitName='g'), amount=v)
                           for i, n, v in obs if v is not None]), source, 'label').model_dump()

    def test_carbohydrate_evidence_requires_a_consistent_definition_and_serving(self):
        from nutrition.usda_quality import resolved_food
        from nutrition.normalization import nutrition_metadata
        raw = self._carb_food(2020713, 'OATS', 67.5, 10)
        food = dict(raw, nutritionData=nutrition_metadata(raw))
        result = resolved_food(food)
        self.assertEqual(result['carbEvidence']['gtin'], '051933144408')
        self.assertEqual(result['comparableNutrients']['carbs'], '57.5')
        self.assertEqual(result['carbComparison'], 'estimated')
        self.assertEqual(resolved_food(result)['comparableNutrients']['carbs'], '57.5')
        data = food['nutritionData']
        for change in (dict(sourceId='9999'), dict(barcodeLinked=True), dict(state='cooked'),
                       dict(nutrients=dict(food['nutrients'], carbs=60)),
                       dict(nutritionData=dict(data, carbDefinition='eu_available')),
                       dict(nutritionData=dict(data, usda=dict(data['usda'],description='Other'))),
                       dict(nutritionData=dict(data, originalValues=data['originalValues']+[
                           dict(nutrientId='1005', unit='g', name='Carbohydrate, by difference', value=42)]))):
            self.assertNotIn('carbEvidence', resolved_food(food | change))
        for args in [(2102008,'WHOLE MILK',5,0), (2021609,'SUGAR',100,None)]:
            f = self.service.save_food(self._carb_food(*args))
            self.assertIn('carbEvidence', f)
            self.assertIsNone(f['comparableNutrients']['carbs'])
        zero = self.service.save_food(self._carb_food(2600036,'ARBORIO RICE, ARBORIO',77.78,0))
        self.assertEqual(zero['comparableNutrients']['carbs'], '77.78')
        for bad in [(101,0),(7,8)]:
            f = self.service.save_food(self._carb_food(123, 'Conflicting', *bad, 'Survey (FNDDS)'))
            self.assertNotIn('carbEvidence', f)

    def test_carbohydrate_evidence_projects_old_servings_once_without_editing_history(self):
        day = self.service.today()
        with patch('nutrition.usda_carbs.evidence', return_value=None):
            oats = self.service.save_food(self._carb_food(2020713,'OATS',67.5,10))
            banana = self.service.save_food(self._carb_food(2709224,'Banana, raw',22.7,1.7,'Survey (FNDDS)'))
            recipe = self.service.save_recipe(Recipe(name='Test servings', portions=2, ingredients=[
                dict(foodId=f['id'],quantity=100) for f in (oats,banana)]).model_dump())
            for kind, source, quantity in [('recipe',recipe['versionId'],1),('food',banana['id'],50)]:
                self.service.log(kind, Log(date=day,meal='lunch',kind=kind,sourceId=source,
                    quantity=quantity,consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute('pragma query_only=ON')
            saved = db.execute('select snapshot_json from nutrition_food_log_entries').fetchall()
            self.assertEqual(self.service.recipe(db,recipe_id=recipe['id'])['perPortionComparable']['carbs'],'39.25')
            diary = self.service.diary(db,day)
            self.assertEqual(diary['nutrients']['carbs'],'56.45')
            self.assertEqual(diary['mealMacros']['lunch']['carbs']['value'],'49.75')
            for details, recorded in [(True,True),(False,True),(True,False),(False,False)]:
                trend, = self.service.trend_days(db,day,day,recorded_only=recorded,
                    trend_details=details,contribution_day=str(day))
                self.assertEqual(trend['comparableNutrients']['carbs'],'49.75')
                if recorded:
                    self.assertEqual(trend['metrics']['carbs']['covered'],2)
                    self.assertEqual(trend['contributions']['carbs'][0]['carbs'],'39.25')
            self.assertEqual(saved,db.execute('select snapshot_json from nutrition_food_log_entries').fetchall())

    def _usda_chicken(self):
        from nutrition.providers.usda import food_from_usda
        parsed = food_from_usda(dict(fdcId=2646170, description='Chicken, breast, boneless, skinless, raw',
            dataType='Foundation', foodNutrients=[
                dict(nutrient=dict(id=1008, name='Energy', unitName='kcal'), amount=112),
                dict(nutrient=dict(id=1178, name='Vitamin B-12', unitName='ug'), amount=0),
            ]), 2646170, 'label')
        return self.service.save_food(parsed.model_dump())

    def test_generic_usda_catalogue_preserves_declarations_and_excludes_products(self):
        from nutrition.micronutrients import catalogue_reference, food_micros
        food = self._usda_chicken()
        ref = food['usdaReference']
        self.assertEqual(ref['fdcId'], 171077)
        self.assertNotIn('Vitamin B12', {row['name'] for row in ref['items']})
        self.assertFalse(any(row.get('estimated') for row in food_micros(food, Decimal(100))))
        piece = dict(food, unit='piece', gramsPerUnit='25')
        values = {row['name']:row for row in food_micros(piece, Decimal(2), linked=True)}
        self.assertEqual(values['Selen']['value'], '11.4')
        self.assertEqual(values['Vitamin B12']['value'], '0')
        data = food['nutritionData']
        for change in [dict(sourceId='999'), dict(source='Manual'), dict(state='cooked'),
                       dict(unit='piece', gramsPerUnit=None), dict(unit='ml'),
                       dict(nutritionData=dict(data, openFoodFacts={'code':'123'})),
                       dict(nutritionData=dict(data, usda=dict(data['usda'], dataType='Branded'))),
                       dict(nutritionData=dict(data, usda=dict(data['usda'], description='Chicken, cooked')))]:
            self.assertIsNone(catalogue_reference(food | change))
        product = self.service.save_barcode_food('12345670', {'foodId':food['id']}, 'test', existing=True)
        self.assertNotIn('usdaReference', product)
        self.assertFalse(any(row.get('estimated') for row in food_micros(product, Decimal(100), linked=True)))

    def test_usda_catalogue_estimates_for_old_and_new_consumption_and_recipe_portions(self):
        day = self.service.today()
        self.service.save_profile(Profile(effectiveDate=day, micronutrientGoals={'selenium':55}).model_dump())
        old = day - timedelta(days=1)
        with patch('nutrition.micronutrients.CATALOG_SOURCES', frozenset()):
            food = self._usda_chicken()
            recipe = self.service.save_recipe(Recipe(name='Test servings', portions=2, ingredients=[
                dict(foodId=food['id'], quantity=100)]).model_dump())
            self.service.log('old', Log(date=old, meal='lunch', kind='recipe', sourceId=recipe['versionId'],
                                      quantity=1, consumeInventory=False).model_dump())
        for kind, source, quantity in [('recipe', recipe['versionId'], 1), ('food', food['id'], 50)]:
            self.service.log(kind, Log(date=day, meal='lunch', kind=kind, sourceId=source,
                                      quantity=quantity, consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute('PRAGMA query_only=ON')
            self.assertEqual(self.service.food(db, food['id'])['micronutrients'], food['micronutrients'])
            history = self.service.diary(db, old)
            selenium, = [m for m in history['micronutrients'] if m['name'] == 'Selen']
            self.assertEqual((selenium['value'], selenium['estimated'], selenium['usdaRefs']), ('11.4', True, [171077]))
            self.assertNotIn('Selen', {m['name'] for m in history['entries'][0]['nutrients']['micronutrients']})
            diary = self.service.diary(db, day)
            trend, = self.service.trend_days(db, day, day, trend_details=True)
            for readings in [diary['micronutrients'], trend['goalMicros']]:
                values = {row['name']:row for row in readings}
                self.assertEqual(values['Selen']['value'], '22.8')
                self.assertTrue(values['Selen']['estimated'])
                self.assertEqual(values['Vitamin B12']['value'], '0')
                self.assertFalse(values['Vitamin B12'].get('estimated'))
            for entry in diary['entries']:
                selenium, = [m for m in entry['micronutrients'] if m['name'] == 'Selen']
                self.assertEqual(selenium['usdaRefs'], [171077])

    def test_archived_usda_recipe_preserves_partial_subtotal_and_batch_ingredients(self):
        day = self.service.today()
        with patch('nutrition.micronutrients.CATALOG_SOURCES', frozenset()):
            chicken = self._usda_chicken()
            side = self.service.save_food(Food(name='Side', source='Test', micronutrients={
                'Selen': {'value':8, 'unit':'ug'}}).model_dump())
            recipe = self.service.save_recipe(Recipe(name='Lunch', portions=2, ingredients=[
                dict(foodId=chicken['id'], quantity=100),
                dict(foodId=side['id'], quantity=100, optional=True)]).model_dump())
            receipt = dict(foodId=chicken['id'], quantity=100, location='pantry', receivedOn=day)
            self.service.repo.operation('receipt','chicken',receipt,lambda db,op:self.service.receive(db,op,receipt))
            batch = self.service.cook('chicken-batch', Cook(recipeVersionId=recipe['versionId'], portions=2,
                location='fridge', asOf=day, optionalIngredientPositions=[]).model_dump())
            for kind, source in [('recipe', recipe['versionId']), ('portion', batch['lotId'])]:
                self.service.log(kind, Log(date=day, meal='lunch', kind=kind, sourceId=source,
                    quantity='.5', consumeInventory=kind=='portion').model_dump())
        with self.connection() as db:
            db.execute('PRAGMA query_only=ON')
            diary = self.service.diary(db, day)
            by_kind = {e['nutrients']['sourceKind']:e for e in diary['entries']}
            def selenium(rows):
                return next(m for m in rows if m['name'] == 'Selen')
            self.assertEqual(selenium(by_kind['recipe']['nutrients']['micronutrients'])['value'], '2')
            self.assertEqual(selenium(by_kind['recipe']['micronutrients'])['value'], '7.7')
            self.assertEqual(selenium(by_kind['portion']['micronutrients'])['value'], '5.7')
            self.assertEqual(selenium(diary['micronutrients'])['value'], '13.4')
            self.assertFalse(selenium(diary['micronutrients'])['partial'])
            trend, = self.service.trend_days(db, day, day, recorded_only=True, trend_details=True)
            self.assertEqual(trend['micronutrients'], diary['micronutrients'])

    def test_archived_usda_identity_uses_original_version_and_protects_zero(self):
        day = self.service.today()
        with patch('nutrition.micronutrients.CATALOG_SOURCES', frozenset()):
            food = self._usda_chicken()
            self.service.log('food', Log(date=day, meal='lunch', kind='food', sourceId=food['id'],
                quantity=50, consumeInventory=False).model_dump())
        self.service.save_food(Food(name='Updated', source='Test', micronutrients={
            'Selen':{'value':99,'unit':'ug'}}, expectedVersion=food['version']).model_dump(), food['id'])
        with self.connection() as db:
            snapshot = db.execute('SELECT snapshot_json FROM nutrition_food_log_entries').fetchone()[0]
            db.execute('PRAGMA query_only=ON')
            def readings(edit):
                snap = json.loads(snapshot)
                edit(snap)
                entry = dict(nutrients=snap, quantity='50', unit='g')
                self.service._recorded_micros(db, [entry], ({},{}))
                return {m['name']:m['value'] for m in entry['micronutrients']}
            self.assertEqual(readings(lambda s:None)['Selen'], '11.4')
            self.assertNotIn('Selen', readings(lambda s:s['provenance'].update(nutritionVersionId='missing')))
            self.assertNotIn('Selen', readings(lambda s:s.update(photoEstimate=True)))
            self.assertNotIn('Selen', readings(lambda s:s['provenance'].update(sourceId='999')))
            self.assertEqual(readings(lambda s:s['micronutrients'].append(
                dict(name='Selen',value='0',unit='ug',partial=False,group='minerals')))['Selen'], '0')
            self.assertEqual(snapshot, db.execute('SELECT snapshot_json FROM nutrition_food_log_entries').fetchone()[0])

    def test_micro_gaps_trace_exact_ingredients_and_do_not_change_known_totals(self):
        from nutrition.providers.usda import food_from_usda
        milk = food_from_usda(dict(fdcId=2102008, description='WHOLE MILK', dataType='Branded',
            foodNutrients=[dict(nutrient=dict(id=1089, name='Iron, Fe', unitName='mg'), amount=0)]), 2102008, 'label')
        source = self.service.save_food(milk.model_dump())
        known = self.service.save_food(Food(name='Declared', source='Test', micronutrients={
            'Zinc': dict(value=4, unit='mg'), 'Iron': dict(value=2, unit='mg')}).model_dump())
        recipe = self.service.save_recipe(Recipe(name='Two portions', portions=2, ingredients=[
            dict(foodId=source['id'], quantity=160), dict(foodId=known['id'], quantity=100)]).model_dump())
        day = self.service.today()
        self.service.log('qa-recipe', Log(date=day, meal='lunch', kind='recipe', sourceId=recipe['versionId'],
                                         quantity=1, consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute('PRAGMA query_only=ON')
            diary = self.service.diary(db, day)
            entry, = diary['entries']
            gap, = entry['microGaps']
            self.assertEqual(gap, dict(name='WHOLE MILK', fdcId='2102008', missing=['cink:mg'],
                                       referenceId=171265, estimates={'cink:mg':'0.296'}))
            self.assertEqual({r['name']:(r['value'], r['partial']) for r in diary['micronutrients']},
                             {'Cink':('2', True), 'Željezo':('1', False)})
            self.assertNotIn('microGaps', entry['nutrients'])
            trend, = self.service.trend_days(db, day, day, recorded_only=True, trend_details=True)
            self.assertEqual(trend['micronutrients'], diary['micronutrients'])

    def test_micro_estimates_require_verified_identity_basis_and_unit(self):
        from nutrition.micronutrients import explain_gaps
        from decimal import Decimal
        food = dict(name='SUGAR', sourceId='2021609', unit='g', nutritionData=dict(basis='100g',
                    usda=dict(dataType='Branded', description='SUGAR')))
        def gap(candidate):
            e = dict(name='Test', nutrients={})
            explain_gaps(e, {'magnezij:mg','cink:mg','jod:ug'}, [(candidate, Decimal(50), {'cink:mg'})])
            return e['microGaps'][0]
        self.assertEqual(gap(food)['estimates'], {'magnezij:mg':'0'})
        for change in (dict(sourceId=None), dict(sourceId='999'), dict(unit='piece'), dict(unit='ml'),
                       dict(state='cooked'), dict(nutritionData={}), dict(nutritionData=dict(
                       basis='100g', usda=dict(dataType='Branded', description='Something else')))):
            self.assertNotIn('referenceId', gap(food | change))

    def test_usda_micros_restore_missing_fields_for_logged_food_and_recipe_without_edits(self):
        from nutrition.providers.usda import food_from_usda
        obs = [(1170, 'Pantothenic acid', 'mg', 1.5), (1176, 'Biotin', 'µg', 0),
               (1100, 'Iodine, I', 'µg', 10), (1099, 'Fluoride, F', 'µg', 100),
               (1186, 'Folic acid', 'µg', 4), (1190, 'Folate, DFE', 'µg', 45),
               (1102, 'Molybdenum, Mo', 'µg', 3), (1102, 'Molybdenum, Mo', 'µg', 5)]
        parsed = food_from_usda(dict(fdcId=123, description='QA', dataType='Foundation',
            foodNutrients=[dict(nutrient=dict(id=i, name=n, unitName=u), amount=v)
                           for i, n, u, v in obs]), 123, 'label')
        self.assertEqual(parsed.micronutrients['Biotin'].value, 0)
        self.assertNotIn('Molybdenum, Mo', parsed.micronutrients)
        parsed.micronutrients.clear()  # Legacy import retained only the original observations.
        food = self.service.save_food(parsed.model_dump())
        recipe = self.service.save_recipe(Recipe(name='Test servings', portions=2, ingredients=[
            dict(foodId=food['id'], quantity=100)]).model_dump())
        day = self.service.today()
        self.service.save_profile(Profile(effectiveDate=day, micronutrientGoals={'iodine':150}).model_dump())
        for kind, source, quantity in [('recipe', recipe['versionId'], 1), ('food', food['id'], 50)]:
            self.service.log(kind, Log(date=day, meal='lunch', kind=kind, sourceId=source,
                                      quantity=quantity, consumeInventory=False).model_dump())
        with self.connection() as db:
            db.execute("UPDATE nutrition_food_log_entries SET snapshot_json=json_set(snapshot_json,'$.micronutrients',json('[]'))")
            db.execute("UPDATE nutrition_food_log_entries SET snapshot_json=json_set(snapshot_json,'$.micronutrients',json(?)) WHERE unit='g'",
                       (json.dumps([dict(name='Jod', value='0', unit='ug', partial=False, group='minerals')]),))
            db.execute('PRAGMA query_only=ON')
            diary = self.service.diary(db, day)
            trend, = self.service.trend_days(db, day, day, trend_details=True)
            expected = {'Jod':'5', 'Vitamin B7 (biotin)':'0', 'Vitamin B5 (pantotenska kiselina)':'1.5',
                        'Folna kiselina':'4', 'Folat (DFE)':'45', 'Fluorid':'0.1'}
            for readings in [diary['micronutrients'], trend['goalMicros']]:
                self.assertEqual({row['name']:row['value'] for row in readings}, expected)
                self.assertTrue(all(not row['partial'] for row in readings))

    def test_iodine_aliases_share_a_daily_total_without_rewriting_old_snapshots(self):
        day = self.service.today()
        food = self.service.save_food(Food(name='Iodine declaration', source='Test', micronutrients={
            'Iodine, I': {'value': 150, 'unit': 'ug'},
        }).model_dump())
        def log(quantity):
            return self.service.log(str(quantity), Log(date=day, meal='lunch', kind='food',
                sourceId=food['id'], quantity=quantity, consumeInventory=False).model_dump())['entryId']
        historical_id = log(40)
        log(60)
        old_snapshot = [
            {'name': 'Iodine, I', 'group': 'other', 'unit': 'mg', 'value': '0.06', 'partial': False},
            {'name': 'Iodine', 'group': 'other', 'unit': 'ug', 'value': '60', 'partial': False},
        ]
        with self.connection() as db:
            db.execute("UPDATE nutrition_food_log_entries SET snapshot_json=json_set(snapshot_json,'$.micronutrients',json(?)) WHERE id=?",
                       (json.dumps(old_snapshot), historical_id))
        with self.connection() as db:
            diary = self.service.diary(db, day)
            self.assertEqual(diary['micronutrients'], [
                {'name': 'Jod', 'group': 'minerals', 'unit': 'ug', 'value': '150', 'partial': False,
                 'key': 'jod:ug', 'covered': 2, 'total': 2},
            ])
            contributions = [entry['micronutrients'][0] for entry in diary['entries']]
            self.assertCountEqual([(row['key'], row['value']) for row in contributions],
                                  [('jod:ug', '60'), ('jod:ug', '90')])
            stored = db.execute("SELECT snapshot_json FROM nutrition_food_log_entries WHERE id=?",
                                (historical_id,)).fetchone()[0]
            self.assertEqual(json.loads(stored)['micronutrients'], old_snapshot)

    def test_recipe_and_prepared_portions_use_their_own_ingredients_for_micronutrients(self):
        day = self.service.today()
        food = self.service.save_food(Food(name='Berries', source='Test', micronutrients={
            'Vitamin C':{'value':80,'unit':'mg'},
        }).model_dump())
        recipe = self.service.save_recipe(Recipe(name='Mixture', portions=2, minutes=5, ingredients=[
            {'foodId':food['id'], 'quantity':100},
            {'foodId':self.food['id'], 'quantity':10, 'optional':True},
        ], steps=['Mix.']).model_dump())
        receipt = {'foodId':food['id'],'quantity':100,'location':'pantry','receivedOn':day}
        self.service.repo.operation('receipt','berries-stock',receipt,lambda db,op:self.service.receive(db,op,receipt))
        batch = self.service.cook('batch', Cook(recipeVersionId=recipe['versionId'], portions=2, location='fridge',
            asOf=day, optionalIngredientPositions=[]).model_dump())
        self.service.log('portion', Log(date=day, meal='lunch', kind='portion', sourceId=batch['lotId'],
            quantity='.5').model_dump())
        with self.connection() as db:
            self.assertEqual([(m['value'],m['partial']) for m in self.service.diary(db, day)['micronutrients']],
                             [('20',False)])
        self.service.log('recipe', Log(date=day, meal='dinner', kind='recipe', sourceId=recipe['versionId'],
            quantity=1, consumeInventory=False).model_dump())
        with self.connection() as db:
            self.assertEqual([(m['value'],m['partial']) for m in self.service.diary(db, day)['micronutrients']],
                             [('60',True)])

    def test_diary_stock_preference_is_versioned_and_independent_of_targets(self):
        day = self.service.today()
        saved = self.service.save_diary_stock_preference({'expectedVersion':0, 'ignoreDiaryStockShortages':True})
        self.assertTrue(saved['ignoreDiaryStockShortages'])
        with self.assertRaises(DomainError):
            self.service.save_diary_stock_preference({'expectedVersion':0, 'ignoreDiaryStockShortages':False})
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_target_periods').fetchone()[0], 0)
        legacy = self.service.save_profile(Profile(effectiveDate=day, expectedVersion=saved['version'], calories=2000).model_dump())
        self.assertTrue(legacy['ignoreDiaryStockShortages'])
        updated = self.service.save_diary_stock_preference({'expectedVersion':legacy['version'], 'ignoreDiaryStockShortages':False})
        self.assertFalse(updated['ignoreDiaryStockShortages'])
        self.assertEqual(Decimal(updated['calories']), legacy['calories'])

    def test_diary_shortage_preference_records_full_meals_and_debits_only_available_stock(self):
        day = self.service.today()
        yesterday = day - timedelta(days=1)
        self.receipt('some-stock', 15, str(yesterday))
        body = Log(date=yesterday, meal='breakfast', kind='food', sourceId=self.food['id'], quantity=50).model_dump()
        with self.assertRaises(DomainError) as blocked:
            self.service.log('food', body)
        self.assertEqual(blocked.exception.details['code'], 'diary_stock_shortage')
        self.service.save_diary_stock_preference({'expectedVersion':0, 'ignoreDiaryStockShortages':True})
        food = self.service.log('food', body)
        self.assertEqual(food['shortages'][0]['quantity'], '35')
        repeat = {'sourceDate':yesterday, 'date':day, 'meal':'breakfast', 'allowShortage':False,
                  'entries':[{'entryId':food['entryId'], 'quantity':50}]}
        repeated = self.service.repeat_meal('repeat', repeat)
        self.assertEqual(repeated['entries'][0]['shortages'][0]['quantity'], '50')
        self.assertEqual(self.service.repeat_meal('repeat', repeat), repeated)
        recipe = self.service.log('recipe', Log(date=day, meal='lunch', kind='recipe',
                                  sourceId=self.recipe['versionId'], quantity=1).model_dump())
        self.service.edit_log_quantity('double', recipe['entryId'], {'quantity':2, 'allowShortage':False})
        photo = {'date':day, 'meal':'snack', 'allowShortage':False, 'entries':[{'foodId':self.food['id'],
                 'unit':'g', 'expectedVersion':self.food['version'], 'kind':'food', 'quantity':10, 'consumeInventory':True}]}
        self.service.log_photo('photo', photo)
        plan = self.service.save_plan(dict(date=day, meal='dinner', recipeVersionId=self.recipe['versionId'],
                                           portions=1, status='prepared'))
        self.service.consume_plan('prepared', plan['id'], {'expectedVersion':1, 'allowShortage':False})
        with self.connection() as db:
            diary = self.service.diary(db, day)
            self.assertEqual(diary['nutrients']['kcal'], '840')  # 50 + 100 + 10 + 50 g at 4 kcal/g
            self.assertEqual(len(diary['entries']), 4)
            self.assertTrue(all(entry['nutrients']['stockShortages'] for entry in diary['entries']))
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots').fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT SUM(delta) FROM nutrition_inventory_transactions WHERE delta<0").fetchone()[0], -15000)
        self.service.save_diary_stock_preference({'expectedVersion':1, 'ignoreDiaryStockShortages':False})
        with self.assertRaises(DomainError):
            self.service.log_photo('photo-again', photo)
        with self.assertRaises(DomainError):
            self.service.repeat_meal('repeat-again', repeat)
        with self.connection() as db:
            self.assertEqual(len(self.service.diary(db, day)['entries']), 4)

    def test_future_diary_merges_frozen_plans_once_and_consumes_only_on_confirmation(self):
        day = self.service.today() + timedelta(days=1)
        self.receipt('stock', '200', str(self.service.today()))
        berries = self.service.save_food(Food(name='Berries', source='Label', nutrients={'kcal':100,'fiber':4},
            micronutrients={'Vitamin C':{'value':20,'unit':'mg'}}).model_dump())
        recipe = self.service.save_recipe(Recipe(name='Berries recipe', portions=2,
            ingredients=[{'foodId':berries['id'],'quantity':100}]).model_dump())
        plan = dict(date=day,meal='lunch',recipeVersionId=recipe['versionId'],portions='1')
        first = self.service.save_plan(plan, key='create')
        self.assertEqual(self.service.save_plan(plan, key='create'), first)
        self.service.save_food(Food(name='Changed label', source='New', nutrients={'kcal':900},
            expectedVersion=berries['version']).model_dump(), berries['id'])
        ordinary = self.service.log('food', Log(date=day,meal='lunch',kind='food',
            sourceId=self.food['id'],quantity=25).model_dump())
        with self.connection() as db:
            report = self.service.diary(db,day)
            self.assertEqual(report['nutrients']['kcal'], '150')
            self.assertEqual(report['micronutrients'][0]['value'], '10')
            self.assertEqual(report['recorded']['micronutrients'], [])
            self.assertEqual(len(report['entries']), 2)
            self.assertEqual(self.service.trend_days(db,day,day)[0]['nutrients'], report['nutrients'])
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots').fetchone()[0],200000)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_food_log_entries').fetchone()[0],1)
        self.service.save_plan({**plan,'portions':'2','expectedVersion':1},first['id'])
        options = {'expectedVersion':2,'allowShortage':False}
        with self.assertRaises(DomainError):
            self.service.consume_plan('eat', first['id'], options)
        self.service.today = lambda: day
        with self.assertRaises(DomainError) as shortage:
            self.service.consume_plan('eat', first['id'], options)
        self.assertEqual(shortage.exception.details['code'], 'diary_stock_shortage')
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,day)['nutrients']['kcal'],'200')
            self.assertEqual(db.execute('SELECT status FROM nutrition_meal_plan_entries').fetchone()[0], 'planned')
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_food_log_entries').fetchone()[0],1)
        received = self.service.repo.operation('receipt','berries',{},lambda db,op:self.service.receive(db,op,
            {'foodId':berries['id'],'quantity':150,'location':'fridge','receivedOn':str(day),'cost':None}))
        result = self.service.consume_plan('eat',first['id'],options)
        self.assertEqual(self.service.consume_plan('eat',first['id'],options),result)
        with self.assertRaises(DomainError):
            self.service.save_plan({**plan,'expectedVersion':3,'status':'planned'},first['id'])
        with self.assertRaises(DomainError):
            self.service.consume_plan('another-request',first['id'],options)
        with self.connection() as db:
            report = self.service.diary(db,day)
            self.assertEqual(len(report['entries']),2)
            self.assertNotIn('planHistory',report)
            self.assertEqual(report['nutrients']['kcal'],'200')
            self.assertEqual(report['micronutrients'][0]['value'],'20')
            self.assertEqual(self.service.trend_days(db,day,day)[0]['nutrients'],report['nutrients'])
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots WHERE id=?',(received['lotId'],)).fetchone()[0],50000)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(),[])
        self.service.reverse('remove-food', ordinary['operationId'])

    def test_future_recipe_can_be_repeated_from_the_diary_for_the_same_meal(self):
        day = date(2026, 11, 16)
        later = day + timedelta(days=1)
        plan = dict(date=day,meal='lunch',recipeVersionId=self.recipe['versionId'],portions='1')
        entry = self.service.save_plan(plan)['id']
        with self.connection() as db:
            previous = self.service.previous_meals(db,later,'lunch')
            self.assertEqual(previous[0]['entries'][0]['id'],entry)
            self.assertEqual(self.service.previous_meals(db,later,'dinner'),[])
        body = {'date':later,'meal':'lunch','sourceDate':day,'entries':[{'entryId':entry,'quantity':2}],'allowShortage':False}
        self.assertEqual(self.service.repeat_meal('repeat',body),self.service.repeat_meal('repeat',body))
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,later)['nutrients']['kcal'],'400')
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_inventory_transactions').fetchone()[0],0)

    def test_simultaneous_plan_realization_replay_and_reversal(self):
        from threading import Barrier
        day = self.service.today()
        lot = self.receipt('stock', 200, str(day))['lotId']
        settings = {'expectedVersion': 1, 'allowShortage': False}
        body = dict(date=day, meal='lunch', recipeVersionId=self.recipe['versionId'], portions='1')
        for same_key in (True, False):
            plan = self.service.save_plan(body)['id']
            keys = [plan, plan if same_key else plan+'-second']
            barrier = Barrier(2)
            def eat(key):
                barrier.wait(timeout=3)
                try:
                    return self.service.consume_plan(key, plan, settings)
                except DomainError as exc:
                    return exc.status
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(eat, keys))
            success = next(result for result in results if isinstance(result, dict))
            if same_key:
                self.assertEqual(results, [success, success])
            else:
                self.assertIn(409, results)
            winner = keys[results.index(success)]
            self.assertEqual(self.service.consume_plan(winner, plan, settings), success)
            with self.connection() as db:
                diary = self.service.diary(db, day)
                self.assertEqual(len(diary['entries']), 1)
                self.assertEqual(diary['nutrients']['kcal'], '200')
                op = diary['entries'][0]['operation_id']
                self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots WHERE id=?',(lot,)).fetchone()[0],150000)
            self.service.reverse('undo-'+plan, op)
            with self.connection() as db:
                self.assertEqual(self.service.diary(db, day)['entries'], [])
                self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots WHERE id=?',(lot,)).fetchone()[0],200000)
                self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_two_editors_move_one_plan_preserving_its_recipe_version(self):
        from threading import Barrier
        day = self.service.today()
        body = dict(date=day, meal='lunch', recipeVersionId=self.recipe['versionId'], portions='1')
        plan = self.service.save_plan(body)['id']
        self.service.save_recipe(Recipe(name='Updated recipe',portions='4',expectedVersion=1,
            ingredients=[{'foodId':self.food['id'],'quantity':'100'}],steps=['Mix.']).model_dump(), self.recipe['id'])
        barrier = Barrier(2)
        def edit(portions):
            target = day + timedelta(days=portions)
            barrier.wait(timeout=3)
            try:
                self.service.save_plan({**body,'date':target,'portions':portions,'expectedVersion':1}, plan)
                return True
            except DomainError as exc:
                self.assertEqual(exc.status,409)
                return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(edit, (2,3)))
        self.assertEqual(sum(outcomes),1)
        portions = 2 if outcomes[0] else 3
        with self.connection() as db:
            report = self.service.diary(db,day+timedelta(days=portions))
            self.assertEqual(self.service.diary(db,day)['entries'], [])
            self.assertEqual(report['nutrients']['kcal'],str(portions*200))
            self.assertEqual(report['entries'][0]['plan']['version'],2)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_inventory_transactions').fetchone()[0],0)

    def test_prepared_plan_uses_cooked_stock_and_closed_history_never_adds_nutrients(self):
        day = self.service.today()
        raw = self.receipt('oats', '200', str(day))
        batch = self.service.cook('prepare', Cook(recipeVersionId=self.recipe['versionId'],portions=2,
            location='fridge',asOf=day).model_dump())
        plan = dict(date=day,meal='dinner',recipeVersionId=self.recipe['versionId'],portions='3')
        prepared = self.service.save_plan({**plan,'status':'prepared'})['id']
        skipped = self.service.save_plan({**plan,'status':'skipped'})['id']
        self.service.save_plan({**plan,'status':'consumed'})
        with self.assertRaises(DomainError):
            self.service.consume_plan('eat', prepared, {'expectedVersion':1,'allowShortage':False})
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,day)['nutrients']['kcal'],'600')
        self.service.consume_plan('eat', prepared, {'expectedVersion':1,'allowShortage':True})
        with self.connection() as db:
            report = self.service.diary(db,day)
            self.assertEqual(report['nutrients']['kcal'],'600')
            self.assertEqual({i['plan']['status'] for i in report['planHistory']},{'skipped','consumed'})
            self.assertIn(skipped,[i['id'] for i in report['planHistory']])
            lots = dict(db.execute('SELECT id,quantity FROM nutrition_inventory_lots'))
            self.assertEqual((lots[raw['lotId']],lots[batch['lotId']]),(100000,0))
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(),('ok',))

    def test_delete_plan_preserves_shopping_source_and_checks_version(self):
        from nutrition.routes import create_router
        from nutrition.models import ShoppingCreate
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
            initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='test')
        endpoints = {route.name:route.endpoint for route in create_router(core).routes}
        day = self.service.today()
        plan = dict(date=day, meal='lunch', recipeVersionId=self.recipe['versionId'], portions='2')
        linked = self.service.save_plan(plan)['id']
        endpoints['shopping_create'](ShoppingCreate(start=day, end=day), 'list')
        self.assertTrue(endpoints['plan'](day)['data'][0]['linkedToShopping'])
        with self.assertRaises(HTTPException) as conflict:
            endpoints['delete_plan'](linked, 1)
        self.assertEqual(conflict.exception.status_code, 409)
        self.assertIn('Preskočeno', conflict.exception.detail)
        self.service.save_plan(dict(plan, expectedVersion=1, status='skipped'), linked)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT plan_id FROM nutrition_shopping_sources').fetchall(), [(linked,)])
            self.assertEqual(self.service.shopping(db, day, day), [])
        free = self.service.save_plan(plan)['id']
        self.service.save_plan(dict(plan, expectedVersion=1, portions='3'), free)
        with self.assertRaises(HTTPException) as stale:
            endpoints['delete_plan'](free, 1)
        self.assertEqual(stale.exception.status_code, 409)
        self.assertEqual(endpoints['delete_plan'](free, 2)['data']['id'], free)
        self.assertEqual([p['id'] for p in endpoints['plan'](day)['data']], [linked])

    def test_blank_profile_and_fifo_idempotency(self):
        with self.connection() as db:self.assertEqual(self.service.profile(db),{'version':0})
        self.receipt('late','100','2026-11-14')
        early=self.receipt('early','100','2026-11-13')
        self.assertEqual(early,self.receipt('early','100','2026-11-13'))
        with self.connection() as db:
            allocations,short=self.service.allocate(db,self.food['id'],150000,date(2026,11,14))
            self.assertEqual(allocations[0], {'lotId':early['lotId'], 'quantity':100000});self.assertEqual(short,0)
        with self.assertRaises(DomainError):self.receipt('early','50')

    def test_receipt_cannot_be_used_before_business_date(self):
        self.receipt('stock', '100')
        with self.connection() as db:
            self.assertEqual(self.service.allocate(db, self.food['id'], 1000, date(2026,11,13))[1], 1000)

    def test_portion_cannot_be_consumed_before_preparation(self):
        self.receipt('stock', '100')
        cooked = self.service.cook('cook', Cook(recipeVersionId=self.recipe['versionId'], portions=2,
            location='fridge', asOf='2026-11-14').model_dump())
        with self.assertRaises(DomainError):
            self.service.log('early', Log(date='2026-11-13', meal='lunch', kind='portion',
                sourceId=cooked['lotId'], quantity=1).model_dump())

    def test_dashboard_reports_low_stock(self):
        from nutrition.routes import create_router
        self.service.save_food(Food(name='Oats', source='Test', minimumQuantity=50).model_dump(), self.food['id'])
        self.receipt('stock', '25')
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
            initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='test')
        endpoint = next(r.endpoint for r in create_router(core).routes if r.path=='/api/nutrition/dashboard')
        self.assertEqual(len(endpoint(date(2026,11,14))['data']['lowStock']), 1)

    def test_backdated_prep_uses_backdated_receipt_and_keeps_reversal_dates(self):
        body = {'foodId':self.food['id'],'quantity':'100','location':'pantry',
                'cost':None,'receivedOn':'2026-11-12'}
        self.service.repo.operation('receipt','dated',body,lambda db,op:self.service.receive(db,op,body))
        cook = Cook(recipeVersionId=self.recipe['versionId'], portions=2, location='fridge',
                    asOf='2026-11-13').model_dump()
        batch = self.service.cook('yesterday',cook)
        self.assertEqual(batch,self.service.cook('yesterday',cook))
        log = Log(date='2026-11-13',meal='lunch',kind='portion',sourceId=batch['lotId'],quantity='0.5').model_dump()
        eaten = self.service.log('eat-yesterday',log)
        undo = self.service.reverse('undo-yesterday',eaten['operationId'])
        self.assertEqual(undo,self.service.reverse('undo-yesterday',eaten['operationId']))
        with self.connection() as db:
            portions = self.service.inventory(db,date(2026,11,13))
            self.assertEqual(portions[0]['availableQuantity'],'2')
            dates = db.execute('SELECT DISTINCT event_date FROM nutrition_inventory_transactions WHERE lot_id=?',(batch['lotId'],)).fetchall()
            self.assertEqual(dates,[('2026-11-13',)])

    def test_unknown_receipt_date_is_physical_but_unavailable(self):
        lot = self.receipt('stock','100')
        with self.connection() as db:
            db.execute('UPDATE nutrition_inventory_lots SET available_on=NULL WHERE id=?',(lot['lotId'],))
            db.execute('UPDATE nutrition_inventory_transactions SET event_date=NULL')
            stock = self.service.inventory(db)[0]
            self.assertEqual(stock['quantity'],'100')
            self.assertEqual(stock['availableQuantity'],'0')
            self.assertFalse(stock['dateKnown'])
            self.assertEqual(self.service.allocate(db,self.food['id'],1000,date(2026,11,14))[1],1000)

    def test_scaling_shopping_and_ai_share_available_stock(self):
        from nutrition.routes import create_router
        from nutrition.models import AIPreview
        available = self.receipt('valid','50')
        self.service.save_plan({'date':'2026-11-14','meal':'lunch','recipeVersionId':self.recipe['versionId'],'portions':'2'})
        core = SimpleNamespace(archive_connection=self.connection,iso_today=self.service.today,
            initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='test')
        endpoints = {r.path:r.endpoint for r in create_router(core).routes}
        with self.connection() as db:
            scale = self.service.scale(db,self.recipe,{'portions':2,'asOf':date(2026,11,14)})
            shopping = self.service.shopping(db,date(2026,11,14),date(2026,11,14))
        self.assertEqual(scale['missing'][0]['quantity'],'50')
        self.assertEqual(shopping[0]['available'],'50')
        self.assertEqual(shopping[0]['quantity'],'50')
        preview = endpoints['/api/nutrition/ai/preview'](AIPreview(lotIds=[available['lotId']]))['data']
        self.assertEqual(preview['items'][0]['quantity'],'50')
        with self.assertRaises(DomainError):
            self.service.cook('insufficient',Cook(recipeVersionId=self.recipe['versionId'],portions=2,
                location='fridge',asOf='2026-11-14').model_dump())

    def test_later_positive_correction_cannot_fund_earlier_consumption(self):
        lot = self.receipt('stock','10')
        self.service.today = lambda:date(2026,11,15)
        with self.connection() as db:
            version=db.execute('SELECT version FROM nutrition_inventory_lots WHERE id=?',(lot['lotId'],)).fetchone()[0]
        self.service.lot_change('adjustment','correct',{'lotId':lot['lotId'],'quantity':100,'expectedVersion':version,'reason':'Count'})
        with self.connection() as db:
            self.assertEqual(self.service.allocate(db,self.food['id'],50000,date(2026,11,14))[1],40000)
            self.assertEqual(self.service.allocate(db,self.food['id'],50000,date(2026,11,15))[1],0)

    def test_cooking_partial_consumption_snapshot_and_reverse(self):
        self.receipt('stock','100')
        request=Cook(recipeVersionId=self.recipe['versionId'],portions='2',location='fridge',asOf='2026-11-14').model_dump()
        cooked=self.service.cook('cook',request)
        self.assertEqual(cooked,self.service.cook('cook',request))
        entry=Log(date='2026-11-14',meal='lunch',kind='portion',sourceId=cooked['lotId'],quantity='0.5').model_dump()
        logged=self.service.log('eat',entry)
        self.assertEqual(logged,self.service.log('eat',entry))
        with self.connection() as db:
            diary=self.service.diary(db,date(2026,11,14))
            self.assertEqual(Decimal(diary['nutrients']['kcal']),Decimal(100))
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots WHERE id=?',(cooked['lotId'],)).fetchone()[0],1500)
        with self.assertRaises(DomainError):self.service.reverse('unsafe',cooked['operationId'])
        self.service.reverse('undo',logged['operationId'])
        with self.connection() as db:self.assertEqual(self.service.diary(db,date(2026,11,14))['entries'],[])

    def test_failure_rolls_back_all_raw_consumption(self):
        self.receipt('stock','20')
        request=Cook(recipeVersionId=self.recipe['versionId'],portions='2',location='fridge',asOf='2026-11-14').model_dump()
        with self.assertRaises(DomainError):self.service.cook('cook',request)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],20000)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_prep_batches').fetchone()[0],0)

    def prep_endpoint(self):
        from nutrition.routes import create_router
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
            initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='test')
        return next(r.endpoint for r in create_router(core).routes if r.path=='/api/nutrition/prep/preview')

    def optional_recipe(self):
        return self.service.save_recipe(Recipe(name='Optional oats', portions=1, minutes=5,
            ingredients=[{'foodId':self.food['id'],'quantity':10},
                         {'foodId':self.food['id'],'quantity':5,'optional':True}],
            steps=['Mix.']).model_dump())

    def cooking_body(self, recipe=None, portions=1):
        return Cook(recipeVersionId=(recipe or self.recipe)['versionId'], portions=portions,
            location='fridge', asOf='2026-11-14').model_dump()

    def test_prep_preview_requires_explicit_optional_selection(self):
        recipe = self.optional_recipe()
        self.receipt('stock','100')
        preview = self.prep_endpoint()(Cook.model_validate(self.cooking_body(recipe)))['data']
        self.assertFalse(preview['feasible'])

    def test_optional_exclusion_commits_the_preview_nutrients(self):
        recipe = self.optional_recipe()
        self.receipt('stock','100')
        body = self.cooking_body(recipe) | {'optionalIngredientPositions':[]}
        preview = self.prep_endpoint()(Cook.model_validate(body))['data']
        self.assertEqual(preview['nutrients']['kcal'],'40')
        self.service.cook('optional',body)
        with self.connection() as db:
            snap=json.loads(db.execute('SELECT snapshot_json FROM nutrition_prep_batches').fetchone()[0])
            self.assertEqual(snap['nutrients'],preview['nutrients'])

    def test_prep_rejects_positive_scaled_quantity_below_minimum(self):
        recipe = self.service.save_recipe(Recipe(name='Tiny', portions=100, minutes=1,
            ingredients=[{'foodId':self.food['id'],'quantity':'0.01'}],steps=['Mix.']).model_dump())
        preview = self.prep_endpoint()(Cook.model_validate(self.cooking_body(recipe)))['data']
        self.assertFalse(preview['feasible'])
        with self.assertRaises(DomainError):
            self.service.cook('tiny',self.cooking_body(recipe))
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_prep_batches').fetchone()[0],0)

    def test_tiny_commit_cannot_create_batch_without_raw_consumption(self):
        recipe = self.service.save_recipe(Recipe(name='Tiny', portions=100, minutes=1,
            ingredients=[{'foodId':self.food['id'],'quantity':'0.01'}],steps=['Mix.']).model_dump())
        with self.assertRaises(DomainError):
            self.service.cook('tiny',self.cooking_body(recipe))

    def test_cooking_optional_inclusion_and_scaled_mass_cost_match_consumption(self):
        recipe = self.optional_recipe()
        data={'foodId':self.food['id'],'quantity':100,'location':'pantry','cost':'10'}
        self.service.repo.operation('receipt','priced',data,lambda db,op:self.service.receive(db,op,data))
        body=self.cooking_body(recipe,3) | {'optionalIngredientPositions':[1],'cookedMass':Decimal(150)}
        with self.connection() as db:preview=self.service.preview_cook(db,body)
        self.assertEqual(preview['nutrients'],{'kcal':'180','protein':'4.5','carbs':'27','fat':'3.6','fiber':'2.25',
                                              'sugars':None,'addedSugars':None,'saturatedFat':None})
        self.assertEqual(preview['cost'],'4.5')
        self.assertEqual(preview['massPerPortion'],'50')
        self.assertEqual(sum(Decimal(a['quantity']) for a in preview['allocations']),Decimal(45))
        cooked=self.service.cook('cook',body | {'previewToken':preview['previewToken']})
        with self.connection() as db:
            snap=json.loads(db.execute('SELECT snapshot_json FROM nutrition_prep_batches').fetchone()[0])
            self.assertEqual(snap['nutrients'],preview['nutrients'])
            self.assertEqual(db.execute("SELECT SUM(delta) FROM nutrition_inventory_transactions WHERE reason='cooking'").fetchone()[0],-45000)
        self.service.log('eat',Log(date='2026-11-14',meal='lunch',kind='portion',sourceId=cooked['lotId'],quantity=1).model_dump())
        with self.connection() as db:self.assertEqual(self.service.diary(db,date(2026,11,14))['nutrients']['kcal'],'60')

    def test_cooking_preview_availability_aggregates_ingredients(self):
        recipe = self.optional_recipe()
        self.receipt('available','30')
        body=self.cooking_body(recipe,3) | {'optionalIngredientPositions':[1]}
        preview=self.prep_endpoint()(Cook.model_validate(body))['data']
        self.assertFalse(preview['feasible'])
        self.assertEqual(preview['ingredientAvailability'], [{
            'foodId':self.food['id'], 'name':self.food['name'], 'unit':'g',
            'required':'45', 'available':'30', 'missing':'15',
        }])
        self.assertEqual(preview['missing'][0]['quantity'],'15')

    def test_changed_inventory_requires_refresh_even_when_stock_is_still_sufficient(self):
        self.receipt('stock','200')
        body=self.cooking_body()
        with self.connection() as db:preview=self.service.preview_cook(db,body)
        self.receipt('new','10')
        with self.assertRaises(DomainError) as error:self.service.cook('changed',body | {'previewToken':preview['previewToken']})
        self.assertEqual(error.exception.status,409)
        self.assertEqual(error.exception.details['code'],'preview_changed')
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_prep_batches').fetchone()[0],0)
            self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],210000)

    def test_preview_and_commit_missing_and_invalid_dates_agree(self):
        for body in (self.cooking_body(), self.cooking_body() | {'asOf':'2026-11-15'}):
            with self.connection() as db:preview=self.service.preview_cook(db,body)
            self.assertFalse(preview['feasible'])
            with self.assertRaises(DomainError) as error:self.service.cook('invalid',body)
            self.assertEqual(error.exception.details['currentPreview']['issues'],preview['issues'])

    def test_concurrent_same_preview_and_same_key_are_idempotent(self):
        self.receipt('stock','200')
        body=self.cooking_body()
        with self.connection() as db:preview=self.service.preview_cook(db,body)
        body |= {'previewToken':preview['previewToken']}
        with ThreadPoolExecutor(2) as pool:results=list(pool.map(lambda _:self.service.cook('same',body),range(2)))
        self.assertEqual(results[0],results[1])
        with self.connection() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_prep_batches').fetchone()[0],1)

    def test_concurrent_different_keys_cannot_commit_one_preview_twice(self):
        self.receipt('stock','200')
        body=self.cooking_body()
        with self.connection() as db:preview=self.service.preview_cook(db,body)
        body |= {'previewToken':preview['previewToken']}
        def cook(key):
            try:self.service.cook(key,body);return True
            except DomainError:return False
        with ThreadPoolExecutor(2) as pool:results=list(pool.map(cook,['one','two']))
        self.assertEqual(sum(results),1)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_prep_batches').fetchone()[0],1)
            self.assertEqual(db.execute("SELECT SUM(quantity) FROM nutrition_inventory_lots WHERE food_id IS NOT NULL").fetchone()[0],150000)

    def test_cooking_rolls_back_after_first_real_deduction(self):
        self.receipt('early','50')
        self.receipt('late','50')
        original=self.service.change
        deductions=[]
        def fail(db,op,lot,delta,reason,event_date=None):
            if reason=='cooking':
                deductions.append(delta)
                if len(deductions)==2:raise DomainError('Synthetic failure')
            return original(db,op,lot,delta,reason,event_date)
        with patch.object(self.service,'change',side_effect=fail), self.assertRaises(DomainError):
            self.service.cook('rollback',self.cooking_body(portions=2))
        self.assertEqual(deductions,[-50000,-50000])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],100000)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_operations WHERE operation_type=?',('cook',)).fetchone()[0],0)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_prep_batches').fetchone()[0],0)
        self.service.cook('rollback',self.cooking_body(portions=2))

    def test_cooking_uses_displayed_rounded_quantities_for_nutrition(self):
        self.receipt('stock','100')
        recipe=self.service.save_recipe(Recipe(name='Thirds',portions=3,minutes=1,
            ingredients=[{'foodId':self.food['id'],'quantity':100}],steps=['Mix.']).model_dump())
        with self.connection() as db:preview=self.service.preview_cook(db,self.cooking_body(recipe))
        self.assertEqual(preview['ingredients'][0]['quantity'],'33.333')
        self.assertEqual(preview['nutrients']['kcal'],'133.332')
        self.assertTrue(preview['warnings'])
        self.service.cook('rounded',self.cooking_body(recipe) | {'previewToken':preview['previewToken']})
        with self.connection() as db:
            self.assertEqual(db.execute("SELECT SUM(delta) FROM nutrition_inventory_transactions WHERE reason='cooking'").fetchone()[0],-33333)

    def test_legacy_cook_request_hash_is_preserved(self):
        self.receipt('stock','100')
        old_body={k:v for k,v in self.cooking_body().items() if k not in ('previewToken','optionalIngredientPositions')}
        first=self.service.cook('old-key',old_body)
        self.assertEqual(self.service.cook('old-key',self.cooking_body()),first)

    def test_scaling_duplicate_ingredients_and_unknown_values(self):
        self.receipt('stock','50')
        with self.connection() as db:
            result=self.service.scale(db,self.recipe,{'byInventory':True,'asOf':date(2026,11,14)})
            self.assertEqual(Decimal(result['portions']),Decimal(1))
        unknown=self.service.save_food(Food(name='Unknown',source='Manual').model_dump())
        self.assertIsNone(unknown['nutrients']['kcal'])

    def test_garmin_total_is_not_active_plus_total(self):
        result=energy_context({'date':'2026-11-14','normalized':{'dailySummary':{'activeCalories':500,'totalCalories':2300,'previousDayRestingCalories':2100}},'sources':{'dailySummaries':{'ok':True}}},date(2026,11,14))
        self.assertEqual(result['totalCalories'],2300);self.assertEqual(result['localEstimate'],2600)

    def test_energy_lists_selected_workouts_without_changing_daily_active_calories(self):
        run = {'id': 12, 'date': '2026-11-14 08:00:00', 'name': 'Trčanje', 'type': 'running',
               'activeCalories': 403, 'calories': 440}
        bike = {'id': 13, 'date': '2026-11-14 18:00:00', 'type': 'indoor_cycling', 'calories': 300}
        result = energy_context({
            'date': '2026-11-14',
            'normalized': {'dailySummary': {'activeCalories': 500}, 'activitiesOnDate': [
                run, run, bike, {**bike, 'id': 14, 'isSauna': True, 'type': 'indoor_cardio'}, {**run, 'id': 11, 'date': '2026-11-13'},
            ]},
            'sources': {'activities': {'ok': True, 'partial': True}},
        }, date(2026, 11, 14))
        self.assertEqual(result['activeCalories'], 500)
        self.assertEqual(result['workoutStatus'], 'partial')
        self.assertEqual(result['workouts'], [
            {'name': 'Trčanje', 'type': 'running', 'activeCalories': 403, 'calories': 440},
            {'name': None, 'type': 'indoor_cycling', 'activeCalories': None, 'calories': 300},
            {'name': None, 'type': 'indoor_cardio', 'activeCalories': None, 'calories': 300, 'isSauna': True},
        ])

    def test_plan_does_not_consume_stock_and_shopping_consolidates(self):
        self.receipt('stock','60')
        for day in ('2026-11-15','2026-11-16'):
            self.service.save_plan({'date':day,'meal':'lunch','recipeVersionId':self.recipe['versionId'],'portions':'2','expectedVersion':1})
        with self.connection() as db:
            items=self.service.shopping(db,date(2026,11,15),date(2026,11,16))
            self.assertEqual(len(items),1);self.assertEqual(Decimal(items[0]['quantity']),140)
            self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],60000)

    def test_recipe_nutrition_version_is_immutable(self):
        food=Food(name='Revised',source='New synthetic label',nutrients={'kcal':'800'}).model_dump()
        self.service.save_food(food,self.food['id'])
        with self.connection() as db:
            recipe=self.service.recipe(db,self.recipe['id'])
            self.assertEqual(Decimal(recipe['perPortion']['kcal']),200)

    def import_usda(self, nutrient_rows, data_type='Foundation'):
        from nutrition.routes import create_router
        from nutrition.models import FoodImport
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
                               initialize_archive=lambda:None, ENV={'USDA_API_KEY':'synthetic'},
                               OPENAI_API_KEY='', OPENAI_LAB_MODEL='synthetic')
        endpoint = next(r.endpoint for r in create_router(core).routes if r.path.endswith('/food-imports'))
        payload = {'fdcId':123, 'description':'Synthetic USDA', 'dataType':data_type, 'foodNutrients':nutrient_rows}
        with patch('nutrition.providers.usda.urlopen', return_value=BytesIO(json.dumps(payload).encode())):
            return endpoint(FoodImport(sourceId=123, state='dry', confirmed=True))['data']

    def test_usda_reviewed_create_preserves_source_and_requires_duplicate_consent(self):
        from nutrition.routes import create_router
        from pydantic import ValidationError
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
            initialize_archive=lambda:None, ENV={'USDA_API_KEY':'synthetic'},
            OPENAI_API_KEY='', OPENAI_LAB_MODEL='synthetic')
        routes = create_router(core).routes
        preview = next(r.endpoint for r in routes if r.path.endswith('/preview') and 'food-imports' in r.path)
        create = next(r.endpoint for r in routes if r.path.endswith('/foods') and 'POST' in r.methods)
        detail = {'fdcId':123, 'description':'Synthetic oats', 'dataType':'Branded', 'foodNutrients':[
            {'nutrient':{'id':1008,'unitName':'kcal'},'amount':300},
            {'nutrient':{'id':1089,'name':'Iron, Fe','unitName':'MG'},'amount':4}]}
        with patch('nutrition.providers.usda.urlopen', return_value=BytesIO(json.dumps(detail).encode())) as fetch:
            draft = preview(123)['data']
            self.assertIn('/food/123?', fetch.call_args.args[0])
        with self.connection() as db:
            self.assertEqual(len(self.service.foods(db)),1)
        self.assertIsNone(draft['nutrients']['fiber'])
        self.assertEqual(draft['nutritionData']['carbDefinition'],'unknown')
        self.assertEqual(draft['micronutrients']['Iron, Fe'],{'value':'4','unit':'mg'})
        self.assertFalse(draft['allergensKnown'])
        self.assertEqual(draft['state'],'label')
        draft.update(name='Zobene pahuljice',state='dry')
        draft['nutrients']['kcal']='313'
        for unit in ['ml','piece']:
            with self.assertRaises(ValidationError):
                Food(**{**draft, 'unit':unit})
            self.assertEqual(Food(**{**draft,'unit':unit,'gramsPerUnit':'12'}).nutrients.kcal,313)
        body=Food(**draft)
        first=create(body,False,'review-1')['data']
        self.assertEqual(first,create(body,False,'review-1')['data'])
        with self.assertRaises(DomainError):
            self.service.reverse('invalid-inventory-undo', first['operationId'])
        self.assertEqual(first['nutritionData']['usda']['nutrients']['kcal'],'300')
        self.assertEqual(first['nutritionData']['originalValues'][0]['value'],'300')
        self.assertEqual(first['nutrients']['kcal'],'313')
        self.assertEqual(first['nutritionData']['usda']['description'],'Synthetic oats')
        self.assertEqual(first['name'],'Zobene pahuljice')
        with self.assertRaises(HTTPException) as conflict:
            create(body,False,'review-2')
        self.assertEqual(conflict.exception.status_code,409)
        self.assertNotEqual(first['id'],create(body,True,'review-3')['data']['id'])
        with self.connection() as db:
            self.assertEqual(len(self.service.foods(db)),3)
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_inventory_lots').fetchone()[0],0)
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_food_log_entries').fetchone()[0],0)

    def test_usda_bad_detail_and_failed_search_leave_catalog_intact(self):
        from nutrition.routes import create_router
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
            initialize_archive=lambda:None, ENV={'USDA_API_KEY':'synthetic'},
            OPENAI_API_KEY='', OPENAI_LAB_MODEL='synthetic')
        routes=create_router(core).routes
        search=next(r.endpoint for r in routes if r.path.endswith('/food-search'))
        preview=next(r.endpoint for r in routes if 'food-imports/' in r.path)
        for payload in [{}, {'fdcId':999,'description':'Wrong food','foodNutrients':[]}, []]:
            with patch('nutrition.providers.usda.urlopen',return_value=BytesIO(json.dumps(payload).encode())):
                with self.assertRaises(HTTPException) as error:
                    preview(123)
                self.assertEqual(error.exception.status_code,422)
        from urllib.parse import parse_qs, urlsplit
        hit = {'fdcId':123, 'description':'Oats', 'dataType':'Branded', 'brandOwner':'Test brand'}
        with patch('nutrition.providers.usda.urlopen',side_effect=[BytesIO(json.dumps({'foods':[hit]}).encode()), TimeoutError()]) as network:
            result=search('rolled oats')['data'][0]
            self.assertEqual((result['sourceId'],result['dataType'],result['brand']),('123','Branded','Test brand'))
            self.assertEqual(network.call_count,2)
            query=parse_qs(urlsplit(network.call_args_list[0].args[0]).query)
            self.assertEqual(set(query),{'query','pageSize','api_key'})
            self.assertEqual(query['query'],['rolled oats'])
        with patch('nutrition.providers.usda.urlopen',side_effect=TimeoutError):
            with self.assertRaises(HTTPException) as error:
                search('rolled oats')
            self.assertEqual(error.exception.status_code,503)
        with patch('nutrition.providers.usda.urlopen',return_value=BytesIO(b'{}')):
            with self.assertRaises(HTTPException) as error:
                search('rolled oats')
            self.assertEqual(error.exception.status_code,502)
        with self.connection() as db:
            self.assertEqual(len(self.service.foods(db)),1)

    def test_usda_energy_methods_are_supported(self):
        for nutrient_id in (1008, 2047, 2048):
            with self.subTest(nutrient_id=nutrient_id):
                food = self.import_usda([{'nutrient':{'id':nutrient_id,'unitName':'kcal'},'amount':350}])
                self.assertEqual(food['nutrients']['kcal'], '350')

    def test_usda_total_carbs_and_unknown_carbs_are_not_compared_as_eu(self):
        food = self.import_usda([
            {'nutrient':{'id':1005,'unitName':'g'},'amount':70},
            {'nutrient':{'id':1079,'unitName':'g'},'amount':10},
        ])
        self.assertEqual(food['nutrients']['carbs'], '70')
        self.assertEqual(food['comparableNutrients']['carbs'], '60')
        self.assertEqual(food['carbComparison'], 'estimated')
        with self.connection() as db:
            unknown = self.service.food(db, self.food['id'])
        self.assertIsNone(unknown['comparableNutrients']['carbs'])

    def test_eu_carbs_do_not_subtract_fiber_or_recalculate_energy(self):
        food = self.service.save_food(Food(name='EU label', state='cooked', source='EU package',
            nutrients={'kcal':123, 'carbs':20, 'fiber':5, 'protein':3, 'fat':2},
            nutritionData={'carbDefinition':'eu_available', 'energyMethod':'declared'}).model_dump())
        self.assertEqual(food['comparableNutrients']['carbs'], '20')
        self.assertEqual(food['nutrients']['kcal'], '123')
        self.assertEqual(food['carbComparison'], 'exact')
        self.assertEqual(food['nutritionData']['state'], 'cooked')
        self.assertEqual(food['nutritionData']['normalizedUnits']['carbs'], 'g')
        observations = food['nutritionData']['originalValues']
        self.assertEqual(next(v['value'] for v in observations if v['nutrientId']=='carbs'), '20')

    def test_incomplete_ambiguous_and_invalid_fiber_disable_comparison(self):
        for data_type, fiber in [('Branded',10), ('Unspecified',10), ('Foundation',None), ('Foundation',80)]:
            with self.subTest(data_type=data_type, fiber=fiber):
                food = self.import_usda([
                    {'nutrient':{'id':1005,'unitName':'g'},'amount':70},
                    {'nutrient':{'id':1079,'unitName':'g'},'amount':fiber},
                ], data_type)
                self.assertEqual(food['nutrients']['carbs'], '70')
                self.assertIsNone(food['comparableNutrients']['carbs'])
                self.assertEqual(food['carbComparison'], 'unavailable')

    def test_usda_units_original_precision_and_deterministic_energy_selection(self):
        observations = [
            {'nutrient':{'id':1008,'unitName':'kcal'},'amount':301},
            {'nutrient':{'id':2047,'unitName':'kcal'},'amount':302},
            {'nutrient':{'id':2048,'unitName':'kJ'},'amount':'1267.752'},
            {'nutrient':{'id':1005,'unitName':'mg'},'amount':'70000.12345'},
            {'nutrient':{'id':1079,'unitName':'g'},'amount':10},
            {'nutrient':{'id':9999,'unitName':'unsupported'},'amount':2},
        ]
        food = self.import_usda(list(reversed(observations)))
        self.assertEqual(food['nutrients']['kcal'], '303')
        self.assertEqual(food['nutritionData']['energyMethod'], 'atwater_specific')
        self.assertEqual(food['nutrients']['carbs'], '70')
        original = {v['nutrientId']:v for v in food['nutritionData']['originalValues']}
        self.assertEqual(original['1005']['value'], '70000.12345')
        self.assertEqual(original['1005']['unit'], 'mg')
        self.assertEqual(original['9999']['unit'], 'unsupported')
        branded = self.import_usda(observations, 'Branded')
        self.assertEqual(branded['nutrients']['kcal'], '301')
        self.assertEqual(branded['nutritionData']['energyMethod'], 'usda_1008')

    def test_conflicting_duplicate_usda_values_remain_unknown(self):
        food = self.import_usda([
            {'nutrient':{'id':1005,'unitName':'g'},'amount':70},
            {'nutrient':{'id':1005,'unitName':'g'},'amount':71},
            {'nutrient':{'id':1079,'unitName':'g'},'amount':10},
        ])
        self.assertIsNone(food['nutrients']['carbs'])
        self.assertIsNone(food['comparableNutrients']['carbs'])
        self.assertEqual(len(food['nutritionData']['originalValues']), 3)

    def test_comparable_daily_targets_and_frozen_normalization(self):
        imported = self.import_usda([
            {'nutrient':{'id':2048,'unitName':'kcal'},'amount':350},
            {'nutrient':{'id':1005,'unitName':'g'},'amount':70},
            {'nutrient':{'id':1079,'unitName':'g'},'amount':10},
        ])
        recipe = self.service.save_recipe(Recipe(name='Normalized', portions=2, minutes=5,
            ingredients=[{'foodId':imported['id'],'quantity':100}], steps=['Mix.']).model_dump())
        self.assertEqual(recipe['perPortionComparable']['carbs'], '30')
        self.service.save_profile(Profile(effectiveDate='2026-11-14', carbs=200).model_dump())
        self.service.log('normalized-log', Log(date='2026-11-14', meal='lunch', kind='recipe',
            sourceId=recipe['versionId'], quantity=1, consumeInventory=False).model_dump())
        with self.connection() as db:
            frozen = db.execute('SELECT snapshot_json FROM nutrition_food_log_entries').fetchone()[0]
            diary = self.service.diary(db, date(2026,11,14))
        self.assertEqual(diary['targets']['carbs'], '200')
        self.assertEqual(diary['comparableNutrients']['carbs'], '30')
        self.assertEqual(diary['nutrients']['carbs'], '35')
        self.assertEqual(diary['carbComparison'], 'estimated')
        self.service.save_food(Food(name='Changed', source='New EU label',
            nutrients={'kcal':800,'carbs':20}, nutritionData={'carbDefinition':'eu_available'}).model_dump(), imported['id'])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT snapshot_json FROM nutrition_food_log_entries').fetchone()[0], frozen)
            same = self.service.recipe(db, recipe['id'])
        self.assertEqual(same['perPortionComparable']['carbs'], '30')
        self.assertEqual(same['perPortion']['kcal'], '175')
        self.assertEqual(same['ingredientSources'][0]['nutritionData']['energyMethod'], 'atwater_specific')

    def test_legacy_recipe_batch_and_diary_preserve_values_without_semantic_guess(self):
        self.receipt('stock', '100')
        # Simulate food snapshots made before metadata existed.
        with self.connection() as db:
            raw = json.loads(db.execute('SELECT food_snapshot_json FROM nutrition_recipe_ingredients').fetchone()[0])
            for key in ('nutritionData', 'comparableNutrients', 'carbComparison'):
                raw.pop(key, None)
            db.execute('UPDATE nutrition_recipe_ingredients SET food_snapshot_json=?', (json.dumps(raw),))
        body = Cook(recipeVersionId=self.recipe['versionId'], portions=2, location='fridge',
                    asOf='2026-11-14').model_dump()
        cooked = self.service.cook('cook', body)
        self.service.log('eat', Log(date='2026-11-14', meal='lunch', kind='portion',
            sourceId=cooked['lotId'], quantity='0.5').model_dump())
        with self.connection() as db:
            diary = self.service.diary(db, date(2026,11,14))
        self.assertEqual(diary['nutrients']['kcal'], '100')
        self.assertEqual(diary['nutrients']['carbs'], '15')
        self.assertIsNone(diary['comparableNutrients']['carbs'])
        self.assertEqual(diary['carbComparison'], 'unavailable')

    def test_batch_and_partial_diary_keep_recipe_declaration(self):
        original = self.food
        replacement = Food(name='Revised oats', source='Replacement label', sourceId='label-B',
                           nutrients={'kcal':800, 'protein':20, 'carbs':30, 'fat':40, 'fiber':2})
        self.service.save_food(replacement.model_dump(), original['id'])
        self.receipt('stock', '100')
        body = Cook(recipeVersionId=self.recipe['versionId'], portions=2, location='fridge',
                    asOf='2026-11-14').model_dump()
        batch = self.service.cook('cook', body)
        self.assertEqual(batch, self.service.cook('cook', body))
        with self.connection() as db:
            snapshot = json.loads(db.execute('SELECT snapshot_json FROM nutrition_prep_batches').fetchone()[0])
        self.assertEqual(snapshot['nutrients'], original['nutrients'])
        self.assertEqual(snapshot['nutritionVersionIds'], [original['nutritionVersionId']])
        source = snapshot['ingredientSources'][0]
        self.assertEqual(source['foodVersion'], original['version'])
        self.assertEqual(source['nutritionVersionId'], original['nutritionVersionId'])
        self.assertEqual(source['sourceId'], original['sourceId'])
        self.assertEqual(source['source'], original['source'])
        entry = Log(date='2026-11-14', meal='lunch', kind='portion',
                    sourceId=batch['lotId'], quantity='0.5').model_dump()
        logged = self.service.log('eat', entry)
        self.assertEqual(logged, self.service.log('eat', entry))
        self.service.save_food(replacement.model_dump() | {'expectedVersion':2}, original['id'])
        with self.connection() as db:
            diary = self.service.diary(db, date(2026,11,14))
            self.assertEqual(diary['nutrients'], {'kcal':'100','protein':'2.5','carbs':'15','fat':'2','fiber':'1.25',
                                                 'sugars':None,'addedSugars':None,'saturatedFat':None})
            self.assertEqual(diary['entries'][0]['nutrients']['provenance']['ingredientSources'], [source])
        undo = self.service.reverse('undo', logged['operationId'])
        self.assertEqual(undo, self.service.reverse('undo', logged['operationId']))
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots WHERE id=?', (batch['lotId'],)).fetchone()[0], 2000)
            archived = json.loads(db.execute('SELECT snapshot_json FROM nutrition_food_log_entries WHERE voided=1').fetchone()[0])
            self.assertEqual(archived['provenance']['ingredientSources'], [source])

    def test_legacy_batch_and_diary_resolve_sources_without_rewriting_rows(self):
        self.receipt('stock', '100')
        changed = self.service.save_food(Food(name='Updated oats', source='Replacement',
                                              sourceId='label-B').model_dump(), self.food['id'])
        batch = self.service.cook('cook', Cook(recipeVersionId=self.recipe['versionId'], portions=2,
                                  asOf='2026-11-14', location='fridge').model_dump())
        portion = Log(date='2026-11-14', meal='lunch', kind='portion',
                      sourceId=batch['lotId'], quantity='0.5').model_dump()
        self.service.log('old-entry', portion)
        with self.connection() as db:
            batch_json = json.loads(db.execute('SELECT snapshot_json FROM nutrition_prep_batches').fetchone()[0])
            del batch_json['ingredientSources']
            batch_json['nutritionVersionIds'] = [changed['nutritionVersionId']]
            old_batch = json.dumps(batch_json)
            db.execute('UPDATE nutrition_prep_batches SET snapshot_json=?', (old_batch,))
            entry_json = json.loads(db.execute('SELECT snapshot_json FROM nutrition_food_log_entries').fetchone()[0])
            del entry_json['provenance']['ingredientSources']
            old_entry = json.dumps(entry_json)
            db.execute('UPDATE nutrition_food_log_entries SET snapshot_json=?', (old_entry,))

        self.service.log('new-entry', portion)
        with self.connection() as db:
            projected = json.loads(self.service.batches(db)[0]['snapshot_json'])
            self.assertEqual(projected['nutritionVersionIds'], [self.food['nutritionVersionId']])
            entries = self.service.diary(db, date(2026,11,14))['entries']
            self.assertEqual(len(entries), 2)
            for entry in entries:
                snap = entry['nutrients']
                self.assertEqual(snap['kcal'], '100')
                self.assertEqual(snap['provenance']['ingredientSources'], projected['ingredientSources'])
                self.assertEqual(snap['provenance']['ingredientSources'][0]['sourceId'], 'label-A')
            self.assertEqual(db.execute('SELECT snapshot_json FROM nutrition_prep_batches').fetchone()[0], old_batch)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_food_log_entries WHERE snapshot_json=?',
                                        (old_entry,)).fetchone()[0], 1)

    def test_ingredient_sources_follow_positions_and_recipe_versions(self):
        other = self.service.save_food(Food(name='Other', source='Manual').model_dump())
        ingredients = [{'foodId':item['id'], 'quantity':10} for item in (other, self.food, other)]
        body = Recipe(name='Two foods', portions=1, minutes=2, steps=['Mix'], ingredients=ingredients)
        old = self.service.save_recipe(body.model_dump())
        body.ingredients = list(reversed(body.ingredients[:2]))
        revised = self.service.save_recipe(body.model_dump(), old['id'])
        self.service.log('recipe-entry', Log(date='2026-11-14', meal='lunch', kind='recipe',
                         sourceId=old['versionId'], quantity=1, consumeInventory=False).model_dump())
        with self.connection() as db:
            snapshot = self.service.diary(db, date(2026,11,14))['entries'][0]['nutrients']
        self.assertIsNone(snapshot['kcal'])
        sources = snapshot['provenance']['ingredientSources']
        self.assertEqual([s['foodId'] for s in sources], [other['id'], self.food['id'], other['id']])
        self.assertEqual([s['sourceId'] for s in sources], [None, 'label-A', None])
        self.assertEqual(snapshot['provenance']['recipeVersionId'], old['versionId'])
        self.assertNotEqual(old['versionId'], revised['versionId'])

    def test_parallel_consumption_never_goes_negative(self):
        self.receipt('stock','100')
        body=Log(date='2026-11-14',meal='lunch',kind='food',sourceId=self.food['id'],quantity='100',consumeInventory=True).model_dump()
        def consume(key):
            try:self.service.log(key,body);return True
            except DomainError:return False
        with ThreadPoolExecutor(2) as pool:result=list(pool.map(consume,['a','b']))
        self.assertEqual(sum(result),1)
        with self.connection() as db:self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],0)

    def test_unknown_units_do_not_invent_nutrition(self):
        food=self.service.save_food(Food(name='Liquid',unit='ml',source='Synthetic',nutrients={'kcal':'100'}).model_dump())
        self.service.log('unknown-density',Log(date='2026-11-14',meal='snack',kind='food',sourceId=food['id'],quantity='100',consumeInventory=False).model_dump())
        with self.connection() as db:self.assertIsNone(self.service.diary(db,date(2026,11,14))['nutrients']['kcal'])

    def test_profile_effective_dates_and_conflicts(self):
        body=Profile(effectiveDate='2026-11-14',calories='2200',carbs='200',fiber='25.5').model_dump()
        self.service.save_profile(body)
        with self.assertRaises(DomainError):self.service.save_profile(body)
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,date(2026,11,13))['targets'],{})
            self.assertEqual(self.service.diary(db,date(2026,11,14))['targets']['calories'],'2200')
        self.service.save_profile({**body,'effectiveDate':date(2026,11,15),'expectedVersion':1,'fiber':None})
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,date(2026,11,14))['targets']['fiber'],'25.5')
            self.assertIsNone(self.service.diary(db,date(2026,11,15))['targets']['fiber'])

    def test_cook_reversal_after_reversed_consumption(self):
        self.receipt('stock','100')
        cooked=self.service.cook('cook',Cook(recipeVersionId=self.recipe['versionId'],portions='2',location='fridge',asOf='2026-11-14').model_dump())
        eaten=self.service.log('eat',Log(date='2026-11-14',meal='lunch',kind='portion',sourceId=cooked['lotId'],quantity='0.5').model_dump())
        self.service.reverse('undo-eat',eaten['operationId']);self.service.reverse('undo-cook',cooked['operationId'])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots WHERE food_id IS NOT NULL').fetchone()[0],100000)
            self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots WHERE batch_id IS NOT NULL').fetchone()[0],0)

    def test_photo_diary_atomic_replay_edit_and_stock(self):
        from nutrition.models import PhotoLog

        self.receipt('photo-stock', 80)
        body = PhotoLog(date='2026-11-14', meal='lunch', entries=[
            {'kind':'food','foodId':self.food['id'],'unit':'g','quantity':100,'expectedVersion':self.food['version'],'consumeInventory':True},
            {'kind':'estimate','name':'Nepoznato jelo','quantity':120,'kcal':180,'carbs':24,'fat':0,
             'micronutrients':[{'name':'Iron, Fe','unit':'mg','value':2}] },
        ]).model_dump()
        with self.assertRaises(DomainError) as shortage:
            self.service.log_photo('declined', body)
        self.assertEqual(shortage.exception.details['shortages'][0]['quantity'], '20')
        with self.assertRaises(DomainError):
            self.service.log_photo('missing', {**body, 'entries':[
                {**body['entries'][0], 'quantity':20},
                {**body['entries'][0], 'foodId':'missing'},
            ]})
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,self.service.today())['entries'], [])
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '80')
        body['allowShortage'] = True
        result = self.service.log_photo('confirmed-photo', body)
        self.assertEqual(self.service.log_photo('confirmed-photo', body), result)
        estimate = result['entries'][1]
        fixed = self.service.edit_log_quantity('photo-edit', estimate['entryId'], {'quantity':60})
        with self.connection() as db:
            food, photo = self.service.diary(db,self.service.today())['entries']
            self.assertEqual(food['nutrients']['kcal'], '400')
            self.assertEqual((photo['nutrients']['kcal'], photo['nutrients']['protein']), ('90', None))
            self.assertTrue(photo['nutrients']['photoEstimate'])
            self.assertEqual(photo['nutrients']['carbs'], '12')
            self.assertEqual(photo['nutrients']['fat'], '0')
            self.assertEqual(photo['micronutrients'], [
                {'name':'Željezo','group':'minerals','unit':'mg','value':'1','partial':False,
                 'estimated':True,'key':'željezo:mg'},
            ])
            self.assertTrue(photo['quantityEditable'])
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots').fetchone()[0], 0)
        self.service.reverse('undo-estimate', fixed['operationId'])
        self.service.reverse('undo-photo-food', result['entries'][0]['operationId'])
        with self.connection() as db:
            self.assertEqual(self.service.diary(db,self.service.today())['entries'], [])
            self.assertEqual(self.service.inventory(db)[0]['quantity'], '80')

    def test_photo_budget_and_only_cleaned_image_leave_server(self):
        from PIL import Image
        from nutrition.photo import analyze_photo, request_photo
        import base64

        original = BytesIO()
        exif = Image.Exif()
        exif[270] = 'PRIVATE TEST METADATA'
        Image.new('RGB', (64, 64)).save(original, 'JPEG', exif=exif)
        source = original.getvalue()
        self.service.save_profile(Profile(effectiveDate='2026-11-14',aiDailyRequests=1,aiDailyTokens=4000).model_dump())
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
                               ENV={}, OPENAI_API_KEY='synthetic')
        draft = {'readable':True, 'items':[{'name':'Zobene', 'grams':60, 'kcal':None,
                'protein':4.5, 'carbs':None, 'fat':0, 'fiber':3,
                'micronutrients':[{'name':'Magnezij','unit':'mg','value':20}]}],
                 'question':'Je li dodano ulje?'}
        payload = {'status':'completed','output':[{'type':'message','role':'assistant','content':[
            {'type':'output_text','text':json.dumps(draft)}]}]}
        with patch('nutrition.photo.urlopen', return_value=BytesIO(json.dumps(payload).encode())) as send:
            result = analyze_photo(core, self.service, source, 'same-image')
            self.assertEqual(result, analyze_photo(core, self.service, source, 'same-image'))
            with self.assertRaises(DomainError) as budget:
                analyze_photo(core, self.service, source, 'new-image')
            self.assertEqual(budget.exception.status, 429)
            send.assert_called_once()
            wire = json.loads(send.call_args.args[0].data)
            self.assertFalse(wire['store'])
            self.assertEqual(list(wire['input'][0]['content'][0]), ['detail', 'image_url', 'type'])
            clean = base64.b64decode(wire['input'][0]['content'][0]['image_url'].split(',')[1])
            with Image.open(BytesIO(clean)) as photo:
                self.assertEqual(len(photo.getexif()), 0)
            self.assertNotIn(b'PRIVATE TEST METADATA', clean)
            self.assertIsNone(result['items'][0]['kcal'])
        with self.connection() as db:
            persisted = db.execute('SELECT result_json, tokens_reserved FROM nutrition_ai_requests').fetchone()
            self.assertEqual(persisted[1], 4000)
            self.assertNotIn('base64', persisted[0])
            self.assertEqual(self.service.diary(db,self.service.today())['entries'], [])
        for output, status in (({'readable':False,'items':[],'question':None},422),
                               ({'readable':True,'items':[{'name':'Riža','grams':0,'kcal':0}],'question':None},502)):
            payload['output'][0]['content'][0]['text'] = json.dumps(output)
            with patch('nutrition.photo.urlopen', return_value=BytesIO(json.dumps(payload).encode())):
                with self.assertRaises(DomainError) as failure:
                    request_photo('synthetic','synthetic',clean)
            self.assertEqual(failure.exception.status, status)

    def test_scanned_label_copies_readable_values_without_saving_food(self):
        from PIL import Image
        from nutrition.label_scan import analyze_label, request_label

        image=BytesIO()
        Image.new('RGB',(90,90)).save(image,'JPEG')
        self.service.save_profile(Profile(effectiveDate='2026-11-14',aiDailyRequests=1,aiDailyTokens=4000).model_dump())
        core=SimpleNamespace(archive_connection=self.connection,iso_today=self.service.today,
                             ENV={},OPENAI_API_KEY='synthetic')
        draft={'productName':'Monster Energy Ultra','beverage':'energy_drink','packaging':'can','energyLine':'42 kcal','addedSugarsLine':None,'sodiumLine':None,'saltLine':'Sol 0,12 g',
               'basis':'100ml','carbDefinition':'eu_available','nutrients':{
            'kcal':42,'protein':None,'carbs':10.2,'fat':0,'fiber':None,
            'sugars':9.2,'addedSugars':None,'saturatedFat':0},
            'saltGrams':0.12,'sodiumMg':None,
            'micronutrients':[{'name':'Vitamin B6','value':0.3,'unit':'mg'}],'note':None}
        content={'type':'output_text','text':json.dumps(draft)}
        payload={'status':'completed','output':[{'type':'message','role':'assistant','content':[content]}]}
        with patch('nutrition.photo.urlopen',return_value=BytesIO(json.dumps(payload).encode())) as provider:
            scanned=analyze_label(core,self.service,image.getvalue(),'scan-label')
            self.assertEqual(scanned,analyze_label(core,self.service,image.getvalue(),'scan-label'))
            provider.assert_called_once()
            wire=json.loads(provider.call_args.args[0].data)
            self.assertEqual(wire['input'][0]['content'][0]['detail'],'high')
            self.assertFalse(wire['store'])
        self.assertEqual(scanned['productName'],'Monster Energy Ultra')
        self.assertEqual(scanned['labelIcon'],'monster')
        schema = wire['text']['format']['schema']
        self.assertEqual(set(schema['properties']), set(schema['required']))
        self.assertEqual(scanned['basis'],'100ml')
        self.assertEqual(scanned['nutrients']['fat'],0)
        self.assertIsNone(scanned['nutrients']['protein'])
        self.assertEqual(scanned['micronutrients']['Sol'],{'value':0.12,'unit':'g'})
        self.assertNotIn('Natrij',scanned['micronutrients'])
        with self.connection() as db:
            self.assertEqual(len(self.service.foods(db)),1)
            self.assertEqual(self.service.diary(db,self.service.today())['entries'],[])
        content['text']=json.dumps({**draft,'basis':None})
        with patch('nutrition.photo.urlopen',return_value=BytesIO(json.dumps(payload).encode())):
            with self.assertRaisesRegex(DomainError,'100 g ili 100 ml'):
                request_label('synthetic','synthetic',image.getvalue())

    def test_scanned_label_normalizes_one_serving_without_inventing_zeros(self):
        from nutrition.label_scan import LabelDraft, request_label
        def read(basis, **values):
            result = LabelDraft(productName=None, beverage=None, packaging=None, energyLine='152 kcal',addedSugarsLine=None,sodiumLine='Sodium 0 mg',saltLine=None,
                basis=basis, carbDefinition='total_including_fiber',
                nutrients=dict(dict.fromkeys(('protein','carbs','kcal','fat','sugars','saturatedFat','addedSugars','fiber')), **values),
                saltGrams=None, sodiumMg=0, note=None,
                micronutrients=[dict(name='Calcium', unit='mg', value=32),
                                dict(name='Vitamin C', unit='mg', value=2),
                                dict(name='Vitamin C', unit='mg', value=9)])
            with patch('nutrition.label_scan.request_image',return_value=result):
                return request_label('test','synthetic',b'')
        for unit in ('g','ml'):
            measured = read(dict(quantity=40,unit=unit),carbs=27, fiber=4, fat=0, kcal=152)
            self.assertEqual(measured['basis'],'100'+unit)
            self.assertEqual(measured['serving']['quantity'],40)
            self.assertEqual(measured['nutrients']['carbs'],67.5)
            self.assertEqual(measured['nutrients']['fiber'],10)
            self.assertEqual(measured['nutrients']['fat'],0)
            self.assertIsNone(measured['nutrients']['protein'])
            self.assertNotIn('Vitamin C',measured['micronutrients'])
            self.assertEqual(measured['micronutrients']['Kalcij']['value'],80)
            self.assertEqual(measured['micronutrients']['Natrij']['value'],0)
        invalid = read(dict(quantity=5,unit='g'),carbs=51)
        self.assertIsNone(invalid['nutrients']['carbs'])
        self.assertIn('carbs',invalid['warnings'])
        with self.assertRaises(DomainError):
            read(None,carbs=20)

    def test_food_label_photo_atomic_versions_keep_diary_stock_and_recipe(self):
        from nutrition.food_label_photos import photo
        from PIL import Image
        import base64
        image=BytesIO()
        Image.new('RGB',(90,90)).save(image,'JPEG',comment=b'private marker')
        data=Food(name=self.food['name'],source='Fotografirana deklaracija proizvoda',
                  labelPhoto=base64.b64encode(image.getvalue()).decode(),
                  nutrients=dict(kcal=392,protein=12,carbs=55,fiber=0,fat=9),
                  nutritionData=dict(basis='100g',carbDefinition='eu_available')).model_dump()
        self.receipt('photo-test',200)
        day=self.service.today()
        self.service.log('food-before',Log(date=day,meal='breakfast',kind='food',sourceId=self.food['id'],
                                          quantity=50,consumeInventory=True).model_dump())
        def snapshot():
            with self.connection() as db:
                return [db.execute('SELECT * FROM '+table).fetchall() for table in
                        ('nutrition_food_log_entries','nutrition_inventory_lots','nutrition_recipe_ingredients')]
        previous=snapshot()
        with self.connection() as db:
            self.assertIsNone(photo(db,self.food['nutritionVersionId']))
        for invalid in [dict(labelPhoto='not-base64'),dict(labelPhoto='dGVzdA=='),dict(expectedVersion=4)]:
            with self.assertRaises(DomainError):
                self.service.save_food(data|invalid,self.food['id'])
        saved=self.service.save_food(data,self.food['id'])
        self.assertEqual(saved['version'],2)
        version=saved['nutritionVersionId']
        self.assertEqual(saved['nutritionData']['labelPhotoVersion'],version)
        self.assertNotIn('labelPhoto',saved)
        self.assertEqual(saved['comparableNutrients']['carbs'],'55')
        later=self.service.save_food(data|dict(expectedVersion=2,labelPhoto=None),self.food['id'])
        self.assertEqual(later['nutritionData']['labelPhotoVersion'],version)
        with self.connection() as db:
            jpeg=photo(db,version)
            self.assertNotIn(b'private marker',jpeg)
            self.assertEqual(Image.open(BytesIO(jpeg)).size,(90,90))
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_label_photos_v1').fetchone()[0],1)
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_nutrition_versions').fetchone()[0],3)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(),[])
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0],'ok')
        self.assertEqual(previous,snapshot())

    def ai_preview_for_oats(self):
        from nutrition.models import AIPreview
        from nutrition.routes import create_router

        self.food = self.service.save_food(Food(
            name=self.food['name'], source='Synthetic label', allergensKnown=True
        ).model_dump(), self.food['id'])
        lot = self.receipt('ai-stock', '100')
        self.service.save_profile(Profile(
            effectiveDate='2026-11-14', allergens=['peanut'],
            aiDailyRequests=3, aiDailyTokens=24000
        ).model_dump())
        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
                               initialize_archive=lambda: None, ENV={},
                               OPENAI_API_KEY='synthetic', OPENAI_LAB_MODEL='synthetic')
        endpoints = {r.path.removeprefix('/api/nutrition'): r.endpoint for r in create_router(core).routes}
        preview = endpoints['/ai/preview'](AIPreview(lotIds=[lot['lotId']]))['data']
        return endpoints, preview

    def ai_proposal(self):
        return {'portions':1, 'minutes':5,
                'ingredients':[{'name':self.food['name'], 'quantity':50}],
                'steps':[{'action':'cook', 'ingredientRefs':[1]}]}

    def generate_mock_recipes(self, endpoints, preview, recipes, key='try'):
        response = {'output':[{'type':'message', 'content':[
            {'type':'output_text', 'text':json.dumps({'recipes':recipes})}]}]}
        with patch('nutrition.ai.urlopen', side_effect=lambda *args, **kwargs: BytesIO(json.dumps(response).encode())):
            return endpoints['/ai/generate'](AIGenerate(previewId=preview['previewId'], confirmation=True), key)['data']

    def test_manual_recipe_requires_review_and_retry_is_idempotent(self):
        from nutrition.routes import create_router

        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
                               initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='synthetic',
                               OPENAI_LAB_MODEL='synthetic')
        review = next(r.endpoint for r in create_router(core).routes if r.name=='review_and_save')
        body = Recipe(name='Ručno uneseni recept', author='Privatni autor', website='https://example.com/',
                      portions=2, ingredients=[{'foodId':self.food['id'],'quantity':100}])
        with patch('nutrition.ai.urlopen') as provider, self.assertRaises(HTTPException) as disabled:
            review(body, 'manual')
        self.assertEqual(disabled.exception.status_code, 429)
        provider.assert_not_called()
        self.service.save_profile(Profile(effectiveDate='2026-11-14', aiDailyRequests=3, aiDailyTokens=12000).model_dump())
        invalid = {'steps':[{'instruction':'Posluži.','ingredientRefs':[2]}]}
        corrected = {'steps':[{'instruction':'Izvaži 100 g zobenih pahuljica.','ingredientRefs':[1]},
                              {'instruction':'Prebaci u zdjelu i posluži.','ingredientRefs':[]}]}
        def wire(result):
            return BytesIO(json.dumps({'output_text':json.dumps(result)}).encode())

        with patch('nutrition.ai.urlopen', side_effect=[wire(invalid), wire(corrected)]) as provider:
            with self.assertRaises(HTTPException) as rejected:
                review(body, 'manual')
            self.assertEqual(rejected.exception.status_code, 422)
            with self.connection() as db:
                self.assertEqual(db.execute('SELECT count(*) FROM nutrition_recipes').fetchone()[0], 1)
            saved=review(body, 'manual')['data']
            replay=review(body, 'manual')['data']
            self.assertEqual(provider.call_count, 2)
            payload=json.loads(json.loads(provider.call_args.args[0].data)['input'])
            self.assertEqual(payload['steps'], [])
            self.assertEqual(payload['ingredients'][0]['quantity'], '100')
            self.assertEqual(payload['ingredients'][0]['unit'], 'g')
            self.assertNotIn('author', payload)
            self.assertNotIn('website', payload)
        self.assertEqual(saved, replay)
        self.assertEqual(saved['author'], 'Privatni autor')
        self.assertEqual(saved['stepIngredients'], [[1], []])
        self.assertEqual(saved['steps'][0], corrected['steps'][0]['instruction'])
        self.assertEqual(saved['ingredients'][0]['quantity'], '100')
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_recipes').fetchone()[0], 2)

    def test_reviewing_an_existing_recipe_keeps_versions_and_diary_history(self):
        from nutrition.models import AIManualRecipeReviewWithNotes, RecipeReviewConfirm
        from nutrition.routes import create_router

        core=SimpleNamespace(archive_connection=self.connection,iso_today=self.service.today,
            initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='synthetic',OPENAI_LAB_MODEL='synthetic')
        endpoints={route.name:route.endpoint for route in create_router(core).routes}
        review,confirm=endpoints['review_and_update'],endpoints['confirm_review']
        day=self.service.today()
        old=self.recipe
        self.service.log('before-review',Log(date=day,meal='lunch',kind='recipe',
            sourceId=old['versionId'],quantity=1,consumeInventory=False).model_dump())
        self.service.save_profile(Profile(effectiveDate=day,aiDailyRequests=3,aiDailyTokens=12000).model_dump())
        with self.connection() as db:
            prior_diary=self.service.diary(db,day)
        oil=self.service.save_food(Food(name='Probno ulje',unit='ml',source='Synthetic declaration').model_dump())
        notes='70 ml ulja predstavlja ukupnu upijenu kolicinu za 14 krafni.'
        edited=Recipe(name='Izmijenjeni recept',portions=14,aiReviewNotes=notes,
            ingredients=[{'foodId':self.food['id'],'quantity':140},{'foodId':oil['id'],'quantity':70}],
            steps=['Posluzi.','Skuhaj.'],expectedVersion=old['version'])
        result=AIManualRecipeReviewWithNotes(steps=[
            {'instruction':'Skuhaj 140 g zobenih pahuljica.','ingredientRefs':[1]},
            {'instruction':'Przi u dovoljno ulja.','ingredientRefs':[2]},
            {'instruction':'Posluzi.','ingredientRefs':[]}],noteChecks=[
                {'quote':notes,'status':'fulfilled','stepRefs':[2],'evidence':'Przi u dovoljno ulja.','reason':''}])

        with patch('nutrition.ai_recipe_review.request_ai_output',side_effect=[
            DomainError('Privremena greska AI provjere.',503),result,result]) as provider:
            with self.assertRaises(HTTPException) as unavailable:
                review(old['id'],edited,'same-edit')
            self.assertEqual(unavailable.exception.status_code,503)
            pending=review(old['id'],edited,'same-edit')
            self.assertEqual(pending.status_code,409)
            view=json.loads(pending.body)['details']
            self.assertEqual(view['code'],'recipe_review_pending')
            self.assertEqual(view['checks'][0]['status'],'fulfilled')
            self.assertFalse(view['issues'])
            self.assertEqual(json.loads(review(old['id'],edited,'same-edit').body)['details'],view)
            self.assertEqual(json.loads(review(old['id'],edited,'new-browser-key').body)['details'],view)
            self.assertEqual(provider.call_count,2)
            payload=provider.call_args.args[2]
            self.assertEqual(payload['steps'],['Posluzi.','Skuhaj.'])
            self.assertEqual(payload['ingredients'][0]['quantity'],'140')
            self.assertEqual((payload['ingredients'][1]['quantity'],payload['ingredients'][1]['unit']),('70','ml'))
            self.assertEqual(payload['aiReviewNotes'],notes)
            with self.connection() as db:
                self.assertEqual(self.service.recipe(db,old['id'])['versionId'],old['versionId'])
            decision=RecipeReviewConfirm(**{**edited.version_data(),'steps':view['steps'],
                'stepIngredients':view['stepIngredients'],'stepMinutes':view['stepMinutes']},
                draftId=view['draftId'],confirmed=True)
            new=confirm(decision)['data']
            replay=confirm(decision)['data']
            self.assertEqual(provider.call_count,2)
            self.assertEqual(new,replay)
            with self.assertRaises(HTTPException) as stale:
                review(old['id'],edited,'stale-edit')
            self.assertEqual(stale.exception.status_code,409)
            older_editor=Recipe.model_validate({**edited.model_dump(exclude={'aiReviewNotes'}),'expectedVersion':new['version']})
            kept=review(old['id'],older_editor,'legacy-edit')
            self.assertEqual(kept.status_code,409)
            self.assertEqual(provider.call_args.args[2]['aiReviewNotes'],notes)
            self.assertEqual(json.loads(kept.body)['details']['notes'],notes)
        self.assertEqual((new['id'],new['version']), (old['id'],old['version']+1))
        self.assertEqual(new['steps'], ['Skuhaj 140 g zobenih pahuljica.','Przi u dovoljno ulja.','Posluzi.'])
        self.assertEqual(new['aiReviewNotes'],notes)
        with self.connection() as db:
            self.assertEqual(self.service.recipe(db,version_id=old['versionId'])['steps'],old['steps'])
            self.assertEqual(self.service.diary(db,day),prior_diary)

    def test_ai_note_ignored_draft_retained_and_corrected_locally_without_second_ai_call(self):
        from nutrition.models import AIManualRecipeReviewWithNotes, RecipeReviewConfirm
        from nutrition.routes import create_router
        core=SimpleNamespace(archive_connection=self.connection,iso_today=self.service.today,
            initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='synthetic',OPENAI_LAB_MODEL='synthetic')
        endpoints={route.name:route.endpoint for route in create_router(core).routes}
        review,confirm=endpoints['review_and_update'],endpoints['confirm_review']
        old=self.recipe; day=self.service.today()
        self.service.save_profile(Profile(effectiveDate=day,aiDailyRequests=2,aiDailyTokens=12000).model_dump())
        note='Koristi termometar. Snijeg dodaj na 75-80 C.'
        edit=Recipe(name=old['name'],portions=2,expectedVersion=old['version'],aiReviewNotes=note,
                    ingredients=old['ingredients'],steps=['Izmiksaj.'])
        result=AIManualRecipeReviewWithNotes(steps=[
            {'instruction':'Promijesaj i posluzi.','ingredientRefs':[],'durationMinutes':1}],
            noteChecks=[{'quote':'Koristi termometar.','status':'fulfilled','stepRefs':[1],
                         'evidence':'Izmjeri temperaturu','reason':''}])
        with patch('nutrition.ai_recipe_review.request_ai_output',return_value=result) as provider:
            response=review(old['id'],edit,'thermometer')
            self.assertEqual(response.status_code,409)
            draft=json.loads(response.body)['details']
            self.assertEqual(draft['checks'][0]['status'],'uncertain')
            self.assertGreaterEqual(len(draft['issues']),2)
            self.assertEqual(draft['steps'],['Promijesaj i posluzi.'])
            response2=review(old['id'],edit,'fresh-key')
            self.assertEqual(json.loads(response2.body)['details'],draft)
            def decision(steps,**changes):
                return RecipeReviewConfirm(**{**edit.version_data(),'steps':steps,**changes},
                                           draftId=draft['draftId'],confirmed=True)
            with self.assertRaises(HTTPException) as unresolved:
                confirm(decision(draft['steps']))
            self.assertEqual(unresolved.exception.status_code,422)
            with self.assertRaises(HTTPException):
                confirm(decision(['Koristi termometar i dodaj snijeg na 75-80 C.'],portions=3))
            with self.connection() as db:
                self.assertEqual(self.service.recipe(db,old['id'])['version'],old['version'])
            fixed=decision(['Koristi termometar i dodaj snijeg na 75-80 C.'])
            saved=confirm(fixed)['data']
            self.assertEqual(saved,confirm(fixed)['data'])
            self.assertEqual(saved['steps'],fixed.steps)
            self.assertEqual(saved['version'],old['version']+1)
            self.assertEqual(provider.call_count,1)

    def test_manual_recipe_review_replaces_instructions_but_keeps_metadata(self):
        from nutrition.ai_recipe_review import reviewed_recipe
        from nutrition.models import AIManualRecipeReview

        original = Recipe(name='Zobene', portions=2, method='one_pot',
                          ingredients=[{'foodId':self.food['id'],'quantity':100}],
                          steps=['Posluži.', 'Skuhaj zobene.'])
        review = AIManualRecipeReview(steps=[
            {'instruction':'Skuhaj 100 g zobenih pahuljica.','ingredientRefs':[1],'durationMinutes':8},
            {'instruction':'Posluži.','ingredientRefs':[],'durationMinutes':1}])
        saved = reviewed_recipe(original, review)
        self.assertEqual(saved['steps'], ['Skuhaj 100 g zobenih pahuljica.', 'Posluži.'])
        self.assertEqual(saved['stepIngredients'], [[1], []])
        self.assertEqual(saved['stepMinutes'], [8, 1])
        self.assertEqual(saved['ingredients'], original.version_data()['ingredients'])
        self.assertEqual(saved['method'], original.method)
        self.assertEqual(saved['portions'], original.portions)

    def test_three_portion_modes_validate_and_preserve_recipe_mass(self):
        from nutrition.models import AICreativeBrief
        from pydantic import ValidationError
        from decimal import Decimal
        self.assertIsNone(AICreativeBrief(portionMode='ai', category='lunch').portions)
        self.assertEqual(AICreativeBrief(portionMode='mass', portions='5.333', cookedMassGrams=1600, portionMassGrams=300, category='lunch').portions, Decimal('5.333'))
        with self.assertRaises(ValidationError):
            AICreativeBrief(portionMode='mass', portions=5,cookedMassGrams=1600,portionMassGrams=300,category='lunch')
        with self.assertRaises(ValidationError):
            AICreativeBrief(portionMode='ai', portions=2,category='lunch')
        data=dict(name='Mass portions',portions=5,portionMode='mass',cookedMassGrams=1600,portionMassGrams=320,ingredients=[{'foodId':self.food['id'],'quantity':100}])
        recipe=self.service.save_recipe(Recipe(**data).version_data())
        self.assertEqual(recipe['portionMode'],'mass')
        self.assertEqual(Decimal(recipe['cookedMassGrams']),Decimal(1600))
        with self.assertRaises(ValidationError):
            Recipe(**dict(data, portions=4))
        count=self.service.save_recipe(Recipe(name='Mass portions',portions=4,expectedVersion=recipe['version'],ingredients=data['ingredients']).version_data(),recipe['id'])
        self.assertEqual(count['portionMode'],'count')
        self.assertIsNone(count['cookedMassGrams'])
        with self.connection() as db:
            self.assertEqual(self.service.recipe(db,version_id=recipe['versionId'])['portionMode'],'mass')

    def test_ai_portion_mismatch_retains_draft_and_local_adoption_without_rebilling(self):
        from nutrition.models import AICreativeBrief
        endpoints,_=self.ai_preview_for_oats()
        preview=endpoints['/ai/preview'](AICreativeBrief(portions=5,category='lunch',stockOnly=True))['data']
        proposal={'name':'Zob','portions':4,'minutes':10,'method':'other','category':'lunch','tags':[],'iconId':'bowl',
                  'ingredients':[{'name':self.food['name'],'searchName':'oats','quantity':50,'unit':'g','state':self.food['state'],'stockRef':1}],
                  'steps':[{'action':'cook','ingredientRefs':[1],'instruction':'Skuhaj zob.'}]}
        wire={'output_text':json.dumps({'recipes':[proposal]})}
        with patch('nutrition.ai.urlopen', side_effect=lambda *a,**k:BytesIO(json.dumps(wire).encode())) as provider:
            generated=endpoints['/ai/generate'](AIGenerate(previewId=preview['previewId'],confirmation=True),'portion-mismatch')['data']
            draft=generated['drafts'][0]
            self.assertEqual(draft['recipe']['constraintIssues'],[{'field':'portions','expected':'5','actual':'4'}])
            self.assertEqual(draft['recipe']['ingredients'][0]['quantity'],'50')
            adopted=endpoints['/ai/drafts/{draft_id}/adopt'](draft['id'],Recipe(name='Zob',portions=5,portionMode='count',ingredients=[{'foodId':self.food['id'],'quantity':50}],steps=['Skuhaj zob.']))['data']
            self.assertEqual(adopted['portions'],'5')
            self.assertEqual(provider.call_count,2)

    def test_ai_auto_portions_and_failed_second_review_keep_first_valid_draft(self):
        from nutrition.models import AICreativeBrief
        endpoints,_=self.ai_preview_for_oats()
        preview=endpoints['/ai/preview'](AICreativeBrief(portionMode='ai',category='lunch',stockOnly=True))['data']
        self.assertNotIn('portions',preview['brief'])
        proposal={'name':'Zob','portions':3,'minutes':10,'method':'other','category':'lunch','tags':[],'iconId':'bowl',
                  'ingredients':[{'name':self.food['name'],'searchName':'oats','quantity':50,'unit':'g','state':self.food['state'],'stockRef':1}],
                  'steps':[{'action':'cook','ingredientRefs':[1],'instruction':'Skuhaj zob.'}]}
        wire=lambda value:BytesIO(json.dumps({'output_text':json.dumps({'recipes':[value]})}).encode())
        with patch('nutrition.ai.urlopen', side_effect=[wire(proposal),wire(dict(proposal,portions=0))]) as provider:
            body=AIGenerate(previewId=preview['previewId'],confirmation=True)
            result=endpoints['/ai/generate'](body,'auto-review-invalid')['data']
            replay=endpoints['/ai/generate'](body,'auto-review-invalid')['data']
            self.assertEqual(result,replay)
            recipe=result['drafts'][0]['recipe']
            self.assertEqual(recipe['portions'],'3')
            self.assertEqual(recipe['portionMode'],'ai')
            self.assertTrue(recipe['reviewWarning'])
            self.assertEqual(recipe['constraintIssues'],[])
            self.assertEqual(provider.call_count,2)

    def chat_fixture(self, *, upgrade=True):
        from nutrition.migrations import install_ai_chat_v1
        endpoints, _ = self.ai_preview_for_oats()
        if upgrade:
            with self.connection() as db:
                install_ai_chat_v1(db)
        proposal = {
            'name':'Pečena mrkva','portions':2,'minutes':24,'method':'oven','category':'lunch',
            'tags':['vegetarijansko'],'iconId':'carrot',
            'ingredients':[{'name':'Mrkva','searchName':'baby carrots raw','quantity':200,'unit':'g','state':'raw'}],
            'steps':[{'action':'bake','ingredientRefs':[1],'instruction':'Peci mrkvu 24 minute.'}],
        }
        wire = json.dumps({'output_text':json.dumps({'recipes':[proposal]})}).encode()
        provider = patch('nutrition.ai.urlopen', side_effect=lambda *a, **k: BytesIO(wire))
        mock = provider.start()
        self.addCleanup(provider.stop)
        lookup = patch('nutrition.ai.automatic_usda_foods', return_value={})
        lookup.start()
        self.addCleanup(lookup.stop)
        return endpoints, mock

    def test_ai_recipe_bases_recognize_food_without_condiments(self):
        from nutrition.ai import recipe_base_id
        for name, search, expected in [
            ('Integralna tjestenina', 'Whole wheat spaghetti', 'pasta'),
            ('Penne', '', 'pasta'), ('Curry pasta', 'Red curry paste', None),
            ('Pasta od češnjaka', 'Garlic paste', None), ('Pasta od rajčice', '', None),
            ('Rižin ocat', 'Rice vinegar', None), ('Kava u zrnu', 'coffee beans', None),
            ('Crvena leća', 'dry lentils', 'lentils'), ('Sočivo', '', 'lentils'),
            ('Prilog', 'Couscous, dry', 'couscous'), ('Kus kus', '', 'couscous'),
            ('Slatki krumpir', 'sweet potato', 'yam'), ('Slanutak', 'garbanzo beans', 'chickpeas'),
            ('Zobene pahuljice', 'rolled oats', 'oats'), ('Grah', '', 'beans'),
        ]:
            with self.subTest(name=name):
                self.assertEqual(recipe_base_id(name, search), expected)

    def test_ai_recipe_bases_match_strict_stock_and_recheck_before_send(self):
        from fastapi import Response
        from nutrition.models import AICreativeBrief
        routes, provider = self.chat_fixture()
        self.food = self.service.save_food(Food(name='Grah', source='Synthetic', allergensKnown=True,
                                                allergens=['peanut']).model_dump())
        self.receipt('other-stock', '70')
        response = Response()
        self.assertEqual(routes['/ai/stock-bases'](response)['data'], ['oats'])
        self.assertIn('no-store', response.headers['cache-control'])
        def prepare(key):
            body = AICreativeBrief(category='lunch', portions=2, stockOnly=True,
                                   chat={'items': [], 'bases': dict(use=[key], avoid=[])})
            return routes['/ai/preview'](body)['data']
        with self.assertRaises(HTTPException):
            prepare('beans')
        preview = prepare('oats')
        self.assertEqual(preview['context']['bases']['use'], ['Zob'])
        self.assertEqual(len(preview['stockItems']), 1)
        self.service.save_profile(Profile(effectiveDate='2026-11-14', expectedVersion=1, allergens=['peanut'], excludedFoods=['oats'],
                                          aiDailyRequests=3, aiDailyTokens=24000).model_dump())
        self.assertEqual(routes['/ai/stock-bases'](Response())['data'], [])
        with self.assertRaises(HTTPException):
            routes['/ai/generate'](AIGenerate(previewId=preview['previewId'], confirmation=True), 'stale-stock')
        provider.assert_not_called()

    def test_ai_recipe_bases_validate_both_lists_and_mode(self):
        from nutrition.models import AIChatContext
        from pydantic import ValidationError

        def choices(use, avoid):
            return dict(use=use, avoid=avoid)

        for invalid in (
            choices([], []), choices(['beans'] * 2, []), choices([], ['rice'] * 2),
            choices(['pasta'], ['pasta']), choices(['pasta', 'lentils', 'rice'], []),
            choices(['rice'], ['other']), choices(['arbitrary prompt'], []),
            dict(choices([], ['beans']), extra='x'),
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValidationError):
                AIChatContext(items=[], bases=invalid)
        with self.assertRaises(ValidationError):
            AIChatContext(items=[], threadId='t', lastRequestId='r', includeRecipe=True,
                          bases=choices(['rice'], []))
        for valid in [choices(['beans'], []), choices([], ['lentils', 'pasta'])]:
            self.assertEqual(AIChatContext(items=[], bases=valid).bases.model_dump(), valid)

    def test_ai_recipe_bases_are_scoped_to_one_preview_and_both_provider_steps(self):
        from fastapi import Response
        from nutrition.models import AICreativeBrief
        routes, provider = self.chat_fixture()

        def prepare(**chat):
            brief = AICreativeBrief(category='lunch', portions=2, chat={'items': [], **chat})
            return routes['/ai/preview'](brief)['data']

        def send(preview, key):
            return routes['/ai/generate'](AIGenerate(previewId=preview['previewId'], confirmation=True), key)['data']

        root = send(prepare(), 'first')['requestId']
        bases = dict(use=['rice', 'beans'], avoid=['pasta', 'lentils'])
        context = {'bases': {'use': ['Riža', 'Grah'], 'avoid': ['Tjestenina', 'Leća']}}
        preview = prepare(threadId=root, lastRequestId=root, bases=bases)
        self.assertEqual(provider.call_count, 2)
        self.assertEqual(preview['context'], context)
        self.assertNotIn('chat', preview['brief'])
        self.assertNotIn('previousRecipe', preview['staticInstructions'])
        self.assertIn('bases.use', preview['staticInstructions'])
        self.assertIn('bases.avoid', preview['staticInstructions'])
        second = send(preview, 'second')
        self.assertEqual(second, send(preview, 'second'))
        self.assertEqual(provider.call_count, 4)
        for i in [2, 3]:
            body = json.loads(provider.call_args_list[i].args[0].data)
            data = json.loads(body['input'])
            self.assertEqual(data.get('brief', data)['context'], context)
            self.assertNotIn(root, body['input'])
            self.assertNotIn('previousRecipe', body['instructions'])
            self.assertIn('bases.avoid', body['instructions'])
            if i == 2:
                self.assertEqual(body['instructions'], preview['staticInstructions'])
        turns = routes['/ai/conversations/{thread_id}'](root, Response())['data']['turns']
        self.assertNotIn('bases', turns[0])
        self.assertEqual(turns[-1]['bases'], bases)
        next_turn = dict(threadId=root, lastRequestId=second['requestId'])
        self.assertNotIn('context', prepare(**next_turn))
        revision = prepare(**next_turn, includeRecipe=True)
        self.assertIn('previousRecipe', revision['staticInstructions'])
        self.assertEqual(set(revision['context']), {'previousRecipe'})

    def test_ai_chat_context_is_approved_scoped_and_replayed_once(self):
        from fastapi import Response
        from nutrition.models import AICreativeBrief, AITasteEdit
        routes, provider = self.chat_fixture()
        selected, private = 'Radije koristim češnjak u prahu.', 'Samo moj drugi ukus'
        edit = AITasteEdit(items=[selected, private], revision=0)
        updated=routes['/ai/tastes'](edit,'taste-1')['data']
        self.assertEqual(updated['revision'],1)
        self.assertEqual(routes['/ai/tastes'](edit,'taste-1')['data'],updated)
        with self.assertRaises(HTTPException):
            routes['/ai/tastes'](edit,'taste-stale')
        prepare = lambda **params: routes['/ai/preview'](AICreativeBrief(category='lunch',portions=2,**params))['data']
        send = lambda p, k: routes['/ai/generate'](AIGenerate(previewId=p['previewId'],confirmation=True), k)['data']
        previous = 'Poruka koja pripada samo prvom odgovoru.'
        p = prepare(chat={'items':[]}, notes=previous)
        self.assertNotIn('chat',p['brief'])
        self.assertNotIn('context',p)
        self.assertFalse(routes['/ai/conversations'](Response())['data']['threads'])
        first = send(p,'turn-1')
        root = first['requestId']
        self.assertEqual(first,send(p,'turn-1'))
        self.assertEqual(provider.call_count,2)
        chat = dict(threadId=root,lastRequestId=root,items=[selected],includeRecipe=True)
        for invalid in [dict(chat,threadId='other'),dict(chat,lastRequestId='wrong'),dict(chat,items=['unknown'])]:
            with self.assertRaises(HTTPException):
                prepare(chat=invalid)
        follow = prepare(chat=chat,notes='Promijeni prilog.')
        self.assertEqual(follow['context']['tastes'],[selected])
        recipe=follow['context']['previousRecipe']
        self.assertEqual(set(recipe),{'name','portions','ingredients','steps'})
        self.assertEqual(set(recipe['ingredients'][0]),{'name','quantity','unit'})
        self.assertEqual(recipe['steps'],['Peci mrkvu 24 minute.'])
        stale = prepare(chat=chat)
        second = send(follow,'turn-2')
        with self.assertRaises(HTTPException):
            send(stale,'stale')
        self.assertEqual(provider.call_count,4)
        transmitted = json.loads(provider.call_args_list[2].args[0].data)
        self.assertEqual(json.loads(transmitted['input'])['context'],follow['context'])
        for hidden in [private,previous,root,'foodId','threadId','lastRequestId']:
            self.assertNotIn(hidden,transmitted['input'])
        self.assertFalse(transmitted['store'])
        response=Response()
        info=routes['/ai/conversations'](response)['data']
        self.assertIn('no-store',response.headers['cache-control'])
        self.assertEqual(info['tastes'],{'revision':1,'items':edit.items})
        self.assertEqual(len(info['threads']),1)
        self.assertEqual(info['threads'][0]['count'],2)
        self.assertEqual(info['threads'][0]['lastRequestId'],second['requestId'])
        turns=routes['/ai/conversations/{thread_id}'](root,Response())['data']['turns']
        self.assertEqual([t['brief']['notes'] for t in turns],[previous,'Promijeni prilog.'])
        self.assertEqual(turns[-1]['drafts'][0]['recipe']['name'],recipe['name'])
        omitted=prepare(chat=dict(chat,lastRequestId=second['requestId'],items=[],includeRecipe=False))
        self.assertNotIn('context',omitted)
        with self.assertRaises(HTTPException) as missing:
            routes['/ai/conversations/{thread_id}']('unknown',Response())
        self.assertEqual(missing.exception.status_code,404)

    def test_ai_chat_revoked_tastes_prevent_send_and_failed_run_is_not_history(self):
        from fastapi import Response
        from nutrition.models import AICreativeBrief, AITasteEdit
        routes, provider=self.chat_fixture()
        edit=AITasteEdit(items=['Bez rajčice'],revision=0)
        routes['/ai/tastes'](edit,'save-taste')
        def prepare(items):
            brief=AICreativeBrief(portions=2,category='lunch',chat={'items':items})
            return AIGenerate(previewId=routes['/ai/preview'](brief)['data']['previewId'],confirmation=True)
        stale=prepare(edit.items)
        routes['/ai/tastes'](AITasteEdit(items=[],revision=1),'remove-taste')
        with self.assertRaises(HTTPException):
            routes['/ai/generate'](stale,'stale')
        provider.assert_not_called()
        provider.side_effect=TimeoutError()
        with self.assertRaises(HTTPException):
            routes['/ai/generate'](prepare([]),'failure')
        self.assertEqual(routes['/ai/conversations'](Response())['data']['threads'],[])

    def test_ai_chat_legacy_backfill_is_additive_and_idempotent(self):
        from nutrition.migrations import install_ai_chat_v1
        from nutrition.models import AICreativeBrief
        from fastapi import Response
        routes, provider=self.chat_fixture(upgrade=False)
        p=routes['/ai/preview'](AICreativeBrief(portions=2,category='lunch',notes='Stari upit'))['data']
        rid=routes['/ai/generate'](AIGenerate(previewId=p['previewId'],confirmation=True),'creative-old')['data']['requestId']
        with self.connection() as db:
            before=list(db.execute('SELECT * FROM nutrition_ai_requests'))
            install_ai_chat_v1(db)
            install_ai_chat_v1(db)
            self.assertEqual(before,list(db.execute('SELECT * FROM nutrition_ai_requests')))
            self.assertFalse(db.execute('PRAGMA foreign_key_check').fetchall())
        self.assertEqual([t['threadId'] for t in routes['/ai/conversations'](Response())['data']['threads']],[rid])
        self.assertEqual(routes['/ai/conversations/{thread_id}'](rid,Response())['data']['turns'][0]['brief']['notes'],'Stari upit')
        self.assertEqual(provider.call_count,2)

    def test_ai_chat_rejects_malformed_preferences_and_links(self):
        from nutrition.models import AITasteEdit, AIChatContext
        from pydantic import ValidationError
        for items in [[' '],['Češnjak','ČEŠNJAK'],['x'*181],[str(n) for n in range(17)]]:
            with self.assertRaises(ValidationError):
                AITasteEdit(items=items,revision=0)
        for partial in [dict(threadId='example'),dict(lastRequestId='missing'),dict(includeRecipe=True)]:
            with self.assertRaises(ValidationError):
                AIChatContext(items=[],**partial)

    def test_ai_creative_brief_uses_only_confirmed_parameters_and_replays_draft(self):
        from nutrition.models import AICreativeBrief
        endpoints, _ = self.ai_preview_for_oats()
        brief = AICreativeBrief(portions=2, kcalPerPortion=500, maxMinutes=30, budget='10',
                               method='oven', category='lunch', tags=['vegetarijansko'],
                               notes='Iskoristi baby mrkvu.',preferences=['more-protein','mexican'])
        preview = endpoints['/ai/preview'](brief)['data']
        self.assertNotIn('items', preview)
        self.assertEqual(preview['brief']['notes'], brief.notes)
        proposal = {
            'name':'Pečena baby mrkva', 'portions':2, 'minutes':24, 'method':'oven',
            'category':'lunch','tags':['vegetarijansko'],'iconId':'carrot',
            'ingredients':[{'name':'Baby mrkva','searchName':'baby carrots raw','quantity':200,'unit':'g','state':'raw'}],
            'steps':[{'action':'bake','ingredientRefs':[1],'instruction':'Peci mrkvu 24 minute.'}],
        }
        wire = {'output_text':json.dumps({'recipes':[proposal]})}
        body = AIGenerate(previewId=preview['previewId'], confirmation=True)
        with patch('nutrition.ai.urlopen', side_effect=lambda *args, **kwargs: BytesIO(json.dumps(wire).encode())) as provider:
            created = endpoints['/ai/generate'](body, 'creative-1')['data']
            replay = endpoints['/ai/generate'](body, 'creative-1')['data']
            self.assertEqual(provider.call_count, 2)
            request = json.loads(provider.call_args_list[0].args[0].data)
            review = json.loads(provider.call_args_list[1].args[0].data)
            self.assertEqual(review['text']['format']['name'], 'nutrition_recipe_review')
            self.assertEqual(json.loads(review['input'])['draft']['name'], proposal['name'])
            sent = json.loads(request['input'])
            expected = json.loads(json.dumps(brief.model_dump(exclude={'preferences','stockOnly'}),default=str))
            self.assertEqual(sent, {**expected,'quickInstructions':preview['quickInstructions']})
            self.assertEqual(len(preview['quickInstructions']),2)
            self.assertNotIn('more-protein', request['input'])
            schema=request['text']['format']['schema']['$defs']['AICreativeIngredient']
            self.assertIn('stockRef',schema['required'])
            self.assertNotIn('default',schema['properties']['stockRef'])
            self.assertFalse(request['store'])
        self.assertEqual(created, replay)
        recipe = created['drafts'][0]['recipe']
        self.assertEqual(recipe['author'], 'OpenAI')
        self.assertEqual(recipe['iconId'], 'carrot')
        self.assertEqual(recipe['ingredients'][0]['name'], 'Baby mrkva')
        self.assertEqual(recipe['steps'], ['Peci mrkvu 24 minute.'])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_recipes').fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_foods').fetchone()[0], 1)

    def test_ai_automatically_resolves_exact_usda_and_saves_atomically(self):
        from nutrition.models import AICreativeBrief
        endpoints, _ = self.ai_preview_for_oats()
        self.service.save_profile(Profile(effectiveDate='2026-11-14', expectedVersion=1, aiDailyRequests=3, aiDailyTokens=24000).model_dump())
        preview = endpoints['/ai/preview'](AICreativeBrief(portions=2, category='lunch'))['data']
        proposal = {'name':'Mrkva', 'portions':2, 'minutes':10, 'method':'other',
            'category':'lunch','tags':[],'iconId':'carrot',
            'ingredients':[{'name':'Sirova mrkva','searchName':'Carrots baby raw','quantity':200,'unit':'g','state':'raw'}],
            'steps':[{'action':'chop','ingredientRefs':[1],'instruction':'Nasjeckaj 200 g mrkve.'}]}
        rows = [{'fdcId':460001,'description':'Carrots, baby, raw','dataType':'SR Legacy'},
                {'fdcId':460002,'description':'Carrots, baby, cooked','dataType':'SR Legacy'}]
        detail = {**rows[0], 'foodNutrients':[
            {'nutrient':{'id':1008,'name':'Energy','unitName':'kcal'},'amount':35},
            {'nutrient':{'id':1162,'name':'Vitamin C','unitName':'mg'},'amount':3.5}]}
        wire = {'output_text':json.dumps({'recipes':[proposal]})}
        corrected = {**proposal, 'steps':[{'action':'chop','ingredientRefs':[1],
                                             'instruction':'Nasjeckaj 200 g sirove mrkve.'}]}
        review_wire = {'output_text':json.dumps({'recipes':[corrected]})}
        with patch('nutrition.ai.urlopen', side_effect=[BytesIO(json.dumps(wire).encode()),
                                                         BytesIO(json.dumps(review_wire).encode())]), \
                patch('nutrition.providers.usda.fetch_usda', side_effect=[{'foods':rows},detail]):
            generated = endpoints['/ai/generate'](AIGenerate(previewId=preview['previewId'], confirmation=True), 'exact-usda')['data']
        draft = generated['drafts'][0]
        item = draft['recipe']['ingredients'][0]
        self.assertEqual(item['match'], 'automatic')
        self.assertEqual(draft['recipe']['steps'], ['Nasjeckaj 200 g sirove mrkve.'])
        self.assertEqual(draft['recipe']['review']['kcalPerPortion'], '35')
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_foods').fetchone()[0], 1)
        recipe = Recipe(name='Mrkva', portions=2, ingredients=[
            {'foodId':item['foodId'], 'quantity':200, 'nameEn':item['searchName'], 'nameHr':item['name']}],
            steps=draft['recipe']['steps'],stepIngredients=draft['recipe']['stepIngredients'])
        saved = endpoints['/ai/drafts/{draft_id}/adopt'](draft['id'], recipe)['data']
        replay = endpoints['/ai/drafts/{draft_id}/adopt'](draft['id'], recipe)['data']
        self.assertEqual(saved, replay)
        self.assertEqual(saved['stepIngredients'], [[1]])
        self.assertEqual(saved['nutritionPerPortion']['micronutrients'][0]['value'], '3.5')
        self.assertEqual(saved['cookingIngredients'][0]['nameHr'], 'Sirova mrkva')
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_foods').fetchone()[0], 2)

    def test_automatic_usda_leaves_uncertain_results_for_manual_review(self):
        from nutrition.ai import automatic_usda_foods
        item = {'searchName':'Carrots baby raw', 'state':'raw', 'match':'unmatched', 'unit':'g'}
        hits = [{'fdcId':source_id,'description':'Carrots, baby, raw','dataType':'SR Legacy'} for source_id in (1, 2)]
        with patch('nutrition.providers.usda.fetch_usda', return_value={'foods':hits}) as fetch:
            self.assertEqual(automatic_usda_foods(None, [item], {}), {})
            fetch.assert_called_once()
            self.assertEqual(automatic_usda_foods(None, [item], {'allergens':['peanut']}), {})
            self.assertEqual(automatic_usda_foods(None, [item | {'state':'cooked'}], {}), {})
            fetch.assert_called_once()

    def test_ai_creative_rejects_conflicting_or_unknown_quick_preferences(self):
        from pydantic import ValidationError
        from nutrition.models import AICreativeBrief
        for preferences in (['vegan','with-fish'],['mild','spicy'],['mexican','japanese'],['other'],['keto','keto']):
            with self.subTest(preferences=preferences), self.assertRaises(ValidationError):
                AICreativeBrief(portions=2,category='lunch',preferences=preferences)
        with self.assertRaises(ValidationError):
            AICreativeBrief(portions=2,category='lunch',method='oven',preferences=['no-cook'])
        self.assertEqual(AICreativeBrief(portions=2,category='lunch',preferences=['more-protein','no-eggs']).preferences,
                         ['more-protein','no-eggs'])

    def test_ai_creative_matches_only_one_confirmed_food_in_the_same_state_and_unit(self):
        from nutrition.ai import resolve_creative_ingredients
        from nutrition.models import AICreativeProposal
        raw = self.service.save_food(Food(name='Bébi mrkva', state='raw', source='Test',
                                          nutrients={'kcal':40}).model_dump())
        self.service.save_food(Food(name='Bebi mrkva', state='cooked', source='Test',
                                    nutrients={'kcal':20}).model_dump())
        proposal = AICreativeProposal(
            name='Salata', portions=2, minutes=5, method='other', category='lunch', tags=[], iconId='salad',
            ingredients=[
                {'name':'Bebi mrkva','searchName':'baby carrots raw','quantity':200,'unit':'g','state':'raw'},
                {'name':'Riža','searchName':'cooked rice','quantity':25,'unit':'g','state':'cooked'},
            ],
            steps=[{'action':'mix','ingredientRefs':[1,2],'instruction':'Pomiješaj.'}])
        with self.connection() as db:
            db.execute("INSERT INTO nutrition_price_history VALUES (?,?,?,?,?,?,?,NULL)",
                       ('test-price', raw['id'], 1000000, 'g', 20000, 'EUR', '2026-11-14'))
            matches, review = resolve_creative_ingredients(db, self.service, proposal.ingredients, proposal.portions)
        self.assertEqual([(i['foodId'],i['match']) for i in matches], [(raw['id'],'matched'),(None,'unmatched')])
        self.assertEqual(review, {'linkedCount':1,'kcalPerPortion':'40','kcalPartial':True,'pricedCount':1,'cost':'0.4'})
        self.service.save_food(Food(name='Bebi mrkva', state='raw', source='Drugi izvor').model_dump())
        with self.connection() as db:
            matches, review = resolve_creative_ingredients(db, self.service, proposal.ingredients, proposal.portions)
        self.assertEqual(matches[0]['match'],'ambiguous')
        self.assertIsNone(review['kcalPerPortion'])

    def test_ai_creative_stock_aggregates_lots_and_checks_total_after_generation(self):
        from nutrition.models import AICreativeBrief
        endpoints, _ = self.ai_preview_for_oats()
        self.receipt('second-lot','50')
        brief = AICreativeBrief(portions=2,category='lunch',stockOnly=True)
        preview = endpoints['/ai/preview'](brief)['data']
        self.assertEqual(preview['stockItems'][0]['quantity'],'150')
        self.assertNotIn('foodId',preview['stockItems'][0])
        proposal = {
            'name':'Zob','portions':2,'minutes':10,'method':'other',
            'category':'lunch','tags':[],'iconId':'bowl',
            'ingredients':[{'name':self.food['name'],'searchName':'oats','quantity':100,
                            'unit':'g','state':self.food['state'],'stockRef':1}]*2,
            'steps':[{'action':'cook','ingredientRefs':[1,2],'instruction':'Skuhaj zob.'}],
        }
        wire={'output_text':json.dumps({'recipes':[proposal]})}
        body=AIGenerate(previewId=preview['previewId'],confirmation=True)
        with patch('nutrition.ai.urlopen',side_effect=lambda *args, **kwargs: BytesIO(json.dumps(wire).encode())) as provider:
            generated=endpoints['/ai/generate'](body,'creative-stock')['data']
            sent=json.loads(json.loads(provider.call_args_list[0].args[0].data)['input'])
            self.assertEqual(sent['stockItems'],preview['stockItems'])
            self.assertEqual(json.loads(json.loads(provider.call_args.args[0].data)['input'])['brief']['stockItems'], sent['stockItems'])
            self.assertNotIn('foodId',str(sent))
        draft=generated['drafts'][0]
        self.assertTrue(draft['recipe']['stockOnly'])
        self.assertEqual(draft['recipe']['review']['stock'],{
            'issues':[{'name':self.food['name'],'unit':'g','missing':'50','kind':'shortage'}],
            'maxPortions':'1.5'})
        adopt=endpoints['/ai/drafts/{draft_id}/adopt']
        with self.assertRaises(HTTPException) as shortage:
            adopt(draft['id'],Recipe(name='Zob',portions=2,
                  ingredients=[{'foodId':self.food['id'],'quantity':200}]))
        self.assertIn('Nedostaje na zalihama',shortage.exception.detail)
        adopted=adopt(draft['id'],Recipe(name='Zob',portions='1.5',
                      ingredients=[{'foodId':self.food['id'],'quantity':150}]))['data']
        self.assertEqual(adopted['portions'],'1.5')
        with self.connection() as db:
            self.assertEqual(sum(Decimal(i['availableQuantity']) for i in self.service.inventory(db)),Decimal(150))

    def test_ai_substitutions_return_exact_amounts_and_keep_recipe_unchanged(self):
        from nutrition.models import AICreativeBrief, AISubstitutionRequest
        endpoints, _ = self.ai_preview_for_oats()
        base={'name':self.food['name'],'searchName':'oats','quantity':100,'unit':'g','state':self.food['state']}
        preview=endpoints['/ai/preview'](AICreativeBrief(portions=2,category='lunch',preferences=['no-eggs']))['data']
        proposal={'name':'Zob','portions':2,'minutes':10,'method':'other','category':'lunch','tags':[],
                  'iconId':'bowl','ingredients':[base],
                  'steps':[{'action':'cook','ingredientRefs':[1],'instruction':'Skuhaj zob.'}]}
        draft=self.generate_mock_recipes(endpoints,preview,[proposal],'replacement-recipe')['drafts'][0]
        millet=self.service.save_food(Food(name='Proso',source='Test',allergensKnown=True,
                                         nutrients={'kcal':300}).model_dump())
        substitution=endpoints['/ai/drafts/{draft_id}/substitutions']
        body=AISubstitutionRequest(confirmation=True,ingredientIndex=0,notes="Ne volim zob.",recipe={
            'name':'Zob','portions':2,'method':'other','tags':[],
            'ingredients':[{**base,'foodId':self.food['id']}],'steps':['Skuhaj zob.'],
        })
        proso={'name':'Proso','searchName':'millet','quantity':100,'unit':'g','state':'label'}
        voda={'name':'Voda','searchName':'water','quantity':30,'unit':'ml','state':'label'}
        proposals=[
            {'replacements':[proso],'ratio':'1:1','note':'Skuhaj proso.','stepUpdates':[{'position':1,'instruction':'Skuhaj proso.'}]},
            {'replacements':[{**proso,'quantity':75}],'ratio':'3:4','note':'Manja količina.','stepUpdates':[]},
            {'replacements':[proso,voda],'ratio':None,'note':'Dodaj vodu.','stepUpdates':[{'position':1,'instruction':'Skuhaj proso s vodom.'}]},
        ]
        wire={'output_text':json.dumps({'options':proposals})}
        with patch('nutrition.ai.urlopen',return_value=BytesIO(json.dumps(wire).encode())) as provider:
            result=substitution(draft['id'],body,'replace-once')['data']
            replay=substitution(draft['id'],body,'replace-once')['data']
            self.assertEqual(result,replay)
            provider.assert_called_once()
            sent=json.loads(json.loads(provider.call_args.args[0].data)['input'])
            self.assertEqual(sent['targetIngredient'],1)
            self.assertEqual(sent['substitutionNotes'],'Ne volim zob.')
            self.assertEqual(sent['quickInstructions'],['Izostavi jaja.'])
            self.assertNotIn('foodId',str(sent))
        self.assertEqual([o['replacements'][0]['quantity'] for o in result['options']],['100','75','100'])
        self.assertEqual(result['options'][0]['replacements'][0]['foodId'],millet['id'])
        self.assertEqual(result['options'][0]['review']['kcalPerPortion'],'150')
        self.assertEqual(len(result['options'][2]['replacements']),2)
        self.assertTrue(result['options'][2]['review']['kcalPartial'])
        record=endpoints['/ai/requests/{request_id}'](result['requestId'])['data']
        self.assertEqual(record['result']['options'],result['options'])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_recipes').fetchone()[0],1)
            original=json.loads(db.execute('SELECT proposal_json FROM nutrition_ai_drafts WHERE id=?',(draft['id'],)).fetchone()[0])
            self.assertEqual(original['proposal']['ingredients'][0]['name'],self.food['name'])

    def saved_substitution_context(self):
        from nutrition.models import AISavedRecipeSubstitutionRequest

        endpoints, _ = self.ai_preview_for_oats()
        water = self.service.save_food(Food(name='Voda', unit='ml', source='Test', allergensKnown=True,
                                            nutrients={'kcal':0}).model_dump())
        saved = self.service.save_recipe(Recipe(
            name='Spremljena kaša', portions=2, author='Privatni autor', website='https://example.com/private',
            aiReviewNotes='Privatni naputak za spremanje', steps=['Skuhaj zob.'],
            ingredients=[{'foodId':water['id'], 'quantity':'200'}, {'foodId':self.food['id'], 'quantity':'100'}],
        ).model_dump())
        # The editor contains unsaved changes. Only the currently confirmed recipe should reach the provider.
        body = AISavedRecipeSubstitutionRequest(
            confirmation=True, expectedVersion=saved['version'], ingredientIndex=1, notes='Bez zobi.',
            recipe={'name':'Kaša za troje', 'portions':'3', 'method':'one_pot', 'tags':[],
                    'ingredients':[
                        {'name':'Voda', 'searchName':'water', 'quantity':'300', 'unit':'ml',
                         'state':water['state'], 'foodId':water['id']},
                        {'name':self.food['name'], 'searchName':'oats', 'quantity':'125.375', 'unit':'g',
                         'state':self.food['state'], 'foodId':self.food['id']}],
                    'steps':['Zagrij vodu.', 'Dodaj zob.']})
        return endpoints, saved, body

    def test_saved_recipe_substitution_is_private_idempotent_and_does_not_save(self):
        endpoints, saved, body = self.saved_substitution_context()
        substitute = endpoints['/recipes/{recipe_id}/substitutions']
        millet = self.service.save_food(Food(name='Proso', source='Test', allergensKnown=True,
                                             nutrients={'kcal':300}).model_dump())
        self.service.save_food(Food(name='Kikiriki', source='Test', allergensKnown=True,
                                    allergens=['peanut']).model_dump())
        self.service.log('before-swap', Log(date=self.service.today(), meal='lunch', kind='recipe',
            sourceId=saved['versionId'], quantity=1, consumeInventory=False).model_dump())
        with self.connection() as db:
            diary = self.service.diary(db, self.service.today())
            stock = self.service.inventory(db)
        option = {'ratio':None, 'note':'Skuhaj proso.', 'stepUpdates':[
            {'position':2, 'instruction':'Dodaj proso.', 'durationMinutes':12}]}
        replacement = {'name':'Proso', 'searchName':'millet', 'quantity':90.125, 'unit':'g', 'state':'label'}
        wire = {'output_text':json.dumps({'options':[
            {**option, 'replacements':[replacement]},
            {**option, 'replacements':[{**replacement, 'name':'Kikiriki', 'searchName':'peanuts'}]},
        ]})}
        with patch('nutrition.ai.urlopen', return_value=BytesIO(json.dumps(wire).encode())) as provider:
            result = substitute(saved['id'], body, 'saved-swap')['data']
            self.assertEqual(substitute(saved['id'], body, 'saved-swap')['data'], result)
            for recipe_id, request in [(saved['id'], body.model_copy(update={'ingredientIndex':0})),
                                       (self.recipe['id'], body)]:
                with self.assertRaises(HTTPException) as conflict:
                    substitute(recipe_id, request, 'saved-swap')
                self.assertEqual(conflict.exception.status_code, 409)
            provider.assert_called_once()
            payload = json.loads(provider.call_args.args[0].data)
        self.assertFalse(payload['store'])
        sent = json.loads(payload['input'])
        self.assertEqual(set(sent), {'name','portions','method','tags','ingredients','targetIngredient',
                                     'steps','substitutionNotes'})
        self.assertEqual((sent['name'], sent['portions'], sent['targetIngredient'], sent['substitutionNotes']),
                         ('Kaša za troje', '3', 2, 'Bez zobi.'))
        self.assertEqual(sent['steps'][1], {'position':2, 'instruction':'Dodaj zob.'})
        self.assertEqual(sent['ingredients'][1]['quantity'], '125.375')
        for item in sent['ingredients']:
            self.assertEqual(set(item), {'name','searchName','quantity','unit','state'})
        for value in (saved['id'], saved['versionId'], self.food['id'], saved['author'], saved['website'],
                      saved['aiReviewNotes'], 'peanut'):
            self.assertNotIn(value, payload['input'])
        accepted, blocked = result['options']
        self.assertTrue(accepted['applicable'])
        self.assertEqual(accepted['replacements'][0]['foodId'], millet['id'])
        self.assertEqual(accepted['replacements'][0]['quantity'], '90.125')
        self.assertEqual(accepted['stepUpdates'], option['stepUpdates'])
        self.assertTrue(blocked['restricted'])
        self.assertFalse(blocked['applicable'])
        status = endpoints['/ai/requests/{request_id}'](result['requestId'])['data']
        self.assertEqual(status['result'], result)
        with self.connection() as db:
            self.assertEqual(self.service.recipe(db, saved['id']), saved)
            self.assertEqual(self.service.diary(db, self.service.today()), diary)
            self.assertEqual(self.service.inventory(db), stock)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_ai_drafts').fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_recipe_versions').fetchone()[0], 2)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_ai_requests WHERE tokens_reserved>0').fetchone()[0], 1)

    def test_saved_recipe_substitution_rejects_invalid_stale_or_archived_input_before_ai(self):
        from pydantic import ValidationError
        from nutrition.models import AISavedRecipeSubstitutionRequest

        endpoints, saved, body = self.saved_substitution_context()
        substitute = endpoints['/recipes/{recipe_id}/substitutions']
        for changes in ({}, {'expectedVersion':0}, {'expectedVersion':True}, {'expectedVersion':1, 'ingredientIndex':2},
                        {'expectedVersion':1, 'confirmation':False}):
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                AISavedRecipeSubstitutionRequest.model_validate({**body.model_dump(exclude={'expectedVersion'}), **changes})
        for key, value in [('unit', 'piece'), ('state', 'dry'), ('foodId', 'missing')]:
            changed = body.model_copy(deep=True)
            setattr(changed.recipe.ingredients[1], key, value)
            with self.subTest(key=key), patch('nutrition.ai.urlopen') as provider:
                with self.assertRaises(HTTPException) as conflict:
                    substitute(saved['id'], changed, 'stale-food-'+key)
                self.assertEqual(conflict.exception.status_code, 409)
                provider.assert_not_called()
        self.service.save_recipe(Recipe(name='Novija verzija', portions=1, expectedVersion=saved['version'],
            ingredients=[{'foodId':self.food['id'], 'quantity':75}]).model_dump(), saved['id'])
        with self.connection() as db:
            db.execute('UPDATE nutrition_recipes SET archived=1 WHERE id=?', (self.recipe['id'],))
        with patch('nutrition.ai.urlopen') as provider:
            for recipe_id, status in [(saved['id'], 409), (self.recipe['id'], 404), ('missing', 404)]:
                with self.subTest(recipe_id=recipe_id):
                    with self.assertRaises(HTTPException) as rejected:
                        substitute(recipe_id, body, 'invalid-'+recipe_id)
                    self.assertEqual(rejected.exception.status_code, status)
            provider.assert_not_called()
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_ai_requests WHERE tokens_reserved>0').fetchone()[0], 0)

    def test_saved_recipe_substitution_retry_after_failure_counts_both_calls(self):
        endpoints, saved, body = self.saved_substitution_context()
        substitute = endpoints['/recipes/{recipe_id}/substitutions']
        response = BytesIO(json.dumps({'output_text':json.dumps({'options':[]})}).encode())
        with patch('nutrition.ai.urlopen', side_effect=[TimeoutError(), response]) as provider:
            with self.assertRaises(HTTPException) as failed:
                substitute(saved['id'], body, 'retry-swap')
            self.assertEqual(failed.exception.status_code, 503)
            result = substitute(saved['id'], body, 'retry-swap')['data']
            self.assertEqual(result['options'], [])
            self.assertEqual(substitute(saved['id'], body, 'retry-swap')['data'], result)
            self.assertEqual(provider.call_count, 2)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT state FROM nutrition_ai_requests WHERE tokens_reserved>0 ORDER BY state')
                             .fetchall(), [('failed',), ('success',)])

    def test_saved_recipe_substitution_reuses_an_in_flight_request(self):
        endpoints, saved, body = self.saved_substitution_context()
        substitute = endpoints['/recipes/{recipe_id}/substitutions']

        def retry_while_running(*args, **kwargs):
            pending = substitute(saved['id'], body, 'in-flight')
            self.assertEqual(pending.status_code, 409)
            self.assertEqual(json.loads(pending.body)['details']['code'], 'substitution_running')
            return BytesIO(json.dumps({'output_text':json.dumps({'options':[]})}).encode())

        with patch('nutrition.ai.urlopen', side_effect=retry_while_running) as provider:
            first = substitute(saved['id'], body, 'in-flight')
            self.assertEqual(substitute(saved['id'], body, 'in-flight'), first)
            provider.assert_called_once()

    def test_review_checks_replacement_declarations_without_persisting_positions(self):
        from nutrition.models import RecipeReviewUpdate, AIManualRecipeReview
        from pydantic import ValidationError

        endpoints, saved, _ = self.saved_substitution_context()
        review = endpoints['/recipes/{recipe_id}/review-and-save']
        restricted = self.service.save_food(Food(name='Kikiriki', source='Test', allergensKnown=True,
            allergens=['peanut']).model_dump())
        body = RecipeReviewUpdate(name=saved['name'], portions=2, expectedVersion=saved['version'],
            ingredients=[saved['ingredients'][0], {'foodId':restricted['id'], 'quantity':'25'}],
            substitutionPositions=[2])
        with self.assertRaises(ValidationError):
            RecipeReviewUpdate(**body.version_data(), substitutionPositions=[3])
        with patch('nutrition.ai_recipe_review.request_ai_output') as provider:
            with self.assertRaises(HTTPException) as blocked:
                review(saved['id'], body, 'blocked')
            self.assertEqual(blocked.exception.status_code, 422)
            provider.assert_not_called()
            body.ingredients[1].foodId = self.food['id']
            provider.return_value = AIManualRecipeReview(steps=[{
                'instruction':'Dodaj zob u vodu.', 'ingredientRefs':[1,2], 'durationMinutes':1}])
            pending = review(saved['id'], body, 'corrected')
            self.assertEqual(pending.status_code,409)
            view=json.loads(pending.body)['details']
            self.assertNotIn('substitutionPositions', provider.call_args.args[2])
            from nutrition.models import RecipeReviewConfirm
            decision=RecipeReviewConfirm(**{**body.version_data(),
                'steps':['Dodaj zob u vodu. Provjeri privatni naputak prije posluzivanja.'],
                'aiReviewNotes':view['notes']}, substitutionPositions=body.substitutionPositions,
                draftId=view['draftId'],confirmed=True)
            updated=endpoints['/recipes/review-confirm'](decision)['data']
            provider.assert_called_once()
        self.assertNotIn('substitutionPositions', updated)
        self.assertEqual(updated['version'], saved['version']+1)
        with self.connection() as db:
            data = db.execute('SELECT data_json FROM nutrition_recipe_versions WHERE recipe_id=? AND version_number=?',
                              (saved['id'], updated['version'])).fetchone()[0]
            self.assertNotIn('substitutionPositions', json.loads(data))

    def test_saved_recipe_substitution_discards_a_response_after_concurrent_edit(self):
        endpoints, saved, body = self.saved_substitution_context()
        substitute = endpoints['/recipes/{recipe_id}/substitutions']

        def change_during_call(*args, **kwargs):
            self.service.save_recipe(Recipe(name='Istodobna izmjena', portions=3, expectedVersion=saved['version'],
                ingredients=[{'foodId':self.food['id'], 'quantity':60}]).model_dump(), saved['id'])
            return BytesIO(json.dumps({'output_text':json.dumps({'options':[]})}).encode())

        with patch('nutrition.ai.urlopen', side_effect=change_during_call) as provider:
            with self.assertRaises(HTTPException) as conflict:
                substitute(saved['id'], body, 'concurrent-swap')
            self.assertEqual(conflict.exception.status_code, 409)
            provider.assert_called_once()
        with self.connection() as db:
            current = self.service.recipe(db, saved['id'])
            self.assertEqual((current['name'], current['version']), ('Istodobna izmjena', 2))
            self.assertEqual(self.service.recipe(db, version_id=saved['versionId']), saved)
            self.assertEqual(db.execute('SELECT state, result_json FROM nutrition_ai_requests WHERE tokens_reserved>0')
                             .fetchall(), [('failed', None)])

    def test_meal_text_sends_only_description_and_replays_analysis(self):
        from nutrition.meal_text import MealText

        endpoints, _ = self.ai_preview_for_oats()
        body = MealText(text='Pojeo sam veliku bananu.')
        wire = {'output_text':json.dumps({'items':[{
            'name':'Banana','searchName':'Bananas, raw','grams':136,'note':None,
        }]})}
        with patch('nutrition.ai.urlopen',return_value=BytesIO(json.dumps(wire).encode())) as provider:
            first = endpoints['/ai/meal-text'](body,'banana')['data']
            replay = endpoints['/ai/meal-text'](body,'banana')['data']
            self.assertEqual(first,replay)
            self.assertEqual(first['items'][0]['grams'],136)
            provider.assert_called_once()
            params = json.loads(provider.call_args.args[0].data)
            self.assertEqual(json.loads(params['input']),{'mealDescription':body.text})
            self.assertFalse(params['store'])

    def test_unified_meal_analysis_selects_text_or_vision_and_requires_photo_consent(self):
        from asyncio import run
        from fastapi import Request
        from nutrition.routes import create_router

        core = SimpleNamespace(archive_connection=self.connection, iso_today=self.service.today,
                               initialize_archive=lambda: None, ENV={}, OPENAI_LAB_MODEL='test')
        with patch('nutrition.meal_text.interpret', return_value={'items': []}) as parse_text, \
             patch('nutrition.photo.analyze_photo', return_value={'items': [], 'question': None}) as parse_image:
            endpoint = next(route.endpoint for route in create_router(core).routes
                            if route.path == '/api/nutrition/ai/meal')

            def submit(payload):
                async def receive():
                    return {'type': 'http.request', 'body': json.dumps(payload).encode()}
                return run(endpoint(Request({'type': 'http'}, receive), 'test-unified'))

            description = 'Sendvič i banana'
            self.assertTrue(submit({'text': description})['ok'])
            parse_text.assert_called_once()
            self.assertEqual(parse_text.call_args.args[2:], (description, 'test-unified'))
            parse_image.assert_not_called()
            photo = {'text': description, 'image': '/9g='}
            with self.assertRaises(HTTPException) as missing_consent:
                submit(photo)
            self.assertEqual(missing_consent.exception.status_code, 422)
            parse_image.assert_not_called()
            self.assertTrue(submit({**photo, 'photoConsent': True})['ok'])
            parse_text.assert_called_once()
            parse_image.assert_called_once()
            self.assertEqual(parse_image.call_args.args[2:], (b'\xff\xd8', 'test-unified', description))

    def test_meal_text_confirmation_is_atomic_and_replays_without_usda(self):
        from nutrition.meal_text import AcceptedMeal
        from nutrition.routes import create_router

        core = SimpleNamespace(archive_connection=self.connection,iso_today=self.service.today,
                               initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='test')
        endpoints = {r.path:r.endpoint for r in create_router(core).routes}
        save = endpoints['/api/nutrition/diary/ai-meal-entries']
        day = self.service.today()
        body = AcceptedMeal(date=day,meal='lunch',entries=[{'sourceId':11,'quantity':150},{'sourceId':12,'quantity':200}])
        def declaration(_core,path,_params,timeout):
            source_id = int(path.split('/')[1])
            return {'fdcId':source_id,'description':f'USDA test {source_id}','dataType':'SR Legacy',
                    'foodNutrients':[{'nutrient':{'id':1008,'name':'Energy','unitName':'kcal'},'amount':80},
                                     {'nutrient':{'id':1087,'name':'Calcium, Ca','unitName':'mg'},'amount':20}]}
        with patch('nutrition.meal_text.fetch_usda',side_effect=declaration):
            saved = save(body,'accept')['data']
            self.assertEqual(len(saved['entries']),2)
            future = body.model_copy(update={'date':day+timedelta(days=1)})
            self.assertEqual(len(save(future,'future-meal')['data']['entries']),2)
            invalid = body.model_copy(update={'meal':'evening_snack'})
            with self.assertRaises(HTTPException):
                save(invalid,'disabled-meal')
        with patch('nutrition.meal_text.fetch_usda',side_effect=AssertionError('replay fetched USDA')):
            self.assertEqual(save(body,'accept')['data'],saved)
        with self.connection() as db:
            diary = self.service.diary(db,day)
            entries = diary['entries']
            self.assertEqual(len(entries),2)
            self.assertEqual({entry['nutrients']['kcal'] for entry in entries},{'120','160'})
            self.assertTrue(all(entry['micronutrients'] for entry in entries))
            self.assertEqual(db.execute("SELECT COUNT(*) FROM nutrition_operations WHERE idempotency_key='disabled-meal'").fetchone()[0],0)

    def test_ai_removal_requires_an_instruction_and_leaves_a_recipe(self):
        from nutrition.ai_substitution import resolve_options
        from nutrition.models import AISubstitutionOption, AISubstitutionRecipe

        item = {'name':self.food['name'], 'searchName':'oats', 'quantity':100,
                'unit':'g', 'state':self.food['state'], 'foodId':self.food['id']}
        recipe = AISubstitutionRecipe(name='Zob i cimet', portions=2, method='other', tags=[],
                                      ingredients=[item, {**item, 'name':'Cimet'}],
                                      steps=['Skuhaj zob i dodaj cimet.'])
        option = AISubstitutionOption(replacements=[], ratio=None, note='Izostavi cimet.',
                                      stepUpdates=[{'position':1,'instruction':'Skuhaj zob.','durationMinutes':5}])
        with self.connection() as db:
            self.assertEqual(resolve_options(db,self.service,recipe,1,[option],None), [])
            result = resolve_options(db,self.service,recipe,1,[option],None,allow_removal=True)
        self.assertEqual(result[0]['replacements'], [])
        self.assertTrue(result[0]['applicable'])
        self.assertEqual(result[0]['stepUpdates'][0]['durationMinutes'],5)

    def test_ai_substitution_stock_counts_ingredients_already_in_recipe(self):
        from nutrition.ai import strict_stock_preview
        from nutrition.ai_substitution import resolve_options
        from nutrition.models import AISubstitutionOption, AISubstitutionRecipe
        with self.connection() as db, self.assertRaises(DomainError):
            strict_stock_preview(db,self.service)
        self.receipt('shared-stock',100)
        with self.connection() as db:
            stock=strict_stock_preview(db,self.service)
            food={'name':self.food['name'],'searchName':'oats','quantity':80,
                  'state':self.food['state'],'unit':'g','foodId':self.food['id']}
            recipe=AISubstitutionRecipe(name='Recept',portions=2,method='other',tags=[],
                ingredients=[{**food,'name':'Brašno','foodId':None},food],steps=['Pomiješaj sastojke.'])
            candidate={k:v for k,v in food.items() if k!='foodId'}
            option=AISubstitutionOption(replacements=[{**candidate,'quantity':30,'stockRef':1}],
                                        ratio=None,note='Dodaj zob.',stepUpdates=[])
            result=resolve_options(db,self.service,recipe,0,[option],stock)[0]
        self.assertFalse(result['applicable'])
        self.assertEqual(result['stockIssues'][0]['missing'],'10')

    def test_ai_creative_adoption_validates_foods_and_saves_once(self):
        from nutrition.models import AICreativeBrief
        endpoints, _ = self.ai_preview_for_oats()
        brief = AICreativeBrief(portions=2, category='lunch')
        preview = endpoints['/ai/preview'](brief)['data']
        proposal = {
            'name':'Zobene pahuljice','portions':2,'minutes':10,'method':'other',
            'category':'lunch','tags':[],'iconId':'bowl',
            'ingredients':[{'name':self.food['name'],'searchName':'oats dry','quantity':100,'unit':'g','state':'dry'}],
            'steps':[{'action':'cook','ingredientRefs':[1],'instruction':'Skuhaj zob.'}],
        }
        generated = self.generate_mock_recipes(endpoints, preview, [proposal], 'creative-adopt')
        draft_id = generated['drafts'][0]['id']
        adopt = endpoints['/ai/drafts/{draft_id}/adopt']
        unverified = self.service.save_food(Food(name='Nepotvrđeni sastojak',source='Test').model_dump())
        body = Recipe(name='Moja zob',portions=2,author='OpenAI',iconId='bowl',steps=['Skuhaj zob.'],
                      ingredients=[{'foodId':unverified['id'],'quantity':100}])
        with self.assertRaises(HTTPException) as error:
            adopt(draft_id,body)
        self.assertIn('alergena',error.exception.detail)
        body.ingredients[0].foodId = self.food['id']
        first = adopt(draft_id,body)['data']
        self.assertEqual(adopt(draft_id,body)['data']['versionId'],first['versionId'])
        self.assertEqual(first['author'],'OpenAI')
        self.assertEqual(first['ingredients'][0]['foodId'],self.food['id'])
        body.name = 'Kasnija promjena'
        with self.assertRaises(HTTPException) as conflict:
            adopt(draft_id,body)
        self.assertEqual(conflict.exception.status_code,409)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_recipes').fetchone()[0],2)
            self.assertEqual(db.execute('SELECT saved_recipe_id FROM nutrition_ai_drafts WHERE id=?',(draft_id,)).fetchone()[0],
                             first['id'])

    def test_ai_rejects_allergen_only_in_instructions(self):
        endpoints, preview = self.ai_preview_for_oats()
        recipe = {'name':'Synthetic dish', 'portions':1, 'minutes':5,
                  'ingredients':[{'name':self.food['name'], 'quantity':50}],
                  'steps':['Stir in peanut butter.']}
        with self.assertRaises(HTTPException) as error:
            self.generate_mock_recipes(endpoints, preview, [recipe, recipe])
        self.assertEqual(error.exception.status_code, 422)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_ai_drafts').fetchone()[0], 0)

    def test_ai_steps_reject_undeclared_refs_aliases_and_incomplete_steps(self):
        from pydantic import ValidationError
        from nutrition.models import AIProposal

        for step in ('Dodaj kikiriki.', 'Stir in groundnuts.', 'Dodaj sol.',
                     {'action':'mix', 'ingredientRefs':[1, 2]},
                     {'action':'groundnuts', 'ingredientRefs':[1]},
                     {'action':'mix', 'ingredientRefs':[1], 'note':'Dodaj arašide.'},
                     {'action':'mix', 'ingredientRefs':['zob']},
                     {'action':'mix'}, {'action':'mix', 'ingredientRefs':[]}):
            with self.subTest(step=step), self.assertRaises(ValidationError):
                AIProposal.model_validate({**self.ai_proposal(), 'steps':[step]})

    def test_ai_rejects_unconfirmed_ingredient_alias_atomically(self):
        endpoints, preview = self.ai_preview_for_oats()
        valid = self.ai_proposal()
        alias = {**valid, 'ingredients':[{'name':'Avena sativa', 'quantity':50}]}
        with self.assertRaises(HTTPException) as error:
            self.generate_mock_recipes(endpoints, preview, [valid, alias])
        self.assertEqual(error.exception.status_code, 422)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_ai_drafts').fetchone()[0], 0)

    def test_ai_structured_recipe_saves_local_steps_without_inventory_changes(self):
        endpoints, preview = self.ai_preview_for_oats()
        valid = self.ai_proposal()
        result = self.generate_mock_recipes(endpoints, preview, [valid, valid])
        draft = result['drafts'][0]
        expected = ['Skuhaj: Test oats.']
        self.assertEqual(draft['recipe']['steps'], expected)
        self.assertEqual(endpoints['/ai/requests/{request_id}'](result['requestId'])['data']['result'], result)
        save = endpoints['/ai/drafts/{draft_id}/save']
        saved = save(draft['id'])['data']
        self.assertEqual(saved['steps'], expected)
        self.assertEqual(saved['ingredients'][0]['foodId'], self.food['id'])
        self.assertEqual(save(draft['id'])['data']['id'], saved['id'])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_inventory_transactions').fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT quantity FROM nutrition_inventory_lots').fetchone()[0], 100000)

    def test_ai_rechecks_changed_allergens_on_save(self):
        endpoints, preview = self.ai_preview_for_oats()
        self.service.save_food(Food(name=self.food['name'], source='Synthetic label',
                                    allergensKnown=True, allergens=['oats'],
                                    expectedVersion=self.food['version']).model_dump(), self.food['id'])
        result = self.generate_mock_recipes(endpoints, preview, [self.ai_proposal()]*2)
        self.service.save_profile(Profile(effectiveDate='2026-11-14', expectedVersion=1,
                                          allergens=['OATS']).model_dump())
        with self.assertRaises(HTTPException) as error:
            endpoints['/ai/drafts/{draft_id}/save'](result['drafts'][0]['id'])
        self.assertEqual(error.exception.status_code, 422)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_recipes').fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT COUNT(saved_recipe_id) FROM nutrition_ai_drafts').fetchone()[0], 0)

    def test_ai_old_unverified_draft_is_blocked_on_save_status_and_replay(self):
        endpoints, preview = self.ai_preview_for_oats()
        result = self.generate_mock_recipes(endpoints, preview, [self.ai_proposal()]*2)
        draft = result['drafts'][0]
        draft['recipe']['steps'] = ['Add peanut butter.']
        with self.connection() as db:
            db.execute('UPDATE nutrition_ai_drafts SET proposal_json=? WHERE id=?', (json.dumps(draft['recipe']), draft['id']))
            db.execute('UPDATE nutrition_ai_requests SET result_json=? WHERE id=?', (json.dumps(result), result['requestId']))
        with self.assertRaises(HTTPException):
            endpoints['/ai/drafts/{draft_id}/save'](draft['id'])
        with self.assertRaises(HTTPException):
            endpoints['/ai/requests/{request_id}'](result['requestId'])
        with patch('nutrition.ai.urlopen') as provider, self.assertRaises(HTTPException):
            endpoints['/ai/generate'](AIGenerate(previewId=preview['previewId'], confirmation=True), 'try')
        provider.assert_not_called()

    def test_ai_large_selected_lots_and_fresh_availability(self):
        from nutrition.models import AIPreview
        endpoints,_=self.ai_preview_for_oats()
        lot_ids=[]
        ingredients=[]
        for name,stock,serving in [('Milk',12000,200),('Rolled oats',1500,50),('Strawberry',2500,80)]:
            food=self.service.save_food(Food(name=name,source='Test',allergensKnown=True).model_dump())
            receipt={'foodId':food['id'],'quantity':stock,'location':'pantry','cost':None,'receivedOn':self.service.today()}
            lot=self.service.repo.operation('receipt',name,receipt,lambda db,op:self.service.receive(db,op,receipt))
            lot_ids.append(lot['lotId'])
            ingredients.append({'name':name,'quantity':serving})
        def preview():
            return endpoints['/ai/preview'](AIPreview(lotIds=lot_ids))['data']
        recipe={**self.ai_proposal(),'ingredients':ingredients,'steps':[{'action':'mix','ingredientRefs':[1,2,3]}]}
        result=self.generate_mock_recipes(endpoints,preview(),[recipe,recipe])
        self.assertEqual(len(result['drafts']),2)
        pending=preview()
        with self.connection() as db:
            db.execute('UPDATE nutrition_inventory_lots SET quantity=0 WHERE id=?',(lot_ids[1],))
        with self.assertRaises(HTTPException) as error:
            self.generate_mock_recipes(endpoints,pending,[recipe,recipe],'changed')
        self.assertIn('više nije dovoljna',error.exception.detail)
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_ai_drafts').fetchone()[0],2)

    def test_ai_response_diagnostics_and_preview_quantity(self):
        from nutrition.ai import parse_response
        base=self.ai_proposal()
        ingredients=[{'name':name,'quantity':q} for name,q in [('Milk',200),('Oats',50),('Berries',80)]]
        recipe={**base,'ingredients':ingredients,'steps':[{'action':'mix','ingredientRefs':[1,2,3]}]}
        def response(second):
            return {'output_text':json.dumps({'recipes':[recipe,second]})}
        self.assertEqual(len(parse_response(response(recipe)).recipes),2)
        for refs,reason in [([1,2],'sastojak broj 3'),([1,4],'nepostojeći sastojak broj 4')]:
            with self.assertRaisesRegex(DomainError,reason):
                parse_response(response({**recipe,'steps':[{'action':'mix','ingredientRefs':refs}]}))
        with self.assertRaisesRegex(DomainError,'količina'):
            parse_response(response({**recipe,'ingredients':[{'name':'Milk','quantity':-1}]}))
        with self.assertRaisesRegex(DomainError,'ne sadrži tekst'):
            parse_response({})
        endpoints,preview=self.ai_preview_for_oats()
        self.receipt('extra','200')
        oversize={**base,'ingredients':[{'name':self.food['name'],'quantity':110}]}
        with self.assertRaises(HTTPException) as error:
            self.generate_mock_recipes(endpoints,preview,[base,oversize])
        with self.connection() as db:
            self.assertEqual(db.execute("SELECT error FROM nutrition_ai_requests WHERE state='failed'").fetchone()[0],error.exception.detail)
            self.assertIn('premašuje potvrđenu količinu',error.exception.detail)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_ai_drafts').fetchone()[0],0)

    def test_ai_wire_quantity_has_same_limits_as_local_decimal(self):
        from nutrition.ai import request_recipes, parse_response
        proposal=self.ai_proposal()
        with patch('nutrition.ai.urlopen',return_value=BytesIO(json.dumps(
                {'output_text':json.dumps({'recipes':[proposal,proposal]})}).encode())) as network:
            request_recipes('synthetic','synthetic',[])
        schema=json.loads(network.call_args.args[0].data)['text']['format']['schema']
        for definition,field in [('AIIngredient','quantity'),('AIProposal','portions')]:
            shape=schema['$defs'][definition]['properties'][field]
            self.assertEqual(shape['type'],'number')
            self.assertEqual(shape['multipleOf'],0.001)
            self.assertEqual(shape['minimum'],0.001)
            self.assertEqual(shape['maximum'],999999999.999)
        for value,reason in [('200 g','decimalni broj'),(0,'veća od nule'),
                             ('0.0001','tri decimale'),('1000000000','prevelika')]:
            with self.subTest(value=value):
                bad={**proposal,'ingredients':[{'name':'Test oats','quantity':value}]}
                with self.assertRaisesRegex(DomainError,reason):
                    parse_response({'output_text':json.dumps({'recipes':[bad,proposal]})})
        valid={**proposal,'portions':'1.5','ingredients':[{'name':'Test oats','quantity':'0.001'}]}
        result=parse_response({'output_text':json.dumps({'recipes':[valid,valid]})})
        self.assertEqual(result.recipes[0].ingredients[0].quantity,Decimal('0.001'))

    def test_ai_payload_contains_only_names_amounts_and_static_instructions(self):
        from nutrition.ai import request_recipes
        from io import BytesIO
        proposals={'recipes':[self.ai_proposal()]*2}
        response=BytesIO(json.dumps({'output_text':json.dumps(proposals)}).encode())
        with patch('nutrition.ai.urlopen',return_value=response) as network:
            result=request_recipes('synthetic-key','synthetic-model',[{'name':'Test oats','quantity':'100','unit':'g'}])
        payload=json.loads(network.call_args.args[0].data)
        self.assertEqual(json.loads(payload['input']),[{'name':'Test oats','quantity':'100','unit':'g'}])
        self.assertFalse(payload['store']);self.assertNotIn('Garmin',payload['input']);self.assertEqual(len(result.recipes),2)

    def test_ai_is_opt_in_budgeted_and_never_consumes_inventory(self):
        from nutrition.routes import create_router
        from nutrition.models import AIPreview,AIGenerate,AIOutput
        from fastapi import HTTPException
        self.receipt('stock','100')
        core=SimpleNamespace(archive_connection=self.connection,iso_today=lambda:date(2026,11,14),initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='synthetic',OPENAI_LAB_MODEL='synthetic')
        router=create_router(core);endpoint=lambda path:next(r.endpoint for r in router.routes if r.path=='/api/nutrition'+path)
        with self.connection() as db:lot=self.service.inventory(db)[0]
        p=endpoint('/ai/preview')(AIPreview(lotIds=[lot['id']]))['data']
        with self.assertRaises(HTTPException):endpoint('/ai/generate')(AIGenerate(previewId=p['previewId'],confirmation=True),'budget-off')
        self.service.save_profile(Profile(effectiveDate='2026-11-14',aiDailyRequests=2,aiDailyTokens=16000).model_dump())
        output=AIOutput(recipes=[self.ai_proposal()]*2)
        with patch('nutrition.ai.request_recipes',return_value=output) as network:
            result=endpoint('/ai/generate')(AIGenerate(previewId=p['previewId'],confirmation=True),'valid')
            repeated=endpoint('/ai/generate')(AIGenerate(previewId=p['previewId'],confirmation=True),'valid')
        self.assertEqual(result,repeated);self.assertEqual(network.call_count,1)
        with self.connection() as db:self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],100000)

    def test_scheduled_prep_is_separate_from_cooking_and_reversible(self):
        from nutrition.repository import uid
        self.receipt('stock','100')
        schedule_id=uid()
        with self.connection() as db:db.execute('INSERT INTO nutrition_prep_schedule(id,planned_date,recipe_version_id,portions) VALUES (?,?,?,?)',(schedule_id,'2026-11-14',self.recipe['versionId'],2000))
        with self.connection() as db:self.assertEqual(db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],100000)
        cooked=self.service.cook('scheduled',Cook(recipeVersionId=self.recipe['versionId'],portions='2',location='fridge',asOf='2026-11-14',scheduleId=schedule_id).model_dump())
        with self.connection() as db:self.assertEqual(db.execute('SELECT status FROM nutrition_prep_schedule').fetchone()[0],'prepared')
        self.service.reverse('undo',cooked['operationId'])
        with self.connection() as db:self.assertEqual(db.execute('SELECT status FROM nutrition_prep_schedule').fetchone()[0],'planned')

    def test_adaptive_is_user_authored_and_requires_known_base_targets(self):
        from nutrition.adaptive import SportsAdjustment,preview
        adjustment=SportsAdjustment(trainingLabel='Synthetic training',durationMinutes=60,extraCalories='100',extraCarbs='25',expectedVersion=0)
        with self.assertRaises(DomainError):preview({},adjustment)
        result=preview({'calories':'2200','carbs':'200'},adjustment)
        self.assertEqual(result['calories'],'2300');self.assertEqual(result['carbs'],'225')

    def test_ai_retries_only_explicit_rate_limit_and_rejects_invalid_output(self):
        from nutrition.ai import request_recipes
        from io import BytesIO
        from urllib.error import HTTPError
        from pydantic import ValidationError
        response=BytesIO(json.dumps({'output_text':'{}'}).encode())
        rejected=HTTPError('https://example.invalid',429,'Rate limited',{},BytesIO(b'{"error":{"code":"rate_limit_exceeded"}}'))
        with patch('nutrition.ai.urlopen',side_effect=[rejected,response]) as network,patch('nutrition.ai.time.sleep'):
            with self.assertRaises(DomainError):request_recipes('synthetic','synthetic',[])
        self.assertEqual(network.call_count,2)


if __name__=='__main__':unittest.main()
