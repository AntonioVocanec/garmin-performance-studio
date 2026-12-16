from datetime import date, timedelta
from unittest import TestCase
from unittest.mock import patch

from studio_analytics.run_lag import lag


def day(offset):
    return str(date(2026, 10, 26) - timedelta(days=offset))


def run(offset, intent='easy', **extra):
    return dict(id=str(offset), date=day(offset), startedAt=day(offset) + 'T08:00:00',
                plan=dict(intent=intent), paceSecondsPerKm=310) | extra


def obs(offset, pulse=140, **extra):
    return dict(activityId=str(offset), day=day(offset), pace=310, pulse=pulse,
                expected=10, measured=9, partial=False) | extra


class LagTests(TestCase):
    def setUp(self):
        self.anchor = run(0)
        self.runs = []
        self.rows = []
        self.food = {day(i): dict(entries=1, complete=True, estimated=False, carbs=100, kcal=1800)
                     for i in range(80)}
        self.loads = {day(i): dict(activityCoverage=True, activityCount=0, load=0) for i in range(80)}
        self.coverage = {day(i): True for i in range(80)}

    def result(self):
        return lag(self.anchor, self.rows, self.food, self.loads, self.runs, self.coverage)

    def test_calendar_excludes_today_and_preserves_known_zero(self):
        self.food[day(0)]['carbs'] = 999
        self.food[day(1)]['carbs'] = 0
        self.loads[day(2)].update(activityCount=1, load=35)
        data = self.result()
        self.assertEqual(data['restDays'], 1)
        for size, w in zip([1, 2, 3, 4, 7], data['windows'], strict=True):
            self.assertEqual((w['days'], w['start'], w['end']), (size, day(size), day(1)))
            self.assertEqual((w['carbs'], w['kcal']), (100 * (size - 1), 1800 * size))
            self.assertEqual((w['load'], w['restDays']), (35, size - 1) if size >= 2 else (0, 1))

    def test_partial_inputs_are_never_summed_as_complete(self):
        self.food[day(2)]['kcal'] = None
        self.loads[day(3)]['load'] = None
        self.loads[day(4)]['activityCoverage'] = False
        for changes in [dict(entries=0), dict(complete=False), dict(estimated=True),
                        dict(carbs=-1), dict(carbs=float('nan'))]:
            with self.subTest(changes=changes):
                self.food[day(3)] = self.food[day(1)] | changes
                _, two, three, four, _ = self.result()['windows']
                self.assertEqual((two['diaryDays'], two['kcal'], two['carbs']), (1, None, 200))
                self.assertEqual((three['carbs'], three['load'], three['loadDays']), (None, None, 2))
                self.assertEqual(three['restDays'], 3)
                self.assertIsNone(four['restDays'])
        self.loads[day(1)]['activityCoverage'] = False
        self.assertIsNone(self.result()['restDays'])

    def test_high_minus_low_medians_and_minimum_pairs_across_all_windows(self):
        for i in range(1, 7):
            offset = 10 * i
            higher = i > 3
            self.rows.append(obs(offset, 148 if higher else 140, pace=316 if higher else 310))
            if higher:
                for j in range(1, 8):
                    self.food[day(offset + j)].update(carbs=150, kcal=2200)
        for window in self.result()['windows']:
            for key in ('carbsPairs', 'kcalPairs'):
                summary = window[key]
                self.assertEqual((summary['n'], summary['delta'], summary['higher']), (3, 8, 3))
                self.assertFalse(summary['limited'])
                dates = [p[k] for p in summary['pairs'] for k in ('low', 'high')]
                self.assertEqual(len(set(dates)), 6)
        self.rows.pop()
        summary = self.result()['windows'][-1]['carbsPairs']
        self.assertEqual(summary['n'], 2)
        self.assertIsNone(summary['delta'])

    def test_pace_quality_load_and_intake_filters_apply_to_each_pair(self):
        self.rows = [obs(10), obs(10), obs(0), obs(-1), obs(20, pulse=130)]
        self.food[day(21)].update(carbs=140, kcal=2000)  # 200 kcal is below 15%.
        self.loads[day(22)].update(load=31)
        self.food[day(22)]['carbs'] = 140
        one, two = self.result()['windows'][:2]
        self.assertEqual(one['carbsPairs']['lower'], 1)
        self.assertEqual(one['kcalPairs']['n'], 0)
        self.assertEqual(two['carbsPairs']['n'], 0)
        for changes in [dict(pace=316.1), dict(measured=8), dict(partial=True),
                        dict(expected=0), dict(pulse=None), dict(activityId='0')]:
            with self.subTest(changes=changes):
                self.rows[-1] = obs(20, **changes)
                self.assertEqual(self.result()['windows'][0]['carbsPairs']['n'], 0)

    def test_disjoint_exposure_days_across_pairs_and_anchor(self):
        self.rows = [obs(i) for i in (1, 10, 11, 20, 30)]
        for i in (2, 3, 11, 12, 13):
            self.food[day(i)]['carbs'] = 300
        # The runs 10 and 11 days ago share a diary, and the most recent
        # one shares today's D-2. At most one two-day pair is independent.
        one, two = self.result()['windows'][:2]
        self.assertEqual(one['carbsPairs']['n'], 2)
        self.assertEqual(two['carbsPairs']['n'], 1)
        self.assertNotEqual(two['carbsPairs']['pairs'][0]['high'], day(1))
        self.rows = [obs(10), obs(11)]
        self.food[day(11)]['carbs'] = 0
        self.assertEqual(self.result()['windows'][1]['carbsPairs']['n'], 0)

    def test_recovery_groups_use_earlier_measured_runs_and_zero_bucket_reference(self):
        for i in range(1, 7):
            offset = i * 10
            self.runs.append(run(offset))
            self.rows.append(obs(offset, 148 if i > 3 else 142))
            if i > 3:
                self.runs.append(run(offset + 2, 'long'))
            self.loads[day(offset + (2 if i > 3 else 1))]['activityCount'] = 1
        self.rows.extend([obs(8, pace=317), obs(9, partial=True), obs(10)])
        data = self.result()
        self.assertEqual(data['similar'], 6)
        self.assertEqual(data['rest'][1], dict(days=1, n=3, pulse=148, delta=6))
        self.assertEqual(data['afterLong'][1], dict(hours=48, n=3, pulse=148, delta=6))
        self.coverage[day(10)] = False
        self.assertIsNone(self.result()['afterLong'][1]['delta'])
        self.anchor = run(0, 'intervals', paceSecondsPerKm=450)
        self.assertEqual(self.result()['similar'], 0)
        self.anchor['workPace'] = 310
        self.assertEqual(self.result()['similar'], 6)

    def test_long_uses_elapsed_hours_across_clock_change_with_complete_coverage(self):
        self.runs = [run(1, 'long')]
        data = self.result()
        self.assertEqual((data['longHours'], data['longBucket']), (24, 24))
        self.runs = [run(2, 'long')]
        data = self.result()
        self.assertEqual((data['longHours'], data['longBucket']), (49, 72))
        self.runs = [run(4, 'long')]
        self.assertEqual(self.result()['longBucket'], 0)
        self.coverage[day(2)] = False
        self.assertIsNone(self.result()['longBucket'])

    @patch('studio_analytics.run_lag.choose_pairs', return_value=([], False))
    def test_solver_limit_is_distinct_from_no_matches(self, _solver):
        self.assertTrue(self.result()['windows'][0]['carbsPairs']['limited'])

    def test_decimal_exposure_and_control_boundaries_are_inclusive(self):
        self.rows = [obs(10), obs(20)]
        self.food[day(12)]['carbs'] = 100.2
        self.food[day(22)]['carbs'] = 130.2
        self.food[day(11)]['carbs'] = 100.3
        self.food[day(21)]['carbs'] = 130.3
        self.loads[day(11)]['load'] = 100.3
        self.loads[day(21)]['load'] = 130.3

        def count():
            return self.result()['individual'][1]['carbsPairs']['n']

        self.assertEqual(count(), 1)
        self.food[day(22)]['carbs'] = 130.19999
        self.assertEqual(count(), 0)
        self.food[day(22)]['carbs'] = 130.2
        self.food[day(21)]['carbs'] = 130.30001
        self.assertEqual(count(), 0)

    def test_decimal_high_intake_exactly_at_threshold(self):
        for i in range(5, 33):
            self.food[day(i)]['carbs'] = 200.3
        self.food[day(2)]['carbs'] = 230.345
        self.food[day(3)]['carbs'] = 230.34499
        seq = self.result()['sequences']
        self.assertAlmostEqual(seq['reference']['threshold'], 230.345)
        self.assertEqual([x['day'] for x in seq['highDays']], [day(2)])

    def test_isolated_day_controls_each_newer_day_separately(self):
        self.rows = [obs(10), obs(20, pulse=137)]
        self.food[day(23)].update(carbs=180, kcal=2300)
        data = self.result()
        self.assertEqual([d['day'] for d in data['individual']], [day(i) for i in range(1, 5)])
        self.assertEqual(data['windows'][0]['carbsPairs'], data['individual'][0]['carbsPairs'])
        target = data['individual'][2]
        self.assertEqual(target['carbsPairs']['pairs'][0]['highIntake'], 180)
        self.assertEqual(target['kcalPairs']['pairs'][0]['delta'], -3)
        self.assertEqual(data['windows'][2]['carbsPairs']['n'], 0)
        self.food[day(22)]['carbs'] = 131
        self.food[day(21)]['carbs'] = 69  # Same cumulative intake, different daily inputs.
        self.assertEqual(self.result()['individual'][2]['carbsPairs']['n'], 0)
        self.food[day(21)]['carbs'] = self.food[day(22)]['carbs'] = 100
        self.food[day(22)]['kcal'] = None
        target = self.result()['individual'][2]
        self.assertEqual((target['carbsPairs']['n'], target['kcalPairs']['n']), (1, 0))

    def test_isolated_day_reserves_intervening_inputs_of_anchor_and_pairs(self):
        self.rows = [obs(1), obs(10), obs(12), obs(20), obs(30)]
        for i in (5, 14, 16):
            self.food[day(i)]['carbs'] = 200
        pairs = self.result()['individual'][3]['carbsPairs']
        self.assertEqual(pairs['n'], 1)
        self.assertNotEqual(pairs['pairs'][0]['high'], day(1))

    def test_sequences_use_a_prior_fixed_baseline_and_only_prior_following_days(self):
        self.runs = [run(1), run(3, 'long')]
        self.loads[day(1)].update(activityCount=1, load=40)
        self.food[day(3)]['carbs'] = 130
        self.food[day(1)]['carbs'] = 500  # No later complete day before the anchor.
        self.food[day(2)]['kcal'] = None
        seq = self.result()['sequences']
        self.assertEqual(seq['reference'], dict(n=28, center=100, threshold=130))
        self.assertEqual(seq['highDays'], [dict(day=day(3), nextDay=day(2), nextKcal=None)])
        self.assertTrue(seq['easyPair'] and seq['longRest'] and seq['highRest'])
        self.loads[day(2)]['activityCoverage'] = False
        seq = self.result()['sequences']
        self.assertIsNone(seq['longRest'])
        self.assertIsNone(seq['highRest'])
        self.loads[day(2)].update(activityCoverage=True, activityCount=1)
        self.assertFalse(self.result()['sequences']['highRest'])

    def test_sparse_sequences_preserve_unknowns(self):
        self.food = {day(3): self.food[day(3)]}
        self.coverage[day(1)] = self.coverage[day(3)] = False
        seq = self.result()['sequences']
        self.assertIsNone(seq['reference']['threshold'])
        self.assertIsNone(seq['highRest'])
        self.assertIsNone(seq['longRest'])
        self.assertIsNone(seq['easyPair'])
        self.assertIsNone(seq['highLoad']['bucket'])

    def test_unknown_run_types_do_not_count_as_missing_events(self):
        self.runs = [run(1, 'undecided'), run(4, 'undecided')]
        seq = self.result()['sequences']
        self.assertIsNone(seq['longRest'])
        self.assertIsNone(seq['easyPair'])

    def test_high_load_uses_individual_positive_activities_before_elapsed_window(self):
        baseline = [run(i+5, trainingLoad=i*10) for i in range(1, 10)]

        def context(*recent):
            data = lag(self.anchor, [], self.food, self.loads, [], self.coverage,
                       activities=[*baseline, *recent, run(0, trainingLoad=900)])
            return data['sequences']['highLoad']

        self.assertEqual(context()['bucket'], 0)
        self.assertEqual(context(run(1, trainingLoad=70, isSauna=True))['bucket'], 0)
        self.assertEqual(context(run(1, trainingLoad=69))['bucket'], 0)
        self.assertEqual(context(run(1, trainingLoad=70))['bucket'], 24)
        data = context(run(2, trainingLoad=80))
        self.assertEqual((data['n'], data['threshold'], data['hours'], data['bucket']), (9, 70, 49, 72))
        self.assertIsNone(context(run(2, trainingLoad=80, startedAt=None))['bucket'])
        self.assertIsNone(context(run(2, trainingLoad=None))['bucket'])
        self.coverage[day(1)] = False
        self.assertIsNone(context(run(2, trainingLoad=80))['bucket'])

    def test_high_load_groups_do_not_learn_from_later_activities(self):
        self.rows = [obs(10), obs(20), obs(30)]
        self.runs = [run(i) for i in (10, 20, 30)]
        activity = [run(i, trainingLoad=100-i) for i in range(1, 40)]
        data = lag(self.anchor, self.rows, self.food, self.loads, self.runs, self.coverage,
                   activities=activity)['sequences']['highLoad']
        self.assertEqual(data['groups'][0]['n'], 2)
        self.assertIsNone(data['groups'][0]['pulse'])
        self.assertIsNone(data['groups'][0]['delta'])
