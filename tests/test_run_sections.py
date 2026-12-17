import json
from copy import deepcopy
from datetime import datetime, timezone
from math import degrees
from unittest import TestCase
from unittest.mock import patch

from studio_analytics.run_section_sources import BATCH, TTL, SectionReader
from studio_analytics.run_sections import compare_sections, prepare_source, section_window


class HalfSections(TestCase):
    def test_measure_half_km_from_samples_and_stop_at_limit(self):
        from types import SimpleNamespace
        from studio_analytics.run_duel import half_splits
        pair, sources = [], {}
        for i in [1,2]:
            run, trace = example(i, i, 4000)
            run.update(plan=dict(intent='easy'),avgHeartRate=132)
            pair.append(run)
            sources[str(i)]=prepare_source(run,trace['summary'],trace['chart'])
        reader=SimpleNamespace(load=lambda run:sources[run['id']])
        store=SimpleNamespace(read=lambda r:{})
        report=half_splits(pair,reader,store)
        self.assertEqual(report['matched'],8)
        self.assertEqual(report['delta'],0)
        self.assertEqual(report['rows'][-1]['endMeters'],4000)
        self.assertNotIn('legs',str(report))
        pair[0]['avgHeartRate']=180
        self.assertEqual(half_splits(pair,reader,store)['status'],'sensor')
        pair[0]['avgHeartRate']=132
        sources['2']['limited']=True
        self.assertEqual(half_splits(pair,reader,store)['status'],'limited')


def example(activity_id, day, distance, *, intent='easy', shift=0, reverse=False,
            grade=.004, pause=0, stop=0):
    """3:00/km in the second half of a 6 km run, 5:00/km to 3 km."""
    activity_id = str(activity_id)
    date = f'2026-03-{day:02d}'
    run = dict(id=activity_id, date=date, distanceMeters=distance, avgHeartRate=180,
               paceSecondsPerKm=235, elevationGain=200, type='running', intent=intent,
               reason='distance', food=[dict(carbs=280, complete=True, entries=4, estimated=False)],
               sleepSeconds=24400, retained=[])
    start = datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp()
    fields = [('directTimestamp', 'gmt'), ('directLongitude', 'dd'), ('sumDistance', 'meter'),
              ('directHeartRate', 'bpm'), ('directLatitude', 'dd'), ('directElevation', 'meter'),
              ('sumDuration', 'second')]
    rows = []
    for metres in range(0, distance+1, 20):
        elapsed = .3*min(3000, metres)+.18*max(0, metres-3000)
        if metres > 1600:
            elapsed += pause+stop
        x = (-metres if reverse else metres)
        values = [(start+elapsed)*1000, 10+degrees(x/6371008.8), metres,
                  120+metres/1000 if metres <= 3000 else 175, degrees(shift/6371008.8),
                  30+metres*grade, elapsed-(pause if metres > 1600 else 0)]
        rows.append(dict(metrics=values))
        if metres == 1600 and (pause or stop):
            elapsed += pause+stop
            rest = values.copy()
            rest[0] = (start+elapsed)*1000
            rest[-1] += stop
            rows.append(dict(metrics=rest))
    summary = dict(activityId=activity_id, summaryDTO=dict(
        startTimeGMT=date+'T00:00:00Z', startTimeLocal=date+'T01:00:00',
        duration=elapsed-pause, elapsedDuration=elapsed, distance=distance))
    chart = dict(activityId=activity_id, metricDescriptors=[
        dict(key=key, metricsIndex=i, unit={'key':unit}) for i,(key,unit) in enumerate(fields)],
        activityDetailMetrics=rows)
    return run, dict(summary=summary, chart=chart)


class RunSectionTests(TestCase):
    def test_gap_outside_exact_distance_boundaries_does_not_hide_valid_kilometre(self):
        run, trace = example(7, 18, 2200)
        # A 30 second gap between the actual 1000 and 1100 m samples.
        del trace['chart']['activityDetailMetrics'][51:55]
        source = prepare_source(run, **trace)
        def window(start):
            return compare_sections(None, dict(anchor=run, candidates=[]), start, 1000,
                                    sources={run['id']: source})['anchor']
        for start in (0, 1100):
            with self.subTest(start=start):
                row = window(start)
                self.assertEqual(row['paceSecondsPerKm'], 300)
                self.assertAlmostEqual(row['avgHeartRate'], 120.5 + start/1000)
        self.assertEqual(window(500)['reason'], 'sectionCoverage')

    def setUp(self):
        self.anchor, current = example(1, 28, 3000)
        self.prior, earlier = example(2, 20, 6000)
        self.report = dict(day=self.anchor['date'], anchor=self.anchor, candidates=[self.prior])
        self.sources = {'1':current, '2':earlier}

    def add(self, run, source):
        self.report['candidates'].append(run)
        self.sources[run['id']] = source

    def compare(self, start=0, length=None):
        return compare_sections(None, self.report, start, length, sources=self.sources)

    def test_longer_run_uses_first_equal_distance_and_leaves_diary_unchanged(self):
        original = deepcopy(self.report)
        result = self.compare()
        self.assertEqual(self.report, original)
        self.assertEqual(result['section'], dict(offsetMeters=0, lengthMeters=3000, endMeters=3000,
                                                measuredRuns=1, sameRouteRuns=1, similarProfileRuns=1))
        first = result['candidates'][0]
        self.assertIsNone(first['reason'])
        self.assertEqual(first['distanceMeters'], 3000)
        self.assertEqual(first['section']['totalMeters'], 6000)
        self.assertEqual(first['food'], self.prior['food'])
        self.assertEqual(first['sleepSeconds'], self.prior['sleepSeconds'])
        self.assertAlmostEqual(first['avgHeartRate'], 121.5)
        self.assertAlmostEqual(first['paceSecondsPerKm'], 300)
        self.assertAlmostEqual(first['elevationGain'], 12)
        self.assertEqual(first['section']['routeCoverage'], 1)
        self.assertTrue(first['section']['sameRoute'])
        self.assertEqual(result['anchor']['section']['sameRoute'], None)
        for field in ('lat', 'lon', 'heading', 'legs', 'identity', 'summaryDTO',
                      'activityDetailMetrics', 'metricDescriptors'):
            self.assertNotIn('"'+field+'"', json.dumps(result))

    def test_offset_and_length_interpolate_both_boundaries_including_pulse(self):
        self.sources['2'] = prepare_source(self.prior, **self.sources['2'])
        for offset, length in ((1000, None), (1003, 1341.6), (1999.75, 1000)):
            with self.subTest(offset=offset, length=length):
                result = self.compare(offset, length)
                expected = length or 3000-offset
                self.assertEqual(result['section']['endMeters'], offset+expected)
                for row in (result['anchor'], result['candidates'][0]):
                    self.assertAlmostEqual(row['distanceMeters'], expected)
                    self.assertAlmostEqual(row['avgHeartRate'], 120+(offset+expected/2)/1000)
                    self.assertAlmostEqual(row['elevationGain'], .004*expected)
                    self.assertAlmostEqual(row['paceSecondsPerKm'], 300)
                    self.assertAlmostEqual(row['section']['coverage'], 1)
                    for grade in row['section']['profile']:
                        self.assertAlmostEqual(grade, .4)

    def test_stop_and_pause_are_assigned_to_the_right_section(self):
        self.add(*example(3, 19, 4000, stop=12))
        self.add(*example(4, 18, 4000, pause=65))
        self.add(*example(5, 17, 4000, stop=6, pause=6))
        first = self.compare(0, 1600)
        self.assertTrue(all(r['section']['stoppedSeconds']==0 for r in first['candidates']))
        second = self.compare(1600, 1000)
        for expected, row in zip((0,12,0,6), second['candidates'], strict=True):
            self.assertIsNone(row['reason'])
            self.assertEqual(row['section']['stoppedSeconds'], expected)
            self.assertAlmostEqual(row['section']['movingPace'], 300)
            self.assertAlmostEqual(row['paceSecondsPerKm'], 300+expected)

    def test_pulse_at_uneven_speed_is_time_weighted_in_clipped_window(self):
        source = self.sources['2']
        rows = source['chart']['activityDetailMetrics']
        # 6 s per 20 m up to the 1.6 km mark, 3 s per 20 m thereafter.
        # Pulse rises linearly from 100 at start to 160 bpm at 6 km.
        origin = rows[0]['metrics'][0]
        for item in rows:
            values = item['metrics']
            m = values[2]
            t = min(m, 1600)*.3+max(0,m-1600)*.15
            values[0], values[3], values[6] = origin+1000*t, 100+m/100, t
        source['summary']['summaryDTO'].update(duration=1140, elapsedDuration=1140)
        row = self.compare(1003, 1337.5)['candidates'][0]
        self.assertIsNone(row['reason'])
        first, second = 597*.3, 740.5*.15
        mean = ((110.03+116)/2*first+(116+123.405)/2*second)/(first+second)
        self.assertAlmostEqual(row['paceSecondsPerKm'], (first+second)*1000/1337.5)
        self.assertAlmostEqual(row['avgHeartRate'], mean)
        self.assertNotAlmostEqual(row['avgHeartRate'], (110.03+123.405)/2)

    def test_95_percent_boundary_and_local_altitude_coverage(self):
        # 100 equal intervals in this window. Four consecutive missing
        # endpoints invalidate five complete intervals, five invalidate six.
        for index, fail_reason in ((1,'sectionCoverage'), (3,'sectionPulse'), (5,'sectionAltitude')):
            for gaps in (4,5):
                with self.subTest(column=index, gaps=gaps):
                    run, source = example(2, 20, 6000)
                    for item in source['chart']['activityDetailMetrics'][6:6+gaps]:
                        item['metrics'][index] = None
                    self.sources['2'] = source
                    row = self.compare(0,2000)['candidates'][0]
                    self.assertEqual(row['reason'], None if gaps==4 else fail_reason)
                    if index==1:
                        self.assertAlmostEqual(row['section']['coverage'], .95 if gaps==4 else .94)
                    if index==3:
                        self.assertAlmostEqual(row['section']['pulseCoverage'], .95 if gaps==4 else .94)
                    if index==5:
                        # Total height still has exactly 95% coverage at 4 gaps,
                        # but the first quarter only has 80%. Never assume flat.
                        self.assertIsNone(row['section']['profile'])
                        self.assertIsNone(row['section']['similarProfile'])

    def test_gap_in_time_near_threshold_is_not_assumed_to_be_a_pause(self):
        # An unsupported GPS jump at a stop leaves 6/300 s missing plus a
        # variable number of seconds with no distance. This tests the timer
        # guard near 95% separately from the distance and pulse checks.
        for stop, reason in ((8,None), (12,'sectionCoverage')):
            with self.subTest(stop=stop):
                run, source = example(2, 20, 6000, stop=stop)
                source['chart']['activityDetailMetrics'][81]['metrics'][1] += .005
                self.sources['2'] = source
                row = self.compare(1000,1000)['candidates'][0]
                self.assertEqual(row['reason'], reason)
                self.assertEqual(row['section']['coverage'], .98)
                self.assertEqual(row['section']['pulseCoverage'], 1)

    def test_altitude_is_not_imputed_from_session_totals_and_narrower_run_can_match(self):
        for item in self.sources['1']['chart']['activityDetailMetrics'][:45]:
            item['metrics'][5] = None
        result = self.compare()
        self.assertEqual(result['anchor']['reason'], 'sectionAltitude')
        self.assertIsNone(result['anchor']['elevationGain'])
        self.assertEqual(result['candidates'][0]['reason'], 'sectionAnchor')
        later = self.compare(1000)
        self.assertIsNone(later['anchor']['reason'])
        self.assertAlmostEqual(later['anchor']['elevationGain'], 8)
        self.assertIsNone(later['candidates'][0]['reason'])

    def test_partial_pulse_distance_and_altitude_are_distinct(self):
        for i, index in enumerate((3, 1, 5), 3):
            run, source = example(i, 20-i, 4000)
            for row in source['chart']['activityDetailMetrics'][6:19]:
                row['metrics'][index] = None
            self.add(run, source)
        rows = self.compare()['candidates']
        self.assertEqual([r['reason'] for r in rows], [None,'sectionPulse','sectionCoverage','sectionAltitude'])
        self.assertIsNone(rows[1]['avgHeartRate'])
        self.assertIsNone(rows[2]['paceSecondsPerKm'])
        self.assertIsNone(rows[3]['elevationGain'])
        self.assertTrue(all(r['section']['sameRoute'] is None for r in rows[1:]))
        self.assertTrue(all(r['reason'] is None for r in self.compare(1000)['candidates']))

    def test_missing_time_inside_section_invalidates_otherwise_complete_distance(self):
        run, source = example(3, 16, 6000, stop=60)
        # A long jump without GPS support at a stop disappears from accepted
        # legs. The timer gap alone must disqualify that interval's pace.
        source['chart']['activityDetailMetrics'][81]['metrics'][1] += .005
        self.add(run, source)
        row = self.compare(1000, 1000)['candidates'][-1]
        self.assertGreaterEqual(row['section']['coverage'], .95)
        self.assertEqual(row['reason'], 'sectionCoverage')
        self.assertIsNone(row['paceSecondsPerKm'])
        self.assertIsNone(self.compare(0,1000)['candidates'][-1]['reason'])

    def test_route_proximity_and_profile_are_not_equivalent(self):
        self.add(*example(3, 19, 3200, shift=100))
        self.add(*example(4, 18, 3200, reverse=True))
        self.add(*example(5, 17, 3200, grade=-.015))
        self.add(*example(6, 16, 3200, grade=.02))
        summary = self.compare()
        first, parallel, reverse, different, steep = summary['candidates']
        self.assertTrue(first['section']['sameRoute'])
        for row in (parallel, reverse):
            self.assertFalse(row['section']['sameRoute'])
            self.assertTrue(row['section']['similarProfile'])
        self.assertTrue(different['section']['sameRoute'])
        self.assertFalse(different['section']['similarProfile'])
        self.assertEqual(steep['reason'], 'ascent')
        self.assertEqual(summary['section']['measuredRuns'], 5)

    def test_rejects_bad_source_identity_and_ignores_whole_run_metrics(self):
        self.sources['2'] = prepare_source(self.anchor, **self.sources['1'])
        row = self.compare()['candidates'][0]
        self.assertEqual(row['reason'], 'sectionMissing')
        self.assertIsNone(row['avgHeartRate'])
        self.assertIsNone(row['paceSecondsPerKm'])
        self.sources['1']['chart']['activityId'] = '8'
        report = self.compare()
        self.assertEqual(report['anchor']['reason'], 'sectionMissing')
        self.assertEqual(report['candidates'][0]['reason'], 'sectionAnchor')
        self.assertEqual(report['section']['measuredRuns'], 0)
        self.assertIsNone(report['anchor']['avgHeartRate'])

    def test_missing_input_or_indoor_does_not_trigger_remote_io(self):
        result = compare_sections(None, self.report, 0)
        self.assertEqual(result['anchor']['reason'], 'sectionMissing')
        self.assertEqual(result['candidates'][0]['reason'], 'sectionAnchor')
        self.prior['type'] = 'treadmill_running'
        self.assertEqual(self.compare()['candidates'][0]['reason'], 'sectionIndoor')
        self.anchor['type'] = 'treadmill_running'
        self.assertEqual(self.compare()['anchor']['reason'], 'sectionIndoor')

    def test_same_day_is_excluded_and_training_intent_survives_clipping(self):
        self.add(*example(3, 28, 3000))
        self.add(*example(4, 29, 4000))
        self.add(*example(5, 18, 4000, intent='tempo'))
        self.add(*example(6, 17, 4000, intent='undecided'))
        self.add(*example(7, 16, 2000))
        self.add(*example(8, 15, 4000))
        self.report['candidates'][-1]['type'] = 'trail_running'
        report = self.compare()
        self.assertEqual([r['id'] for r in report['candidates']], ['2', '5', '6', '7', '8'])
        self.assertEqual([r['reason'] for r in report['candidates']],
                         [None,'purpose','unknownPurpose','sectionShort','subtype'])
        self.assertIsNone(self.compare(0,2000)['candidates'][3]['reason'])

    def test_range_validation_rejects_short_invalid_or_outside_anchor(self):
        for start,length in ((-1, 1500), (0, 3001), (0, 999), (1000, 2001), (0, float('inf')),
                             (3000, None), (None, None), (True, 1500), (0, float('nan'))):
            with self.subTest(start=start, length=length), self.assertRaisesRegex(ValueError, 'sectionRange'):
                section_window(self.report, start, length)
        self.anchor['distanceMeters'] = None
        with self.assertRaisesRegex(ValueError, 'sectionRange'):
            self.compare()


class SectionReaderTests(TestCase):
    def test_only_missing_chart_can_use_authenticated_connect_detail(self):
        run = self.report['anchor']
        calls = []
        def native(key, params):
            calls.append(key)
            return dict(ok=True, data=self.sources[key]['chart'])
        for status in (401, 403, 429, 503, 404):
            def read(path, params):
                return self.read(path, params) if path[1]=='summary' else dict(ok=False, status=status)
            reader = SectionReader(read, self.paths, native)
            result = reader.load(run)
            self.assertEqual(bool(result['legs']), status==404)
            self.assertEqual(result.get('limited', False), status==429)
            reader.load(run)
        self.assertEqual(calls, ['1'])
        self.assertTrue(SectionReader(self.read, self.paths, native).load(run)['legs'])
        self.assertEqual(calls, ['1'])

    def setUp(self):
        anchor, current = example(1, 28, 3000)
        self.report = dict(day=anchor['date'], anchor=anchor, candidates=[])
        self.sources = {'1':current}
        self.calls = []
        self.failures = set()
        for i in range(2, 2*BATCH+4):
            run, trace = example(i, 29-i, 4000)
            self.report['candidates'].append(run)
            self.sources[run['id']] = trace
        self.reader = SectionReader(self.read, self.paths)

    @staticmethod
    def paths(key):
        return dict(summary=((key, 'summary'), None), chart=((key, 'chart'), {'maxPolylineSize':0}))

    def read(self, path, params):
        key, kind = path
        self.calls.append(path)
        if key in self.failures:
            if kind=='summary':
                return dict(ok=False, status=429)
            self.fail('Should not fetch details after a failed summary')
        return dict(ok=True, data=self.sources[key][kind])

    def compare(self, batch=0, unknown=False, offset=0, length=None):
        return self.reader.compare(self.report, offset, length, batch, unknown)

    def test_exact_batch_cap_reuse_and_expiry(self):
        with patch('studio_analytics.run_section_sources.monotonic', return_value=5) as clock:
            summary = self.compare()['section']
            self.assertEqual(len(self.calls), 2*(1+BATCH))
            self.assertEqual(summary['eligibleRuns'], 2*BATCH+2)
            self.assertEqual(summary['pendingRuns'], BATCH+2)
            self.assertEqual(summary['loadedRuns'], BATCH)
            self.assertEqual(summary['nextBatch'], 1)
            self.assertTrue(summary['partial'])
            self.assertIsNone(summary['retryBatch'])
            self.compare(offset=1000)
            self.assertEqual(len(self.calls), 2*(1+BATCH))
            self.assertEqual(self.compare(1)['section']['nextBatch'], 2)
            last = self.compare(2)['section']
            self.assertEqual(last['pendingRuns'], 0)
            self.assertIsNone(last['nextBatch'])
            self.assertFalse(last['partial'])
            self.assertEqual(last['measuredRuns'], last['eligibleRuns'])
            self.assertEqual(len(self.calls), 2*(3+2*BATCH))
            clock.return_value += TTL
            again = self.compare(2)['section']
            self.assertEqual(again['nextBatch'], 0)
            self.assertEqual(again['pendingRuns'], 2*BATCH)
            self.assertEqual(again['loadedRuns'], 2)
            self.assertEqual(len(self.calls), 2*(3+2*BATCH)+6)

    def test_failed_attempt_does_not_starve_later_batches_and_retries_only_missing(self):
        self.failures.add('2')
        first = self.compare()
        self.assertEqual(first['section']['retryBatch'], 0)
        self.assertEqual(first['section']['nextBatch'], 1)
        self.assertEqual(first['section']['failedRuns'], 1)
        self.assertEqual(first['section']['loadedRuns'], BATCH-1)
        self.assertEqual(first['candidates'][0]['reason'], 'sectionMissing')
        self.assertEqual(first['candidates'][BATCH]['reason'], 'sectionPending')
        self.compare(1)
        last = self.compare(2)
        self.assertEqual(last['candidates'][0]['reason'], 'sectionMissing')
        self.assertEqual(last['section']['pendingRuns'], 0)
        self.assertTrue(last['section']['partial'])
        self.assertIsNone(last['section']['nextBatch'])
        self.assertEqual(last['section']['retryBatch'], 0)
        self.failures.clear()
        self.calls.clear()
        result = self.compare(last['section']['retryBatch'])
        self.assertEqual(self.calls, [('2','summary'),('2','chart')])
        self.assertFalse(result['section']['partial'])
        self.assertEqual(result['section']['failedRuns'], 0)
        self.assertIsNone(result['section']['retryBatch'])

    def test_failed_anchor_blocks_all_prior_reads(self):
        self.failures.add('1')
        report = self.compare()
        self.assertEqual(report['anchor']['reason'], 'sectionMissing')
        self.assertEqual(report['section']['retryBatch'], 0)
        self.assertEqual(self.calls, [('1','summary')])
        self.failures.clear()
        # A trace without any pulse remains unusable even after successful fetch.
        for item in self.sources['1']['chart']['activityDetailMetrics']:
            item['metrics'][3] = None
        report = self.compare()
        self.assertEqual(report['anchor']['reason'], 'sectionPulse')
        self.assertTrue(all(r['reason']=='sectionAnchor' for r in report['candidates']))
        self.assertTrue(report['section']['partial'])
        self.assertIsNone(report['section']['nextBatch'])
        self.assertIsNone(report['section']['retryBatch'])
        self.assertEqual(report['section']['loadedRuns'], 0)
        self.assertEqual(self.calls, [('1','summary'),('1','summary'),('1','chart')])

    def test_priority_uses_complete_days_and_known_intent_only(self):
        prior = self.report['candidates']
        prior[0]['intent'] = 'undecided'
        prior[1]['intent'] = 'tempo'
        prior[2]['distanceMeters'] = 2500
        prior[3]['food'][0]['complete'] = False
        prior[4]['type'] = 'trail_running'
        prior[5]['date'] = self.report['day']
        result = self.compare()
        self.assertEqual([r['reason'] for r in result['candidates'][:5]],
                         ['unknownPurpose','purpose','sectionShort','sectionPending','subtype'])
        self.assertEqual({key for key,kind in self.calls}, {'1','8','9','10','11','12'})
        self.assertEqual(result['section']['eligibleRuns'], 7)
        second = self.compare(1, True)
        self.assertEqual(second['section']['eligibleRuns'], 8)
        self.assertEqual(second['section']['loadedRuns'], 8)
        self.assertEqual(second['candidates'][0]['reason'], 'unknownPurpose')
        self.assertEqual({key for key,kind in self.calls}, {'1','2','5','8','9','10','11','12','13'})

    def test_range_batch_and_treadmill_validated_before_any_read(self):
        for batch in (-1, 3):
            with self.assertRaisesRegex(ValueError, 'sectionBatch'):
                self.compare(batch)
        with self.assertRaisesRegex(ValueError, 'sectionRange'):
            self.compare(offset=2100)
        self.report['anchor']['type'] = 'treadmill_running'
        with self.assertRaisesRegex(ValueError, 'sectionIndoor'):
            self.compare()
        self.assertFalse(self.calls)

    def test_cache_identity_includes_session_duration(self):
        self.compare()
        self.calls.clear()
        self.report['candidates'][0]['durationSeconds'] = 100
        result = self.compare()
        self.assertEqual(result['candidates'][0]['reason'], 'sectionMissing')
        self.assertEqual(result['section']['retryBatch'], 0)
        self.assertEqual({key for key,kind in self.calls}, {'2'})

    def test_failed_chart_does_not_propagate_exception(self):
        def faulty(path, params):
            if path==('2','chart'):
                raise TimeoutError('synthetic read')
            return self.read(path, params)
        self.reader.read = faulty
        report = self.compare()
        self.assertEqual(report['candidates'][0]['reason'], 'sectionMissing')
        self.assertEqual(report['section']['loadedRuns'], BATCH-1)
        self.assertEqual(report['section']['failedRuns'], 1)
        self.assertNotIn('synthetic', json.dumps(report))

    def test_unavailable_optional_polyline_keeps_a_valid_initial_section(self):
        for item in self.sources['2']['chart']['activityDetailMetrics'][170:185]:
            item['metrics'][1] = None
        attempts = []
        def faulty(path, params):
            if params and params.get('maxPolylineSize'):
                attempts.append(path)
                raise TimeoutError('optional trace')
            return self.read(path, params)
        self.reader.read = faulty
        result = self.compare()
        self.assertEqual(attempts, [('2','chart')])
        self.assertIsNone(result['candidates'][0]['reason'])
        self.assertEqual(result['candidates'][0]['section']['coverage'], 1)

    def test_stale_malformed_or_partial_detail_is_never_used_for_pace(self):
        def invalid(path, params):
            if path==('2','chart'):
                return None
            data = self.read(path, params)
            if path==('3','chart'):
                data['freshness'] = 'stale'
            if path==('4','summary'):
                data['partial'] = True
            return data
        self.reader.read = invalid
        result = self.compare()
        self.assertEqual(result['section']['failedRuns'], 3)
        for row in result['candidates'][:3]:
            self.assertEqual(row['reason'], 'sectionMissing')
            self.assertIsNone(row['paceSecondsPerKm'])
