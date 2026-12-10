import sqlite3
import unittest
from datetime import date, timedelta

from nutrition.migrations import MIGRATIONS
from nutrition.models import Food, Log, Recipe
from nutrition.service import NutritionService
from studio_analytics.migrations import migration_12
from studio_analytics.training_nutrition import describe_group, observed_nutrition_patterns, training_nutrition_day

DAY = timedelta(days=1)


class TrainingNutritionTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        for migration in MIGRATIONS.values():
            migration(self.db)
        migration_12(self.db)
        self.db.executescript("""CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT,sport TEXT,is_run INTEGER,
          distance_meters REAL,duration_seconds REAL,pace_seconds_per_km REAL,average_heart_rate REAL,training_load REAL,elevation_gain REAL);
          CREATE TABLE activity_rpe(activity_id TEXT,activity_date TEXT,rpe REAL,updated_at TEXT);
          CREATE TABLE daily_journal(entry_date TEXT,fatigue REAL,updated_at TEXT);""")
        self.day = date(2026,1,1)
        self.service = NutritionService(lambda:self.db,lambda:self.day)
        self.food = self.service.save_food(Food(name='Synthetic oats',source='Synthetic',
            nutrients={'kcal':100,'carbs':20,'fiber':4},
            nutritionData={'carbDefinition':'eu_available'}).model_dump())

    def run_row(self, id, offset, pace, pulse, subtype='running', elevation=20):
        self.db.execute('INSERT INTO activities VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            (str(id),str(self.day-offset*DAY),'Run '+str(id),subtype,1,5000,pace*5,pace,pulse,40,elevation))

    def diary(self, offset, quantity, complete=True):
        day = self.day-offset*DAY
        self.service.log('meal-'+str(offset),Log(date=day,meal='lunch',kind='food',sourceId=self.food['id'],
                          quantity=quantity,consumeInventory=False).model_dump())
        if complete:
            self.db.execute('UPDATE nutrition_diary_days SET complete=1 WHERE entry_date=?',(str(day),))
            self.db.commit()

    def test_analysis_uses_two_reference_groups_and_their_own_previous_dates(self):
        self.run_row(1,0,340,140)
        for id,offset in ((2,1),(3,2),(4,7),(5,8)):
            self.run_row(id,offset,350+id,138)
        for id,offset in ((6,3),(7,4),(8,5)):
            self.run_row(id,offset,340,125+id)
        self.db.commit()
        self.diary(0,999)
        self.diary(1,200)
        self.diary(2,100)
        self.diary(3,120,complete=False)
        self.diary(8,150)
        for offset in (4,5,6):
            self.diary(offset,300)
        self.db.execute('PRAGMA query_only=ON')
        report = training_nutrition_day(self.db,self.day,self.day)
        workout, = report['workouts']
        pace,pulse = workout['groups']
        self.assertTrue(workout['mixed'])
        self.assertTrue(pace['notable'] and pulse['notable'])
        self.assertEqual((pace['delta'],pulse['delta']),(-13,8))
        self.assertEqual({r['run']['id'] for r in pace['references']},{'2','3','4'})
        self.assertEqual({r['run']['id'] for r in pulse['references']},{'6','7','8'})
        self.assertEqual((pace['nutrition']['carbs']['availableDays'],pace['nutrition']['carbs']['referenceDays']),(2,3))
        self.assertEqual((pace['nutrition']['carbs']['delta'],pulse['nutrition']['carbs']['delta']),(15,-20))
        self.assertEqual(report['food']['metrics']['kcal']['value'],'200')
        self.assertEqual([(item['name'],item['carbs']) for item in report['food']['contributions']['carbs']],
                         [('Synthetic oats','40')])
        self.assertNotIn('contributions',pace['references'][0]['food'])

    def test_same_reference_day_counts_once_for_diet_and_missing_reason_is_specific(self):
        self.run_row(1,0,340,140)
        self.run_row(2,1,351,140)
        self.run_row(3,1,353,140)
        self.run_row(4,2,352,140)
        self.db.commit()
        self.diary(1,200)
        self.diary(2,100)
        report = training_nutrition_day(self.db,self.day,self.day)
        pace = report['workouts'][0]['groups'][0]
        self.assertEqual(pace['count'],3)
        carbs = pace['nutrition']['carbs']
        self.assertEqual((carbs['availableDays'],carbs['referenceDays'],carbs['delta']),(1,2,20))
        self.assertEqual(pace['contextComparison']['load']['totalDates'],2)
        self.db.execute('UPDATE nutrition_diary_days SET complete=0 WHERE entry_date=?',
                        (str(self.day-DAY),))
        carbs = training_nutrition_day(self.db,self.day,self.day)['workouts'][0]['groups'][0]['nutrition']['carbs']
        self.assertIsNone(carbs['delta'])
        self.assertEqual(carbs['reason'],'unconfirmed_current_diary')

    def test_reported_carbs_survive_unavailable_or_partial_comparison(self):
        self.run_row(1,0,340,140)
        self.run_row(2,1,351,140)
        self.db.commit()
        fixture = [
            (1, 13, '33', None, 'unknown'),        # 429 g + 7 g from the recorded recipe
            (1, 1, '7', '1', 'unknown'),
            (2, 8, '38.5', None, 'unknown'),       # 308 g + 1.8 g including 1.8 g of fiber
            (2, 1, '1.8', '1.8', 'total_including_fiber'),
            (3, 1, '0', '0', 'eu_available'),
            (4, 1, None, None, 'unknown'),
        ]
        for index,(offset,count,carbs,fiber,definition) in enumerate(fixture):
            day = self.day-offset*DAY
            food = self.service.save_food(Food(name=f'Synthetic item {index}', source='Synthetic',
                nutrients={'kcal':'100','carbs':carbs,'fiber':fiber},
                nutritionData={'carbDefinition':definition}).model_dump())
            recipe = self.service.save_recipe(Recipe(name='Synthetic planned recipe' + str(index),portions=1,
                ingredients=[{'foodId':food['id'],'quantity':100}]).model_dump())
            for item in range(count):
                use_recipe = index == 1
                self.service.log(f'carb-fixture-{index}-{item}',Log(date=day,meal='lunch',
                    kind='recipe' if use_recipe else 'food',sourceId=recipe['versionId'] if use_recipe else food['id'],
                    quantity=1 if use_recipe else 100,consumeInventory=False).model_dump())
            if index == 1:
                self.service.save_plan(dict(date=day,meal='dinner',recipeVersionId=recipe['versionId'],portions='2'))
            self.db.execute('UPDATE nutrition_diary_days SET complete=1 WHERE entry_date=?',(str(day),))
            self.db.commit()

        report = training_nutrition_day(self.db,self.day,self.day)
        food = report['food']
        self.assertEqual(food['pending'],{'planned':2.0})
        carbs = food['metrics']['carbs']
        self.assertEqual(carbs['recorded'],dict(value='436',knownSum='436',covered=14,estimated=False))
        self.assertEqual((carbs['value'],carbs['knownSum'],carbs['covered']),(None,None,0))
        diary = self.service.diary(self.db,self.day-DAY,include_plans=False)
        self.assertEqual(carbs['recorded']['value'],diary['nutrients']['carbs'])
        contrast = report['workouts'][0]['groups'][0]['nutrition']['carbs']
        self.assertIsNone(contrast['delta'])
        self.assertEqual((contrast['availableDays'],contrast['referenceDays']),(0,1))
        prior = report['workouts'][0]['groups'][0]['references'][0]['food']['metrics']['carbs']
        self.assertEqual(prior['recorded'],dict(value='309.8',knownSum='309.8',covered=9,estimated=False))
        self.assertEqual((prior['value'],prior['knownSum'],prior['covered'],prior['estimated']),(None,'0',1,True))
        days = self.service.trend_days(self.db,self.day-4*DAY,self.day-3*DAY,recorded_only=True)
        self.assertIsNone(days[0]['metrics']['carbs']['recorded']['value'])
        self.assertEqual(days[1]['metrics']['carbs']['recorded']['value'],'0')

    def test_treadmill_needs_existing_explicit_comparison_mode(self):
        self.run_row(1,0,340,140,'treadmill_running',None)
        self.run_row(2,1,355,140,'treadmill_running',None)
        self.run_row(3,2,355,140)
        self.db.commit()
        direct = training_nutrition_day(self.db,self.day,self.day)
        enabled = training_nutrition_day(self.db,self.day,self.day,treadmill=True)
        self.assertEqual(direct['workouts'][0]['groups'][0]['count'],0)
        self.assertEqual(enabled['workouts'][0]['groups'][0]['count'],1)
        self.assertEqual(enabled['workouts'][0]['method'],'prior7-treadmill-recorded-v1')
        self.assertFalse(enabled['workouts'][0]['groups'][0]['notable'])

    def test_practical_threshold_and_strict_mad(self):
        def summary(values,days,delta):
            metric='paceSecondsPerKm'
            return describe_group(dict(metric=metric,accepted=[{metric:v,'date':day} for v,day in zip(values,days)],
                delta=delta,count=len(values),current=345+delta,reference=345,unit='s/km',
                aggregation='median',status='available',reasons={}))
        self.assertTrue(summary([344,345,346],['a','b','c'],-5)['notable'])
        self.assertFalse(summary([340,345,350],['a','b','c'],-5)['notable'])
        self.assertFalse(summary([344,345,346],['a','b','b'],-6)['notable'])
        self.assertFalse(summary([344,345,346],['a','b','c'],-4.99)['notable'])

    def test_pattern_uses_disjoint_calendar_pairs_and_known_context(self):
        records=[]
        days={}
        for i in range(10):
            day=str(self.day+i*2*DAY)
            records.append(dict(id=str(i+1),date=day,type='running',isRun=True,distanceMeters=5000,
                paceSecondsPerKm=350-i%2*8,avgHeartRate=140,elevationGain=20))
            nutrient=dict(value=100+i%2*50,estimated=False)
            days[day]=dict(food=dict(complete=True,entryCount=1,metrics={'carbs':nutrient,'kcal':nutrient}),
                           previousTraining={'load':40},health={'sleepSeconds':{'reference':{'current':25200}}})
        result=observed_nutrition_patterns(records,days,'running')
        first=result[0]
        self.assertEqual((first['pairs'],first['spanDays'],first['direction']),(5,18,'lowerAfterHigher'))
        days[records[0]['date']]['previousTraining']['load']=None
        limited=observed_nutrition_patterns(records,days,'running')[0]
        self.assertEqual(limited['pairs'],4)
        self.assertIsNone(limited['direction'])
