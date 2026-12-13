"""Use synthetic, already timed track legs. No file archive or network is needed."""
import unittest
from contextlib import contextmanager
from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from studio_analytics.routes import create_router
from studio_analytics.run_section_sources import SectionReader
from studio_analytics.run_track import Leg


def run(day, *, metres=6000, purpose='easy', role='easy'):
    return dict(id=str(day), date=f'2026-03-{day:02d}', type='running', intent=purpose,
                distanceMeters=metres, avgHeartRate=178, elevationGain=25, paceSecondsPerKm=201,
                reason=None, blocks=[dict(startMeters=0, endMeters=metres, kind=role)] if role else [],
                food=[dict(entries=1, complete=True, carbs=190, estimated=False)])


class FollowupSectionTests(unittest.TestCase):
    def setUp(self):
        self.fetches = []
        self.failed = set()
        self.anchor = run(3, metres=12000)
        self.runs = [run(day) for day in range(4, 11)]
        self.locked = False

        @contextmanager
        def db():
            self.locked = True
            try:
                yield SimpleNamespace(in_transaction=True)
            finally:
                self.locked = False

        def report(_db, day, key, days, today, indoor, *, followups):
            self.assertTrue(self.locked and followups)
            self.assertEqual(key, self.anchor['id'])
            return dict(ok=True, day=str(day), days=days, anchor=self.anchor, candidates=self.runs)

        self.core = SimpleNamespace(archive_connection=db, iso_today=lambda: date(2026, 3, 31),
                                    safe_call=lambda *_: {})
        self.enterContext(patch('studio_analytics.run_tracking.run_evidence', side_effect=report))
        self.enterContext(patch.object(SectionReader, '_fetch', side_effect=self.fetch))
        api = FastAPI()
        api.include_router(create_router(self.core, detail_paths=lambda _: {}))
        self.client = self.enterContext(TestClient(api))

    def fetch(self, r):
        self.assertFalse(self.locked)
        self.fetches.append(r['id'])
        if r['id'] in self.failed:
            return None
        # A distinct first kilometre catches substitution of a fastest or first
        # interval for the saved 1–3 km. Alter route and profile independently.
        latitude = 12.01 if r['id']=='5' else 12
        rise = -1 if r['id']=='6' else 1
        elapsed = 0
        legs = []
        for at in range(0, r['distanceMeters'], 50):
            dt = 10 if at < 1000 else 15
            legs.append(Leg(at//1000+1, elapsed, elapsed+dt, 50, 90, latitude, 14+at/110000,
                            180 if at < 1000 else 125, max(0, rise), at, rise))
            elapsed += dt
        return dict(legs=tuple(legs))

    def get(self, **params):
        query = dict(day=self.anchor['date'], activityId=self.anchor['id'], end='2026-03-31',
                     offsetMeters=1000, lengthMeters=2000)
        query.update(params)
        return self.client.get('/api/analytics/run-followups',
                               params={k:v for k,v in query.items() if v is not None})

    def test_section_weather_is_bounded_and_opt_in(self):
        with patch('studio_analytics.run_section_weather.conditions',return_value=dict(temp=0,head=-2)) as air:
            self.get()
            air.assert_not_called()
            self.assertEqual(self.get(sectionWeather=True,offsetMeters=None,lengthMeters=None).status_code,422)
            data=self.get(sectionWeather=True).json()
            self.assertEqual(data['anchor']['section']['weather'],dict(temp=0,head=-2))
            self.assertLessEqual(air.call_count,6)
            self.assertNotIn('weather',self.get().json()['anchor']['section'])

    def test_exact_window_shorter_total_no_whole_averages_and_batch_cache(self):
        response = self.get()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['cache-control'], 'private, no-store')
        report = response.json()
        self.assertEqual(report['section']['nextBatch'], 1)
        self.assertTrue(report['section']['partial'])
        self.assertCountEqual(self.fetches, ['3','4','5','6','7','8'])
        self.assertEqual(report['anchor']['section']['totalMeters'], 12000)
        for item in [report['anchor'], *report['candidates'][:5]]:
            self.assertEqual((item['distanceMeters'], item['avgHeartRate'], item['paceSecondsPerKm']),
                             (2000, 125, 300))
        first, second, third = report['candidates'][:3]
        self.assertTrue(first['section']['sameRoute'])
        self.assertTrue(first['section']['roleConfirmed'])
        self.assertFalse(second['section']['sameRoute'])
        self.assertFalse(third['section']['similarProfile'])
        for candidate in report['candidates'][5:]:
            self.assertEqual(candidate['reason'], 'sectionPending')
            self.assertIsNone(candidate['avgHeartRate'])
            self.assertIsNone(candidate['paceSecondsPerKm'])
        done = self.get(batch=1).json()
        self.assertEqual(done['section']['measuredRuns'], 7)
        self.assertFalse(done['section']['partial'])
        self.assertIsNone(done['section']['nextBatch'])
        self.get(batch=0)
        self.assertEqual(len(self.fetches), 8)

    def test_missing_purpose_and_insufficient_length_do_not_fetch(self):
        self.runs = [run(1), run(3), run(4, purpose='tempo'), run(5, purpose='undecided'),
                     run(7, metres=2000)]
        response = self.get().json()
        self.assertEqual([row['reason'] for row in response['candidates']],
                         ['purpose', 'unknownPurpose', 'sectionShort'])
        self.assertIsNone(response['anchor']['paceSecondsPerKm'])
        self.assertEqual(self.fetches, [])
        self.anchor['intent'] = 'undecided'
        self.runs = [run(4)]
        response = self.get().json()
        self.assertEqual(response['anchor']['reason'], 'unknownPurpose')
        self.assertEqual(self.fetches, [])

    def test_missing_role_unverified_and_retry_of_only_broken_trace(self):
        self.runs = [run(4, role=None), run(5), run(6, role='warmup')]
        self.failed.add('5')
        report = self.get().json()
        self.assertIsNone(report['candidates'][0]['section']['roleConfirmed'])
        self.assertIsNone(report['candidates'][1]['avgHeartRate'])
        self.assertEqual(report['candidates'][2]['reason'], 'sectionRole')
        self.assertEqual(report['section']['retryBatch'], 0)
        self.failed.clear()
        later = self.get(batch=0).json()
        self.assertEqual(later['candidates'][1]['avgHeartRate'], 125)
        self.assertCountEqual(self.fetches, ['3','4','5','5','6'])
        self.assertIsNone(later['section']['retryBatch'])

    def test_invalid_ranges_and_incompatible_options_rejected_before_fetch(self):
        for args in [dict(offsetMeters=None), dict(lengthMeters=None), dict(lengthMeters=800),
                     dict(offsetMeters=-1), dict(lengthMeters=11500), dict(treadmill=True),
                     dict(batch=2), dict(batch=-1), dict(batch=1, lengthMeters=None, offsetMeters=None)]:
            self.assertEqual(self.get(**args).status_code, 422)
        whole = self.get(offsetMeters=None, lengthMeters=None).json()
        self.assertNotIn('section', whole)
        self.assertEqual(whole['anchor']['avgHeartRate'], 178)
        self.assertEqual(self.fetches, [])

    def test_missing_reader_never_falls_back_to_whole_run(self):
        offline = FastAPI()
        offline.include_router(create_router(self.core))
        with TestClient(offline) as unavailable:
            response = unavailable.get('/api/analytics/run-followups', params={
                'day':self.anchor['date'], 'activityId':self.anchor['id'], 'end':'2026-03-31',
                'offsetMeters':0, 'lengthMeters':3000})
            self.assertEqual(response.status_code, 503)
            self.assertNotIn('avgHeartRate', response.text)
