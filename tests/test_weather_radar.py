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
