import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from studio_analytics.run_context_window import evidence
from studio_analytics.run_duel import compare_splits, duel, sensor


def run(i=1, **values):
    return dict(id=str(i),date='2026-03-02',distanceMeters=4000,type='running',
                paceSecondsPerKm=300,avgHeartRate=140,plan=dict(intent='easy')) | values


def segment(i, **values):
    return dict(km=i,pace=300,pulse=140,coverage=1,pulseCoverage=1,stopped=0,power=300,cadence=175,
                strideLength=1.1,groundContactTime=240,head=0,ascent=0) | values


def data(**values):
    return dict(km=[segment(i,**values) for i in range(1,5)])


class Duel(TestCase):
    def compare(self, a, b, first=None, second=None):
        store = SimpleNamespace(read=lambda r:a if str(r['id'])=='1' else b)
        with patch('studio_analytics.run_duel._diaries',return_value={}):
            return duel(None,first or run(),second or run(2),store)

    def test_equal_day_different_activities_and_signed_change(self):
        left = data()
        left['km'][-1].update(pulse=142,power=280,head=-1,groundContactTime=230)
        right = data(pulse=145)
        x=self.compare(left,right)
        self.assertEqual((x['matched'],x['lower'],x['higher']),(4,4,0))
        self.assertTrue(x['continuous'])
        self.assertEqual(x['first']['change'],dict(pulse=2,power=-20,head=-1,groundContactTime=-10,
                                                    pace=0,cadence=0,ascent=0,strideLength=0))
        self.assertEqual(x['first']['day'],x['second']['day'])
        self.assertNotEqual(x['first']['activityId'],x['second']['activityId'])
        self.assertEqual(self.compare(right,left)['higher'],4)
        self.assertTrue(any('istog dana' in v for v in x['warnings']))
        with self.assertRaises(ValueError):
            self.compare(left,right,second=run())

    def test_do_not_collapse_holes_or_use_partial_km_as_endpoint(self):
        left = dict(km=[segment(4),segment(1),segment(3),segment(5)])
        right = dict(km=[segment(1),segment(4)])
        x=self.compare(left,right,run(distanceMeters=5000),run(2,distanceMeters=4200))
        self.assertFalse(x['continuous'])
        self.assertEqual(x['matched'],2)
        self.assertEqual((x['firstKm'],x['lastKm']),(1,4))
        self.assertEqual(x['km'][1],dict(km=2,first=None,second=None,comparable=False,reason='missing'))
        self.assertIsNone(x['km'][-1]['second'])
        self.assertEqual(x['first']['sensor']['status'],'incomplete')
        self.assertIsNone(self.compare(left,right,run(distanceMeters=6000))['first']['change'])
        self.assertIsNone(self.compare({},right)['first']['change'])

    def test_observed_gap_does_not_assert_onset(self):
        a,b = data(), data(pulse=145)
        a['km'][0]['pace']=315
        x=self.compare(a,b)
        self.assertEqual(x['km'][0]['reason'],'tempo')
        self.assertEqual(x['economy']['timing']['status'],'unknown')
        self.assertEqual(x['economy']['observed'],dict(firstKm=2,lastKm=4,delta=-5))
        a['km'][2]['stopped']=10
        x=self.compare(a,b)
        self.assertIsNone(x['economy']['observed'])
        self.assertEqual(x['km'][2]['reason'],'stop')

    def test_comparison_gates_preserve_measurements(self):
        left=data()
        left['km'][0]['pace']=306
        left['km'][1]['pace']=306.01
        left['km'][2]['pulseCoverage']=.899
        left['km'][3]['stopped']=5.1
        x=self.compare(left,data())
        self.assertEqual(x['matched'],1)
        self.assertEqual(x['km'][1]['first']['pace'],306.01)
        self.assertIsNone(x['km'][2]['first']['pulse'])
        self.assertEqual(x['km'][3]['first']['pulse'],140)
        for changes in (dict(distanceMeters=2999),dict(type='trail_running'),
                        dict(plan=dict(intent='tempo')),dict(plan=dict(intent='undecided'))):
            self.assertEqual(self.compare(data(),data(),second=run(2,**changes))['matched'],0)

    def test_structured_training_needs_identical_protocol(self):
        for intent in ('intervals','tempo','long'):
            plan=dict(intent=intent)
            a,b=run(plan=plan),run(2,plan=plan)
            x=data()
            self.assertEqual(compare_splits(a,b,x,x)['matched'],0)
            x.update(protocol=[['active','TIME',60,250]],blocks=[dict(kind='fast',startMeters=0,endMeters=4000)])
            self.assertEqual(compare_splits(a,b,x,x)['matched'],4)
            self.assertEqual(compare_splits(a,b,x,data())['matched'],0)

    def test_summary_mismatch_at_exact_tail_boundary(self):
        for meters, pulse, status in ((4200,152,'check'),(4200,128,'check'),
                                      (4200.01,152,'ok'),(4200,151.99,'ok')):
            with self.subTest(meters=meters,pulse=pulse):
                self.assertEqual(sensor(run(distanceMeters=meters,avgHeartRate=pulse),data())['status'],status)

    def test_summary_bounds_for_short_runs_and_unmeasured_finish(self):
        for meters, seconds in ((3000,900), (4900,1470)):
            with self.subTest(meters=meters):
                a = run(distanceMeters=meters, durationSeconds=seconds, avgHeartRate=234)
                b = run(2, distanceMeters=meters, durationSeconds=seconds)
                result = self.compare(data(), data(), a, b)
                self.assertEqual(result['first']['sensor']['status'], 'check')
                self.assertEqual(result['second']['sensor']['status'], 'ok')
                self.assertEqual(result['matched'], 0)
                self.assertTrue(all(step['delta'] is None for step in result['economy']['stages']))
        # A faster pulse on the final 900 m could explain this difference.
        self.assertEqual(sensor(dict(a, avgHeartRate=155), data())['status'], 'ok')

    def test_summary_bounds_do_not_fabricate_missing_measurements(self):
        a = run(distanceMeters=4900, avgHeartRate=234)
        for seconds in (None, 0, -1, float('inf'), float('nan'), 'unknown', True):
            self.assertEqual(sensor(dict(a, durationSeconds=seconds), data())['status'], 'ok')
        for field in ('pulseCoverage', 'coverage', 'pulse', 'pace'):
            partial = data()
            partial['km'][2][field] = None
            self.assertEqual(sensor(dict(a, durationSeconds=1470), partial)['status'], 'incomplete')

    def test_previous_counts_follow_strict_comparison(self):
        anchor, prior = run(), run(2,date='2026-03-01',avgHeartRate=145)
        old = data(pulse=145)
        old['km'][0].pop('stopped')
        old['km'][1]['pulse'] = 136
        store = SimpleNamespace(read=lambda r:data() if r is anchor else old)
        db = SimpleNamespace(execute=lambda *args: [])
        prev = dict(day=prior['date'],n=4,lower=4,higher=0)
        history = [dict(activityId=prior['id'],day=prior['date'],pace=300,pulse=145)]
        diagnostics = dict(history=history,current=dict(pace=300),overview=dict(previous=prev))
        with patch('studio_analytics.run_context_window.read_activities',return_value=[]):
            facts = evidence(db,anchor,[anchor,prior],store,diagnostics,{})
            self.assertEqual(tuple(facts['splits'][k] for k in ('matched','lower','higher')),(3,2,1))
            self.assertEqual((prev['n'],prev['lower'],prev['higher']),(3,2,1))
            missing = evidence(db,anchor,[anchor],store,diagnostics,{})
            self.assertIsNone(missing['splits'])
            self.assertEqual((prev['n'],prev['lower'],prev['higher']),(0,0,0))

    def test_motion_coverage_and_unknown_stops(self):
        left = data()
        left['km'][0].pop('coverage')
        self.assertIsNone(self.compare(left,data())['km'][0]['first']['pace'])
        left['km'][0]['coverage'] = .949
        left['km'][1].pop('stopped')
        x=self.compare(left,data())
        self.assertEqual(x['matched'],2)
        self.assertEqual(x['firstKm'],3)
        self.assertIsNone(x['km'][0]['first']['pace'])
        self.assertIsNone(x['first']['change']['pace'])

    def test_coverage_duplicates_and_invalid_measurements(self):
        self.assertEqual(sensor(run(),{})['status'],'unknown')
        self.assertEqual(sensor(run(),data(pulseCoverage=0))['measured'],0)
        x=data()
        x['km'].append(segment(1))
        self.assertEqual(sensor(run(),x)['status'],'check')
        self.assertEqual(self.compare(x,data())['matched'],0)
        for changes in (dict(avgHeartRate=1),dict(paceSecondsPerKm=50),dict(avgHeartRate=165)):
            self.assertEqual(sensor(run(**changes),data())['status'],'check')
        x=self.compare(data(power=float('nan'),pulse=1,cadence=220,pace=20),data())
        self.assertIsNone(x['km'][0]['first']['pulse'])
        self.assertIsNone(x['km'][0]['first']['pace'])
        self.assertIsNone(x['km'][0]['first']['power'])
        json.dumps(x,allow_nan=False)

    def test_cadence_corrected_only_with_independent_evidence(self):
        x=self.compare(data(pace=312,cadence=89,strideLength=1.09),data())
        self.assertEqual(x['km'][0]['first']['cadence'],178)
        self.assertTrue(any('udvostručenjem' in w for w in x['warnings']))
        self.assertEqual(x['km'][0]['second']['cadence'],175)
        self.assertIsNone(self.compare(data(cadence=89,strideLength=None),data())['km'][0]['first']['cadence'])

    def test_sensor_patterns_need_adjacent_moving_kilometres(self):
        x=data(pulse=175,cadence=175)
        self.assertEqual(sensor(run(avgHeartRate=175),x)['status'],'ok')
        for s in x['km']:
            s.update(cadence=170+2*s['km'],pulse=170+2*s['km'])
        self.assertEqual(sensor(run(avgHeartRate=175),x)['status'],'check')
        x['km'][1]['stopped']=8
        self.assertEqual(sensor(run(avgHeartRate=175),x)['status'],'ok')
        y=data()
        y['km'][2]['pulse']=171
        self.assertEqual(sensor(run(),y)['status'],'check')
        y['km'][2]['pace']=270
        self.assertEqual(sensor(run(),y)['status'],'ok')

    def test_calendar_boundaries_zero_and_incomplete_diaries(self):
        diaries={'2026-02-27':dict(entries=1,complete=True,carbs=0,kcal=10),
                 '2026-02-28':dict(entries=1,complete=False,carbs=22,kcal=70),
                 '2026-03-01':dict(entries=1,complete=True,estimated=True,carbs=11,kcal=80)}
        with patch('studio_analytics.run_duel._diaries',return_value=diaries):
            x=duel(None,run(),run(2,date='2026-03-01'),SimpleNamespace(read=lambda r:{}))
        self.assertEqual([d['carbs'] for d in x['first']['food']],[0,None,None])
        self.assertEqual([d['kcal'] for d in x['second']['food']],[None,10,None])
        self.assertEqual(x['second']['food'][-1]['day'],'2026-02-28')
