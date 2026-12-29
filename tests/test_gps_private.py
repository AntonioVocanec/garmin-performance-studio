"""Synthetic Garmin GPS contracts and isolated, account-bound local storage."""
from contextlib import closing
import gzip
from hashlib import sha256
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from studio_analytics import gps_private as gps
from studio_analytics import mcp_gps_companion_contract as contract
from studio_analytics import period_archive_retention as retention


DAY = '2026-01-01'
T = 1767225600000
POINTS = [[T + n * 1000, 1 + n / 100, -2] for n in range(5)]


class GPSContractTests(unittest.TestCase):
    def setUp(self):
        self.fetch = Mock(return_value={'activityId': 7, 'ownerId': 42, 'polyline': POINTS})
        self.client = SimpleNamespace(profile_id=42, get_activity_polyline_full_resolution=self.fetch)
        self.pages = contract.TrackPages(self.client)

    def test_catalogue_hints_are_sport_independent_and_exclude_coordinates(self):
        self.client.get_activities = Mock(return_value=[
            dict(activityId=1, activityType={'typeKey': 'kayaking'}, hasPolyline=True, distance=0),
            dict(activityId=2, activityType={'typeKey': 'running'}, hasPolyline=False, distance=5000),
            dict(activityId=3, hasPolyline=False, startLatitude=1, startLongitude=0),
            dict(activityId=4, endLatitude=0, endLongitude=0),
        ])
        rows = contract.catalogue(self.client, 0, 4)['activities']
        self.assertEqual([r['gps'] for r in rows], ['track', 'absent', 'position', 'unknown'])
        self.assertFalse(any('Latitude' in k or 'Longitude' in k for r in rows for k in r))
        self.client.get_activities.assert_called_once_with(0, 4)
        self.fetch.assert_not_called()
        with self.assertRaises(ValueError):
            contract.catalogue(self.client, 0, 101)

    @patch.object(contract, 'PAGE', 2)
    def test_continuations_are_single_use_and_never_repeat_the_provider_call(self):
        requests = []

        def read(args):
            requests.append(args)
            return self.pages.read(**args)

        self.assertEqual(gps.collect(read, '7'), ('complete', POINTS))
        self.assertEqual([r.get('offset', 0) for r in requests], [0, 2, 4])
        with self.assertRaises(ValueError):
            read(requests[1])
        self.fetch.assert_called_once_with(7)

    @patch.object(contract, 'PAGE', 2)
    def test_cursor_bound_to_offset_activity_and_account(self):
        token = self.pages.read('7')['token']
        for aid, offset, owner in [('7', 1, 42), ('9', 2, 42), ('7', 2, 43)]:
            self.client.profile_id = owner
            with self.assertRaises(ValueError):
                self.pages.read(aid, offset, token)
        self.fetch.assert_called_once_with(7)

    def test_empty_is_distinct_from_unknown_or_wrong_activity(self):
        for raw, state in [({'polyline': []}, 'empty'), ({}, 'unavailable'),
                           ({'activityId': 9, 'polyline': []}, 'mismatch')]:
            self.fetch.return_value = raw
            self.assertEqual(gps.collect(lambda a: self.pages.read(**a), '7'), (state, []))
        self.fetch.return_value = {'ownerId': 43, 'polyline': POINTS}
        with self.assertRaises(RuntimeError):
            self.pages.read('7')

    def test_invalid_page_cannot_be_treated_as_complete(self):
        page = self.pages.read('7')
        for invalid in [dict(points=POINTS[:-1]), dict(count=True), dict(offset=1),
                        dict(requestedActivityId='8'), dict(state='empty'), dict(token='extra')]:
            with self.subTest(fields=list(invalid)), self.assertRaises(ValueError):
                gps.collect(lambda _: {**page, **invalid}, '7')


class GPSArchiveTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = self.root / 'test.sqlite3'
        with closing(sqlite3.connect(self.db)) as db:
            db.execute('CREATE TABLE activities (id INTEGER PRIMARY KEY)')
        self.scope = (retention._ref(self.db), sha256(b'42').hexdigest())
        (self.root / retention.BIND).write_bytes(retention._binding(self.db, self.scope[1]))
        self.path = gps.path_for(self.db, self.scope, '7', root=self.root)

    def save(self, points, reason='full_resolution', current=None):
        return gps.save(self.db, self.scope, '7', DAY, points, reason,
                        current or (lambda: self.scope), root=self.root)

    def read(self):
        return gps.read(self.db, self.scope, '7', DAY, root=self.root)

    def test_absence_can_be_upgraded_but_success_cannot_be_overwritten(self):
        self.assertIsNone(self.read())
        self.assertEqual(self.save([], 'no_polyline')['state'], 'no_gps')
        self.assertEqual(self.read()['count'], 0)
        saved = self.save(POINTS)
        self.assertEqual(saved['state'], 'recorded')
        self.assertEqual(self.read()['points'], POINTS)
        with patch.object(gps.os, 'replace') as replace:
            self.assertEqual(self.save([], 'empty_polyline'), saved)
            self.assertEqual(self.save(POINTS[:2]), saved)
            replace.assert_not_called()
        self.assertEqual(self.path.name, sha256(b'7').hexdigest() + '.json.gz')

    def test_binding_change_before_commit_leaves_no_track_or_temporary_file(self):
        with self.assertRaises(ValueError):
            self.save(POINTS, current=Mock(side_effect=[self.scope, None]))
        self.assertFalse(self.path.exists())
        self.assertEqual(list(self.path.parent.glob('*.tmp')), [])
        self.save(POINTS)
        (self.root / retention.BIND).write_bytes(retention._binding(self.db, sha256(b'43').hexdigest()))
        with self.assertRaises(ValueError):
            self.read()

    def test_checksum_is_checked_even_for_valid_gzip_and_json(self):
        self.save(POINTS)
        raw = gzip.decompress(self.path.read_bytes())
        self.path.write_bytes(gzip.compress(raw.replace(b'"count":5', b'"count":4')))
        with self.assertRaisesRegex(ValueError, 'checksum'):
            self.read()

    def test_invalid_data_never_produces_a_success_or_absence_record(self):
        for points in [[], POINTS[::-1], [[T, 0, 0]], [[T, True, 2]], [[T, 91, 2]],
                       [[T, 1, 181]], [[T, 1, float('nan')]], [[T / 1000, 1, 2]]]:
            with self.subTest(points=points), self.assertRaises(ValueError):
                self.save(points)
        self.assertIsNone(self.read())
