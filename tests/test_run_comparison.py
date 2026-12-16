from datetime import date, timedelta
from unittest import TestCase

from studio_analytics.run_comparison import (
    conditions, direct_comparison, earlier_intake, measurements, pattern, quality,
)
from studio_analytics.run_diagnostics import diary_issue
from studio_analytics.run_patterns import stability, explain


END = date(2026, 9, 15)


def day(i):
    return str(END - timedelta(days=i))


def row(i, **values):
    return dict(day=day(i), diary=day(i+1), load=60, pace=350, pulse=130,
                measured=5, expected=5, carbs=200, km=5, sleep=430,
                head=0, temp=0, humidity=60) | values


def split(k, **values):
    return dict(km=k, pulse=130, pace=350, pulseCoverage=.99) | values


class RunComparison(TestCase):
    def test_explicit_zero_coverage_is_not_a_missing_archive(self):
        class Store:
            def read(self, r):
                return r.get('data', {})
        rows = [dict(date=day(i), distanceMeters=5000, type='running', plan=dict(intent='easy'),
                     avgHeartRate=140, paceSecondsPerKm=320) for i in range(5)]
        original = dict(km=[split(i,pulseCoverage=0) for i in range(1,6)])
        self.assertEqual(quality(row(1,**measurements(rows[1],original,{}))), 'partial')
        self.assertEqual(explain(rows[0],rows,Store(),{},{},{})['main']['n'],4)
        rows[1]['data']=original
        self.assertEqual(explain(rows[0],rows,Store(),{},{},{})['main']['n'],3)
        rows[0]['data']=original
        self.assertIsNone(explain(rows[0],rows,Store(),{},{},{}))

    def test_quality_and_split_pairing(self):
        data = dict(km=[split(1), split(2, stopped=20), split(3, pulseCoverage=.6),
                        split(4, pace=357), split(5, pulse=0)])
        baseline = dict(km=[split(i, pulse=135) for i in range(1,6)])
        info = measurements(dict(date=day(0), distanceMeters=5000), data, {})
        self.assertEqual(quality(row(0, **info)), 'partial')
        self.assertEqual(quality(row(0, measured=0)), 'unverified')
        self.assertEqual(quality(row(0, pulse=None)), 'missing')
        direct = direct_comparison(row(0), row(1), data, baseline)
        self.assertEqual((direct['n'],direct['lower']), (1,1))
        self.assertIsNone(direct_comparison(row(0),None,data,{}))

    def test_three_distinct_weather_pairs_and_missing(self):
        rows = [row(i, temp=8 if i%2 else 0, pulse=138 if i%2 else 130) for i in range(6)]
        temp, humidity, wind = conditions(rows)
        self.assertEqual((temp['n'],temp['delta'],temp['up']), (3,8,3))
        self.assertEqual((humidity['n'],wind['n']), (0,0))
        for change in (dict(load=100), dict(measured=1), dict(temp=None), dict(pace=357)):
            loss = conditions([rows[0]|change,*rows[1:]])[0]
            self.assertEqual(loss['n'],2)
            self.assertIsNone(loss['delta'])

    def test_no_conclusion_if_earlier_food_overlaps_or_is_unconfirmed(self):
        def food(days):
            return {day(i):dict(entries=1, complete=True, carbs=200 if i%3==1 else 100 + 50*(((i-1)//3)%2))
                    for i in range(1,days+4)}
        rows = [row(i, pulse=135 if i%6 else 130) for i in range(3,19,3)]
        data = food(18)
        def compare(sample):
            return earlier_intake(sample, END, data, diary_issue)
        self.assertEqual(compare(rows),dict(n=3,delta=5,higher=3,lower=0))
        self.assertEqual(compare([row(2), row(6)])['n'],0)
        self.assertEqual(compare([row(3), row(5)])['n'],0)
        for change in (dict(load=None),dict(carbs=240),dict(measured=0)):
            self.assertIsNone(compare([rows[0]|change,*rows[1:]])['delta'])
        data[day(6)]['complete']=False
        self.assertEqual(compare(rows)['n'],2)

    def test_stability_includes_median_and_threshold(self):
        self.assertIsNone(stability(140,[140,130,135],4))
        self.assertTrue(stability(145,[130,130,130,130,135],4))
        self.assertFalse(stability(136,[130,130,135,135],4))

    def test_pattern_uses_two_time_periods_and_sleep(self):
        samples = {day(i):row(i) for i in range(12)}
        pairs = [dict(low=day(i),high=day(i+1),delta=-5) for i in range(0,12,2)]
        def score():
            return pattern(dict(pairs=pairs,outcome='pulse'),samples,[pairs[:3],pairs[3:]])
        self.assertEqual(score()['level'],'repeated')
        self.assertEqual(score()['sleepSign'],-1)
        samples[day(0)]['sleep']=860
        self.assertEqual(score()['matchedSleep'],5)
        for r in pairs[:2]:
            r['delta']=1
        self.assertEqual(score()['level'],'possible')
        self.assertFalse(score()['stable'])
        for r in pairs:
            r['delta']=.1
        self.assertEqual(score()['level'],'mixed')
