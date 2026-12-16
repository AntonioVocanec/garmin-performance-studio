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
