from unittest import TestCase

from studio_analytics.run_patterns import same_task
from studio_analytics.run_similarity import similar_session


def session(i, title='Tempo 3-2-1', meters=8000):
    return dict(id=i, date=f'2026-03-{i:02d}', name=f'Test {i}', distanceMeters=meters, type='running',
                plan=dict(intent='tempo', status='matched', title=title), avgHeartRate=144, paceSecondsPerKm=310)


def blocks(start, *steps):
    result = [dict(kind='warmup', startMeters=0, endMeters=start)]
    for length in steps:
        result.append(dict(kind='active', startMeters=start, endMeters=start+length))
        start += length
        result.append(dict(kind='recovery', startMeters=start, endMeters=start+75))
        start += 75
    result.append(dict(kind='cooldown', startMeters=start, endMeters=start+1000))
    return result


class SimilarSessionTest(TestCase):
    def setUp(self):
        self.run = session(24, '🏃 Tempo 3-2-1 • 8km', 8290)
        self.old = session(3, '🏃 Tempo 3–2–1 • 10km', 10500)
        self.data = {24: dict(blocks=blocks(1000, 3000, 2000, 1000))}

    def read(self, row):
        return self.data.get(row['id'], {})

    def test_title_match_counts_both_watch_logs_without_claiming_equal_work(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        rows=[dict(lap=i+1,distanceMeters=d,durationSeconds=d*.3,avgHeartRate=130+i)
              for i,d in enumerate([1000]*6+[50])]
        for r in (self.run,self.old):
            r.update(durationSeconds=1815,distanceMeters=6050,plan=dict(intent='easy',status='matched',title='Easy Run'))
            self.data[r['id']]=dict(multisport=dict(splits=rows))
        core=SimpleNamespace(garmin_mcp_source=SimpleNamespace(client=object()))
        with patch('studio_analytics.mcp_rich_passive.verified_scope',return_value=('db','account')):
            peer=similar_session(self.run,[self.old],self,core=core)
            self.assertEqual(peer['watchPair'],dict(type='running',current=7,previous=7,commonKm=6,structured=False))
            self.assertEqual((peer['basis'],peer['segments']),('title',None))
            self.data[self.old['id']]={}
            self.assertNotIn('watchPair',similar_session(self.run,[self.old],self,core=core))

    def test_title_match_with_unequal_totals_is_not_a_baseline(self):
        self.assertFalse(same_task(self.run, self.old, self.read(self.run)))
        self.assertEqual(similar_session(self.run, [self.old], self), dict(
            id='3', day=self.old['date'], name='Test 3', label='Tempo 3-2-1', meters=10500,
            basis='title', pulse=144, pace=310, currentPace=310, currentPulse=144,
            segments=None, differentRecovery=False))

    def test_verified_name_precedes_title_only_then_fallback_to_segments(self):
        self.data[3] = dict(blocks=blocks(2100, 3000, 2000, 1000))
        title_only = session(23, meters=8290)
        for rows in ([title_only, self.old], [self.old, title_only]):
            found = similar_session(self.run, rows, self)
            self.assertEqual((found['basis'], found['label'], found['id']), ('blocks', 'Tempo 3-2-1', '3'))
            self.assertEqual(found['segments'], '3 km + 2 km + 1 km')
        self.old['plan']['title'] = 'Tempo'
        self.assertEqual(similar_session(self.run, rows, self)['id'], '23')
        self.assertEqual(similar_session(self.run, [self.old], self)['label'], '3 km + 2 km + 1 km')

    def test_conflicting_order_or_incomplete_blocks_prevent_fallback(self):
        for lengths in [(1000,2000,3000), (3000,2000), (3000,2000,1500), (6000,)]:
            self.data[3] = dict(blocks=blocks(1800, *lengths))
            evidence={}
            self.assertIsNone(similar_session(self.run, [self.old], self, report=evidence))
            self.assertEqual(evidence['differentSegmentsDay'],self.old['date'])

    def test_distinct_labels_units_and_dates(self):
        for title in ['Tempo', 'Tempo 1-2-3', 'Tempo 3-2-1 min', 'Tempo 3-2-1-2', 'Tempo 3-2-1 x 2']:
            self.assertIsNone(similar_session(self.run, [session(1, title)], self))
        self.data.clear()
        self.run['plan']['title'] = 'Tempo 4-2-1 km'
        self.assertIsNone(similar_session(self.run, [session(3, 'Tempo 4-2-1 min')], self))
        self.assertEqual(similar_session(self.run, [session(2, 'Tempo 4–2–1 km')], self)['label'], 'Tempo 4-2-1 km')

    def test_ineligible_or_unreliable_identity(self):
        rows = [session(25), dict(session(24), id=91), dict(self.old, id=24),
                dict(self.old, type='trail_running'), session(2, meters=14000),
                dict(self.old, name='Synthetic Tempo 3-1-2 (10km)')]
        for change in (dict(intent='easy'), dict(status='ambiguous'), dict(settingsUnavailable=True),
                       dict(manual=True, automaticIntent='easy')):
            rows.append(dict(self.old, plan={**self.old['plan'], **change}))
        self.assertIsNone(similar_session(self.run, rows, self))

    def test_title_only_distance_gate_is_symmetric(self):
        for current, peer in [(7500, 10000), (10000, 7500)]:
            self.assertIsNotNone(similar_session(session(2, meters=current), [session(1, meters=peer)], self))
        for current, peer in [(7499, 10000), (10000, 7499)]:
            self.assertIsNone(similar_session(session(2, meters=current), [session(1, meters=peer)], self))

    def test_rank_is_independent_of_performance_and_input_order(self):
        best = dict(session(15), avgHeartRate=180, paceSecondsPerKm=355)
        older = session(12)
        farther = session(20, meters=9800)
        for rows in ([older, best, farther], [farther, best, older]):
            self.assertEqual(similar_session(self.run, rows, self)['id'], '15')

    def test_partial_pulse_coverage_is_not_zero_or_a_valid_comparison(self):
        self.data[3] = dict(km=[dict(km=1, pulse=144, pace=310, pulseCoverage=.92)])
        self.assertIsNone(similar_session(self.run, [self.old], self)['pulse'])
        self.data.clear()
        self.assertIsNone(similar_session(self.run, [dict(self.old, avgHeartRate=None)], self)['pulse'])

    def test_all_subtypes_with_garmin_names_without_runna(self):
        for kind in ('running', 'trail_running', 'track_running', 'treadmill_running'):
            for title, other in [('W2 Thu Tempo - Tempo 3-2-1 (8km)', 'W1 Thu Tempo - Tempo 3–2–1 (10km'),
                                 ('W4 Sat Easy Run #5 - 8km Easy Run', 'Easy Run #2'),
                                 ('W3 Sun Long Run - 12km Progressive Long Run', 'Progressive Long Run'),
                                 ('Recovery Run • 8km', 'recovery run'),
                                 ('6x400m', '6 × 400 m'),
                                 ('Rolling 400s (10.', 'Rolling 400s')]:
                def record(i, name):
                    return dict(session(i),type=kind,name=name,plan=dict(status='missing',intent='undecided'))
                with self.subTest(kind=kind,title=title):
                    match = similar_session(record(2,title),[record(1,other)],self)
                    self.assertEqual(match['basis'], 'title')

    def test_generic_titles_do_not_override_missing_evidence(self):
        for title in ['Running', 'City Running', 'Intervals', 'Tempo', '8km']:
            a,b = [dict(session(i,title),name=title) for i in [3,2]]
            self.assertIsNone(similar_session(a,[b],self))

    def test_named_efforts_with_different_breaks(self):
        left,right = [session(i,'400m Repeats') for i in [12,11]]
        for row in (left,right):
            row['plan']['intent']='intervals'
            self.data[row['id']]=dict(blocks=blocks(900,400,400,400))
        parts=self.data[11]['blocks']
        parts[2:3]=[dict(parts[2],endMeters=1340),dict(parts[2],startMeters=1340)]
        result=similar_session(left,[right],self)
        self.assertTrue(result['differentRecovery'])
        self.assertEqual(result['segments'],'3 × 400 m')

    def test_confirmed_watch_sequence_without_names_and_no_plan_fallback(self):
        left, right = [dict(session(i,'Intervals'),name='Running') for i in [9,8]]
        for row in (left,right):
            row['plan'].update(intent='intervals',blocks=blocks(900,400,400))
        self.assertIsNone(similar_session(left,[right],self))
        self.data[9]=self.data[8]=dict(actualBlocks=blocks(900,400,400))
        self.assertEqual(similar_session(left,[right],self)['basis'],'blocks')

    def test_explicit_interval_sequence_survives_venue_suffix_and_plan_conflicts(self):
        for planned, recorded, prior, expected in [
            ('4 x 1.5 km','4 x 1.2 km','4 x 1.5 km',False),
            ('4 x 1.5 km','4 x 1,5 km','4 x 1.5 km',True),
            ('6 x 400 m - Track','6 x 400 m - Track','10 x 800 m - Track',False),
            ('6 x 400 m - Track','10x800m - Track','6 x 400 m - Track',False),
            ('W4 Thu Intervals - 6x400m - Track','6 x 400 m - Track','W2 Thu Intervals - 6 x 400 m - Track',True),
            ('2 x 5 min + 4 x 15 s','2 x 5 min + 8 x 30 s','2 x 5 min + 4 x 15 s',False),
            ('2 x 5 min + 4 x 15 s','2 x 5 min + 4 x 15 s','2 x 5 min + 4 x 15 s',True)
        ]:
            with self.subTest(planned=planned,recorded=recorded,prior=prior):
                target=dict(session(24,planned),name=recorded)
                other=dict(session(12,prior),name=prior)
                compared=similar_session(target,[other],self)
                self.assertEqual(compared is not None,expected)
                if expected:self.assertNotEqual(compared['label'],'Track')
