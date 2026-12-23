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

    def enable_context(self):
        self.db.executescript("""
            CREATE TABLE runna_plan(event_date TEXT,title TEXT,distance_km REAL);
            CREATE TABLE activity_reviews(activity_id TEXT,watch_rpe INTEGER,watch_feel INTEGER,
                 manual_rpe INTEGER,manual_feel INTEGER);
        """)

    def test_usual_uses_28_preceding_dates_independently_of_run_window(self):
        from unittest.mock import patch
        self.enable_context()
        self.run_row(1,0,315,122)
        self.run_row(2,1,316,123)
        self.db.execute('INSERT INTO nutrition_target_periods VALUES (?,?)',
                        (str(self.day-DAY),'{"calorieGoalMode":"garmin"}'))
        self.db.commit()
        for offset, quantity in ((30,900),(29,100),(2,200),(1,250),(0,600)):
            self.diary(offset,quantity)
        recipe = self.service.save_recipe(Recipe(name='Planned oats',portions=1,
            ingredients=[{'foodId':self.food['id'],'quantity':100}]).model_dump())
        self.service.save_plan(dict(date=self.day,meal='dinner',recipeVersionId=recipe['versionId'],portions='2'))
        self.db.execute('PRAGMA query_only=ON')
        for window, span in (('auto',7),('84',84)):
            with self.subTest(window=window), patch.object(NutritionService,'trend_days',
                    autospec=True,side_effect=NutritionService.trend_days) as read:
                report = training_nutrition_day(self.db,self.day,self.day,window=window)
                self.assertNotIn('latestRunDate',report)
                read.assert_called_once()
                self.assertEqual(read.call_args.args[2:],(self.day-max(29,span+1)*DAY,self.day))
                self.assertTrue(read.call_args.kwargs['recorded_only'])
                self.assertEqual((report['windowDays'],report['coverage']['expectedDays']),(span,span))
                usual = report['usual']
                self.assertEqual((usual['start'],usual['end']),('2025-12-03','2025-12-30'))
                for key, reference, delta in (('kcal',150,100),('carbs',30,20),('recordedCarbs',30,20)):
                    comparison = usual['nutrition'][key]
                    self.assertEqual((comparison['availableDays'],comparison['referenceDays']),(2,28))
                    self.assertEqual((comparison['reference'],comparison['delta']),(reference,delta))
                group = report['workouts'][0]['groups'][0]
                self.assertEqual(group['nutrition']['kcal']['reference'],200)
                self.assertEqual(report['food']['metrics']['kcal']['value'],'250')
                self.assertFalse(report['food']['calorieGoalProvisional'])
                run_day = report['runDayFood']
                self.assertEqual((run_day['date'],run_day['entryCount']),(str(self.day),1))
                self.assertEqual(run_day['metrics']['kcal']['value'],'600')
                self.assertIs(run_day['calorieGoalProvisional'],True)
                self.assertNotIn('contributions',run_day)

    def test_usual_excludes_empty_and_unconfirmed_days_and_counts_estimates(self):
        self.enable_context()
        self.run_row(1,0,315,122)
        self.db.execute('INSERT INTO nutrition_diary_days VALUES (?,1)',(str(self.day-2*DAY),))
        self.db.commit()
        self.diary(1,200,complete=False)
        self.diary(3,500,complete=False)
        estimate = self.day-4*DAY
        self.service.log_photo('estimate',dict(date=estimate,meal='lunch',allowShortage=True,
            entries=[dict(kind='estimate',quantity=100,name='Photo',kcal=100)]))
        self.db.execute('UPDATE nutrition_diary_days SET complete=1 WHERE entry_date=?',(str(estimate),))
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')
        report = training_nutrition_day(self.db,self.day,self.day,window='7')
        usual = report['usual']['nutrition']
        energy = usual['kcal']
        self.assertEqual((energy['estimatedDays'],energy['availableDays'],energy['referenceDays']),(1,1,28))
        self.assertEqual((energy['reference'],energy['delta'],energy['reason']),(100,None,'unconfirmed_current_diary'))
        self.assertEqual(usual['recordedCarbs']['availableDays'],0)
        self.assertIsNone(report['runDayFood']['metrics']['kcal']['value'])

    def test_rating_falls_back_to_watch_per_field(self):
        self.enable_context()
        self.run_row(1,0,320,130)
        self.db.execute("INSERT INTO activity_reviews VALUES ('1',3,100,9,0)")
        for manual,expected in [
            ((None,0),(3,0,'Garmin','manual')),
            ((4,None),(4,100,'manual','Garmin')),
            ((None,None),(3,100,'Garmin','Garmin')),
        ]:
            with self.subTest(manual=manual):
                self.db.execute("UPDATE activity_reviews SET manual_rpe=?,manual_feel=? WHERE activity_id='1'",manual)
                self.db.commit()
                self.db.execute('PRAGMA query_only=ON')
                try:
                    row=training_nutrition_day(self.db,self.day,self.day,window='auto')['workouts'][0]['run']['review']
                    self.assertEqual((row['rpe'],row['feel'],row['rpeSource'],row['feelSource']),expected)
                finally:
                    self.db.execute('PRAGMA query_only=OFF')

    def test_auto_window_plan_and_watch_stay_bound_to_run(self):
        self.enable_context()
        for idx,offset in enumerate([0,7,10,20,28,55,84,85,-1]):
            self.run_row(idx+1,offset,340+(idx%2)*2,123-idx%2)
            self.db.execute('INSERT INTO runna_plan VALUES (?,?,?)',
                (str(self.day-offset*DAY),'Tempo' if offset==10 else '5km Easy Run',5))
        self.db.execute("INSERT INTO activity_reviews VALUES ('1',3,100,9,0)")
        self.db.execute("INSERT INTO activity_reviews VALUES ('2',NULL,0,4,NULL)")
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')
        def workout(window):
            return training_nutrition_day(self.db,self.day,self.day,window=window)['workouts'][0]
        self.assertEqual([workout(n)['groups'][0]['count'] for n in ('7','28','56','84')],[1,3,4,5])
        w=workout('auto')
        self.assertEqual((w['windowDays'],w['planExcluded'],w['verdict']),(28,1,'similar'))
        self.assertFalse(w['mixed'])
        self.assertEqual(w['run']['plan']['intent'],'easy')
        self.assertEqual(w['run']['review'],dict(rpe=9,feel=0,rpeSource='manual',feelSource='manual'))
        first=w['groups'][0]['references'][0]['run']
        self.assertEqual(first['review'],dict(rpe=4,feel=0,rpeSource='manual',feelSource='Garmin'))
        self.assertEqual(w['coverage']['expectedDays'],28)

    def test_history_uses_the_same_runna_filter_and_handles_rest_day(self):
        from studio_analytics.nutrition_patterns import nutrition_patterns
        self.enable_context()
        for i, title in enumerate(('Tempo', 'Easy Run', 'Tempo')):
            self.run_row(i+1, i+1, 320+i, 125)
            self.db.execute('INSERT INTO runna_plan VALUES (?,?,5)', (str(self.day-(i+1)*DAY), title))
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')
        report = nutrition_patterns(self.db, self.day, 28, self.day, 'running', False, True)
        run = report['rows'][-2]['workouts'][0]
        self.assertEqual((run['paceCount'], run['paceReference']), (1, 322))
        self.assertEqual(report['performancePatterns'][0]['runDays'], 3)
        rest = training_nutrition_day(self.db,self.day,self.day,window='56')
        self.assertEqual((rest['workouts'], rest['coverage']['expectedDays']), ([],56))
        self.assertEqual(rest['latestRunDate'],str(self.day-DAY))
        self.assertNotIn('usual',rest)
        self.assertNotIn('runDayFood',rest)

    def test_rest_day_shortcut_only_uses_prior_runs_within_the_activity_scan(self):
        self.enable_context()
        empty = training_nutrition_day(self.db,self.day,self.day,window='auto')
        self.assertIsNone(empty['latestRunDate'])
        for idx, offset in enumerate((85,84,2,1,0,-1),start=1):
            self.run_row(idx,offset,315,122)
        self.db.execute("UPDATE activities SET is_run=0 WHERE activity_id='3'")
        self.db.execute("UPDATE activities SET name='Sauna' WHERE activity_id IN ('4','5')")
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')
        for window in ('auto','84','56'):
            with self.subTest(window=window):
                result = training_nutrition_day(self.db,self.day,self.day,window=window)
                self.assertEqual(result['latestRunDate'],None if window=='56' else str(self.day-84*DAY))
                self.assertEqual(result['workouts'],[])
        self.assertNotIn('latestRunDate',training_nutrition_day(self.db,self.day,self.day))

    def test_ambiguous_plan_unknown_purpose_and_no_self_comparison(self):
        self.enable_context()
        for i in [1,2]:
            self.run_row(i,0,320+i,125)
        self.db.execute("INSERT INTO runna_plan VALUES (?,?,5)",(str(self.day),'5 km Easy Run'))
        self.db.commit()
        self.diary(1,100)
        from unittest.mock import patch
        from studio_analytics.training import read_activities
        runs=read_activities(self.db,self.day,self.day)
        for i,run in enumerate(runs):
            run['startedAt']=str(self.day)+'T0'+str(i+6)+':00:00'
        with patch('studio_analytics.training_nutrition.read_activities',return_value=runs):
            w=training_nutrition_day(self.db,self.day,self.day,window='auto')['workouts'][0]
        self.assertEqual(w['run']['plan']['status'],'ambiguous')
        self.assertEqual(w['groups'][0]['count'],1)
        self.assertEqual(w['groups'][0]['nutrition']['recordedCarbs']['referenceDays'],0)
        self.assertEqual(w['groups'][0]['contextComparison']['load']['totalDates'],0)

    def test_eu_and_recorded_have_independent_denominators(self):
        from studio_analytics.training_nutrition import nutrition_contrast
        def meal(recorded,eu,complete=True,covered=1):
            return dict(complete=complete,entryCount=1,metrics=dict(kcal=dict(value='1',estimated=False),
                carbs=dict(value=eu,estimated=False,recorded=dict(value=recorded,covered=covered,estimated=False))))
        foods={'a':meal('0',None),'b':meal('21','19'),'c':meal('500','400',False),'d':meal(None,None,covered=0)}
        result=nutrition_contrast(list(foods),meal('40','39'),foods,True)
        self.assertEqual((result['carbs']['availableDays'],result['carbs']['delta']),(1,20))
        self.assertEqual((result['recordedCarbs']['availableDays'],result['recordedCarbs']['delta']),(2,29.5))
        self.assertIsNone(nutrition_contrast(list(foods),meal('40',None,covered=0),foods,True)['recordedCarbs']['delta'])

    def test_evidence_keeps_recorded_separate_excludes_estimates_and_breaks_ties(self):
        records,days=[],{}
        for i in range(10):
            day=str(self.day+i*DAY*2)
            records.append(dict(id=str(i+1),date=day,type='running',isRun=True,distanceMeters=5000,
                paceSecondsPerKm=350-i%2*8,avgHeartRate=140,elevationGain=20))
            carb=dict(value=None,estimated=False,recorded=dict(value=str(100+i%2*50),covered=1,estimated=False))
            days[day]=dict(food=dict(complete=True,entryCount=1,metrics={'carbs':carb,'kcal':dict(value=100,estimated=False)}),
                           previousTraining={'load':40},health={'sleepSeconds':{'reference':{'current':25200}}})
        def matching():
            return observed_nutrition_patterns(records,days,'running',enhanced=True)
        a,b,c=matching()[:3]
        self.assertEqual((a['counts']['neutral'],b['pairs'],c['pairs']),(5,0,5))
        self.assertEqual(c['direction'],'lowerAfterHigher')
        self.assertEqual(len({p[key] for p in c['evidence'] for key in ('prior','day')}),10)
        days[day]['food']['metrics']['carbs']['recorded']['estimated']=True
        self.assertEqual(matching()[2]['nutritionDays'],9)
        self.assertIsNone(matching()[2]['direction'])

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
        self.assertNotIn('usual',report)
        self.assertNotIn('runDayFood',report)
        self.assertNotIn('latestRunDate',report)
        self.assertNotIn('calorieGoalProvisional',report['food'])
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
        self.assertNotIn('similarSession',enabled['workouts'][0])

    def test_treadmill_name_match_requires_opt_in_and_stays_within_subtype_and_scan(self):
        from unittest.mock import Mock
        self.enable_context()
        self.run_row(1,0,340,140,'treadmill_running',0)
        self.run_row(2,1,341,139,'running',0)
        self.run_row(3,8,355,152,'treadmill_running',0)
        self.db.execute("UPDATE activities SET name='Tempo 2-1-1 (5km)'")
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')
        store = Mock()
        disabled = training_nutrition_day(self.db,self.day,self.day,window='auto',store=store)
        self.assertNotIn('similarSession',disabled['workouts'][0])
        store.read.assert_not_called()
        narrow = training_nutrition_day(self.db,self.day,self.day,treadmill=True,window='7')
        self.assertNotIn('similarSession',narrow['workouts'][0])
        enabled = training_nutrition_day(self.db,self.day,self.day,treadmill=True,window='auto')
        workout = enabled['workouts'][0]
        self.assertEqual((workout['similarSession']['id'],workout['similarSession']['basis']),('3','title'))
        self.assertTrue(all(not group['count'] for group in workout['groups']))

    def test_treadmill_uses_stored_garmin_segments_without_fetch_or_write(self):
        from unittest.mock import Mock
        from studio_analytics.run_archive import LocalRuns
        self.enable_context()
        for key in (1,2,3):
            self.run_row(key,key-1,340,140,'treadmill_running',None)
        self.db.execute("UPDATE activities SET name='Tempo ladder' WHERE activity_id IN ('1','2')")
        self.db.commit()
        self.db.execute('PRAGMA query_only=ON')
        def recorded(run,kind):
            self.assertEqual(kind,'metrics')
            middle = 3000 if run['id']=='2' else 2000
            return dict(actualBlocks=[dict(kind='active',startMeters=0,endMeters=middle),
                                      dict(kind='active',startMeters=middle,endMeters=5000)])
        store = Mock(spec=LocalRuns)
        store.read.side_effect = recorded
        result = training_nutrition_day(self.db,self.day,self.day,treadmill=True,window='7',store=store)
        peer = result['workouts'][0]['similarSession']
        self.assertEqual((peer['id'],peer['basis'],peer['label']),('3','blocks','2 km + 3 km'))
        self.assertEqual(store.read.call_count,3)
        store.update.assert_not_called()
        store.write.assert_not_called()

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

    def test_analysis_uses_archive_order_across_autumn_fold_and_keeps_unknown_and_tied_starts(self):
        day = self.day = date(2026, 10, 25)
        for key in (650, 651, 652, 653, 654):
            self.run_row(key, 0, 330, 132)
        # 02:05 CET is later than 02:50 CEST. A date alone isn't a time.
        for key, stamp in [(651,'2026-10-25T02:50:00+02:00'),(652,'2026-10-25T02:05:00+01:00'),
                           (654,'2026-10-25T02:05:00+01:00')]:
            self.db.execute('INSERT INTO analytics_activity_snapshots(activity_id,data_json,fetched_at) VALUES (?,?,?)',
                            (str(key),'{"date":"'+stamp+'"}',stamp))
        result = training_nutrition_day(self.db,day,day)
        self.assertEqual([x['run']['id'] for x in result['workouts']],['654','652','651','653','650'])
        self.assertEqual(result['workouts'][1]['run']['startedAt'],'2026-10-25T02:05:00+01:00')
