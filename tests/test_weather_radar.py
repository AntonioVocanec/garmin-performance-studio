from concurrent.futures import ThreadPoolExecutor
import json
from struct import pack
import unittest
from unittest.mock import patch

import weather_radar as w

NOW = 1_800_000_000
IMAGE = b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' + pack('>II', 512, 512) + bytes(52) + b'IEND\xaeB\x60\x82'


def manifest(*rows, host='https://tilecache.rainviewer.com'):
    past = [{'time': stamp, 'path': path} for stamp, path in rows]
    return json.dumps({'host': host, 'radar': {'past': past}}).encode()


class RadarTests(unittest.TestCase):
    def setUp(self):
        self.clock = self.enterContext(patch.object(w, 'time', return_value=NOW))
        self.read = self.enterContext(patch.object(w, '_read'))
        self.radar = w.Radar()
        self.valid = manifest((NOW, '/v2/radar/1efbc4532d43'), (NOW - 600, '/v2/radar/1efbc4532d42'))

    def test_only_known_images_fixed_region_single_flight_and_order(self):
        self.read.side_effect = [self.valid, IMAGE]
        self.assertIsNone(self.radar.image(NOW))
        self.read.assert_not_called()
        with ThreadPoolExecutor(5) as pool:
            reports = list(pool.map(lambda _: self.radar.overview(), range(8)))
            self.assertTrue(all(r == {'ok': True, 'frames': [NOW - 600, NOW], 'stale': False} for r in reports))
            self.assertIsNone(self.radar.image(NOW - 1))
            self.assertEqual(list(pool.map(self.radar.image, [NOW] * 6)), [IMAGE] * 6)
        self.assertEqual(self.read.call_count, 2)
        self.assertEqual(self.read.call_args.args[0],
                         'https://tilecache.rainviewer.com/v2/radar/1efbc4532d43/512/7/45.90/16.84/2/1_0.png')

    def test_failure_does_not_make_old_observations_current(self):
        self.read.side_effect = [self.valid, TimeoutError, TimeoutError]
        self.radar.overview()
        self.clock.return_value += 301
        status = self.radar.overview()
        self.assertTrue(status['stale'])
        self.assertEqual(status['frames'][-1], NOW)
        self.assertEqual(self.radar.overview(), status)
        self.assertEqual(self.read.call_count, 2)
        self.clock.return_value += 3 * 3600
        self.assertFalse(self.radar.overview()['frames'])
        self.assertIsNone(self.radar.image(NOW))

    def test_wrong_host_path_timestamps_and_bad_png(self):
        for bad in (manifest((NOW, '/v2/radar/abcdefabcdef'), host='https://else.invalid'),
                    manifest((NOW, '/v2/radar/../../other'), (NOW - 10900, '/v2/radar/1234567890'),
                             (NOW + 3600, '/v2/radar/1234567890')),
                    b'{}', b'[]', b'bad'):
            self.read.return_value = bad
            self.assertEqual(w.Radar().overview()['frames'], [])
        self.read.side_effect = [self.valid, IMAGE[:-8], IMAGE]
        self.radar.overview()
        self.assertIsNone(self.radar.image(NOW))
        self.assertIsNone(self.radar.image(NOW))
        self.clock.return_value += 31
        self.assertEqual(self.radar.image(NOW), IMAGE)

    def test_city_position_and_local_absence(self):
        self.assertEqual(w._pixel(16.84, 45.9), (256, 256))
        self.assertEqual(w._pixel(15.98, 45.81), (99, 280))
        with patch.object(w.sqlite3, 'connect', side_effect=w.sqlite3.OperationalError):
            self.assertEqual(w.basemap.__wrapped__(), {'ok': True, 'available': False})
        self.read.assert_not_called()

    @staticmethod
    def grid(t=NOW):
        return [{'latitude': lat, 'longitude': lon, 'utc_offset_seconds': 0,
                 'minutely_15_units': {'time': 'unixtime', 'precipitation': 'mm'},
                 'minutely_15': {'time': [t + j*900 for j in range(13)],
                                 'precipitation': [round((i+j)/100, 2) for j in range(13)]},
                 **({'location_id': i} if i else {})}
                for i, (lat, lon) in enumerate(w._POINTS)]

    def test_forecast_position_and_period_end(self):
        rows = self.grid()
        self.assertEqual(len(rows), 77)
        self.assertEqual([w._pixel(*w._POINTS[i][::-1]) for i in [0,38,76]],
                         [(0,92),(256,256),(512,420)])
        rows[38]['minutely_15']['precipitation'][1] = 0
        self.read.return_value = json.dumps(rows).encode()
        with ThreadPoolExecutor(5) as pool:
            reports = list(pool.map(lambda _: self.radar.forecast(), range(9)))
        self.assertEqual(self.read.call_count, 1)
        self.assertTrue(self.read.call_args.args[0].startswith('https://api.open-meteo.com/v1/forecast?latitude='))
        for report in reports:
            self.assertFalse(report['stale'])
            frames = report['frames']
            self.assertEqual([f['time'] for f in frames], list(range(NOW+900, NOW+7201, 900)))
            self.assertEqual(frames[0]['mm'][38], 0)
            self.assertEqual(frames[1]['mm'][38], .40)
            self.assertTrue(all(len(f['mm']) == 77 for f in frames))
        self.clock.return_value = NOW+899
        frames = self.radar.forecast()['frames']
        self.assertEqual((len(frames), frames[-1]['time']), (9, NOW+8100))
        self.assertEqual(self.read.call_count, 1)
        self.assertIsNone(self.radar.image(frames[0]['time']))

    def test_forecast_retry_backoff_valid_future_intervals_and_expiry(self):
        self.read.side_effect = [json.dumps(self.grid()).encode(), OSError(), OSError(),
                                 json.dumps(self.grid(NOW+2700)).encode()]
        self.assertTrue(self.radar.forecast()['frames'])
        self.clock.return_value = NOW+901
        cached = self.radar.forecast()
        self.assertTrue(cached['stale'])
        self.assertEqual(cached['fetchedAt'], NOW)
        self.assertEqual(cached['frames'][0]['time'], NOW+1800)
        self.assertTrue(self.radar.forecast()['frames'])
        self.assertEqual(self.read.call_count, 2)
        self.clock.return_value = NOW+1802
        self.assertEqual(self.radar.forecast()['frames'], [])
        self.clock.return_value = NOW+2703
        self.assertFalse(self.radar.forecast()['stale'])

    def test_forecast_rejects_misaligned_unknown_and_wrong_units(self):
        for mutation in (
                lambda r: r.pop(), lambda r: r[40].update(location_id=0),
                lambda r: r[2].update(latitude=40), lambda r: r[0].update(longitude=float('nan')),
                lambda r: r[6]['minutely_15_units'].update(precipitation='inch'),
                lambda r: r[7]['minutely_15']['time'].reverse(),
                lambda r: r[4]['minutely_15']['precipitation'].pop(),
                *(lambda r, x=v: r[45]['minutely_15']['precipitation'].__setitem__(1,x)
                  for v in (None, float('nan'), float('inf'), -1, True, '0', 501))):
            rows = self.grid()
            mutation(rows)
            self.read.return_value = json.dumps(rows).encode()
            self.assertEqual(w.Radar().forecast()['frames'], [])
        for t in (NOW-1800, NOW+1800):
            self.read.return_value = json.dumps(self.grid(t)).encode()
            self.assertFalse(w.Radar().forecast()['frames'])

    def test_model_and_radar_are_independent_sources(self):
        self.read.side_effect = [OSError(), self.valid, IMAGE]
        self.assertTrue(self.radar.forecast()['stale'])
        self.assertFalse(self.radar.overview()['stale'])
        self.assertEqual(self.radar.image(NOW), IMAGE)
        second = w.Radar()
        self.read.side_effect = [OSError(), json.dumps(self.grid()).encode()]
        self.assertFalse(second.overview()['frames'])
        self.assertFalse(second.forecast()['stale'])
