from datetime import date, timedelta
from unittest import TestCase

from studio_analytics.run_questions import questions


class PersonalQuestions(TestCase):
    def setUp(self):
        self.end = date(2026, 8, 1)
        self.run = dict(id='99', date=str(self.end), plan=dict(intent='easy'))
        self.food, self.loads, self.rows = {}, {}, []

    def add(self, ago, *, earlier=100, rest=False, **changes):
        day = self.end - timedelta(days=ago)
        prev = str(day - timedelta(days=1))
        row = dict(day=str(day), activityId=str(ago), diary=prev, pace=310, pulse=145, expected=8,
                   measured=8, sleep=420, temp=0, head=0, humidity=50, load=20, carbs=200)
        row.update(changes)
        for offset in range(1, 4):
            self.food[str(day-timedelta(days=offset))] = dict(
                entries=1, complete=True, estimated=False, carbs=row['carbs'] if offset == 1 else earlier)
        self.loads[prev] = dict(activityCoverage=True, activityCount=0 if rest else 1)
        self.rows.append(row)
        return row

    def result(self):
        return questions(self.run, self.rows, self.food, self.loads, 90)

    def check_factor(self, key):
        return next(q for q in self.result()['questions'] if q['key'] == key)

    def test_signed_contrasts_and_drop_one(self):
        for i in range(4):
            self.add(5+10*i, carbs=160, pulse=146)
            self.add(10+10*i, carbs=240, pulse=140, rest=True, sleep=480, temp=4, head=3)
        for key in ('carbs', 'rest', 'sleep', 'temp', 'head'):
            q = self.check_factor(key)
            self.assertEqual((q['delta'], q['level'], q['lower'], q['higher']), (-6, 'stable', 4, 0))
            self.assertTrue(q['stable'])
            self.assertEqual(len({p[k]['day'] for p in q['pairs'] for k in ('low', 'high')}), 8)
            self.assertTrue(all(p['high']['value'] > p['low']['value'] for p in q['pairs']))
        self.rows.pop()
        self.assertEqual(self.check_factor('carbs')['level'], 'possible')
        self.rows.pop()
        self.rows.pop()
        q = self.check_factor('carbs')
        self.assertEqual((q['level'], q['delta'], len(q['pairs'])), ('insufficient', None, 2))

    def test_only_earlier_reliable_dates_and_true_zeroes(self):
        self.add(-1)
        self.add(0)
        self.add(91)
        self.add(90, carbs=0, load=0, rest=True)
        self.add(90)
        self.add(12, measured=7)
        self.add(18, pulse=None)
        self.add(25, sleep=None, head=None, humidity=None, temp=None, carbs=None)
        out = self.result()
        self.assertEqual((out['total'], out['usable']), (4, 2))
        self.assertEqual(out['coverage'], dict(carbs=1, sleep=1, head=1, weather=1, load=2))
        self.assertEqual([r['activityId'] for r in out['nextWeather']], ['25'])
        self.assertTrue(out['issues'][0]['previous'])

    def test_load_is_not_controlled_against_itself_and_no_rest_without_coverage(self):
        a = self.add(10, load=0, carbs=0, rest=True)
        self.add(20, load=40, carbs=110, pulse=151)
        self.loads[a['diary']]['activityCoverage'] = False
        self.assertEqual(self.check_factor('load')['pairs'][0]['delta'], 6)
        self.assertEqual(self.check_factor('rest')['known'], 1)
        self.assertFalse(self.check_factor('carbs')['pairs'])

    def test_lag_requires_three_diaries_separate_windows_and_close_yesterday(self):
        self.add(1, earlier=0)
        self.add(10, earlier=10)
        b = self.add(20, earlier=80, carbs=230)
        q = self.check_factor('earlier')
        self.assertEqual(q['known'], 2)
        self.assertEqual(q['pairs'][0]['high']['value'], 160)
        b['carbs'] = 231
        self.assertFalse(self.check_factor('earlier')['pairs'])
        self.food[str(self.end-timedelta(days=22))]['estimated'] = True
        self.assertEqual(self.check_factor('earlier')['known'], 1)

    def test_overlapping_days_cannot_be_paired(self):
        self.add(10, earlier=10, carbs=200)
        self.add(11, earlier=100, carbs=200)
        self.assertEqual(self.check_factor('earlier')['known'], 2)
        self.assertFalse(self.check_factor('earlier')['pairs'])

    def test_thresholds_are_inclusive_and_missing_load_is_not_zero(self):
        self.add(20, carbs=170, load=0)
        b = self.add(40, carbs=200, pace=316, load=30)
        self.assertEqual(len(self.check_factor('carbs')['pairs']), 1)
        for k, v in [('pace', 317), ('load', None), ('load', 31), ('carbs', 199)]:
            old = b[k]
            b[k] = v
            self.assertFalse(self.check_factor('carbs')['pairs'])
            b[k] = old
