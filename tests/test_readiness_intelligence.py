import unittest
from datetime import datetime, timezone

from scripts.readiness_intelligence import clean, plan_item, timeline


def stamp(time):
    return datetime.fromisoformat('2026-10-19T' + time)


def run(ident):
    return dict(id=ident, date="2026-10-19T05:30:00", type="running", isRun=True,
                elapsedSeconds=1800, durationSeconds=1780, distanceMeters=5000)


class TimelineTest(unittest.TestCase):
    def test_post_activity_is_unique_and_time_bounded(self):
        for time, after, expected in [('06:00:00', True, 1), ('06:03:00', True, 1),
                                      ('06:03:01', True, None), ('06:00:15', False, None),
                                      ('05:59:30', True, None)]:
            times = [(stamp('05:15:00'), False), (stamp(time), after)]
            item, = timeline([run('1')], times, timezone.utc)
            self.assertEqual(item['before'], 0)
            self.assertEqual(item['after'], expected)

    def test_overlapping_activities_do_not_share_an_end(self):
        activities = [run('1'), run('2')]
        times = [(stamp('06:00:21'), True)]
        results = timeline(activities, times, timezone.utc)
        self.assertTrue(all(a['before'] is None and a['after'] is None for a in results))
        item, = timeline([run('1')], times * 2, timezone.utc)
        self.assertIsNone(item['after'])

    def test_preserve_link_basis_omit_identifiers_and_separate_plan(self):
        for state, basis, expected in [('matched', 'report', 'report'), ('matched', None, 'distance'),
                                       ('confirmed', None, 'confirmed'), ('revoked', None, 'revoked')]:
            p = dict(title="Trening", distanceKm=6, description='Opis https://club.runna.com/private',
                     link=dict(state=state, basis=basis, activityId='12345'))
            item = plan_item(p, [run('12345')])
            self.assertEqual(item['match'], expected)
            self.assertEqual(item['activity'], None if state == 'revoked' else 0)
            self.assertEqual(item['km'], 6)
            self.assertNotIn('private', str(item))
            self.assertNotIn('12345', str(item))
            self.assertIsNone(plan_item(p, [run('12345')], future=True)['activity'])
        self.assertEqual(clean('Upute 📲 View in the Runna app'), 'Upute')
