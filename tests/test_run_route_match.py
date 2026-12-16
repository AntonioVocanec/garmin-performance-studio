import json
from math import cos, degrees, pi, sin
from time import monotonic
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

from studio_analytics.run_route_match import match_route
from studio_analytics.run_section_sources import SectionReader
from studio_analytics.run_sections import prepare_source

if __package__:
    from .test_run_sections import example
else:
    from test_run_sections import example


class SharedRoute(TestCase):
    def setUp(self):
        forbidden = Mock(side_effect=AssertionError('unexpected fetch'))
        self.reader = SectionReader(forbidden, forbidden)
        self.data = {}
        self.store = SimpleNamespace(read=lambda r:self.data[r['id']])

    def trace(self, identifier, length=2000, path=lambda m:(m,0), *, mutate=None, wind=0, **options):
        run, raw = example(identifier, 28-identifier, length, **options)
        run.update(avgHeartRate=121, paceSecondsPerKm=300, plan=dict(intent=run['intent']))
        rows = raw['chart']['activityDetailMetrics']
        for row in rows:
            values = row['metrics']
            x,y = path(values[2])
            values[1] = (10+degrees(x/6371008.8)+180)%360-180
            values[4] = degrees(y/6371008.8)
        if mutate:
            mutate(rows)
        source = prepare_source(run,**raw)
        self.assertTrue(source['legs'])
        if wind is not None:
            source['_progressionWind'] = (wind,)*len(source['legs'])
        self.reader.cache[self.reader.key(run)] = (monotonic()+300,source)
        self.data[run['id']] = {}
        return run

    def compare(self, a, b):
        with patch('studio_analytics.run_weather.history',side_effect=AssertionError('network')):
            return match_route(a,b,self.reader,self.store)

    def test_shifted_trace_uses_exact_measurement_windows_and_does_not_export_gps(self):
        a = self.trace(1,3000)
        b = self.trace(2,6000,lambda m:(m-1200,3))
        a['name'] = 'never-export-this'
        result = self.compare(a,b)
        self.assertEqual(result['status'],'ready')
        (segment,) = result['segments']
        x,y = segment['first'],segment['second']
        self.assertEqual((x['startMeters'],x['endMeters']),(0,3000))
        self.assertEqual((y['startMeters'],y['endMeters']),(1200,4200))
        self.assertEqual((segment['lengthMeters'],x['pace'],x['pulse'],y['pace'],y['ascent']),
                         (3000,300,121.5,252,12))
        self.assertAlmostEqual(y['pulse'],137.09047619)
        self.assertFalse(segment['comparable'])
        self.assertTrue(any('prijeđen' in t for t in segment['warnings']))
        self.assertEqual(self.compare(b,a)['segments'][0]['first'],y)
        payload = json.dumps(result,allow_nan=False)
        for field in ('"lat"','"lon"','"heading"','"legs"','"identity"','"position"',
                      '"direction"','"startTimeGMT"','never-export-this'):
            self.assertNotIn(field,payload)

    def test_reverse_parallel_crossing_and_short_shared_start_are_not_matches(self):
        a = self.trace(1)
        for path in (lambda m:(2000-m,0),lambda m:(m,30),lambda m:(m,12),
                     lambda m:(1000,m-1000),lambda m:(min(m,800),max(0,m-800))):
            with self.subTest(path=path):
                result = self.compare(a,self.trace(2,path=path))
                self.assertEqual((result['status'],result['segments']),('none',[]))
        self.assertEqual(self.compare(a,self.trace(2,980))['status'],'none')
        self.assertEqual(self.compare(a,self.trace(2,1000))['status'],'ready')

    def test_repeated_directed_laps_are_ambiguous_on_either_side(self):
        def loop(m):
            radius = 1500/(2*pi)
            return radius*cos(m/radius),radius*sin(m/radius)

        one,two = self.trace(1,1500,loop),self.trace(2,3000,loop)
        for a,b in ((one,two),(two,one),(two,self.trace(3,3000,loop))):
            result = self.compare(a,b)
            self.assertEqual((result['status'],result['segments']),('ambiguous',[]))

    def test_curves_drift_and_subcell_alignment(self):
        path = lambda m:(m,70*sin(m/180))
        a = self.trace(1,3000,path)
        b = self.trace(2,3000,lambda m:path(.99*m-237))
        (s,) = self.compare(a,b)['segments']
        self.assertAlmostEqual(s['second']['startMeters'],237/.99,delta=10)
        self.assertAlmostEqual(s['first']['endMeters'],3000*.99-237,delta=10)
        self.assertGreater(s['lengthMeters'],2700)

    def test_returning_along_the_same_road_is_a_distinct_direction(self):
        a = self.trace(1,3000,lambda m:(1500-abs(1500-m),0))
        outbound = self.trace(2,1500)
        returning = self.trace(3,1500,lambda m:(1500-m,0))
        for b,start in ((outbound,0),(returning,1500)):
            (s,) = self.compare(a,b)['segments']
            self.assertAlmostEqual(s['first']['startMeters'],start,delta=20)
            self.assertAlmostEqual(s['lengthMeters'],1500,delta=20)

    def test_partial_wind_and_unreliable_pulse_do_not_override_missing_data(self):
        def faulty(rows):
            for row in rows:
                row['metrics'][3] = 27

        a = self.trace(1,mutate=faulty)
        b = self.trace(2)
        source = self.reader.cached(b)
        source['_progressionWind'] = (None,)*6+source['_progressionWind'][6:]
        (s,) = self.compare(a,b)['segments']
        self.assertIsNone(s['first']['pulse'])
        self.assertIsNone(s['second']['head'])
        self.assertFalse(s['comparable'])

    def test_never_bridge_a_gps_gap_or_a_paused_watch(self):
        def gap(rows):
            rows[80]['metrics'][1] = None

        a = self.trace(1,3200)
        for options in (dict(mutate=gap),dict(pause=35)):
            with self.subTest(options=options):
                left,right = self.compare(a,self.trace(2,3200,**options))['segments']
                self.assertLessEqual(left['first']['endMeters'],1600)
                self.assertGreaterEqual(right['first']['startMeters'],1600)
                self.assertEqual(right['second']['endMeters'],3200)

    def test_stops_missing_pulse_and_altitude_keep_only_supported_measurements(self):
        a = self.trace(1)
        b = self.trace(2,stop=8)
        s = self.compare(a,b)['segments'][0]
        self.assertEqual((s['second']['stopped'],s['second']['pace']),(8,304))
        self.assertFalse(s['comparable'])
        for index,key in ((3,'pulse'),(5,'ascent')):
            def missing(rows):
                for row in rows[:25]:
                    row['metrics'][index] = None
            s = self.compare(a,self.trace(2,mutate=missing))['segments'][0]
            self.assertIsNone(s['second'][key])
            self.assertEqual(s['second']['pace'],300)
            self.assertFalse(s['comparable'])

    def test_cache_identity_expiry_and_unsupported_runs(self):
        a,b = self.trace(1),self.trace(2)
        self.assertEqual(self.compare(a,a)['status'],'unsupported')
        self.assertEqual(self.compare(a,dict(b,type='treadmill_running'))['status'],'unsupported')
        old = self.reader.cached(b)
        old['identity'] = self.reader.cached(a)['identity']
        self.assertEqual(self.compare(a,b)['status'],'missing')
        self.reader.cache.clear()
        self.assertEqual(self.compare(a,b)['status'],'missing')
        self.assertEqual(match_route(a,b,None)['status'],'missing')

    def test_local_wind_is_signed_and_whole_km_are_never_cut(self):
        a,b = self.trace(1,wind=None), self.trace(2,wind=0)
        self.data['1']['km'] = [dict(km=1,head=-4),dict(km=2,head=2)]
        s = self.compare(a,b)['segments'][0]
        self.assertEqual((s['first']['head'],s['second']['head']),(-1,0))
        self.assertTrue(s['comparable'])
        shifted = self.trace(2,path=lambda m:(m+200,0))
        s = self.compare(a,shifted)['segments'][0]
        self.assertIsNone(s['first']['head'])
        self.assertFalse(s['comparable'])
        self.reader.cached(a)['_intervalWeather'] = {(200,2000):dict(head=0)}
        s = self.compare(a,shifted)['segments'][0]
        self.assertEqual(s['first']['head'],0)
        self.assertTrue(s['comparable'])

    def test_known_confounders_are_descriptive_even_for_identical_geometry(self):
        a = self.trace(1)
        for options in (dict(wind=3.1),dict(intent='undecided'),dict(intent='tempo'),dict(grade=.01)):
            with self.subTest(options=options):
                s = self.compare(a,self.trace(2,**options))['segments'][0]
                self.assertFalse(s['comparable'])
                self.assertTrue(s['warnings'])
        b = self.trace(2,wind=3)
        self.assertTrue(self.compare(a,b)['segments'][0]['comparable'])
        b['avgHeartRate'] = None
        self.assertFalse(self.compare(a,b)['segments'][0]['comparable'])
        b['avgHeartRate'] = 121
        b['plan']['blocks'] = [dict(startMeters=0,endMeters=2000,kind='fast')]
        self.assertFalse(self.compare(a,b)['segments'][0]['comparable'])
