import json
from copy import deepcopy
from unittest import TestCase
from types import SimpleNamespace
from unittest.mock import patch

from studio_analytics.run_context_window import evidence
from studio_analytics.run_duel import compare_splits, duel
from studio_analytics.run_economy import economy


def run(i, km):
    return dict(id=str(i), date=f'2026-03-0{i}', distanceMeters=km * 1000, type='running',
                paceSecondsPerKm=300, avgHeartRate=140, plan=dict(intent='easy'))


def data(n, **values):
    return dict(km=[dict(km=i, pace=300, pulse=140, coverage=1, pulseCoverage=1, stopped=0, power=300,
                         cadence=175, strideLength=1.1, groundContactTime=240, head=0,
                         ascent=0) | values for i in range(1, n + 1)])


def compare(a, b):
    return compare_splits(run(1, len(a['km'])), run(2, len(b['km'])), a, b)


class Economy(TestCase):
    def test_nested_matches_separate_missing_from_outside_and_preserve_sign(self):
        a,b = data(7,pulse=135),data(7)
        a['km'][0]['power']=None
        a['km'][1]['power']=340
        a['km'][2]['ascent']=8
        a['km'][3]['head']=4
        steps=compare(a,b)['economy']['stages']
        self.assertEqual([(r['n'],r['missing'],r['excluded']) for r in steps],
                         [(7,0,0),(5,1,1),(4,0,1),(3,0,1)])
        self.assertEqual([r['delta'] for r in steps],[-5]*4)
        self.assertEqual([r['delta'] for r in compare(b,a)['economy']['stages']],[5]*4)
        a['km'][4]['head']=None
        self.assertIsNone(compare(a,b)['economy']['stages'][-1]['delta'])

    def test_signed_median_of_paired_differences_in_native_units(self):
        a = data(3, pace=298, cadence=178, strideLength=1.12, groundContactTime=236)
        b = data(3)
        a['km'][2]['pulse'] = 148
        b['km'][0]['pulse'] = 130
        # Both pulse medians are 140. The paired differences are 10, 0 and 8.
        original = compare(a, b)
        before = deepcopy(original)
        result = economy(original)
        self.assertEqual(original, before)
        self.assertEqual(result, original['economy'])
        self.assertEqual(result['matched'], 3)
        expected = dict(pace=-2, pulse=8, cadence=3, strideLength=.02,
                        power=0, groundContactTime=-4)
        self.assertEqual(result['metrics'], {k: dict(n=3, delta=v) for k, v in expected.items()})
        self.assertEqual(result['strict']['pulseDelta'], 8)
        reverse = economy(compare(b, a))
        self.assertEqual(reverse['metrics'], {k: dict(n=3, delta=-v) for k, v in expected.items()})

    def test_zero_and_incomplete_samples_are_distinct(self):
        a = data(4)
        a['km'][0].pop('power')
        a['km'][1].update(power=float('nan'), groundContactTime=float('inf'))
        result = economy(compare(a, data(4)))
        self.assertEqual(result['metrics']['power'], dict(n=2, delta=None))
        self.assertEqual(result['metrics']['groundContactTime'], dict(n=3, delta=0))
        self.assertEqual(result['metrics']['pulse'], dict(n=4, delta=0))
        self.assertEqual(result['strict']['n'], 2)
        self.assertIsNone(result['strict']['pulseDelta'])
        json.dumps(result, allow_nan=False)

    def test_uses_only_validated_matches(self):
        a = data(5)
        a['km'][0]['stopped'] = 8
        a['km'][1]['pace'] = 307
        a['km'][2]['pulseCoverage'] = .89
        result = economy(compare(a, data(5)))
        self.assertEqual(result['minimum'], 3)
        self.assertEqual(result['matched'], 2)
        for sample in result['metrics'].values():
            self.assertEqual(sample, dict(n=2, delta=None))
        self.assertIsNone(result['change'])
        self.assertEqual(economy(compare(data(5, pulse=165), data(5)))['matched'], 0)

    def test_strict_subset_is_symmetric_inclusive_and_requires_all_conditions(self):
        a = data(8, power=205, head=-3, ascent=3, pulse=145)
        b = data(8, power=195)
        for row, changes in zip(a['km'], (dict(head=None), dict(ascent=None),
                                          dict(head=-3.1), dict(ascent=3.1), dict(power=205.1))):
            row.update(pulse=139, **changes)
        result = economy(compare(a, b))
        self.assertEqual(result['metrics']['pulse'], dict(n=8, delta=-1))
        self.assertEqual(result['strict'], dict(n=3, pulseDelta=5, powerPct=5, headKmh=3, ascentM=3))
        reverse = economy(compare(b, a))
        self.assertEqual(reverse['strict'], result['strict'] | dict(pulseDelta=-5))
        self.assertEqual(economy(compare(data(4, power=0), data(4, power=0)))['strict']['n'], 0)

    def test_decimal_boundaries_are_inclusive(self):
        a = data(3, power=205.41, head=-4.4, ascent=4.4)
        b = data(3, power=195.39, head=-1.4, ascent=1.4)
        self.assertEqual(compare(a, b)['economy']['strict']['n'], 3)

    def test_halves_use_common_distance_and_preserve_gaps(self):
        a = data(13)
        b = data(11)
        for row in a['km']:
            row['pulse'] = 138 if row['km'] <= 5 else 144
        # 11 shared km. Centre km 6 is omitted, longer tail never enters the late half.
        a['km'][5]['pulse'] = 155
        for i in (0, 3, 10):
            a['km'][i]['pace'] = 320
        result = economy(compare(a, b))
        self.assertEqual(result['matched'], 8)
        self.assertEqual(result['change'], dict(earlyDelta=-2, lateDelta=4, earlyN=3, lateN=4))
        self.assertEqual(economy(compare(b, a))['change'],
                         dict(earlyDelta=2, lateDelta=-4, earlyN=3, lateN=4))

    def test_each_half_requires_three_pairs_and_sixty_percent_coverage(self):
        self.assertIsNone(economy(compare(data(5), data(5)))['change'])
        self.assertEqual(economy(compare(data(6), data(6)))['change'],
                         dict(earlyDelta=0, lateDelta=0, earlyN=3, lateN=3))
        for n, gaps in ((6, 1), (12, 3)):
            a = data(n)
            for row in a['km'][-gaps:]:
                row['pulse'] = None
            self.assertIsNone(economy(compare(a, data(n)))['change'])

    def timing(self, *gaps):
        a,b = data(len(gaps)),data(len(gaps))
        for row, gap in zip(a['km'], gaps):
            if gap is None:
                row['pulseCoverage'] = .89
            else:
                row['pulse'] += gap
        direct = compare(a,b)['economy']['timing']
        reverse = compare(b,a)['economy']['timing']
        opposite = {None:None, 'higher':'lower', 'lower':'higher'}
        self.assertEqual(reverse, direct | dict(direction=opposite[direct['direction']],
                                                  delta=None if direct['delta'] is None else -direct['delta']))
        return direct

    def test_from_start_and_widening_at_boundary_in_both_directions(self):
        actual = self.timing(-4,-5,-4,-7,-7,-10)
        self.assertEqual(actual, dict(status='start', firstKm=1, lastKm=6, direction='lower',
                                     delta=-6, minimumBpm=4, minimumKm=3, trend='wider', trendBpm=3))

    def test_later_after_short_excursion_or_direction_change(self):
        actual = self.timing(-6,-5,4,6,7,5,0,-6,-6,-6)
        self.assertEqual((actual['status'], actual['direction'], actual['firstKm'], actual['lastKm'],
                          actual['delta']), ('later','higher',3,6,5.5))
        self.assertEqual(self.timing(0,3.9999,4,4,4)['firstKm'],3)

    def test_unknown_when_gap_can_hide_the_first_qualifying_kilometre(self):
        for gaps in [(), (5,5), (None,5,5,5), (6,6,None,6,6,6), (0,0,0,None)]:
            timing = self.timing(*gaps)
            self.assertEqual(timing['status'],'unknown')
            for k in ('direction','firstKm','lastKm','delta'):
                self.assertIsNone(timing[k])
        result = self.timing(5,6,7,None,8,8,8)
        self.assertEqual((result['status'],result['lastKm'],result['delta']),('start',3,6))

    def test_half_medians_are_independent_of_onset(self):
        self.assertEqual(self.timing(8,8,8,5,5,5)['trend'],'narrower')
        self.assertEqual(self.timing(4,4,4,-4,-4,-4)['trend'],'reversed')
        self.assertEqual(self.timing(4,4,4,6.99,6.99,6.99)['trend'],'similar')
        self.assertEqual(self.timing(4,4,4,4,4)['trend'],'unknown')
        self.assertEqual(self.timing(0,1,1,3.99,3.99,3.99)['status'],'none')
        self.assertEqual(self.timing(5,-5,5,-5,5,-5)['status'],'none')

    def test_stop_or_mismatched_pace_cannot_connect_a_sequence(self):
        for change in (dict(stopped=6), dict(pace=307), dict(pulseCoverage=.89)):
            a = data(7,pulse=144)
            a['km'][2].update(change)
            self.assertEqual(compare(a,data(7))['economy']['timing']['status'],'unknown')
        self.assertEqual(compare(data(6,pulse=170),data(6))['economy']['timing']['status'],'unknown')

    def test_conclusion_and_duel_receive_the_same_timing(self):
        first, second = run(2,6),run(1,6)
        store = SimpleNamespace(read=lambda r:data(6,pulse=140 if r is first else 146))
        db = SimpleNamespace(execute=lambda *args: [])
        prev = dict(day=second['date'])
        d = dict(history=[dict(day=second['date'],activityId=second['id'],pace=300,pulse=146)],
                 current=dict(pace=300),overview=dict(previous=prev))
        with patch('studio_analytics.run_context_window.read_activities',return_value=[]):
            facts = evidence(db,first,[first,second],store,d,{})
        with patch('studio_analytics.run_duel._diaries',return_value={}):
            pair = duel(db,first,second,store)
        timing = facts['economy']['timing']
        self.assertEqual(timing, pair['economy']['timing'])
        self.assertEqual((timing['firstKm'],timing['lastKm'],timing['delta']), (1,6,-6))
