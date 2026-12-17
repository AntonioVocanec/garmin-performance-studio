from contextlib import closing
from dataclasses import replace
from math import degrees
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
from studio_analytics import run_conditions as conditions
from studio_analytics.run_weather import Hour


START = 1767225600  # Synthetic UTC midnight.
WIND = Hour(10, 65, 0, 20, 90, 34)


class RunConditionsTests(TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        path = root / 'runs.sqlite3'
        self.enterContext(patch.object(app.core, 'ARCHIVE_PATH', path))
        with closing(sqlite3.connect(path)) as db:
            db.execute('''CREATE TABLE activities (activity_id,activity_date,name,sport,is_run,
                        distance_meters,duration_seconds,pace_seconds_per_km,average_heart_rate,
                        training_load,elevation_gain)''')
            db.executemany('INSERT INTO activities VALUES (?, ?, ?, ?, 1, 2000, 600, 300, 144, 30, 0)',
                           [('42', '2026-01-01', 'Test', 'running'),
                            ('24', '2026-01-01', 'Indoor', 'treadmill_running')])
            db.commit()
        self.client = TestClient(app.app)
        self.addCleanup(self.client.close)
        self.enterContext(patch.object(conditions, 'time', return_value=START+86400))
        self.hours = {START: WIND, START+3600: WIND}
        self.weather = self.enterContext(patch.object(conditions.run_weather, 'history', return_value=self.hours))
        self.summary = dict(activityId=42, summaryDTO=dict(
            startTimeGMT='2026-01-01T00:00:00', startTimeLocal='2026-01-01T01:00:00',
            startLatitude=0, startLongitude=10.0321, duration=600, elapsedDuration=600, distance=2000))
        # 1 km due east, 1 km due west. All identifiers and coordinates are synthetic.
        points = [dict(lat=0, lon=10.0321+degrees(min(i, 100-i)*20/6371008.8),
                       time=(START+i*6)*1000, distanceInMeters=i*20, altitude=1, heartRate=144)
                  for i in range(101)]
        self.chart = dict(activityId='42', geoPolylineDTO=dict(polyline=points))
        self.read = self.enterContext(patch.object(app.core, 'safe_call', side_effect=self.garmin))

    def garmin(self, path, params):
        if path.endswith('/details'):
            return dict(ok=True, data=self.chart)
        return dict(ok=True, data=self.summary)

    def query(self):
        response = self.client.get('/api/activities/42/conditions')
        self.assertEqual(response.status_code, 200)
        self.assertIn('no-store', response.headers['cache-control'])
        for token in ('startTime', 'Latitude', 'Longitude', '10.0321', 'polyline'):
            self.assertNotIn(token, response.text)
        return response.json()

    def test_out_and_back_and_privacy(self):
        result = self.query()
        self.assertEqual(result['weather']['status'], 'available')
        self.assertEqual(result['wind'], dict(status='available', coverage=1, headMeters=1000,
                                             tailMeters=1000, crossMeters=0, calmMeters=0))
        self.assertEqual([s['head'] for s in result['segments']], [20, -20])
        self.assertEqual([s['pace'] for s in result['segments']], [300, 300])
        self.assertEqual(result['segments'][0]['hr'], 144)
        self.assertEqual(result['segments'][0]['ascent'], 0)
        self.assertEqual(self.read.call_count, 2)
        self.weather.assert_called_once_with(0, 10.0, START, START+600)
        self.assertEqual([half['head'] for half in result['halves']], [20,-20])
        self.assertRegex(result['insight'].pop('metricsUpdated'), r'^\d{4}-\d{2}-\d{2}T')
        self.assertEqual(result['insight'],dict(activityId='42',temp=10,humidity=65,wind=20,halfWind=[20,0,-20,0],
                         head=0,cross=0,coverage=1,pulseDelta=0,paceDelta=0,similarPace=True,
                         ascent=0,profile=[0,0,0,0]))

    def test_half_split_time_weighted_pulse_slope_and_context(self):
        points = self.chart['geoPolylineDTO']['polyline']
        for i,point in enumerate(points):
            point.update(heartRate=120+i*.2,altitude=10+min(i,100-i)*.4)
        result = self.query()
        self.assertEqual(result['insight']['profile'], [2,2,-2,-2])
        self.assertEqual(result['insight']['ascent'],20)
        self.assertEqual(result['insight']['pulseDelta'],10)
        self.assertEqual([h['hr'] for h in result['halves']], [125,135])
        self.assertEqual([h['ascent'] for h in result['halves']], [20,0])
        self.assertTrue(result['insight']['similarPace'])
        for point in points[10:20]:
            point.update(heartRate=None,altitude=None)
        result = self.query()
        self.assertIsNone(result['insight']['profile'])
        self.assertIsNone(result['insight']['ascent'])
        self.assertIsNone(result['insight']['pulseDelta'])
        self.assertEqual([h['hr'] for h in result['halves']], [None,135])
        self.assertEqual(result['halves'][0]['pulseCoverage'],.78)
        self.assertEqual(result['wind']['status'],'available')

    def test_gap_is_not_mistaken_for_a_short_finish_or_complete_timer(self):
        del self.chart['geoPolylineDTO']['polyline'][10:20]
        result = self.query()
        self.assertEqual(result['timerCoverage'],.89)
        first = result['segments'][0]
        self.assertEqual((first['meters'],first['expected']), (780,1000))
        self.assertIsNone(first['pace'])
        self.assertIsNone(first['hr'])
        self.assertFalse(result['insight']['similarPace'])
        self.assertIsNone(result['insight']['head'])
        self.assertIsNone(result['insight']['paceDelta'])
        self.assertIsNone(result['insight']['pulseDelta'])

    def test_manual_pause_has_no_wind_distance_and_active_stop_only_changes_timer(self):
        for paused in (False,True):
            with self.subTest(paused=paused):
                original=self.chart['geoPolylineDTO']['polyline']
                points = [dict(row) for row in original]
                points.insert(51,dict(points[50]))
                for row in points[51:]:
                    row['time'] += 6_000
                points[50]['timerStop']=paused
                points[51]['timerStart']=paused
                chart = dict(activityId='42', geoPolylineDTO=dict(polyline=points))
                detail = dict(activityId=42,summaryDTO=dict(self.summary['summaryDTO'],
                              elapsedDuration=606,duration=600 if paused else 606))
                legs = conditions.run_track.extract_track({'id':'42'},detail,chart)
                result = conditions._report({'id':'42'})
                conditions._segments(result,legs,self.hours,2000,detail['summaryDTO']['duration'])
                self.assertEqual([s['pace'] for s in result['segments']], [300,300 if paused else 306])
                self.assertEqual([s['movingPace'] for s in result['segments']], [300,300])
                self.assertEqual(result['wind']['headMeters'],1000)
                self.assertEqual(result['wind']['tailMeters'],1000)
                self.assertEqual(result['wind']['coverage'],1)
                self.assertEqual(result['insight']['paceDelta'],0 if paused else 6)

    def test_crosswind_and_wraparound(self):
        self.hours.update({START: replace(WIND, direction=359), START+3600: replace(WIND, direction=1)})
        report = self.query()
        self.assertEqual(report['wind']['crossMeters'], 2000)
        self.assertEqual(report['segments'][0]['cross'], 20)
        self.assertEqual(report['weather']['direction'], 359)
        self.assertAlmostEqual(conditions._wind_at(self.hours, START+1800)[0], 0, places=7)

    def test_strong_opposing_hourly_winds_are_not_calm(self):
        self.hours[START+3600] = replace(WIND, direction=270)
        self.assertIsNone(conditions._wind_at(self.hours, START+1800))
        self.assertEqual(conditions._wind_at(self.hours, START)[0], 20)
        self.summary['summaryDTO']['startTimeGMT'] = '2026-01-01T00:25:00'
        for point in self.chart['geoPolylineDTO']['polyline']:
            point['time'] += 1500 * 1000
        report = self.query()
        self.assertEqual(report['weather']['status'], 'partial')
        self.assertIsNone(report['weather']['direction'])
        self.assertEqual(report['wind']['status'], 'partial')
        self.assertGreater(report['wind']['coverage'], 0)
        self.assertEqual(report['wind']['calmMeters'], 0)

    def test_pending_summary_or_track_is_never_complete(self):
        self.chart['pendingData'] = True
        report = self.query()
        self.assertEqual(report['weather']['status'], 'available')
        self.assertEqual(report['wind']['status'], 'unavailable')
        self.assertEqual(self.read.call_count, 2)
        self.read.side_effect = [dict(ok=True, data=self.summary), dict(ok=True, data={'activityId':42}),
                                 dict(ok=True, data=self.chart)]
        self.assertEqual(self.query()['wind']['status'], 'unavailable')
        self.weather.reset_mock()
        self.read.side_effect = [dict(ok=True, data={**self.summary, 'pendingData':True})]
        self.assertEqual(self.query()['weather']['status'], 'unavailable')
        self.weather.assert_not_called()

    def test_coverage_threshold_applies_per_km_before_rounding(self):
        # Overall coverage is above 97%, but the first kilometre is just below 95%.
        legs = conditions.run_track.extract_track({'id':'42'}, self.summary, self.chart)
        for missing, expected in [(10., 'available'), (10.001, 'partial')]:
            with self.subTest(missing=missing):
                result = conditions._report({'id':'42'})
                shortened = [replace(legs[2], meters=20-missing), *legs[3:]]
                conditions._segments(result, shortened, self.hours, 2000)
                self.assertEqual(result['wind']['status'], expected)

    def test_time_weighting_and_rain_do_not_count_an_extra_hour_at_the_end(self):
        hours = {START: replace(WIND, temp=0, rain=99, gust=99),
                 START+3600: replace(WIND, temp=10, rain=1),
                 START+7200: replace(WIND, temp=20, rain=2, gust=40)}
        weather = conditions._weather(hours, START+1800, START+7200)
        self.assertEqual((weather['temp'], weather['rain'], weather['gust']), (12.5, 3, 40))
        self.assertEqual(conditions._weather(hours, START, START+3600)['rain'], 1)

    def test_zero_wind_is_not_missing_direction(self):
        self.hours.update({t: replace(WIND, wind=0, gust=0, direction=None) for t in self.hours})
        report = self.query()
        self.assertEqual(report['weather']['wind'], 0)
        self.assertEqual(report['weather']['rain'], 0)
        self.assertEqual(report['wind']['calmMeters'], 2000)
        self.assertEqual(report['wind']['crossMeters'], 0)
        self.assertEqual(report['wind']['status'], 'available')
        self.assertEqual(self.query()['weather']['wind'],0)
        self.weather.assert_called_once()
        self.assertEqual(self.client.post('/api/activities/42/conditions/forget',json={}).status_code,200)
        self.hours[START] = replace(WIND, direction=None)
        report = self.query()
        self.assertEqual(report['weather']['status'], 'partial')
        self.assertEqual(report['wind']['status'], 'unavailable')
        self.assertIsNone(report['segments'][0]['head'])

    def test_no_geometry_no_weather_and_no_location_are_distinct(self):
        self.hours.clear()
        report = self.query()
        self.assertEqual(report['weather']['status'], 'unavailable')
        self.assertIsNone(report['weather']['rain'])
        self.assertEqual(report['wind']['status'], 'unavailable')
        self.assertEqual(report['segments'][0]['pace'], 300)
        self.assertIsNone(report['insight']['head'])
        self.assertIsNone(report['insight']['wind'])
        self.assertEqual(report['insight']['pulseDelta'],0)
        self.hours.update({START: WIND, START+3600: WIND})
        self.chart.clear()
        report = self.query()
        self.assertEqual(report['weather']['status'], 'available')
        self.assertEqual(report['wind']['status'], 'unavailable')
        self.assertEqual(report['segments'], [])
        self.summary['summaryDTO'].pop('startLongitude')
        self.weather.reset_mock()
        self.assertEqual(self.query()['weather']['status'], 'unavailable')
        self.weather.assert_not_called()

    def test_fallback_only_for_same_activity_and_real_gaps_remain_visible(self):
        self.read.side_effect = [dict(ok=True, data=self.summary), dict(ok=True, data={'activityId':42}),
                                 dict(ok=True, data=self.chart)]
        self.assertEqual(self.query()['wind']['coverage'], 1)
        self.assertEqual(self.read.call_args.args[1]['maxPolylineSize'], 1200)
        self.read.side_effect = self.garmin
        self.chart['geoPolylineDTO']['polyline'][10:20] = []
        report = self.query()
        self.assertEqual(report['wind']['status'], 'partial')
        self.assertAlmostEqual(report['wind']['coverage'], .89)
        self.assertEqual(report['segments'][0]['coverage'], .78)
        self.chart['activityId'] = '999'
        self.read.reset_mock()
        self.assertEqual(self.query()['wind']['status'], 'unavailable')
        self.assertEqual(self.read.call_count, 2)

    def test_connect_chart_only_for_missing_detail_endpoint(self):
        with patch('studio_analytics.run_section_sources.connect_chart') as connect:
            connect.return_value=dict(ok=True,data=self.chart)
            for status in (401,403,429,503,404):
                self.read.side_effect=[dict(ok=True,data=self.summary),dict(ok=False,status=status)]
                self.assertEqual(self.query()['wind']['status']=='available',status==404)
            connect.assert_called_once_with(app.core,'42',app._detail_paths('42')['chart'][1])
            connect.return_value=dict(ok=True,data=dict(self.chart,activityId='99'))
            self.read.side_effect=[dict(ok=True,data=self.summary),dict(ok=False,status=404)]
            self.assertEqual(self.query()['wind']['status'],'unavailable')

    def test_bad_ids_indoor_stale_mismatched_and_unfinished_never_send_coordinates(self):
        for key, code in [('bad',400),('99',404),('24',200)]:
            response = self.client.get('/api/activities/'+key+'/conditions')
            self.assertEqual(response.status_code, code)
            if code == 200:
                self.assertEqual(response.json()['wind']['status'], 'not_applicable')
        self.read.assert_not_called()
        with patch.object(conditions, 'time', return_value=START+100):
            self.assertEqual(self.query()['weather']['status'], 'unavailable')
        self.read.side_effect = [dict(ok=True, data=self.summary, freshness='stale'),
                                 dict(ok=True, data={**self.summary, 'activityId':2})]
        for _ in range(2):
            self.assertEqual(self.query()['weather']['status'], 'unavailable')
        self.weather.assert_not_called()


    def test_persistent_conditions_reused_by_sections_and_after_offline_restart(self):
        from studio_analytics.run_archive import LocalRuns
        from studio_analytics.run_section_sources import SectionReader
        from studio_analytics.run_progression import _projected_wind
        from studio_analytics.run_section_weather import conditions as section_weather
        report=self.query()
        self.assertEqual(report['windCache'],'saved')
        run=app._catalog_activity('42')
        store=LocalRuns(app.core.ARCHIVE_PATH)
        path=store.path(run,'wind')
        raw=path.read_text()
        for token in ('startTime','Latitude','Longitude','10.0321','polyline','heartRate','heading'):
            self.assertNotIn(token,raw)
        self.weather.side_effect=AssertionError('unexpected network request')
        self.assertEqual(self.query()['windCache'],'local')
        reader=SectionReader(self.garmin,app._detail_paths)
        reader.local=LocalRuns(app.core.ARCHIVE_PATH)
        run['id']=str(run['id'])
        source=reader.load(run)
        self.assertEqual(_projected_wind(source)[0],20)
        self.assertAlmostEqual(section_weather(source,0,1000)['head'],20)
        self.weather.assert_called_once()
        self.read.side_effect=TimeoutError()
        offline=self.query()
        self.assertEqual(offline['windCache'],'offline')
        self.assertEqual(offline['wind'], report['wind'])
        self.assertFalse(offline['segments'])
        stale=dict(ok=True,freshness='stale',partial=True,status=429,data=self.summary)
        self.read.side_effect=[stale,dict(stale,data={'activityId':'99'}),TimeoutError()]
        self.assertEqual(self.query()['windCache'],'offline')
        self.assertEqual(self.query()['wind']['status'],'unavailable')
        url='/api/activities/42/conditions/forget'
        self.assertEqual(self.client.post(url,json={},headers={'Sec-Fetch-Site':'cross-site'}).status_code,403)
        self.assertTrue(path.exists())
        self.assertEqual(self.client.post(url,json={}).status_code,200)
        self.assertFalse(path.exists())
        self.assertEqual(self.query()['wind']['status'],'unavailable')

    def test_changed_trace_rechecks_weather_and_incomplete_hours_can_retry(self):
        self.query()
        self.chart['geoPolylineDTO']['polyline'][10]['lon']+=.00001
        self.hours[START]=replace(WIND,direction=None)
        result=self.query()
        self.assertEqual(result['wind']['status'],'unavailable')
        self.assertEqual(self.weather.call_count,2)
        self.read.side_effect=TimeoutError()
        self.assertEqual(self.query()['wind']['status'],'unavailable')
        self.hours[START]=WIND
        self.read.side_effect=lambda path,params,force:self.garmin(path,params)
        response=self.client.get('/api/activities/42/conditions?retry=true')
        self.assertEqual(response.json()['windCache'],'saved')
        self.weather.assert_called_with(0,10.0,START,START+600,retry=True)
        self.assertTrue(all(call.args[-1] for call in self.read.call_args_list[-2:]))
