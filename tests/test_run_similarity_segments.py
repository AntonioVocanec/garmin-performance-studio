from unittest import TestCase

from studio_analytics.run_similarity_segments import compare_efforts, compare_segments


def blocks(*meters, warmup=1000, rest=60, movement=100):
    rows = []

    def add(kind, length, seconds):
        start = rows[-1]['endMeters'] if rows else 0
        rows.append(dict(kind=kind, startMeters=start, endMeters=start+length, seconds=seconds))

    add('warmup', warmup, 300)
    for length in meters:
        add('active', length, length*.3)
        if rest:
            add('recovery', movement, rest)
    add('cooldown', 750, 230)
    return dict(actualBlocks=rows)


def series(unit='DISTANCE', meters=400, seconds=90, rest=60, mode='active'):
    work = [dict(number=i+1, unit=unit, meters=meters, seconds=seconds, rest=rest, restKind=mode)
            for i in range(4)]
    return dict(work=work, protocol='a')


class CompareSegmentsTest(TestCase):
    def test_distance_order_and_recovery(self):
        now = blocks(3000, 2000, 1000)
        old = blocks(2997, 1999, 1002, warmup=2300, rest=61)
        self.assertEqual(compare_segments(now, old), '3 km + 2 km + 1 km')
        for other in (blocks(1000, 2000, 3000), blocks(3000, 2000), blocks(3000),
                      blocks(3000, 2000, 1000, rest=120), blocks(3000, 2000, 1000, rest=0)):
            self.assertIs(compare_segments(now, other), False)

    def test_lack_of_structure_is_not_a_match(self):
        self.assertIsNone(compare_segments(blocks(5000), blocks(5200)))
        self.assertIsNone(compare_segments(blocks(5000), dict(km=[dict(km=k) for k in range(5)])))
        self.assertIsNone(compare_segments(dict(km=[1, 2]), dict(km=[1, 2])))
        self.assertIsNone(compare_segments(series(), dict(protocol='a')))

    def test_legacy_blocks_require_watch_evidence(self):
        now = blocks(800, 600, 400)
        legacy = dict(blocks=[{k:v for k,v in row.items() if k != 'seconds'} for row in now['actualBlocks']])
        self.assertEqual(compare_segments(now, legacy), '800 m + 600 m + 400 m')
        self.assertIsNone(compare_segments(now, dict(legacy, actualBlocks=[])))
        for row in legacy['blocks']:
            if row['kind'] == 'active':
                row['kind'] = 'fast'
        self.assertIsNone(compare_segments(now, legacy))
        self.assertEqual(compare_segments(now, dict(actualBlocks=legacy['blocks'])), '800 m + 600 m + 400 m')

    def test_distinct_protocols_can_share_execution(self):
        self.assertEqual(compare_segments(series(), dict(series(seconds=101), protocol='b')), '4 × 400 m')
        self.assertEqual(compare_segments(series('TIME'), series('TIME', meters=300)), '4 × 90 s')
        self.assertIs(compare_segments(series(), series('TIME')), False)
        self.assertIs(compare_segments(series(), series(meters=600)), False)
        self.assertIs(compare_segments(series(), series(rest=100)), False)
        self.assertIs(compare_segments(series(), series(mode='still')), False)
        self.assertIs(compare_segments(series(), dict(series(), easy=[2,4])), False)

    def test_latest_measured_blocks_override_cached_work(self):
        older = dict(series(), **blocks(800, 800, 800, 800))
        self.assertIs(compare_segments(older, series()), False)
        self.assertIsNone(compare_segments(dict(series(), actualBlocks=[]), series()))
        changed = dict(series(seconds=120), **blocks(400, 400, 400, 400, rest=120))
        self.assertIs(compare_segments(changed, series(seconds=120)), False)

    def test_no_assumption_about_missing_times_or_distances(self):
        legacy = dict(blocks=blocks(400, 400, 400, 400)['actualBlocks'])
        for row in legacy['blocks']:
            row.pop('seconds')
        self.assertIsNone(compare_segments(series('TIME'), legacy))
        broken = blocks(800, 600)
        broken['actualBlocks'][1]['endMeters'] = None
        self.assertIsNone(compare_segments(broken, blocks(800, 600)))

    def test_ten_repeats_with_an_extra_midset_recovery_are_only_an_effort_match(self):
        first = blocks(*[400]*10)
        other = blocks(*[400]*10)
        rows = other['actualBlocks']
        offset = rows[10]['endMeters']
        rows.insert(11, dict(kind='recovery', startMeters=offset, endMeters=offset, seconds=90))
        legacy = dict(blocks=[{k:v for k,v in row.items() if k != 'seconds'} for row in rows])
        for data in (first, other, legacy):
            data.update(work=[dict(number=i+1, unit='DISTANCE', meters=400, seconds=120, rest=60)
                              for i in range(10)], protocol='ten')
        for peer in (other, legacy):
            self.assertIs(compare_segments(first, peer), False)
            self.assertEqual(compare_efforts(first, peer), '10 × 400 m')
            peer['easy'] = [6]
            self.assertIsNone(compare_efforts(first, peer))

    def test_effort_match_keeps_units_and_active_floats(self):
        self.assertEqual(compare_efforts(series(), series(rest=100)), '4 × 400 m')
        self.assertEqual(compare_efforts(series('TIME'), series('TIME', meters=350, rest=None)), '4 × 90 s')
        self.assertIsNone(compare_efforts(series('TIME'), series()))
        self.assertIsNone(compare_efforts(series(), dict(series(), easy=[2,4])))
        floats = dict(series(), easy=[2,4])
        self.assertEqual(compare_efforts(floats, dict(series(rest=None), easy=[2,4])), '2 × 400 m')

    def test_efforts_do_not_ignore_order_count_or_easy_role(self):
        first = blocks(1200, 800, 400)
        other = blocks(1200, 800, 400, rest=0)
        other['actualBlocks'][2]['kind'] = 'easy'
        for peer in (blocks(800, 1200, 400), blocks(1200, 800), blocks(1200, 800, 600), other, {}, blocks(1000)):
            self.assertIsNone(compare_efforts(first, peer))
