"""One scheduled Runna UID can carry a measured finish without replacing its plan."""
import unittest
from unittest.mock import patch
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

import test_overview_week as fx
from studio_analytics import overview_week as week


class SameUidReportTests(unittest.TestCase):
    def setUp(self):
        self.fx = fx.WeekTests(); self.fx.setUp()
        self.addCleanup(self.fx.doCleanups)
        class Clock(fx.datetime):
            @classmethod
            def now(cls, tz=None):
                return fx.NOW.astimezone(tz) if tz else fx.NOW.replace(tzinfo=None)
        self.enterContext(patch.object(fx.core, 'iso_today', return_value=fx.D))
        self.enterContext(patch.object(week, 'datetime', Clock))
        app = FastAPI(); router = APIRouter(prefix='/api/analytics')
        week.register_week(router, fx.core); app.include_router(router)
        self.http = self.enterContext(TestClient(app))
        self.plan = dict(fx.scheduled('tempo', title='Synthetic tempo', km=12), title='Synthetic tempo')
        self.report = {**fx.reported('tempo', title='Synthetic tempo'), 'start': f'{fx.D}T07:30:00+01:00'}
        self.fx.schedule(self.plan)
        self.fx.activities(fx.activity('100'), {**fx.activity('1200', 12000, 3600), 'date': f'{fx.D} 12:00:00'})

    def rows(self):
        res = self.http.get('/api/analytics/overview-week', params={'start': str(fx.D)})
        self.assertEqual(res.status_code, 200); return res.json()['days'][0]['plans']

    def decide(self, p, id, action='confirm'):
        res = self.http.post('/api/analytics/overview-links', json=dict(start=str(fx.D),
            planId=p['id'], revision=p['revision'], expectedVersion=p['link']['version'],
            activityId=id, action=action))
        self.assertEqual(res.status_code, 200); return res.json()['days'][0]['plans'][0]

    def test_exact_result_beats_distance_without_revising_the_prescription(self):
        old, = self.rows(); self.assertEqual(old['link']['activityId'], '1200')
        for event in (self.report, self.report, self.plan):
            self.fx.schedule(event)
            p, = self.rows()
            self.assertEqual((p['revision'], p['distanceKm'], p['start'], p['durationRangeSeconds']),
                (old['revision'], 12, old['start'], [1800, 2100]))
            self.assertFalse(any(k.startswith('_') for k in p))
            self.assertEqual((p['link']['activityId'], p['link'].get('basis')), ('100', 'report'))

    def test_local_fallback_key_is_not_a_proven_shared_source_uid(self):
        title = 'Unkeyed tempo'
        original = {**self.plan, 'uid':None, 'title':title, 'allDay':False, 'start':self.report['start']}
        self.fx.schedule(original)
        self.fx.schedule({**self.report,'uid':None,'title':title})
        p, = self.rows(); self.assertNotEqual(p['link'].get('basis'),'report')
        self.assertEqual(p['link']['activityId'], '1200')

    def test_existing_manual_choice_and_revoke_take_precedence(self):
        p, = self.rows(); self.decide(p, '1200')
        self.fx.schedule(self.report)
        p, = self.rows(); self.assertEqual((p['link']['state'],p['link']['activityId']),('confirmed','1200'))
        self.decide(p, '1200','revoke'); self.fx.schedule(self.report)
        p, = self.rows(); self.assertEqual(p['link']['state'],'revoked')

    def test_unrelated_or_incomplete_header_does_not_override_real_distances(self):
        for r in ({**self.report,'title':'Unrelated event'},
                  {**self.report,'description':self.report['description'].replace('38:40','not available')},
                  {**self.report,'start':str(fx.D)+'T07:30:01+01:00'}):
            self.fx.schedule(r)
            p, = self.rows(); self.assertEqual((p['link']['activityId'],p['link'].get('basis')),('1200',None))

    def test_repeated_result_cannot_resurrect_cancelled_or_move_real_plan(self):
        self.fx.schedule(self.report); self.fx.schedule({**self.plan,'cancelled':True})
        self.assertEqual(self.rows(), [])
        self.fx.schedule(self.report); self.assertEqual(self.rows(), [])
        self.fx.schedule({**self.plan,'sequence':1,'distanceKm':14})
        p, = self.rows(); self.assertEqual(p['distanceKm'],14)
        self.assertNotEqual(p['link'].get('basis'),'report')

    def test_two_report_sources_must_agree_and_never_steal_another_manual_choice(self):
        self.fx.schedule(self.report)
        self.fx.schedule({**self.report,'uid':'result-copy'})
        p, = self.rows(); self.assertEqual((p['link']['activityId'],p['link'].get('basis')),('100','report'))
        other={**self.report,'uid':'result-copy','start':f'{fx.D}T12:00:00+01:00',
               'description':self.report['description'].replace('7.22km','12.00km').replace('38:40','1:00:00')}
        self.fx.schedule(other);p, = self.rows();self.assertEqual(p['link']['state'],'needsReview')
        self.assertEqual(set(p['link']['candidates']),{'100','1200'})
        p=self.decide(p,'100'); self.assertEqual((p['link']['activityId'],p['link']['state']),('100','confirmed'))
        self.assertNotIn('basis',p['link'])

    def test_stale_sequence_and_changed_prescription_do_not_reclaim_evidence(self):
        self.fx.schedule({**self.plan, 'sequence':2})
        self.fx.schedule({**self.report, 'sequence':1})
        p, = self.rows(); self.assertNotEqual(p['link'].get('basis'),'report')
        self.fx.schedule({**self.report, 'sequence':2})
        p, = self.rows(); self.assertEqual(p['link'].get('basis'),'report')
        self.fx.schedule({**self.report, 'sequence':4})
        self.fx.schedule({**self.report, 'sequence':3, 'start':f'{fx.D}T09:30:00+01:00'})
        p, = self.rows(); self.assertEqual(p['link']['activityId'], '100')
        self.fx.schedule({**self.plan, 'sequence':5, 'distanceKm':14})
        p, = self.rows(); self.assertEqual(p['distanceKm'],14)
        self.assertNotEqual(p['link'].get('basis'),'report')
