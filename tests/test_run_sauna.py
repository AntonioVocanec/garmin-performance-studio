"""Synthetic local times and archive coverage. No database or provider."""
from datetime import date, timedelta
import unittest

from studio_analytics.run_sauna import sauna_context


DAY = timedelta(days=1)


def run(stamp, pulse=145, key=None):
    return dict(id=key or stamp, date=stamp[:10], startedAt=stamp, isSauna=False, avgHeartRate=pulse)


def sauna(stamp, duration=1200, key=None, **extra):
    return dict(id=key or stamp, date=stamp[:10], startedAt=stamp, isSauna=True,
                durationSeconds=duration, **extra)


class RunSauna(unittest.TestCase):
    def setUp(self):
        self.anchor = run('2026-12-10T12:00')
        self.coverage = {str(date(2026,1,1) + i*DAY):1 for i in range(365)}

    def context(self, *rows, references=()):
        return sauna_context(self.anchor, rows, self.coverage, references)

    def test_exact_boundaries_last_finish_and_unique_activity(self):
        first = sauna('2026-12-03T12:00', 600, key=12)
        result = self.context(first, dict(first,id='12'), self.anchor,
                              sauna('2026-12-03T11:59'), sauna('2026-12-04T12:00',900),
                              sauna('2026-12-10T11:00',900), sauna('2026-12-10T11:50'),
                              sauna('2026-12-10T12:00'), sauna('2026-12-10T15:00', None))
        self.assertEqual(result['status'],'complete')
        self.assertEqual(result['bins'],[1,1,0,0,0,0,1])
        self.assertEqual(result['count'],3)
        self.assertEqual(result['observedCount'],3)
        self.assertEqual(result['minutes'],40)
        self.assertEqual(result['hoursSinceLast'],.75)

    def test_elapsed_clock_for_overlap_and_minute_sum_uses_timer(self):
        result = self.context(sauna('2026-12-10T11:00',600,elapsedSeconds=3600),
                              sauna('2026-12-10T11:01',600,elapsedSeconds=3600))
        self.assertEqual(result['count'],1)
        self.assertEqual(result['minutes'],10)
        self.assertEqual(result['hoursSinceLast'],0)
        unknown = self.context(sauna('2026-12-10T10:00',None,elapsedSeconds=600))
        self.assertEqual(unknown['count'],1)
        self.assertIsNone(unknown['minutes'])

    def test_complete_zero_is_different_from_incomplete_and_unknown_minutes(self):
        empty = self.context()
        self.assertEqual((empty['count'],empty['minutes'],empty['bins']),(0,0,[0]*7))
        self.assertIsNone(empty['hoursSinceLast'])
        self.coverage.pop('2026-12-06')
        result = self.context(sauna('2026-12-06T15:00'),sauna('2026-12-09T14:00'))
        self.assertEqual(result['status'],'incomplete')
        self.assertEqual(result['observedCount'],2)
        self.assertEqual(result['bins'],[0,0,None,None,0,0,1])
        for key in ('count','minutes','hoursSinceLast'):
            self.assertIsNone(result[key])

    def test_unknown_time_affects_only_possible_bins(self):
        result = self.context(sauna('2026-12-02'),sauna('2026-12-07'),
                              sauna('2026-12-09T13:00',None),sauna('2026-12-10T09:00'))
        self.assertEqual(result['status'],'unknownSaunaTime')
        self.assertEqual(result['bins'],[0,0,0,None,None,0,None])
        self.assertEqual(result['observedCount'],1)
        self.assertIsNone(result['count'])
        self.anchor = run('2026-12-10')
        result = self.context()
        self.assertEqual(result['status'],'unknownRunTime')
        self.assertEqual(result['bins'],[None]*7)

    def test_midnight_excludes_unobserved_future_calendar_day(self):
        self.anchor = run('2026-12-10T00:00')
        self.coverage.pop('2026-12-10')
        result = self.context(sauna('2026-12-10'),sauna('2026-12-09T23:40'))
        self.assertEqual(result['status'],'complete')
        self.assertEqual(result['count'],1)

    def test_elapsed_intervals_across_both_zagreb_clock_changes(self):
        self.anchor = run('2026-03-29T12:00')
        result = self.context(sauna('2026-03-22T11:00'),sauna('2026-03-28T11:00'))
        self.assertEqual(result['bins'],[1,0,0,0,0,0,1])
        self.assertEqual(self.context(sauna('2026-03-29T02:15'))['status'],'unknownSaunaTime')
        self.anchor = run('2026-10-25T12:00')
        result = self.context(sauna('2026-10-18T12:59'),sauna('2026-10-18T13:00'),
                              sauna('2026-10-24T12:59'),sauna('2026-10-25T02:15+01:00'))
        self.assertEqual(result['bins'],[1,0,0,0,0,1,1])
        self.anchor = run('2026-10-25T02:15')
        self.assertEqual(self.context()['status'],'unknownRunTime')

    def test_group_by_complete_distinct_earlier_date_and_median_of_dates(self):
        rows = [sauna('2026-12-10T09:00')]
        refs = [self.anchor, run('2026-12-10T10:00'),run('2026-12-12T10:00')]
        for i in range(9):
            day = str(date(2026,8,1) + 10*i*DAY)
            rows.extend(sauna(day+f'T0{j+6}:00') for j in range(i//3))
            refs.append(run(day+'T11:00',130+i))
        refs.extend([refs[3],run('2026-08-01T14:00',140)])
        groups = self.context(*rows,references=refs)['groups']
        self.assertEqual(groups['less'],dict(days=3,medianHeartRate=132,delta=13))
        self.assertEqual(groups['equal'],dict(days=3,medianHeartRate=134,delta=11))
        self.assertEqual(groups['more'],dict(days=3,medianHeartRate=137,delta=8))
        self.coverage['2026-08-08'] = 0
        self.assertEqual(self.context(*rows,references=refs)['groups']['less'],
                         dict(days=2,medianHeartRate=None,delta=None))

    def test_ambiguous_day_and_unusable_references_do_not_inflate_counts(self):
        refs = [run('2026-11-02T09:00'), run('2026-11-02T15:00'),
                run('2026-11-10T10:00',0), run('2026-11-12'), run('2026-11-14T10:00')]
        result = self.context(sauna('2026-11-02T11:00'),references=refs)
        self.assertEqual(result['groups']['equal']['days'],1)
        self.assertEqual(result['groups']['more']['days'],0)
        self.coverage['2026-12-09'] = False
        self.assertTrue(all(g['days']==0 for g in self.context(references=refs)['groups'].values()))

    def test_no_delta_for_unknown_current_heart_rate(self):
        self.anchor['avgHeartRate'] = None
        refs = [run(f'2026-11-0{d}T11:00',130+d) for d in range(1,4)]
        group = self.context(references=refs)['groups']['equal']
        self.assertEqual(group,dict(days=3,medianHeartRate=132,delta=None))
