import json
import sqlite3
import unittest
from datetime import date,timedelta
from pathlib import Path
from studio_analytics.nutrition_patterns import pattern,nutrition_patterns
from nutrition.migrations import MIGRATIONS
from nutrition.models import Food,Recipe,Log
from nutrition.service import NutritionService


class NutritionPatternsTests(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        for migration in MIGRATIONS.values():migration(self.db)
        self.day=date(2026,1,1)
        self.s=NutritionService(lambda:self.db,lambda:self.day)
        self.food=self.s.save_food(Food(name='Oats',source='Synthetic',nutrients={'kcal':100,'protein':0,'carbs':20,'fiber':5},
            nutritionData={'carbDefinition':'total_including_fiber'}).model_dump())
        self.recipe=self.s.save_recipe(Recipe(name='Meal',portions=1,ingredients=[{'foodId':self.food['id'],'quantity':100}]).model_dump())
    def read(self):
        return self.s.trend_days(self.db,self.day,self.day,garmin={},recorded_only=True)[0]
    def test_plans_never_become_intake_until_logged(self):
        plan=self.s.save_plan(dict(date=self.day,meal='lunch',recipeVersionId=self.recipe['versionId'],portions='1'))
        self.assertIsNone(self.read()['metrics']['kcal']['value'])
        for status in ('prepared','skipped','planned'):
            self.db.execute('UPDATE nutrition_meal_plan_entries SET status=?',(status,))
            self.assertEqual(self.read()['entryCount'],0)
        self.db.commit()
        self.s.consume_plan('eat',plan['id'],{'expectedVersion':1,'allowShortage':True})
        r=self.read()
        self.assertEqual((r['entryCount'],r['realized'],r['metrics']['kcal']['value']),(1,1,'100'))
        self.assertEqual(r['metrics']['carbs']['value'],'15')
        self.assertTrue(r['metrics']['carbs']['estimated'])
        self.assertEqual(r['metrics']['protein']['value'],'0')
        entry=self.db.execute('SELECT operation_id FROM nutrition_food_log_entries').fetchone()[0]
        self.s.reverse('undo',entry)
        self.assertEqual(self.read()['entryCount'],0)
    def test_confirmed_empty_and_versioned_legacy_micros(self):
        self.db.execute('INSERT INTO nutrition_diary_days VALUES (?,1)',(str(self.day),))
        self.db.commit()
        self.assertEqual(self.read()['metrics']['kcal']['value'],'0')
        food=self.s.save_food(Food(name='Mineral sample',source='Synthetic',nutrients={'kcal':50},
            micronutrients={'Magnezij':{'unit':'mg','value':12}}).model_dump())
        self.s.log('legacy',Log(date=self.day,meal='lunch',kind='food',sourceId=food['id'],quantity=50,consumeInventory=False).model_dump())
        self.db.execute("UPDATE nutrition_food_log_entries SET snapshot_json=json_remove(snapshot_json,'$.micronutrients')")
        self.assertEqual(self.read()['micronutrients'],self.s.diary(self.db,self.day)['micronutrients'])
        self.assertEqual(self.read()['micronutrients'][0]['value'],'6')

    def test_estimate_and_partial_are_separate(self):
        self.s.log('food',Log(date=self.day,meal='lunch',kind='food',sourceId=self.food['id'],quantity=100,consumeInventory=False).model_dump())
        self.s.log_photo('estimate',dict(date=self.day,meal='lunch',allowShortage=True,
            entries=[dict(kind='estimate',quantity=100,name='Photo',kcal=20)]))
        r=self.read()
        self.assertEqual(r['metrics']['kcal']['value'],'120')
        self.assertEqual(r['estimates'],1)
        self.assertIsNone(r['metrics']['protein']['value'])
        self.assertEqual(r['metrics']['protein']['knownSum'],'0')
        self.assertIsNone(r['targets'].get('calories'))
    def test_descriptive_groups_keep_one_weight_per_date(self):
        rows=[]
        for i in range(24):
            group=i%2
            metric={'value':100+100*group,'estimated':False}
            rows.append(dict(date=str(self.day+timedelta(days=i)),workouts=[{},{}],priorSleep=None,
                food=dict(complete=True,entryCount=1,metrics={'kcal':metric,'carbs':metric},targets={}),
                health={'hrv':{'reference':{'delta':2*group}}},
                previousTraining=dict(load=50*group,activities=[],durationSeconds=None,runningMeters=None,activityCount=group)))
        result=pattern(rows,'kcal','hrv')
        self.assertEqual(result['counts'],[12,12]);self.assertEqual(result['groups'][1]['outcome']['median'],2)
        self.assertEqual(result['groups'][0]['restDays'],12)
        self.assertEqual(result['groups'][1]['load']['median'],50)
        self.assertEqual(pattern(rows[:8],'kcal','hrv')['groups'],[])
        rows[0]['food']['metrics']['kcal']['value']=150
        self.assertEqual(pattern(rows,'kcal','hrv')['eligible'],24)
    def prepare_analytics(self):
        from studio_analytics.migrations import migration_12
        migration_12(self.db)
        self.db.executescript("""CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT,sport TEXT,is_run INTEGER,
          distance_meters REAL,duration_seconds REAL,pace_seconds_per_km REAL,average_heart_rate REAL,training_load REAL,elevation_gain REAL);
          CREATE TABLE activity_rpe(activity_id TEXT,activity_date TEXT,rpe REAL,updated_at TEXT);
          CREATE TABLE daily_journal(entry_date TEXT,fatigue REAL,updated_at TEXT);""")

    def test_coverage_distinguishes_confirmed_empty_diaries_from_logged_zero(self):
        from studio_analytics.health import METRICS
        self.prepare_analytics()
        zero=dict(kcal=0,carbs=0,protein=0,fat=0,fiber=0)
        water=self.s.save_food(Food(name='Water',source='Synthetic',nutrients=zero,
            nutritionData={'carbDefinition':'eu_available'}).model_dump())
        logged=self.day-timedelta(days=1)
        empty=self.day-timedelta(days=2)
        self.s.log('water',Log(date=logged,meal='lunch',kind='food',sourceId=water['id'],
            quantity=100,consumeInventory=False).model_dump())
        self.db.execute('UPDATE nutrition_diary_days SET complete=1 WHERE entry_date=?',(str(logged),))
        self.db.execute('INSERT INTO nutrition_diary_days VALUES (?,1)',(str(empty),))
        stamp='2026-01-01T10:00:00+00:00'
        # Both outcomes have comparable runs, known load and seven prior days of recovery data.
        for offset in range(9):
            day=str(self.day-timedelta(days=offset))
            for key,value in [('hrv',50),('restingHeartRate',60),('sleepSeconds',28800)]:
                self.db.execute('INSERT INTO health_observations VALUES (?,?,?,?,?)',(day,key,value,METRICS[key][0],stamp))
            if offset<=2:
                self.db.execute('INSERT INTO analytics_activity_coverage VALUES (?,1,?)',(day,stamp))
                self.db.execute("INSERT INTO activities VALUES (?,?,'Run','running',1,5000,1500,300,140,20,0)",(str(offset+1),day))
        self.db.execute('PRAGMA query_only=ON')
        for diary_day,expected in [(empty,0),(logged,1)]:
            with self.subTest(diary_day=diary_day):
                report=nutrition_patterns(self.db,diary_day+timedelta(days=1),1,self.day)
                food=report['rows'][0]['food']
                self.assertEqual(food['entryCount'],expected)
                coverage=report['coverage']
                for key in ('confirmed','confirmedCurrent_hrv','confirmedReference_hrv','confirmedAllHealth','confirmedAllHealthLoad'):
                    self.assertEqual(coverage[key],1,key)
                for key in zero:
                    self.assertEqual(food['metrics'][key]['value'],'0')
                    self.assertEqual(coverage[key],expected,key)
                    self.assertEqual(report['pairs'][key],dict(hrv=expected,restingHeartRate=expected,sleepSeconds=expected))
                self.assertEqual(coverage['allRequired'],expected)
                self.assertEqual(coverage['withComparableRun'],expected)
                self.assertEqual(report['pairwise']['hrv+load'],1)
                for pair in ('kcal+carbs','kcal+hrv','kcal+load','kcal+runReference'):
                    self.assertEqual(report['pairwise'][pair],expected,pair)
                self.assertEqual([p['eligible'] for p in report['patterns']],[expected]*3)

    def test_join_is_read_only_and_excludes_selected_day_food(self):
        self.prepare_analytics()
        self.s.log('today',Log(date=self.day,meal='lunch',kind='food',sourceId=self.food['id'],quantity=100,consumeInventory=False).model_dump())
        self.db.execute('PRAGMA query_only=ON')
        report=nutrition_patterns(self.db,self.day,28,self.day)
        self.assertEqual(report['expected'],28)
        last=report['rows'][-1]
        self.assertEqual(last['food']['date'],'2025-12-31')
        self.assertEqual(last['food']['entryCount'],0)
        self.assertIsNone(last['previousTraining']['load'])
