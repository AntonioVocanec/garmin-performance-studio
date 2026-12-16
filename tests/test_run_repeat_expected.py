import json
from types import SimpleNamespace
from unittest import TestCase

from studio_analytics.run_expected import expected


def activity(day, **updates):
    return dict(id=day, date=f'2026-03-{day:02d}', type='running', plan=dict(intent='intervals'),
                distanceMeters=6000, avgHeartRate=152, paceSecondsPerKm=270) | updates


def archive(pulses, drop=15, floating=False):
    work, easy = [], []
    for pulse in pulses:
        work.append(dict(number=len(work)+1, unit='m', planned=400, target=240,
                         pace=242, pulse=pulse, pulseCoverage=.99, seconds=97, restKind='active',
                         floatSeconds=61 if floating else None, rest=None if floating else 61,
                         drop60=drop, drop30=7))
        if floating:
            easy.append(len(work)+1)
            work.append(dict(number=len(work)+1, unit='m', planned=200, target=305,
                             pace=304, pulse=145, pulseCoverage=.98, seconds=61, rest=None))
    return dict(protocol='hash', work=work, easy=easy)


class RepeatExpected(TestCase):
    def setUp(self):
        self.target = activity(10)
        self.runs = [activity(i) for i in [3, 1, 2]]
        self.data = {i: archive([148+i, 152+i, 155+i]) for i in [1, 2, 3]}
        self.data[10] = archive([150, 160, 162], drop=10)

    def estimate(self):
        store = SimpleNamespace(read=lambda r: self.data[r['id']])
        r = expected(self.target, [], self.runs+[self.target], store, validation_loads={})
        json.dumps(r, allow_nan=False)
        self.assertEqual(r['tier'], 'none')
        self.assertIsNone(r['center'])
        return r['repeats']

    def test_comparable_positions_recovery_and_sustained_difference(self):
        x = self.estimate()
        self.assertEqual((x['n'], x['status'], x['first'], x['direction']), (3, 'ok', 2, 'higher'))
        self.assertEqual(x['rows'][1], dict(number=2, mode='rest', seconds=60,
                         pulse=dict(actual=160, center=154, delta=6, n=3),
                         recovery=dict(actual=10, center=15, delta=-5, n=3)))
        self.data[10]['work'][2]['pulse'] = 140
        self.assertIsNone(self.estimate()['first'])

    def test_exclude_duplicate_and_future_days_wrong_protocol_and_intent(self):
        self.runs.extend([activity(10, id=22),activity(11),activity(1, id=12),
                          activity(4, type='track_running'),activity(5, plan=dict(intent='easy'))])
        self.data[12] = archive([150, 152, 155])
        self.data[3]['protocol'] = 'another'
        x = self.estimate()
        self.assertEqual((x['n'], x['status']), (2, 'history'))
        self.assertEqual(x['dates'], ['2026-03-01', '2026-03-02'])
        self.assertIsNone(x['rows'][1]['pulse']['center'])
        self.assertIsNone(x['rows'][1]['recovery']['delta'])
        self.assertIsNone(x['first'])

    def test_same_day_pick_closest_eligible_pace_for_each_work_repeat(self):
        self.runs.append(activity(1, id=0))
        self.data[0] = archive([190, 190, 190], drop=35)
        self.data[0]['work'][0]['pace'] += 10  # wrong pace
        self.data[0]['work'][1]['pulseCoverage'] = .5
        self.data[0]['work'][2]['pace'] += 2   # valid but less similar
        x = self.estimate()
        self.assertEqual((x['n'], x['status']), (3, 'ok'))
        self.assertEqual([r['pulse']['n'] for r in x['rows']], [3, 3, 3])
        self.assertEqual([r['pulse']['center'] for r in x['rows']], [150, 154, 157])
        self.assertEqual([r['recovery']['n'] for r in x['rows']], [3, 3, 3])
        self.assertEqual(x['first'], 2)

    def test_missing_coverage_and_pace_mismatch_leave_holes(self):
        self.data[2]['work'][1]['pulseCoverage'] = .89
        self.data[1]['work'][0]['pace'] += 7
        self.data[10]['work'][2]['pulse'] = None
        x = self.estimate()
        self.assertEqual([r['pulse']['n'] for r in x['rows']], [2, 2, 3])
        self.assertIsNone(x['rows'][2]['pulse']['delta'])
        self.assertIsNone(x['rows'][2]['recovery']['actual'])
        self.assertIsNone(x['first'])

    def test_rest_kind_duration_and_missing_drop_do_not_affect_work_pulse(self):
        self.data[2]['work'][0]['restKind'] = 'still'
        self.data[1]['work'][1]['drop60'] = None
        self.data[10]['work'][2]['rest'] = None
        x = self.estimate()
        self.assertEqual([r['recovery']['n'] for r in x['rows']], [2, 1, 0])
        self.assertEqual([r['pulse']['n'] for r in x['rows']], [3, 2, 3])
        self.assertEqual(x['rows'][2]['mode'], 'none')
        self.assertIsNone(x['rows'][2]['recovery']['actual'])
        self.assertIsNone(x['first'])

    def test_active_floats_only_compare_hard_laps_and_keep_watch_numbers(self):
        self.data = {day: archive([150, 152, 155], floating=True) for day in [1, 2, 3]}
        self.data[10] = archive([148, 146, 165], drop=0, floating=True)
        x = self.estimate()
        self.assertEqual([r['number'] for r in x['rows']], [1, 3, 5])
        self.assertEqual((x['first'], x['direction']), (1, 'lower'))
        self.assertEqual(x['rows'][1]['mode'], 'float')
        self.assertEqual(x['rows'][2]['recovery']['delta'], -15)

    def test_short_rest_gap_and_unknown_archives(self):
        for data in self.data.values():
            data['work'][0]['rest'] = 45
        self.data[10]['work'][1]['restReason'] = 'gap'
        a, b, _ = self.estimate()['rows']
        self.assertEqual((a['seconds'], a['recovery']['center']), (30, 7))
        self.assertIsNone(b['seconds'])
        self.assertIsNone(b['recovery']['actual'])
        self.target['avgHeartRate'] = None
        self.assertEqual(self.estimate()['status'], 'sensor')
        self.data[10] = {}
        self.assertEqual(self.estimate()['status'], 'missing')

    def test_shorter_and_longer_protocols_support_only_matching_opening_repeats(self):
        self.data[10] = dict(archive([160]*8), protocol='eight')
        self.data = self.data | {i: dict(archive([149+i]*10), protocol='ten') for i in [1,2,3]}
        x = self.estimate()
        self.assertEqual((x['n'], x['status'], x['first']), (0, 'history', None))
        self.assertTrue(all(r['pulse']['center'] is None for r in x['rows']))
        extra = x['broader']
        self.assertEqual((extra['n'], extra['status'], extra['first'], extra['direction']),
                         (3, 'ok', 1, 'higher'))
        self.assertEqual(len(extra['rows']), 8)
        for row in extra['rows']:
            self.assertEqual(row['pulse'], dict(n=3, actual=160, center=151, delta=9))
            self.assertEqual(row['otherDates'], extra['dates'])
            self.assertEqual(row['recoveryOtherDates'], extra['dates'])
        self.data[10] = dict(archive([160]*12), protocol='twelve')
        extra = self.estimate()['broader']
        self.assertEqual([r['pulse']['n'] for r in extra['rows']], [3]*10+[0]*2)
        self.assertIsNone(extra['rows'][-1]['pulse']['center'])

    def test_supplement_does_not_replace_a_same_day_strict_match(self):
        self.runs.extend([activity(1, id=0), activity(4), activity(4, id=14)])
        self.data[1]['work'][0]['pace'] += 3
        self.data[0] = dict(archive([190]*4), protocol='other')
        self.data[4] = dict(archive([156]*4), protocol='other')
        self.data[14] = dict(archive([185]*4), protocol='other')
        self.data[14]['work'][0]['pace'] += 4
        x = self.estimate()
        self.assertEqual((x['n'], x['rows'][0]['pulse']['center']), (3, 150))
        row = x['broader']['rows'][0]
        self.assertEqual(row['otherDates'], ['2026-03-04'])
        self.assertEqual(row['pulse']['n'], 4)
        self.assertEqual(row['pulse']['center'], 150.5)
        self.assertNotIn('2026-03-01', row['otherDates'])
        self.assertEqual(len(set(x['broader']['dates'])), 4)
        self.data[1]['work'][0]['pulseCoverage'] = .8
        self.assertEqual(self.estimate()['broader']['rows'][0]['otherDates'],
                         ['2026-03-01', '2026-03-04'])

    def test_broader_never_realigns_after_prior_task_or_recovery_mismatch(self):
        for changed in [dict(target=246), dict(planned=600), dict(unit='s'), dict(pace=249)]:
            self.data[3] = dict(archive([160]*4), protocol='other')
            self.data[3]['work'][0].update(changed)
            self.assertIsNone(self.estimate()['broader'])
        for changed in [dict(restKind='still'), dict(rest=67), dict(restReason='gap'), dict(seconds=112)]:
            self.data[3] = dict(archive([160]*4), protocol='other')
            self.data[3]['work'][0].update(changed)
            rows = self.estimate()['broader']['rows']
            self.assertEqual([r['pulse']['n'] for r in rows], [3,2,2])
            if 'seconds' not in changed:
                self.assertEqual(rows[0]['recovery']['n'], 2)

    def test_broader_keeps_missing_pulse_and_recovery_independent(self):
        self.data[3] = dict(archive([160]*4), protocol='other')
        self.data[3]['work'][0].update(drop60=None)
        self.data[3]['work'][1].update(pulseCoverage=.89)
        self.data[10]['work'][2].update(pulse=None)
        rows = self.estimate()['broader']['rows']
        self.assertEqual([r['pulse']['n'] for r in rows], [3,2,3])
        self.assertEqual([r['recovery']['n'] for r in rows], [2,2,3])
        self.assertEqual(rows[0]['recoveryOtherDates'], [])
        self.assertIsNone(rows[2]['pulse']['delta'])
        self.assertIsNone(rows[2]['recovery']['delta'])
        self.data[3]['protocol'] = None
        self.assertIsNone(self.estimate()['broader'])

    def test_different_planned_float_stops_prefix_even_if_actual_duration_matches(self):
        self.data[10] = archive([170]*3, floating=True)
        for day in (1,2,3):
            self.data[day] = dict(archive([150]*4, floating=True), protocol='other')
            self.data[day]['work'][1].update(planned=61, unit='s')
        result = self.estimate()['broader']
        self.assertEqual([r['pulse']['n'] for r in result['rows']], [3,0,0])
        self.assertEqual([r['recovery']['n'] for r in result['rows']], [0,0,0])
        self.assertIsNone(result['first'])

    def test_broader_checks_float_intensity_and_does_not_mix_with_standing_rest(self):
        self.data[10] = archive([150]*3, floating=True)
        self.data[1] = dict(archive([155]*4, floating=True), protocol='longer')
        self.data[1]['work'][1]['pace'] += 7
        self.data[2] = dict(archive([155]*4), protocol='steady')
        self.data[3] = {}
        rows = self.estimate()['broader']['rows']
        self.assertEqual([r['number'] for r in rows], [1,3,5])
        self.assertEqual([r['pulse']['n'] for r in rows], [2,0,0])
        self.assertEqual(rows[0]['recovery']['n'], 0)
