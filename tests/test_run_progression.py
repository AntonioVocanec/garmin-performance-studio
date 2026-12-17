import json
from unittest import TestCase
from unittest.mock import patch

from studio_analytics.run_progression import progression
from studio_analytics.run_section_sources import SectionReader
from studio_analytics.run_weather import Hour

if __package__:
    from .test_run_sections import example
else:
    from test_run_sections import example


def blocks(*ends):
    start = 0
    result = []
    for end, kind in ends:
        result.append(dict(startMeters=start, endMeters=end, kind=kind))
        start = end
    return result


def weather(lat, lon, start, end, *, retry=False):
    return {start+i*3600: Hour(5, 65, 0, 10, 90, 12) for i in range(3)}


class RunProgressionTests(TestCase):
    def setUp(self):
        self.calls = []
        self.sources = {}
        self.sections = SectionReader(self.read, self.paths)
        patcher = patch('studio_analytics.run_progression.run_weather.history', side_effect=weather)
        self.history = patcher.start()
        self.addCleanup(patcher.stop)

    @staticmethod
    def paths(key):
        return dict(summary=((key,'summary'), None), chart=((key,'chart'), {'maxPolylineSize':0}))

    def read(self, path, params):
        self.calls.append(path)
        key, kind = path
        return dict(ok=True, data=self.sources[key][kind])

    def anchor(self, distance=3000, day=28, **kwargs):
        run, self.sources['1'] = example(1, day, distance, **kwargs)
        self.report = dict(day=run['date'], days=28, anchor=run, candidates=[])
        return run

    def prior(self, day, distance=3000, **kwargs):
        key = str(1+len(self.sources))
        run, self.sources[key] = example(key, day, distance, **kwargs)
        self.report['candidates'].append(run)
        return run

    def compare(self, **kwargs):
        return progression(self.sections, self.report, **kwargs)

    def rows(self, key='1'):
        return self.sources[key]['chart']['activityDetailMetrics']

    def test_quick_batches_keep_existing_traces_and_resume_the_same_page(self):
        self.anchor()
        for d in range(27,20,-1):
            self.prior(d)
        first=self.compare(quick=True)['section']
        self.assertEqual((first['loadedRuns'],first['pendingRuns'],first['nextBatch']),(2,5,0))
        self.assertEqual(len(self.calls),6)
        self.assertEqual((first['reusedRuns'],first['requestedRuns'],first['limitedRuns']),(0,2,0))
        second=self.compare(batch=first['nextBatch'])['section']
        self.assertEqual((second['loadedRuns'],second['pendingRuns'],second['nextBatch']),(5,2,1))
        self.assertEqual(len(self.calls),12)
        self.assertEqual((second['reusedRuns'],second['requestedRuns']),(2,3))
        last=self.compare(batch=second['nextBatch'])['section']
        self.assertEqual((last['loadedRuns'],last['pendingRuns'],last['nextBatch']),(7,0,None))
        self.assertEqual(len(self.calls),16)
        self.history.assert_not_called()

    def test_quota_is_counted_separately_and_clears_after_success(self):
        self.anchor()
        self.prior(27)
        self.prior(26)
        self.sections.read=lambda path,params: self.read(path,params) if path[0]=='1' else dict(ok=False,status=429 if path[0]=='2' else 503)
        result=self.compare(quick=True)['section']
        self.assertEqual((result['failedRuns'],result['limitedRuns']),(2,1))
        self.sections.read=self.read
        retry=self.compare(batch=result['retryBatch'])['section']
        self.assertEqual((retry['loadedRuns'],retry['limitedRuns']),(2,0))

    def test_preview_uses_no_new_historical_tracks_or_weather(self):
        self.anchor()
        self.prior(27)
        result=self.compare(preview=True,wind=True)
        self.assertTrue(result['preview'])
        self.assertEqual(result['section']['pendingRuns'],1)
        self.assertEqual(set(key for key,_ in self.calls),{'1'})
        self.history.assert_not_called()
        self.assertIsNotNone(result['windows'][0]['current']['pace'])
        self.assertEqual(set(result['timing']),{'sourceMs','calculationMs','anchorMs','historyMs','weatherMs'})
        self.assertTrue(all(isinstance(value,int) and value>=0 for value in result['timing'].values()))
        self.assertFalse(any(result['firstDeparture'].values()))
        self.assertEqual(len(self.compare()['cohort']),1)

    def test_reference_dates_hold_through_last_full_interval_and_never_shrink_on_tail(self):
        self.anchor(22020)
        self.prior(27, 20000)
        self.prior(26, 24000)
        self.prior(25, 19980)
        result = self.compare(step=5000)
        self.assertEqual([r['id'] for r in result['cohort']], ['2', '3'])
        self.assertEqual(result['excluded'], [dict(reason='sectionShort',count=1)])
        self.assertNotIn(('4','summary'), self.calls)
        self.assertEqual(len(result['windows']), 5)
        for w in result['windows'][:4]:
            self.assertEqual(w['delta']['pulse'], 0)
            self.assertEqual(w['delta']['pace'], 0)
            self.assertEqual(w['sameRouteRuns'], 2)
            self.assertEqual(w['similarProfileRuns'], 2)
        last = result['windows'][-1]
        self.assertTrue(last['tail'])
        self.assertEqual((last['startMeters'],last['endMeters']), (20000,22020))
        self.assertEqual(result['finalQuarter']['startMeters'], 16515)
        for w in (last,result['finalQuarter']):
            self.assertEqual(w['reason'], 'sectionShort')
            self.assertEqual(w['current']['pulse'], 175)
            self.assertTrue(all(v is None for v in w['reference'].values()))
        self.history.assert_not_called()
        weather_result = self.compare(step=5000, wind=True)
        self.assertEqual(weather_result['section']['windLoadedRuns'], 2)
        self.assertIsNone(weather_result['section']['windRetryBatch'])
        self.assertIsNone(weather_result['windows'][-1]['reference']['head'])

    def test_planned_blocks_aligned_by_position_and_incomplete_tail_not_blocking(self):
        plan = blocks((6000,'easy'), (16000,'fast'), (22000,'easy'))
        self.anchor(22020)['blocks'] = plan
        self.prior(26, 24000)['blocks'] = plan
        self.prior(25, 24000)['blocks'] = blocks((6000,'easy'), (16000,'recovery'), (22000,'easy'))
        self.prior(24, 24000, intent='race')['blocks'] = plan
        result = self.compare(step='plan')
        self.assertEqual(result['section']['eligibleRuns'], 2)
        self.assertEqual(len(result['cohort']), 1)
        self.assertCountEqual([e['reason'] for e in result['excluded']], ['sectionRole','purpose'])
        self.assertEqual([w['kind'] for w in result['windows']], ['easy','fast','easy','distance'])
        self.assertIs(result['windows'][1]['roleConfirmed'], True)
        self.assertEqual(result['windows'][-1]['reason'], 'sectionTail')
        self.assertEqual(result['finalQuarter']['delta']['pulse'], 0)
        self.assertIsNone(result['finalQuarter']['roleConfirmed'])
        relaxed = self.compare(step='plan', match_roles=False)
        self.assertEqual(len(relaxed['cohort']), 2)
        self.assertEqual([w['roleConfirmed'] for w in relaxed['windows']], [True,False,True,None])
        self.assertEqual(relaxed['windows'][1]['delta']['pulse'], 0)
        fixed = self.compare(step='5000', match_roles=False)
        self.assertEqual(fixed['windows'][1]['kind'], 'mixed')
        self.assertIs(fixed['windows'][1]['roleConfirmed'], False)

    def test_planned_short_windows_are_chart_only(self):
        plan = blocks((200,'warmup'),(400,'fast'),(600,'recovery'),(3000,'cooldown'))
        self.anchor()['blocks'] = plan
        self.prior(27)['blocks'] = plan
        result = self.compare(step='plan')
        self.assertEqual(result['windows'][0]['delta']['pulse'], 0)
        with self.assertRaisesRegex(ValueError, 'sectionRange'):
            self.sections.compare(self.report, 0, 200, 0, False)

    def test_profile_route_purpose_and_duplicate_dates_are_filtered_independently(self):
        self.anchor()
        self.prior(27, shift=100)
        self.prior(26, grade=-.015)
        self.prior(25)
        self.prior(25)
        self.prior(24, intent='undecided')
        self.prior(23, intent='race')
        result = self.compare(same_route=True, profile=True)
        self.assertEqual([r['id'] for r in result['cohort']], ['4'])
        self.assertCountEqual([e['reason'] for e in result['excluded']],
                              ['sectionRoute','sectionProfile','duplicateDate','unknownPurpose','purpose'])
        relaxed = self.compare(unknown=True)
        self.assertEqual([r['id'] for r in relaxed['cohort']], ['2','3','4','6'])
        self.assertNotIn(('7','summary'), self.calls)

    def test_sensor_gap_in_one_window_excludes_date_across_all_full_windows(self):
        self.anchor()
        self.prior(27)
        self.prior(26)
        for row in self.rows('2')[5:9]:
            row['metrics'][3] = None
        result = self.compare()
        self.assertEqual(result['section']['loadedRuns'], 2)
        self.assertEqual(result['excluded'], [dict(reason='sectionPulse', count=1)])
        self.assertEqual([r['id'] for r in result['cohort']], ['3'])
        for w in result['windows']:
            self.assertEqual(w['sameRouteRuns'], 1)

    def test_no_priors_still_shows_own_intervals_with_no_coordinates(self):
        self.anchor()
        result = self.compare(step=2000)
        self.assertEqual(result['cohort'], [])
        self.assertEqual(result['windows'][0]['current']['pace'], 300)
        self.assertEqual(result['windows'][1]['reason'], 'noReferences')
        self.assertIsNone(result['finalQuarter']['reference']['pulse'])
        text = json.dumps(result, allow_nan=False).lower()
        for field in ('longitude','latitude','legs','chart','identity','summarydto','heading'):
            self.assertNotIn(field, text)
        self.history.assert_not_called()

    def test_departure_requires_three_dates_and_two_adjacent_windows(self):
        self.anchor()
        for day in (27,26):
            self.prior(day)
        for row in self.rows()[51:]:
            row['metrics'][3] += 6
        self.assertIsNone(self.compare()['firstDeparture']['pulse'])
        self.prior(25)
        self.assertEqual(self.compare()['firstDeparture'], {'pulse':1000, 'pace':None})
        self.assertIsNone(self.compare(unknown=True)['firstDeparture']['pulse'])
        self.assertIsNone(self.compare(step=2000)['firstDeparture']['pulse'])

    def test_slower_pace_detected_at_similar_pulse(self):
        self.anchor()
        for day in (27,26,25):
            self.prior(day)
        for row in self.rows():
            values = row['metrics']
            extra = max(0,values[2]-1000)*.02
            values[0] += 1000*extra
            values[-1] += extra
        self.sources['1']['summary']['summaryDTO'].update(duration=940, elapsedDuration=940)
        self.assertEqual(self.compare()['firstDeparture'], {'pulse':None, 'pace':1000})

    def test_weather_only_when_explicit_and_bounded_by_batch(self):
        self.anchor()
        for day in range(27,20,-1):
            self.prior(day)
        plain = self.compare()
        self.history.assert_not_called()
        self.assertEqual(plain['section']['nextBatch'], 1)
        self.assertEqual(plain['section']['loadedRuns'], 5)
        self.assertTrue(plain['section']['partial'])
        first = self.compare(wind=True)
        self.assertEqual(first['section']['windLoadedRuns'], 5)
        self.assertEqual(self.history.call_count, 6)
        self.assertTrue(all(args.args[:2]==(0,10) for args in self.history.call_args_list))
        later = self.compare(wind=True, batch=1)
        self.assertEqual(later['section']['windLoadedRuns'], 7)
        self.assertIsNone(later['section']['windNextBatch'])
        self.assertEqual(self.history.call_count, 8)
        self.assertFalse(later['section']['partial'])
        self.assertEqual(later['windows'][0]['windDays'], 7)
        self.assertAlmostEqual(later['windows'][0]['reference']['head'], 10)
        self.assertAlmostEqual(later['finalQuarter']['delta']['head'], 0)
        self.assertIsNone(self.compare()['windows'][0]['current']['head'])
        self.assertEqual(self.history.call_count, 8)

    def test_missing_weather_never_replaces_unavailable_day_with_zero(self):
        self.anchor()
        self.prior(27)
        self.prior(26)
        missing = self.rows('2')[0]['metrics'][0]/1000
        self.history.side_effect = lambda a,b,t,u: {} if t==missing else weather(a,b,t,u)
        result = self.compare(wind=True)
        self.assertEqual(result['windows'][0]['windDays'], 1)
        self.assertEqual(result['section']['windRetryBatch'], 0)
        self.assertIsNone(result['windows'][0]['reference']['head'])
        self.assertIsNotNone(result['windows'][0]['reference']['pulse'])
        self.history.side_effect = weather
        retry = self.compare(wind=True)
        self.assertEqual(self.history.call_count, 4)
        self.assertEqual(self.history.call_args.kwargs, {'retry':True})
        self.assertIsNone(retry['section']['windRetryBatch'])

    def test_opt_in_after_progressive_loading_only_fills_requested_batch(self):
        self.anchor()
        for day in range(27,20,-1):
            self.prior(day)
        self.compare()
        self.compare(batch=1)
        self.history.assert_not_called()
        first = self.compare(wind=True)
        self.assertEqual(first['section']['windNextBatch'], 1)
        self.assertIsNone(first['windows'][0]['reference']['head'])
        second = self.compare(batch=1, wind=True)
        self.assertEqual(self.history.call_count, 8)
        self.assertEqual(second['windows'][0]['windDays'], 7)
        self.assertIsNone(second['section']['windNextBatch'])

    def test_missing_anchor_never_requests_prior_or_weather(self):
        self.anchor()
        self.prior(27)
        self.sources['1']['summary'] = {}
        result = self.compare(wind=True)
        self.assertEqual(self.calls, [('1','summary')])
        self.history.assert_not_called()
        self.assertEqual(result['section']['retryBatch'], 0)
        self.assertEqual(result['windows'][0]['reason'], 'sectionMissing')
        self.assertIsNone(result['windows'][0]['current']['pace'])

    def test_workout_loaded_on_demand_only_for_selected_batch_and_reused(self):
        self.sections.paths = lambda key: dict(self.paths(key), workouts=((key,'workouts'),None))
        self.anchor()
        for day in range(27,20,-1):
            self.prior(day)
        for key,source in self.sources.items():
            source['workouts'] = [dict(activityId=key, steps=[
                dict(durationType='DISTANCE',durationValue=1000,intensity='WARMUP'),
                dict(durationType='DISTANCE',durationValue=2000,notes='fast' if key!='2' else 'easy')
            ])]
        first = self.compare()
        self.assertTrue(first['planAvailable'])
        self.assertEqual(len([id_ for id_,kind in self.calls if kind=='workouts']), 6)
        second = self.compare(step='plan', batch=1)
        self.assertEqual(len([id_ for id_,kind in self.calls if kind=='workouts']), 8)
        self.assertEqual(second['excluded'], [dict(reason='sectionRole',count=1)])
        self.assertIs(second['windows'][1]['roleConfirmed'], True)
        self.assertEqual(second['windows'][1]['kind'], 'fast')

    def test_future_only_requires_coverage_of_specific_saved_window_and_known_purpose(self):
        self.anchor(12000, day=10)['blocks'] = blocks((3000,'warmup'), (12000,'fast'))
        self.prior(10, 6000)
        self.prior(9, 6000)
        self.prior(11, 6000)['blocks'] = blocks((3000,'warmup'), (6000,'fast'))
        self.prior(12, 6000)['blocks'] = blocks((4000,'warmup'), (6000,'fast'))
        self.prior(13, 6000)
        self.report['candidates'].reverse()
        result = self.sections.compare(self.report, 3000, 2000, 0, False, future=True)
        self.assertEqual([r['id'] for r in result['candidates']], ['4','5','6'])
        self.assertEqual([r['reason'] for r in result['candidates']], [None,'sectionRole',None])
        self.assertEqual([r['section']['roleConfirmed'] for r in result['candidates']], [True,False,None])
        self.assertEqual(result['section']['eligibleRuns'], 3)
        self.assertEqual({key for key,kind in self.calls}, {'1','4','5','6'})

    def test_no_garmin_calls_for_saved_window_without_eligible_later_activities(self):
        anchor = self.anchor(day=10)
        for day,intent in ((9,'easy'),(10,'easy'),(11,'race'),(12,None),(13,'undecided')):
            self.prior(day, intent=intent)
        self.prior(14).pop('intent')
        for unknown in (True,False):
            result = self.sections.compare(self.report, 0, 2000, 0, unknown, future=True)
            self.assertEqual(result['section']['eligibleRuns'], 0)
        anchor['intent'] = None
        self.prior(15)
        result = self.sections.compare(self.report, 0, 2000, 0, True, future=True)
        self.assertEqual(result['anchor']['reason'], 'unknownPurpose')
        self.assertEqual(self.calls, [])

    def test_invalid_queries_rejected_before_fetch(self):
        self.anchor()
        for step in (500, 'plan', 'foo', 1000.):
            with self.assertRaisesRegex(ValueError, 'sectionPlan|sectionStep'):
                self.compare(step=step)
        with self.assertRaisesRegex(ValueError, 'sectionBatch'):
            self.compare(batch=1)
        self.assertEqual(self.calls, [])
