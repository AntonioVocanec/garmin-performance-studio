"""Only definite future/current timed plans can disappear implicitly from a complete calendar."""
from contextlib import closing
from datetime import datetime
import sqlite3
import unittest

from server import _migration_1, parse_runna_ical
from studio_analytics.overview_calendar import install, observe_plans


class CalendarOmissionInstantTests(unittest.TestCase):
    def assert_omission(self, begin, observed, keep, *, complete=True, cancel=False, legacy=None):
        day = observed[:10]
        def feed(cancelled=False):
            parts = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:qa-omission-instant',
                     ('DTSTART;VALUE=DATE:' if len(begin) == 8 else 'DTSTART:') + begin,
                     'SUMMARY:QA Run 7 km', 'SEQUENCE:' + ('2' if cancelled else '1')]
            if cancelled:
                parts.append('STATUS:CANCELLED')
            return '\r\n'.join(parts + ['END:VEVENT', 'END:VCALENDAR'])
        now = datetime.fromisoformat(observed)
        with closing(sqlite3.connect(':memory:')) as db:
            _migration_1(db)
            install(db)
            event = parse_runna_ical(feed(), now=now, for_archive=True)['_overviewEvents'][0]
            self.assertEqual(event['date'], day)
            if legacy is not None:
                event['start'] = legacy
            observe_plans(db, [event], observed)
            key, rev = db.execute('SELECT plan_id,revision FROM overview_plan_history WHERE current=1').fetchone()
            db.execute("INSERT INTO overview_link_history VALUES(?,?,?,1,'confirm',?,1)",
                       (key, rev, '5911', observed))
            later = parse_runna_ical(feed(True), now=now, for_archive=True)['_overviewEvents'] if cancel else []
            observe_plans(db, later, observed, snapshot=True, complete=complete)
            self.assertEqual(db.execute('SELECT removed FROM overview_plan_history WHERE current=1').fetchone(),
                             (int(not keep),))
            self.assertEqual(db.execute('SELECT current FROM overview_link_history WHERE revision=?', (rev,)).fetchone(),
                             (int(keep),))

    def test_completed_and_future_in_the_repeated_hour_follow_absolute_time(self):
        for start, now, keep in [('20261025T004500Z','2026-10-25T02:15:00+01:00',True),
                                 ('20261025T011500Z','2026-10-25T02:45:00+02:00',False),
                                 ('20261025T003000Z','2026-10-25T02:30:00+01:00',True),
                                 ('20261025T013000Z','2026-10-25T02:30:00+02:00',False)]:
            with self.subTest(start=start, now=now):
                self.assert_omission(start, now, keep)

    def test_existing_spring_winter_partial_cancellation_and_all_day_rules(self):
        for start, now, keep in [('20260329T005000Z','2026-03-29T03:05:00+02:00',True),
                                 ('20260329T010500Z','2026-03-29T01:50:00+01:00',False),
                                 ('20261216T060000Z','2026-12-16T08:00:00+01:00',True),
                                 ('20261216T070000Z','2026-12-16T08:00:00+01:00',False),
                                 ('20261216','2026-12-16T08:00:00+01:00',False)]:
            with self.subTest(start=start):
                self.assert_omission(start, now, keep)
        self.assert_omission('20261025T004500Z','2026-10-25T02:15:00+01:00',False,cancel=True)
        self.assert_omission('20261025T011500Z','2026-10-25T02:45:00+02:00',True,complete=False)

    def test_implicit_omission_cannot_guess_ambiguous_or_unparseable_instants(self):
        for raw in ('2026-10-25T02:45:00', '', 'not-a-timestamp'):
            with self.subTest(raw=raw):
                self.assert_omission('20261025T004500Z', '2026-10-25T02:15:00+01:00', True,legacy=raw)
