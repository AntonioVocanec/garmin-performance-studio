import json
from unittest.mock import patch
from studio_analytics import hill_dated_archive as hill
from tests.test_vo2_dated_read_only import LocalArchiveFixture
import unittest


class HillArchiveReadTest(LocalArchiveFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.hill = self.root / "fixture-hill.json"
        row = dict(date="2026-03-26", sourceDate="2026-03-26", scope="account",
                   source=hill.MCP, score=61, strength=59, endurance=63)
        self.hill.write_text(json.dumps(dict(contract=hill.CONTRACT, observations=[row])), encoding="utf-8")
        patcher = patch.object(hill, 'private_destination', lambda: self.hill)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_annual_hill_profile_and_independent_vo2_and_unknown(self):
        before = self.hill.read_bytes()
        def get():
            return self.client.get('/api/analytics/hill-history', params={'day': '2026-03-29'})
        reply = get()
        self.assertEqual(reply.headers['cache-control'], 'private, no-store')
        rows = reply.json()['days']
        self.assertEqual(len(rows), 365)
        self.assertEqual(rows[-4], dict(date="2026-03-26", score=61, strength=59, endurance=63, vo2=58.5))
        self.assertEqual(rows[-1], dict(date="2026-03-29", score=None, strength=None, endurance=None, vo2=None))
        self.pack.write_text('{}')
        self.assertIsNone(get().json()['days'][-4]['vo2'])
        self.assertEqual(get().json()['days'][-4]['score'], 61)
        self.assertEqual(self.hill.read_bytes(), before)
        self.pin.unlink()
        self.assertEqual(get().status_code, 503)
