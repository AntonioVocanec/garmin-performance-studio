"""Synthetic elapsed-time windows only. No private archive or network access."""
from unittest import TestCase

from studio_analytics.run_record_efforts import best_effort


SCOPE = ('archive', 'owner')
START = 1_800_000_000


def run(distance=6000):
    return dict(id='42', distanceMeters=distance, durationSeconds=1200)


def splits(*elapsed):
    return dict(km=[dict(km=n, elapsed=t, coverage=1, pace=200)
                    for n, t in enumerate(elapsed, 1)])


def saved_fit(points):
    trace = dict(version=1, source='garmin_original_fit', startGmt=START,
                 endGmt=START + points[-1][1], fields=['heartRate', 'distance'],
                 samples=[[START + t, 155, d] for d, t in points])
    return dict(mcpActivity=dict(schema=1, scope=list(SCOPE), fitTrace=trace))


class RecordEfforts(TestCase):
    def test_best_five_in_longer_run_counts_elapsed_including_pause(self):
        saved = splits(340, 620, 900, 1180, 1490, 1770)
        self.assertEqual(best_effort(run(), saved, None, 5000), (1430, 'km'))
        self.assertEqual(best_effort(run(), saved, None, 1000), (280, 'km'))

    def test_non_integer_distances_interpolate_inside_known_bounds_only(self):
        result = best_effort(run(2000), splits(360, 600), None, 1609.344)
        self.assertAlmostEqual(result[0], 240 + .609344 * 360)
        saved = splits(*(n * 300 for n in range(1, 22)))
        self.assertIsNone(best_effort(run(21200), saved, None, 21097.5))
        saved['elapsed'] = 6360
        self.assertAlmostEqual(best_effort(run(21200), saved, None, 21097.5)[0], 6329.25)
        self.assertIsNone(best_effort(run(21097), saved, None, 21097.5))
        marathon = splits(*(n * 300 for n in range(1, 44)))
        self.assertAlmostEqual(best_effort(run(43000), marathon, None, 42195)[0], 12658.5)

    def test_missing_low_quality_or_impossible_split_breaks_window(self):
        self.assertIsNone(best_effort(run(), {}, None, 1000))
        for bad in [dict(coverage=.5), dict(elapsed=None), dict(elapsed=650), dict(elapsed=0)]:
            saved = splits(300, 600, 900, 1200, 1500)
            saved['km'][2].update(bad)
            self.assertIsNone(best_effort(run(), saved, None, 5000))
        duplicate = splits(300, 600)
        duplicate['km'][1]['km'] = 1
        self.assertIsNone(best_effort(run(), duplicate, None, 1000))
        saved = splits(300, 600, 900, 1200, 1500, 1800)
        del saved['km'][2]
        self.assertIsNone(best_effort(run(), saved, None, 5000))

    def test_fit_interpolates_both_ends_and_takes_priority(self):
        for intervals in ([30] + [20] * 8, [20] * 8 + [30]):
            points = [(0, 0)]
            for seconds in intervals:
                d, t = points[-1]
                points.append((d + 120, t + seconds))
            saved = {**saved_fit(points), **splits(200)}
            value, source = best_effort(run(1080), saved, SCOPE, 1000)
            self.assertEqual(source, 'fit')
            self.assertAlmostEqual(value, 170)

    def test_fit_pauses_inside_count_but_boundary_pauses_do_not(self):
        points = [(0, 0), (0, 12)] + [(n * 100, n * 25 + 12) for n in range(1, 6)]
        points += [(500, 177)] + [(n * 100, n * 25 + 52) for n in range(6, 11)] + [(1000, 315)]
        saved = saved_fit(points)
        self.assertEqual(best_effort(run(1000), saved, SCOPE, 1000), (290, 'fit'))

    def test_rich_fit_accepts_single_running_session_only(self):
        saved = saved_fit([(n * 100, n * 25) for n in range(11)])
        trace = saved['mcpActivity']['fitTrace']
        session = dict(messageIndex=11, startGmt=START, endGmt=START + 250, sport='running',
                       subSport=None, elapsedSeconds=250, timerSeconds=250, distanceMeters=1000)
        trace.update(version=2, sessions=[session], messageIndices=list(range(11)), recordCount=11)
        self.assertEqual(best_effort(run(1000), saved, SCOPE, 1000), (250, 'fit'))
        session['sport'] = 'cycling'
        self.assertIsNone(best_effort(run(1000), saved, SCOPE, 1000))

    def test_fit_requires_bound_scope_valid_trace_and_contiguity(self):
        points = [(n * 100, n * 25) for n in range(11)]
        saved = saved_fit(points)
        for scope in (None, ('archive', 'other')):
            self.assertIsNone(best_effort(run(), saved, scope, 1000))
        for change in [(500, 145), (810, 125), (350, 125), (None, 125), (500, 100)]:
            broken = saved_fit(points[:5] + [change] + points[6:])
            self.assertIsNone(best_effort(run(), broken, SCOPE, 1000))
        self.assertIsNone(best_effort(run(), saved_fit(points[1:]), SCOPE, 1000))
        saved['mcpActivity']['fitTrace']['source'] = 'unverified'
        self.assertIsNone(best_effort(run(), saved, SCOPE, 1000))
        self.assertEqual(best_effort(run(), {**saved, **splits(300)}, SCOPE, 1000), (300, 'km'))
