import unittest
from unittest.mock import Mock, patch
from email.utils import formatdate

import server


class RefreshTests(unittest.TestCase):
    def setUp(self):
        for name in ('_data_cache', '_source_limits', '_source_requests'):
            self.enterContext(patch.object(server, name, {}))
        self.clock = self.enterContext(patch.object(server.time, 'monotonic', return_value=2000))
        self.key = 'garmin:sleep-service/day?2026-12-03'

    def test_limit_covers_family_preserves_zero_date_and_timestamp(self):
        fetch = Mock(side_effect=[{'ok': True, 'data': 0}, server.GarminError('limited', 429, '90'), {'ok': True, 'data': 12}])
        first = server.cached_call(self.key, fetch)
        limited = server.cached_call(self.key, fetch, True)
        self.assertEqual((limited['data'], limited['_fetchedAt'], limited['freshness']), (0, first['_fetchedAt'], 'stale'))
        for _ in range(80):
            self.assertEqual(server.cached_call(self.key, fetch, True)['retryAfter'], 90)
            self.assertNotIn('data', server.cached_call(self.key.replace('03', '04'), fetch, True))
        self.assertTrue(server.cached_call('garmin:hrv-service/day', lambda: {'ok': True, 'data': []})['ok'])
        self.assertEqual(fetch.call_count, 2)
        self.clock.return_value += 91
        self.assertEqual(server.cached_call(self.key, fetch, True)['data'], 12)
        server.cached_call(self.key, fetch, True)
        self.assertEqual(fetch.call_count, 3)

    def test_timeout_and_partial_never_replace_a_complete_snapshot(self):
        fetch = Mock(side_effect=[{'ok': True, 'data': [0, 2]}, TimeoutError(), {'ok': True, 'partial': True, 'data': [3]}])
        first = server.cached_call(self.key, fetch)
        for _ in range(2):
            self.clock.return_value += 40
            current = server.cached_call(self.key, fetch, True)
            self.assertTrue(current['partial'])
            self.assertEqual(current['_fetchedAt'], first['_fetchedAt'])
            self.assertEqual(current['data'], [0, 2])

    def test_incomplete_cached_payload_remains_partial(self):
        fetch = Mock(return_value={'ok': True, 'partial': True, 'data': []})
        server.cached_call(self.key, fetch)
        self.assertEqual(server.cached_call(self.key, fetch)['freshness'], 'partial')
        self.assertTrue(server.cached_call(self.key, fetch)['partial'])
        fetch.assert_called_once()

    def test_http_date_and_bounded_jitter(self):
        with patch.object(server.time, 'time', return_value=100000):
            server._limit('auth', formatdate(100090, usegmt=True))
        self.assertEqual(server._cooldown('auth'), 90)
        for i in range(10):
            server._limit('test', None)
            remaining = server._cooldown('test')
            self.assertGreaterEqual(remaining, 7)
            self.assertLessEqual(remaining, 300)
            self.clock.return_value += remaining + 1

    def test_old_unauthorized_requests_share_the_rotated_token(self):
        with patch.object(server, 'API_KEY', 'fixture'), patch.object(server, '_bearer_token', 'rotated'), \
                patch.object(server, '_bearer_expires_at', float('inf')), patch.object(server, '_raw_request') as raw:
            self.assertEqual(server.obtain_bearer_token(True, rejected_token='old'), 'rotated')
            raw.assert_not_called()

    def test_normalization_preserves_order_zero_and_null_for_repeated_layout(self):
        row = dict.fromkeys(('first', 'aux', 'Weight-Kg', 'weightKg', 'mass', 'device', 'kind', 'extra'))
        row.update({'Weight-Kg': 0, 'weightKg': 12, 'mass': 90})
        self.assertEqual(server.find_value(row, {'mass', 'weight_kg'}), 0)
        row['Weight-Kg'] = None
        self.assertIsNone(server.find_value(row, {'mass', 'weight_kg'}))
