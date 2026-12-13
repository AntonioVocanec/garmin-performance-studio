import unittest

from studio_analytics.training_nutrition import preceding_load
from studio_analytics.run_review import earlier_intervals


class RunCycleTest(unittest.TestCase):
    def setUp(self):
        self.coverage = {f'2026-12-{n:02d}': True for n in range(6, 11)}
        self.anchor = self.row('2026-12-10T12:00', 80, 'a')

    @staticmethod
    def row(stamp, load, key='b'):
        return dict(startedAt=stamp, date=stamp[:10], id=key, trainingLoad=load, isSauna=False)

    def totals(self, *rows):
        return [r['load'] for r in preceding_load(self.anchor, rows, self.coverage)]

    def test_exact_windows_exclude_same_time_future_and_sauna(self):
        self.assertEqual(self.totals(self.anchor, self.row('2026-12-10T12:00', 3),
            self.row('2026-12-10T12:01', 2), self.row('2026-12-09T12:00', 5),
            self.row('2026-12-08T12:00', 7), self.row('2026-12-07T12:00', 9),
            self.row('2026-12-07T11:59', 100),
            dict(self.row('2026-12-10T11:00', 4), isSauna=True)), [5, 12, 21])

    def test_missing_data_is_not_rest(self):
        self.assertEqual(self.totals(), [0]*3)
        self.assertEqual(self.totals(self.row('2026-12-09T08:00', None)), [0,None,None])
        self.assertEqual(self.totals(self.row('2026-12-09', 1)), [None]*3)
        self.coverage['2026-12-07'] = False
        self.assertEqual(self.totals(), [0,0,None])

    def test_elapsed_time_uses_local_clock_change(self):
        self.anchor = self.row('2026-03-29T12:00', 1, 'a')
        self.coverage = {f'2026-03-{n}':True for n in range(25,30)}
        self.assertEqual(self.totals(self.row('2026-03-28T11:00',7)), [7]*3)
        self.assertEqual(self.totals(self.row('2026-03-29T02:20',7)), [None]*3)

    def test_candidate_dates_are_prior_and_same_sport(self):
        a = dict(date='2026-12-10',type='running',intent='intervals')
        prior = dict(a,date='2026-12-09')
        rows = [a, prior, dict(prior,type='trail_running'), dict(prior,intent='easy')]
        self.assertEqual(earlier_intervals(dict(anchor=a, candidates=rows)),[prior])
