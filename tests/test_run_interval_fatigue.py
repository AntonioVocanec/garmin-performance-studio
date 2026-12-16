import unittest
from collections import namedtuple

from studio_analytics.run_repeats import series

Pulse = namedtuple("Pulse", "time hr")


def fixture(paces, pulse=None, alternate=False, drops=()):
    rows = []
    samples = []
    seconds = meters = 0

    def append(kind, duration, distance, target, hr):
        nonlocal seconds, meters
        end = seconds + duration
        rows.append(dict(kind=kind, unit='TIME', planned=duration, target=target,
                         seconds=duration, pace=1000 * duration / distance if distance else None,
                         pulse=hr, startMeters=meters, endMeters=meters + distance, _from=seconds, _to=end))
        if hr is not None:
            samples.extend(Pulse(t, hr) for t in range(seconds, end))
        seconds = end
        meters += distance

    for i, pace in enumerate(paces):
        hr = pulse[i] if pulse else 150
        append('active', 120, 120000 / pace, 240, hr)
        if i < len(paces) - 1:
            rest_hr = hr - (drops[i] if drops else 10) if hr is not None else None
            if alternate:
                append('active', 60, 200, 300, rest_hr)
            else:
                append('recovery', 60, 0, None, rest_hr)
    return rows, samples


def fatigue(*args, **kwargs):
    return series(*fixture(*args, **kwargs))['trends'][0]['fatigue']


class IntervalFatigue(unittest.TestCase):
    def test_bad_pulse_does_not_create_extreme_recovery(self):
        rows, samples = fixture([240]*5)
        broken = [Pulse(s.time, 1 if s.time>=480 and s.time%180>=170 else s.hr) for s in samples]
        result = series(rows, broken)
        self.assertNotIn('drop60',result['work'][2])
        self.assertEqual(result['trends'][0]['fatigue']['checkpoint'],30)
        rows[-1]['pulse'] = 1
        self.assertFalse(series(rows,samples)['trends'][0]['fatigue']['hrQuality'])

    def test_sustained_fade_with_rising_or_falling_pulse(self):
        for hr, change in [(160, 'slowerHigher'), (140, 'slowerLower'), (152, 'slower')]:
            result = fatigue([240, 240, 260, 250, 249], [150, 150, 145, hr, hr])
            self.assertEqual((result['state'], result['change']), ('ready', change))
            self.assertEqual(result['fade'], 3)
            self.assertAlmostEqual(result['pace'], 9.5)
            self.assertEqual(result['pulse'], hr-150)

    def test_a_rebound_or_a_single_outlier_is_not_a_sustained_fade(self):
        for paces in ([240, 240, 256, 260, 241], [240, 240, 239, 269]):
            self.assertIsNone(fatigue(paces)['fade'])

    def test_stable_pace_higher_pulse_and_fast_start(self):
        result = fatigue([230, 231, 234, 232], [142, 144, 151, 152])
        self.assertTrue(result['fastStart'])
        self.assertEqual(result['change'], 'stableHigher')
        self.assertFalse(result['strongFinish'])
        self.assertFalse(fatigue([230, 240, 234, 232])['fastStart'])

    def test_exact_five_second_threshold_survives_float_noise(self):
        result = fatigue([235, 235, 240, 240], [145, 145, 150, 150])
        self.assertEqual(result['change'], 'steady')
        self.assertEqual(result['pace'], 5)
        self.assertFalse(result['fastStart'])
        self.assertIsNone(result['fade'])

    def test_both_last_reps_must_be_faster_for_strong_finish(self):
        result = fatigue([240, 239, 241, 231, 232])
        self.assertTrue(result['strongFinish'])
        self.assertEqual(result['change'], 'faster')
        self.assertFalse(fatigue([240, 239, 240, 229])['strongFinish'])

    def test_recovery_at_matching_checkpoint_with_and_without_float(self):
        for alternate in (False, True):
            rows, samples = fixture([240, 240, 239, 250, 251], alternate=alternate, drops=[25, 21, 17, 15])
            trends = series(rows, samples)['trends']
            result = trends[0]['fatigue']
            self.assertEqual((result['checkpoint'], result['drop']), (60, -7))
            self.assertEqual(result['fade'], 7 if alternate else 4)
            if alternate:
                self.assertEqual(trends[1]['fatigue']['state'], 'mixed')
            samples = [p for p in samples if not 170 <= p.time < 180]
            result = series(rows, samples)['trends'][0]['fatigue']
            self.assertEqual((result['checkpoint'], result['drop']), (30, -7))
            samples = [p for p in samples if not 140 <= p.time < 150]
            result = series(rows, samples)['trends'][0]['fatigue']
            self.assertEqual((result['checkpoint'], result['drop']), (None, None))

    def test_recovery_can_show_pulse_still_rising(self):
        result = fatigue([240] * 5, drops=[8, 10, -1, -3])
        self.assertEqual((result['dropFirst'], result['dropLast'], result['drop']), (9, -2, -11))

    def test_sparse_missing_or_absent_hr_only_blocks_hr_findings(self):
        rows, samples = fixture([240, 240, 250, 251], [145, 147, 155, 159])
        for subset in ([], samples[50:]):
            result = series(rows, subset)['trends'][0]['fatigue']
            self.assertFalse(result['hrQuality'])
            self.assertEqual((result['change'], result['pulse'], result['drop']), ('slower', None, None))
        rows[0]['pulse'] = None
        self.assertFalse(series(rows, samples)['trends'][0]['fatigue']['hrQuality'])

    def test_insufficient_groups_ambiguous_protocol_and_clock_pause(self):
        self.assertEqual(fatigue([240] * 3)['state'], 'short')
        rows, samples = fixture([240] * 5)
        rows[1]['planned'] = 59
        self.assertEqual(series(rows, samples)['trends'][0]['fatigue']['state'], 'mixed')
        rows[1]['planned'] = 60
        rows[1]['_to'] += 10
        self.assertEqual(series(rows, samples)['trends'][0]['fatigue']['state'], 'quality')
        rows[1]['_to'] -= 10
        for row in rows:
            row.pop('target')
        self.assertEqual(series(rows, samples)['trends'][0]['fatigue']['state'], 'quality')
        for row in rows:
            row.pop('unit')
        self.assertEqual(series(rows, samples)['trends'], [])

    def test_cannot_bridge_two_sets_or_other_tasks(self):
        rows, samples = fixture([240] * 6)
        rows[4]['target'] = 210
        self.assertEqual(series(rows, samples)['trends'][0]['fatigue']['state'], 'mixed')
        rows, samples = fixture([240] * 6, alternate=True)
        rows[5]['target'] = 290
        self.assertEqual(series(rows, samples)['trends'][0]['fatigue']['state'], 'mixed')
