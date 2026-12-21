"""Links to a neighbouring calendar day must follow recorded runs across a week edge."""
from datetime import timedelta
import unittest

from test_overview_week import D, DAY, plan, activity


class BoundaryLinkTests(unittest.TestCase):
    def make(self, reverse=False, meters=5000, partial=False):
        from test_overview_week import WeekTests
        h = WeekTests()
        h.setUp()
        self.addCleanup(h.doCleanups)
        # Both views are in the past so manual linking is possible in either direction.
        plan_day, run_day, displayed = (-1, -2, -8) if reverse else (-7, -6, -6)
        window = D + displayed * DAY
        plan_window = D + (plan_day - 2) * DAY
        p = plan('q-edge', 5, plan_day, 'QA boundary run')
        bounds = [{**plan('early', None, -8), 'isRun': False}, plan('last', 9, 7)]
        h.schedule(*bounds, p)
        h.activities(activity('501', meters, 1800, run_day), activity('302', 3000, 900, -4), partial=partial)
        def original():
            return next(p for day in h.fetch(plan_window)['days'] for p in day['plans'] if p['title']=='QA boundary run')
        def viewed():
            return h.fetch(window)
        def rows():
            return {a['id']: a for day in viewed()['days'] for a in day['activities']}
        return h, p, bounds, original, viewed, rows, plan_window

    def test_both_window_edges_preserve_amount_date_and_control(self):
        for reverse in [False, True]:
            with self.subTest(reverse=reverse):
                h, _, _, original, viewed, rows, alt = self.make(reverse)
                before=viewed()
                self.assertFalse(rows()['501'].get('linkedToAdjacentPlan', False))
                h.change(original(), '501', start=alt)
                self.assertEqual(original()['link']['state'],'confirmed')
                after=viewed()
                self.assertEqual(before['totals'],after['totals'])
                self.assertEqual(after['totals']['actualKm'],8)
                self.assertEqual(after['totals']['planned'],0)
                self.assertFalse(any(day['plans'] for day in after['days']))
                self.assertIs(rows()['501'].get('linkedToAdjacentPlan'),True)
                self.assertNotIn('linkedToAdjacentPlan',rows()['302'])
                h.change(original(), '501', action='revoke', start=alt)
                self.assertNotIn('linkedToAdjacentPlan',rows()['501'])

    def test_unknown_distance_and_partial_do_not_become_complete(self):
        h,_,_,original,viewed,rows,alt=self.make(meters=None, partial=True)
        before=viewed()['totals']
        h.change(original(),'501', start=alt)
        self.assertTrue(viewed()['totals']['partial'])
        self.assertIsNone(rows()['501']['distanceMeters'])
        self.assertEqual(before,viewed()['totals'])
        self.assertIs(rows()['501'].get('linkedToAdjacentPlan'),True)

    def test_explicit_cancellation_or_revision_clears_boundary_classification(self):
        for cancel in [False,True]:
            with self.subTest(cancel=cancel):
                h,p,bounds,original,viewed,rows,alt=self.make()
                h.change(original(),'501',start=alt)
                self.assertIs(rows()['501'].get('linkedToAdjacentPlan'),True)
                from test_overview_week import NOW
                h.schedule(*bounds,{**p,**({'cancelled':True} if cancel else {'distanceKm':6, 'title':'QA revised plan'})},now=NOW+timedelta(minutes=1))
                self.assertNotIn('linkedToAdjacentPlan',rows()['501'])
                self.assertEqual(viewed()['totals']['actualKm'],8)

