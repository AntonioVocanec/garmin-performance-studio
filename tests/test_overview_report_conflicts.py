"""One weak distance match must not consume a disputed exact Runna report candidate."""
from datetime import datetime
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import app
import server
from studio_analytics import overview_week
import test_overview_week as fx


class CalendarClaimTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fx.WeekTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return fx.NOW.astimezone(tz) if tz else fx.NOW.replace(tzinfo=None)
        self.enterContext(patch.object(server, 'iso_today', lambda: fx.D))
        self.enterContext(patch.object(overview_week, 'datetime', Clock))
        self.client = TestClient(app.app)
        self.addCleanup(self.client.close)
        self.start = str(fx.D - 6 * fx.DAY)
        self.rest = {**fx.plan('rest', None, -6), 'isRun': False}
        self.report_a = self.fixture.exact_report()
        self.report_b = {**fx.reported('reportb', title='Different tempo'), 'start': self.report_a['start']}
        self.distance = fx.plan('distance', 7.22, title='Evening distance only')
        self.separate = fx.plan('separate', 12, title='Separate twelve')
        self.run = fx.activity('100')
        self.other = {**fx.activity('1200', 12000, 3600), 'date': f'{fx.D} 12:00:00'}

    def plans(self):
        response = self.client.get('/api/analytics/overview-week', params={'start': self.start})
        self.assertEqual(response.status_code, 200)
        return {p['title']: p for p in response.json()['days'][-1]['plans']}

    def write(self, plan, action, activity='100'):
        response = self.client.post('/api/analytics/overview-links', json=dict(
            start=self.start, planId=plan['id'], revision=plan['revision'], activityId=activity,
            expectedVersion=plan['link']['version'], action=action))
        self.assertEqual(response.status_code, 200)

    def test_conflicting_reports_block_third_distance_only_choice_but_not_manual_or_independent(self):
        self.fixture.schedule(self.rest, self.report_a, self.report_b, self.distance, self.separate)
        self.fixture.activities(self.run, self.other)
        p = self.plans()
        for title in (self.report_a['title'], self.report_b['title'], self.distance['title']):
            self.assertEqual((p[title]['link']['state'], p[title]['link']['activityId']), ('needsReview', None))
            self.assertIn('100', p[title]['link']['candidates'])
        other = self.separate['title']
        self.assertEqual((p[other]['link']['state'], p[other]['link']['activityId']), ('matched', '1200'))
        self.write(p[self.distance['title']], 'confirm')
        p = self.plans()
        self.assertEqual((p[self.distance['title']]['link']['state'], p[self.distance['title']]['link']['activityId']), ('confirmed', '100'))
        self.assertNotIn('100', p[self.report_a['title']]['link']['candidates'])
        self.assertEqual(p[other]['link']['activityId'], '1200')
        self.write(p[self.distance['title']], 'revoke')
        p = self.plans()
        self.assertEqual(p[self.distance['title']]['link']['state'], 'revoked')
        self.assertIn('100', p[self.report_a['title']]['link']['candidates'])
        self.assertEqual(p[other]['link']['activityId'], '1200')

    def test_one_report_with_two_close_witnesses_protects_both_not_the_unrelated_run(self):
        self.fixture.schedule(self.rest, self.report_a, self.distance, self.separate)
        self.fixture.activities({**self.run, 'distanceMeters': 7216}, {**self.run, 'id': '101', 'distanceMeters': 7221}, self.other)
        p = self.plans()
        for key in (self.report_a['title'], self.distance['title']):
            self.assertEqual((p[key]['link']['state'], p[key]['link']['activityId']), ('needsReview', None))
            self.assertTrue({'100', '101'} <= set(p[key]['link']['candidates']))
        self.assertEqual(p[self.separate['title']]['link']['activityId'], '1200')
        self.write(p[self.report_a['title']], 'confirm', '100')
        p = self.plans()
        self.assertEqual(p[self.report_a['title']]['link']['state'], 'confirmed')
        self.assertEqual((p[self.distance['title']]['link']['state'], p[self.distance['title']]['link']['activityId']), ('matched', '101'))

    def test_single_report_and_no_report_keep_existing_distinct_precedence(self):
        self.fixture.schedule(self.rest, self.report_a, self.distance, self.separate)
        self.fixture.activities(self.run, self.other)
        p = self.plans()
        self.assertEqual((p[self.report_a['title']]['link']['basis'], p[self.report_a['title']]['link']['activityId']), ('report', '100'))
        self.assertIsNone(p[self.distance['title']]['link']['activityId'])
        self.assertEqual(p[self.separate['title']]['link']['activityId'], '1200')
    def test_no_exact_report_does_not_remove_ordinary_distance_candidate(self):
        self.fixture.schedule(self.rest, self.distance, self.separate)
        self.fixture.activities(self.run, self.other)
        p = self.plans()
        self.assertEqual((p[self.distance['title']]['link']['state'], p[self.distance['title']]['link']['activityId']), ('matched', '100'))
        self.assertEqual(p[self.separate['title']]['link']['activityId'], '1200')


    def test_dispute_only_blocks_its_witness_not_a_credible_other_time(self):
        self.fixture.schedule(self.rest, self.report_a, self.report_b, self.distance, self.separate)
        evening = {**self.run, 'id': '101', 'date': f'{fx.D} 19:00:00', 'distanceMeters': 7221}
        self.fixture.activities(self.run, evening, self.other)
        p = self.plans()
        self.assertEqual(p[self.distance['title']]['link']['activityId'], '101')
        self.assertEqual(p[self.separate['title']]['link']['activityId'], '1200')
        self.assertIn('100', p[self.report_a['title']]['link']['candidates'])

    def test_a_report_with_no_exact_candidate_does_not_block_ordinary_matching(self):
        self.fixture.schedule(self.rest, self.report_a, self.report_b, self.distance, self.separate)
        self.fixture.activities({**self.run, 'date': f'{fx.D} 19:00:00'}, self.other)
        p = self.plans()
        self.assertEqual(p[self.distance['title']]['link']['activityId'], '100')
        self.assertEqual(p[self.separate['title']]['link']['activityId'], '1200')
