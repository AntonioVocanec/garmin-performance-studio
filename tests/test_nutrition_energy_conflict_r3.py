"""An omitted conflicting workout is not proof of an empty day."""
import unittest
from datetime import date, timedelta
from contextlib import ExitStack
from local_nutrition_evidence import LocalDays


class DailyEnergyConflicts(unittest.TestCase):
    def test_partial_workouts_do_not_discard_independent_daily_calories(self):
        day = date(2025, 12, 23)
        sample = dict(activityId=151, startTimeLocal='2025-12-23T09:00:00',
                      activityType={'typeKey': 'running'}, activityName='A', distance=6000,
                      duration=1500, activeKilocalories=300)
        changed = dict(sample, distance=8000)
        known = dict(sample, activityId=152, activityName='B')
        prior = dict(sample, startTimeLocal='2025-12-22T09:00:00')
        old_changed = dict(prior, distance=8000)
        for name,rows,result,status in (
            ('conflict',[sample,changed],[],'partial'),
            ('reversed',[changed,sample],[],'partial'),
            ('one-known',[sample,known,changed],['B'],'partial'),
            ('prior-day-only',[prior,old_changed,known],['B'],'available'),
            ('duplicate',[sample,sample],['A'],'available'),
            ('empty',[],[],'available'),
        ):
            with self.subTest(name=name), ExitStack() as stack:
                # Actual archival normalization+coverage handles duplicate
                # IDs; the independent stored total remains readable.
                local=LocalDays(stack,day+timedelta(days=1))
                local.save(day,total=2333)
                local.activities(day,rows,first=day-timedelta(days=1))
                data=local.energy(day,force='true')
                self.assertEqual(([w['name'] for w in data['workouts']],data['workoutStatus'],
                                  data['totalCalories']),(result,status,2333))
                # Historical evidence is partial/stale by contract, but the
                # independent confirmed total is neither absent nor invented.
                self.assertEqual(data['status'],'partial')
                self.assertEqual(data['fieldSources'],{'totalCalories':'mcp'})
                local.verify_no_provider()
