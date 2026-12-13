from dataclasses import FrozenInstanceError
from math import degrees
from unittest import TestCase

from studio_analytics.run_conditions import _report, _segments
from studio_analytics.run_track import bounds, extract_track, location


START = 1767225600  # 2026-01-01 00:00 UTC
STEP = degrees(30/6371008.8)


def fixture():
    activity = dict(id='42', type='running', isRun=True, date='2026-01-01', distanceMeters=1050)
    detail = dict(activityId=42, summaryDTO=dict(startTimeGMT='2026-01-01T00:00:00',
        startTimeLocal='2026-01-01T01:00:00', elapsedDuration=350, duration=350,
        startLatitude=0, startLongitude=10, distance=1050))
    fields = [('directTimestamp','gmt'), ('directLongitude','dd'), ('sumDistance','meter'),
              ('directHeartRate','bpm'), ('directLatitude','dd'), ('directElevation','meter'),
              ('sumDuration','second')]
    graph = dict(activityId='42', metricDescriptors=[
        dict(key=key, metricsIndex=i, unit={'key':unit}) for i,(key,unit) in enumerate(fields)],
        activityDetailMetrics=[
            dict(metrics=[(START+10*i)*1000, 10+STEP*i, 30*i, 120+i, 0, 10+i, 10*i])
            for i in range(36)])
    return activity, detail, graph


def line():
    return [dict(lat=0, lon=10+STEP*i, time=(START+10*i)*1000, valid=True, altitude=35-i,
                 distanceInMeters=30*i) for i in range(36)]


class RunTrackTests(TestCase):
    def test_long_polyline_stop_without_counters_requires_unpaused_summary(self):
        activity,detail,_ = fixture()
        points = line()
        points.insert(11,dict(points[10]))
        for sample in points[11:]:
            sample['time'] += 60_000
        chart = dict(activityId=42,polylineDTO=dict(polyline=points))
        detail['summaryDTO'].update(duration=410,elapsedDuration=410)
        legs = extract_track(activity,detail,chart)
        report = _report(activity)
        _segments(report, legs, {}, 1050, 410)
        self.assertEqual(report['segments'][0]['pace'],393)
        self.assertEqual(report['segments'][0]['movingPace'],333)
        detail['summaryDTO']['duration'] = 350
        self.assertEqual(extract_track(activity,detail,chart),[])

    def test_active_stop_and_pause_have_distinct_timer_paces_and_identical_moving_pace(self):
        for stopped, active, expected in ((60,60,393), (60,0,333), (60,20,353)):
            with self.subTest(active=active):
                activity,detail,chart = fixture()
                detail['summaryDTO'].update(duration=350+active,elapsedDuration=350+stopped)
                rows = chart['activityDetailMetrics']
                rows.insert(11, dict(metrics=rows[10]['metrics'][:]))
                for row in rows[11:]:
                    row['metrics'][0] += 1000*stopped
                    row['metrics'][6] += active
                legs = extract_track(activity,detail,chart)
                report = _report(activity)
                _segments(report, legs, {}, 1050, 350+active)
                first, last = report['segments']
                self.assertEqual((first['pace'],first['movingPace']), (expected,333))
                self.assertEqual(first['stoppedSeconds'],active)
                self.assertEqual((last['meters'],last['stoppedSeconds']),(50,0))
                self.assertEqual(report['timerCoverage'],1)
                # The GPS trace has full distance even without a meteorological feed.
                self.assertEqual((first['motionCoverage'],first['coverage']),(1,0))
                self.assertEqual([half['meters'] for half in report['halves']], [525,525])
                self.assertEqual(report['insight']['similarPace'],active==0)
                if active:
                    # Do not interpolate a pulse value through a long stop.
                    self.assertIsNone(report['halves'][0]['hr'])
                    self.assertIsNone(report['insight']['pulseDelta'])

    def test_contiguous_stationary_samples_count_only_toward_active_time(self):
        activity,detail,chart = fixture()
        detail['summaryDTO'].update(duration=410,elapsedDuration=410)
        rows = chart['activityDetailMetrics']
        rows[11:11] = [dict(metrics=rows[10]['metrics'][:]) for _ in range(6)]
        for i,row in enumerate(rows):
            row['metrics'][0],row['metrics'][6] = 1000*(START+10*i),10*i
        legs = extract_track(activity,detail,chart)
        report = _report(activity)
        _segments(report, legs, {}, 1050, 410)
        self.assertEqual(sum(p.seconds for p in legs if p.meters==0),60)
        self.assertTrue(all(p.heading is None for p in legs if p.meters==0))
        self.assertEqual(report['segments'][0]['pace'],393)
        self.assertEqual(report['segments'][0]['pulseCoverage'],1)
        self.assertEqual(report['insight']['ascent'],35)
        self.assertFalse(report['insight']['similarPace'])

    def test_splits_boundary_preserving_time_distance_means_and_partial_km(self):
        activity,detail,chart = fixture()
        chart['metricDescriptors'].reverse()
        legs = extract_track(activity,detail,chart)
        self.assertEqual(len(legs),36)
        self.assertEqual([sum(p.meters for p in legs if p.km==k) for k in (1,2)], [1000,50])
        a,b = legs[33:35]
        self.assertEqual((a.km,b.km,a.meters,b.meters),(1,2,10,20))
        self.assertEqual(a.end,b.start)
        self.assertAlmostEqual(a.end-START,1000/3,places=5)
        self.assertEqual((legs[0].start,legs[-1].end),(START,START+350))
        self.assertAlmostEqual(a.hr,153+1/6)
        self.assertAlmostEqual(a.ascent,1/3)
        self.assertAlmostEqual(sum(p.ascent for p in legs),35)
        self.assertAlmostEqual(a.heading,90)
        self.assertAlmostEqual(a.lat,0)
        self.assertAlmostEqual(a.lon,10+STEP*(33+1/6))
        with self.assertRaises(FrozenInstanceError):
            a.km = 2

    def test_relative_clock_and_north_then_south_with_missing_heart_rate_and_height(self):
        activity,detail,chart = fixture()
        chart['metricDescriptors'][0].update(key='sumElapsedDuration',unit='seconds')
        for i,row in enumerate(chart['activityDetailMetrics']):
            row['metrics'][0] = 10*i
            row['metrics'][1] = 10
            row['metrics'][4] = STEP*min(i,36-i)
            row['metrics'][3] = 0
            row['metrics'][5] = None
        legs = extract_track(activity,detail,chart)
        self.assertEqual((legs[0].start, legs[-1].end),(START,START+350))
        self.assertEqual((legs[0].heading,legs[-1].heading),(0,180))
        self.assertTrue(all(p.hr is None and p.ascent is None for p in legs))

    def test_id_local_day_and_clock_must_match(self):
        activity,detail,chart = fixture()
        self.assertIsNone(bounds(dict(activity,id='1'),detail))
        self.assertIsNone(bounds(dict(activity,date='2025-12-31'),detail))
        self.assertEqual(extract_track(activity,detail,dict(chart,activityId=123)),[])
        self.assertEqual(extract_track(dict(activity,distanceMeters=10000),detail,chart),[])
        self.assertEqual(extract_track(dict(activity,type='treadmill_running'),detail,chart),[])
        self.assertEqual(bounds(activity,detail),(START,START+350))
        detail['summaryDTO']['startTimeGMT'] = '2026-01-01T01:00:00+01:00'
        self.assertEqual(bounds(activity,detail),(START,START+350))
        for stamp in (None,'2026-01-01','invalid'):
            detail['summaryDTO']['startTimeGMT'] = stamp
            self.assertIsNone(bounds(activity,detail))
            self.assertEqual(extract_track(activity,detail,chart),[])
        for stamp in (None, float('nan'), (START-300)*1000, START*1000, (START+21)*1000):
            activity,detail,chart = fixture()
            chart['activityDetailMetrics'][1]['metrics'][0] = stamp
            self.assertEqual(extract_track(activity,detail,chart),[])

    def test_midnight_and_rounded_finish(self):
        activity,detail,chart = fixture()
        activity.update(date='2025-12-31',distanceMeters=1000)
        detail['summaryDTO'].update(startTimeLocal='2025-12-31T23:00:00',distance=1000)
        self.assertEqual(bounds(activity,detail),(START,START+350))
        for row in chart['activityDetailMetrics']:
            row['metrics'][2] *= 1000.01/1050
        legs = extract_track(activity,detail,chart)
        self.assertEqual({leg.km for leg in legs},{1})
        self.assertAlmostEqual(sum(leg.meters for leg in legs),1000)
        chart['activityDetailMetrics'][-1]['metrics'][2] = 1800
        self.assertEqual(extract_track(activity,detail,chart),[])

    def test_no_invented_coordinates_or_clock(self):
        activity,detail,chart = fixture()
        self.assertEqual(location(detail),(0,10))
        for lat,lon in ((None,0),(0,0),(91,10),(10,181),(False,10),(float('nan'),10)):
            self.assertIsNone(location(dict(startLatitude=lat,startLongitude=lon)))
        self.assertEqual(location({'geoPolylineDTO':{'startPoint':dict(lat=1,lon=-2)}}),(1,-2))
        chart['metricDescriptors'][1]['unit'] = 'radians'
        self.assertEqual(extract_track(activity,detail,chart),[])
        chart['geoPolylineDTO'] = {'polyline':[dict(lat=1,lon=i*STEP) for i in range(36)]}
        self.assertEqual(extract_track(activity,detail,chart),[])
        self.assertEqual(extract_track({}, {}, {}),[])

    def test_gps_hole_outlier_and_large_time_gap_keep_recorded_km(self):
        for invalid in (None, 400, -90):
            activity,detail,chart = fixture()
            rows = chart['activityDetailMetrics']
            rows[5]['metrics'][1] = invalid
            del rows[16:21]
            legs = extract_track(activity,detail,chart)
            self.assertEqual(sum(p.meters for p in legs),1050-2*30-6*30)
            self.assertEqual(sum(p.meters for p in legs if p.km==2),50)
            self.assertFalse(any(p.start < START+60 and p.end > START+40 for p in legs))
        activity,detail,chart = fixture()
        chart['activityDetailMetrics'][15]['metrics'][2] = 10
        self.assertEqual(extract_track(activity,detail,chart),[])

    def test_skip_only_identifiable_pauses(self):
        activity,detail,chart = fixture()
        detail['summaryDTO']['duration'] = 340
        self.assertEqual(bounds(activity,detail),(START,START+350))
        self.assertEqual(extract_track(activity,detail,chart),[])
        for row in chart['activityDetailMetrics'][8:]:
            row['metrics'][6] -= 10
        legs = extract_track(activity,detail,chart)
        self.assertEqual(sum(p.meters for p in legs),1020)
        self.assertEqual(sum(p.end-p.start for p in legs),340)
        self.assertEqual((legs[6].end,legs[7].start),(START+70,START+80))

    def test_timed_polyline_fallback_only_matches_metrics_by_time(self):
        activity,detail,chart = fixture()
        chart['metricDescriptors'] = [d for d in chart['metricDescriptors'] if d['unit']['key'] != 'dd']
        rows = line()
        chart['geoPolylineDTO'] = dict(polyline=rows)
        del chart['activityDetailMetrics'][5]
        legs = extract_track(activity,detail,chart)
        self.assertAlmostEqual(legs[0].hr,120.5)
        self.assertIsNone(legs[4].hr)
        self.assertAlmostEqual(legs[6].hr,126.5)
        self.assertEqual(sum(p.meters for p in legs),1050)
        detail['summaryDTO']['duration'] = 330
        rows[10]['timerStop'] = rows[12]['timerStart'] = True
        poly = dict(activityId=42,polylineDTO=dict(polyline=rows))
        legs = extract_track(activity,detail,poly)
        self.assertEqual(sum(p.meters for p in legs),990)
        self.assertTrue(all(p.hr is None and p.ascent==0 for p in legs))

    def test_fill_gps_hole_and_spike_only_at_matching_instants(self):
        activity,detail,chart = fixture()
        points = chart['activityDetailMetrics']
        points[5]['metrics'][1] = None
        points[11]['metrics'][1] = -70  # Isolated impossible jump.
        rows = line()
        for row in rows:
            row['time'] /= 1000  # Epoch seconds instead of the chart's milliseconds.
        chart['geoPolylineDTO'] = dict(polyline=[rows[5],rows[11]])
        legs = extract_track(activity,detail,chart)
        self.assertAlmostEqual(sum(p.meters for p in legs),1050)
        self.assertAlmostEqual(legs[4].hr,124.5)
        self.assertAlmostEqual(legs[11].heading,90)
        rows[5]['time'] += 1
        rows[11]['distanceInMeters'] += 100
        self.assertEqual(sum(p.meters for p in extract_track(activity,detail,chart)),930)
        rows[5]['time'] -= 1
        rows[11]['distanceInMeters'] -= 100
        chart['geoPolylineDTO']['polyline'].reverse()
        self.assertEqual(sum(p.meters for p in extract_track(activity,detail,chart)),930)

    def test_utc_elapsed_axis_does_not_jump_when_local_clock_repeats(self):
        activity,detail,chart = fixture()
        activity['date'] = '2026-10-25'
        detail['summaryDTO'].update(startTimeGMT='2026-10-25T00:58:00Z',startTimeLocal='2026-10-25T02:58:00')
        chart['metricDescriptors'][0].update(key='elapsedMilliseconds',unit='ms')
        for i,row in enumerate(chart['activityDetailMetrics']):
            row['metrics'][0] = 10000*i
        legs = extract_track(activity,detail,chart)
        self.assertEqual((legs[0].start,legs[-1].end),bounds(activity,detail))
        self.assertEqual(legs[-1].end-legs[0].start,350)
        chart['activityDetailMetrics'][1]['metrics'][0] = '2026-10-25T00:58:10Z'
        self.assertEqual(extract_track(activity,detail,chart),[])

    def test_gps_only_requires_complete_plausible_route_and_crosses_antimeridian(self):
        activity,detail,_ = fixture()
        rows = line()
        for i,row in enumerate(rows):
            del row['distanceInMeters']
            row['lon'] = (179.9999+i*STEP+180)%360-180
        chart = dict(activityId=42,polylineDTO=dict(polyline=rows))
        legs = extract_track(activity,detail,chart)
        self.assertAlmostEqual(sum(p.meters for p in legs),1050)
        self.assertAlmostEqual(sum(p.meters for p in legs if p.km==2),50)
        self.assertAlmostEqual(legs[0].heading,90)
        self.assertGreater(abs(legs[0].lon),179.9)
        rows[5]['valid'] = False
        self.assertEqual(extract_track(activity,detail,chart),[])
        rows[5]['valid'] = True
        for i,row in enumerate(rows):
            row['lon'] = 10+STEP*i/2
        self.assertEqual(extract_track(activity,detail,chart),[])
