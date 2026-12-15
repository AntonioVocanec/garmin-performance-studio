import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from studio_analytics.routes import create_router


URL = '/api/analytics/run-tracking'


def saved(kind='carbs', **changes):
    item = dict(day='2026-03-29', id='991', question=kind,
                filters=dict(metric='avgHeartRate', exposure=2, meal='dinner', sleep=True, load=True,
                             weather=False, profile=False, energy=False, allowUnknown=False))
    return {**item, **changes}


class RunTrackingTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.archive = self.root / 'test.sqlite3'
        self.file = self.root / 'test.sqlite3-run-tracking.json'
        self.core = SimpleNamespace(ARCHIVE_PATH=self.archive, ROOT=self.root,
                                    iso_today=lambda: date(2026, 3, 30))
        api = FastAPI()
        api.include_router(create_router(self.core))
        self.client = self.enterContext(TestClient(api))

    def test_feedback_two_devices_and_private_storage(self):
        path = '/api/analytics/run-feedback'
        second = self.enterContext(TestClient(self.client.app))
        data = self.client.get(path)
        self.assertEqual(data.headers['cache-control'], 'private, no-store')
        self.assertEqual(data.json(), dict(ok=True, revision=0, answers={}))
        rating = dict(day='2026-03-29', rating='Da', reason='Uvjeti')
        body = dict(revision=0, answers={'991': rating})
        self.assertEqual(self.client.put(path, json=body).json()['revision'], 1)
        self.assertEqual(second.get(path).json()['answers'], body['answers'])
        self.assertEqual(second.put(path, json=dict(revision=0, answers={})).status_code, 409)
        self.assertEqual(second.put(path, json=dict(revision=1, answers={})).json()['revision'], 2)
        self.assertEqual(self.client.get(path).json()['answers'], {})
        self.assertFalse(self.file.exists())
        self.assertFalse(self.archive.exists())

    def test_feedback_validation_and_corruption(self):
        path = '/api/analytics/run-feedback'
        rating = dict(rating='Ne', reason='')
        for key, extra in [('name', {}), ('7', dict(day='2026-02-31')), ('7', dict(day='2026-03-31')),
                           ('7', dict(reason='free text')), ('7', dict(other=True))]:
            body = dict(revision=0, answers={key: {**rating, **extra}})
            self.assertEqual(self.client.put(path, json=body).status_code, 422)
        body = dict(revision=0, answers={'7': rating})
        self.assertEqual(self.client.put(path, json=body, headers={'sec-fetch-site':'cross-site'}).status_code, 403)
        target = self.root / 'test.sqlite3-run-feedback.json'
        target.write_bytes(b'{')
        self.assertGreaterEqual(self.client.put(path, json=body).status_code, 400)
        self.assertEqual(target.read_bytes(), b'{')

    def test_run_snapshot_only_reuses_same_activity_and_kind_per_request(self):
        from studio_analytics.run_performance import _RunSnapshot
        calls = []
        def read(row, kind):
            calls.append(kind)
            return {}
        store = SimpleNamespace(read=read)
        snapshot = _RunSnapshot(store)
        run = dict(date='2026-03-29', id='991')
        snapshot.read(run)
        snapshot.read(dict(run))
        snapshot.read(run, 'events')
        snapshot.read(dict(run, id='992'))
        _RunSnapshot(store).read(run)
        self.assertEqual(calls, ['metrics', 'events', 'metrics', 'metrics'])

    def save(self, *questions, revision=0, **kwargs):
        return self.client.put(URL, json=dict(revision=revision, questions=questions), **kwargs)

    def test_persistence_round_trip_delete_and_stale_device(self):
        response = self.client.get(URL)
        self.assertEqual(response.json(), dict(ok=True, questions=[], revision=0))
        self.assertEqual(response.headers['cache-control'], 'private, no-store')
        self.assertFalse(self.file.exists())
        first = self.save(saved(), saved('rest', treadmill=True))
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.headers['cache-control'], 'private, no-store')
        self.assertEqual(first.json(), dict(ok=True, questions=[saved(), saved('rest', treadmill=True)], revision=1))
        self.assertEqual(self.save(saved(), saved('rest', treadmill=True), revision=1).json(), first.json())
        self.assertEqual(self.save(saved('effort')).status_code, 409)
        api = FastAPI()
        api.include_router(create_router(self.core))
        with TestClient(api) as other:
            self.assertEqual(other.get(URL).json(), first.json())
        self.assertEqual(self.save(revision=1).json(), dict(ok=True, questions=[], revision=2))
        self.assertEqual(self.save(saved()).status_code, 409)
        self.assertEqual(json.loads(self.file.read_bytes()), dict(questions=[], revision=2))
        self.assertFalse(self.archive.exists())

    def test_concurrent_devices_cannot_silently_overwrite_one_another(self):
        ready = Barrier(2)

        def update(kind):
            ready.wait(timeout=10)
            return self.save(saved(kind))

        with ThreadPoolExecutor(max_workers=2) as workers:
            responses = list(workers.map(update, ['sleep', 'wind']))
        self.assertCountEqual([r.status_code for r in responses], [200, 409])
        winner = next(r for r in responses if r.status_code == 200)
        self.assertEqual(winner.json()['revision'], 1)
        self.assertEqual(self.client.get(URL).json(), winner.json())

    def test_section_weather_must_be_separately_authorized(self):
        section=dict(offsetMeters=200,lengthMeters=1000,sameRoute=False,weatherConsent=True)
        for q in ['carbs','drift']:
            self.assertEqual(self.save(saved(q,section=section)).status_code,422)
        self.assertEqual(self.save(saved('heat',section=section),saved('wind',section=section)).status_code,200)

    def test_section_tracks_exact_integer_distance_and_selected_profile(self):
        first = dict(offsetMeters=0, lengthMeters=3000, sameRoute=False)
        second = dict(offsetMeters=1000, lengthMeters=2000, sameRoute=True)
        filters = {**saved()['filters'], 'profile': True}
        questions = [saved(), saved(section=first, filters=filters), saved(section=second)]
        result = self.save(*questions)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.client.get(URL).json()['questions'], questions)
        self.assertNotIn('section', result.json()['questions'][0])
        for field in [dict(offsetMeters=-1), dict(lengthMeters=999), dict(sameRoute=1),
                      dict(lengthMeters=500001), dict(offsetMeters=1000.5), dict(lengthMeters=True),
                      dict(idealPulse=130)]:
            self.assertEqual(self.save(saved(section={**first, **field}), revision=1).status_code, 422)
        for item in [saved('heat', section=first), saved('wind', section=first), saved('drift', section=first),
                     saved(treadmill=True, section=first), saved(section=first, filters={**filters,'weather': True})]:
            self.assertEqual(self.save(item, revision=1).status_code, 422)
        self.assertEqual(self.client.get(URL).json()['questions'], questions)

    def test_allowlist_and_wrong_origins(self):
        for invalid in [saved('other'), saved(day='2026-03-31'), saved(day='2026-02-29'),
                        saved(id='0'), saved(id='A'), saved(id=99), saved(hrv=77),
                        saved('wind', treadmill=True), saved('drift', treadmill=True),
                        saved('hrv', treadmill=1)]:
            self.assertEqual(self.save(invalid).status_code, 422)
        for patch_fields in [dict(metric='sleep'), dict(exposure=0), dict(exposure=True), dict(meal='note'),
                             dict(allowUnknown=True), dict(sleep='yes'), dict(carbs=350)]:
            invalid = saved(filters={**saved()['filters'], **patch_fields})
            self.assertEqual(self.save(invalid).status_code, 422)
        self.assertEqual(self.save(saved(), saved()).status_code, 422)
        self.assertEqual(self.save(*(saved(id=str(i+1)) for i in range(13))).status_code, 422)
        self.assertEqual(self.save(saved(), revision=False).status_code, 422)
        self.assertEqual(self.save(saved(), headers={'Sec-Fetch-Site': 'cross-site'}).status_code, 403)
        self.assertFalse(self.file.exists())
        keys = ['carbs', 'sleep', 'load', 'heat', 'wind', 'hrv', 'rest', 'effort', 'drift']
        self.assertEqual(self.save(*(saved(k) for k in keys)).status_code, 200)

    def test_bad_file_and_interrupted_replace_keep_existing_preferences(self):
        self.save(saved())
        before = self.file.read_bytes()
        with patch('studio_analytics.run_tracking.os.replace', side_effect=PermissionError()):
            self.assertEqual(self.save(saved('effort'), revision=1).status_code, 503)
        self.assertEqual(self.file.read_bytes(), before)
        self.assertEqual(list(self.root.iterdir()), [self.file])
        self.file.write_bytes(b'{"broken":true}')
        self.assertEqual(self.client.get(URL).status_code, 503)
        self.assertEqual(self.save(saved()).status_code, 503)
        self.assertEqual(self.file.read_bytes(), b'{"broken":true}')

    def test_file_never_exposed_as_a_dashboard_asset(self):
        import app
        self.assertEqual(self.save(saved()).status_code, 200)
        with patch.object(app.core, 'ROOT', self.root):
            with self.assertRaises(HTTPException) as result:
                app.static_asset(self.file.name)
            self.assertEqual(result.exception.status_code, 404)
        for asset_root in ('dist', 'public'):
            folder = self.root / asset_root
            folder.mkdir()
            self.core.ARCHIVE_PATH = folder / 'test.sqlite3'
            self.assertEqual(self.save(saved()).status_code, 503)
            self.assertEqual(self.client.get(URL).status_code, 503)
            self.assertFalse(list(folder.iterdir()))
