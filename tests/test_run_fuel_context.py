import unittest
from datetime import date, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException
from studio_analytics import run_fuel_context as fuel
from studio_analytics.training_nutrition import pulse_by_exposure


class RunFuelTests(unittest.TestCase):
    def setUp(self):
        self.end = date(2026, 8, 10)
        self.dates = [str(self.end-timedelta(days=i)) for i in range(8)]
        self.foods = {}
        for d in self.dates:
            self.foods[d] = dict(date=d, entryCount=1, complete=True, targets={'carbs':'300'},
                metrics={'kcal':{'value':'2200'}, 'carbs':{'value':'240','recorded':dict(value='240',covered=1)}})
        self.anchor = dict(date=self.dates[0],avgHeartRate=140)
        self.core = SimpleNamespace(LOCAL_TZ=timezone.utc, iso_today=lambda:self.end)
        profile = SimpleNamespace(personal=SimpleNamespace(heightCm=166, birthDate='1996-07-12', sex='female'))
        self.enterContext(patch.object(fuel,'load',return_value=profile))

    def test_paired_energy_weight_and_weighted_three_days_not_run_day(self):
        self.foods[self.dates[0]]['metrics']['kcal']['value'] = '99999'
        self.foods[self.dates[3]]['targets']['carbs'] = '200'
        day = self.dates[1]
        source = dict(ok=True,data=[dict(calendarDate=d,calories=dict(burnedTotal=100,
                      burnedActive=800,burnedResting=1600)) for d in self.dates[1:]])
        with patch.object(fuel.local_garmin, 'daily_summaries', return_value=source), \
             patch.object(fuel.local_garmin, 'weight_history', return_value={'ok':True,'data':[
                 dict(date=day,weightKg=70,measuredAtMs=123),dict(date=self.dates[0],weightKg=99)]}) as history, \
             patch('studio_analytics.user_profile.manual_rows',return_value=[dict(date=day,source='manual',weightKg=60,measuredAtMs=123)]):
            result = fuel.fuel_week(self.end, self.foods, self.core)
        history.assert_called_once_with(self.core, self.end-timedelta(days=30), self.end-timedelta(days=1))
        self.assertEqual((result['weightDay'],result['perKg'],result['percent']), (day,4,90))
        self.assertEqual(set(result['muscleEstimate']),{'low','high'})
        self.assertNotIn('birthDate',str(result))
        self.assertEqual((result['energyDays'],result['energy'],result['streak']), (7,-1400,-7))
        self.assertEqual(result['days'][4]['pct'],120)
        self.assertFalse(any(d['approximate'] for d in result['days']))

    def test_unconfirmed_days_duplicates_and_no_weight(self):
        rows = [dict(calendarDate=d,calories={'burnedTotal':2100}) for d in self.dates[1:]]
        source = dict(ok=True,data=rows+[rows[4]],_unconfirmedEnergy=[self.dates[4]],
            _dailyEvidence={d:{'totalCalories':d+'T12:00:00Z'} for d in self.dates[3:5]})
        with patch.object(fuel.local_garmin,'daily_summaries',return_value=source), \
             patch.object(fuel.local_garmin,'weight_history',return_value={}), \
             patch.object(fuel,'merge_weight',side_effect=HTTPException(503)):
            result = fuel.fuel_week(self.end,self.foods,self.core)
        self.assertEqual((result['energyDays'],result['energy'],result['streak']), (4,400,2))
        self.assertIsNone(result['perKg'])
        self.assertEqual(result['percent'],80)

    def test_zero_and_incomplete_day_provisional_goals_and_fibre(self):
        last = self.foods[self.dates[1]]
        last['metrics']['carbs']['recorded'].update(value='0',estimated=1)
        result = fuel.fuel_week(self.end,self.foods,None)
        self.assertIsNone(result['energy'])
        self.assertEqual(result['days'][-1]['pct'],0)
        self.assertTrue(result['days'][-1]['approximate'] and result['days'][-1]['estimated'])
        last['calorieGoalProvisional'] = True
        self.assertIsNone(fuel.fuel_week(self.end,self.foods,None)['percent'])
        last['metrics']['carbs']['recorded']['covered'] = 0
        self.assertIsNone(fuel.fuel_week(self.end,self.foods,None)['days'][-1]['carbs'])
        last['complete'] = False
        self.assertIsNone(fuel.fuel_week(self.end,self.foods,None)['days'][-1]['kcal'])

    def test_index_falls_holds_recovers_clamps_and_stops_at_missing(self):
        days = [dict(balance=b,burn=2000) for b in (-200,-200,0,0,100,2500,-2500,None,100)]
        initial = [dict(balance=0,burn=2000) for _ in range(6)]
        fuel._energy_index(initial + days)
        self.assertTrue(all(d['index'] is None for d in initial))
        self.assertEqual([d['index'] for d in days],[40,30,30,30,35,100,0,None,None])
        self.assertEqual(days[-1]['indexDays'],1)
        self.assertEqual(days[3]['indexDays'],10)

    def test_index_does_not_reset_after_seven_days(self):
        old = self.end-timedelta(days=8)
        self.foods[str(old)] = dict(self.foods[self.dates[1]],date=str(old))
        source = dict(ok=True,data=[dict(calendarDate=str(old),calories=dict(burnedTotal=2000))])
        with patch.object(fuel.local_garmin,'daily_summaries',return_value=source), \
             patch('nutrition.service.NutritionService.trend_days',return_value=list(self.foods.values())):
            prior = fuel._prior_index(old+timedelta(days=1), self.foods,self.core,None)
        days = [dict(balance=0,burn=2400) for i in range(7)]
        fuel._energy_index(prior+days)
        self.assertEqual((days[-1]['index'],days[-1]['indexDays']),(60,8))
        self.assertIsNone(days[4]['index'])
        self.assertEqual(days[5]['index'],60)

    def test_deduplicate_days_median_and_day_before_each_run(self):
        self.foods[self.dates[1]]['metrics']['carbs']['recorded']['value'] = '270'
        peers = [dict(id=i,date=self.dates[i],avgHeartRate=hr) for i,hr in enumerate([99,143,145,146])]
        peers += [dict(id=4,date=self.dates[3],avgHeartRate=158)]
        week = fuel.fuel_week(self.end,self.foods,None)
        result = fuel.fuel_context(week,self.anchor,self.foods,peers)
        self.assertEqual(result['groups']['less'],dict(days=3,medianHeartRate=145,delta=-5))
        self.assertEqual(result['groups']['equal']['days'],0)
        self.foods[self.dates[4]]['complete'] = False
        short = fuel.fuel_context(week,self.anchor,self.foods,peers)
        self.assertIsNone(short['groups']['less']['delta'])
        mixed = pulse_by_exposure(self.anchor,peers,3.5,lambda r:r['id'])
        self.assertEqual(mixed['less']['days'],2)
        self.assertEqual(mixed['more']['days'],0)

    def test_pulse_and_effort_only_for_prior_complete_indices_and_distinct_dates(self):
        self.anchor['review'] = dict(rpe=7)
        peers = [dict(id=i,date=self.dates[i],avgHeartRate=130+i,review=dict(rpe=i+2)) for i in (1,2,3,4)]
        week = fuel.fuel_week(self.end,self.foods,None)
        week['days'][-1]['index'] = 35
        scores = {self.dates[i]:55 for i in (2,3,4)}
        group = fuel.fuel_context(week,self.anchor,self.foods,peers,scores)['balanceGroups']['more']
        self.assertEqual((group['days'],group['delta'],group['rpeDays'],group['rpeDelta']), (3,8,3,3))
        peers[1]['review'] = dict(rpe=None)
        group = fuel.fuel_context(week,self.anchor,self.foods,peers,scores)['balanceGroups']['more']
        self.assertEqual((group['days'],group['rpeDays'],group['rpeDelta']), (3,2,None))
