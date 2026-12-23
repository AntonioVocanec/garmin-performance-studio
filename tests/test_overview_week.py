"""Isolated Overview end-to-end contracts. No real Garmin or Runna I/O."""
import json
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient

import server as core
from studio_analytics.health import store_activities
from studio_analytics.overview_calendar import observe_plans
from studio_analytics.overview_runna import is_report
from studio_analytics.overview_week import WeekDecision, read_week, register_week, save_link

DAY = timedelta(days=1)
D = date(2026, 12, 13)
NOW = datetime(2026, 12, 13, 16, 30, tzinfo=core.LOCAL_TZ)
LONG_ID = '12345678901234567890'


def plan(key='run', km=7, offset=0, title=None):
    day = str(D + offset * DAY)
    return dict(uid=key, date=day, start=f'{day}T08:30:00+01:00', allDay=False, isRun=True,
                title=title or f'Run {km} km', distanceKm=km, durationRangeSeconds=[1800, 2100])


def activity(ident=LONG_ID, meters=7220, duration=2320, offset=0, sport='running', **more):
    return dict(id=ident, date=f'{D + offset * DAY} 07:30:00', name='Ogledna aktivnost', type=sport,
                isRun=sport == 'running', distanceMeters=meters, durationSeconds=duration, **more)


def scheduled(key='scheduled', title='🏃 7km Easy Run', km=7):
    return {**plan(key, km, title=title+' • 7km'), 'allDay':True, 'start':str(D)+'T00:00:00+01:00'}


def reported(key='summary', title='🏃 7km Easy Run', text='7km easy run at a conversational pace'):
    return {**plan(key, None, title=title), 'durationSeconds':2320, 'durationRangeSeconds':None,
            'description':('📊 Summary: Distance: 7.22km Time: 38:40 Avg Pace: 5:21 /km\n'
                           '📋 Description: '+text+'\n♻️ Laps: 7.22 km @ 5:21 /km 📲 View in the Runna app:'),
            'runnaUrl':'https://club.runna.com/workouts/example', 'distanceStatus':'ambiguous'}


class WeekTests(unittest.TestCase):
    def setUp(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.multiple(core, ARCHIVE_PATH=tmp/'archive.sqlite3',
                                        BACKUP_DIR=tmp/'backups', _archive_schema_ready=False))
        core.initialize_archive()

    def schedule(self, *events, complete=True, now=NOW):
        with core.archive_connection() as db:
            observe_plans(db, events, now.isoformat(), snapshot=True, complete=complete)

    def activities(self, *items, partial=False, now=NOW):
        core.persist_activities(items)
        store_activities(core, items, dict(ok=True, partial=partial,
                         _fetchedAt=now.astimezone(timezone.utc).isoformat()), D - 8 * DAY, D)

    def fetch(self, start=D-6*DAY):
        with core.archive_connection() as db:
            return read_week(db, start, D, NOW)

    def change(self, previous, ident=LONG_ID, action='confirm', start=D-6*DAY):
        command = WeekDecision(start=start, planId=previous['id'], revision=previous['revision'],
                               activityId=ident, action=action, expectedVersion=previous['link']['version'])
        with core.archive_connection() as db:
            db.execute('BEGIN IMMEDIATE')
            return save_link(db, command, D, NOW)

    def seed(self, today=None, *extra):
        # Explicit rest at the start of the seven-day fixture proves feed coverage.
        self.schedule({**plan('rest', None, -6), 'isRun': False},
                      plan('a', 5, -5), plan('b', 6, -2), today or plan(),
                      plan('next', 20, 1), plan('last', 8, 7))
        self.activities(activity('1', 5120, 1710, -5), activity('2', 12000, 1800, -4, 'cycling'),
                        activity('3', 6260, 1930, -2), activity(), *extra)

    def exact_report(self, **fields):
        return {**reported(title='🏃 Tempo'), 'start':f'{D}T07:30:00+01:00', **fields}

    def test_exact_recorded_run_preserves_unknown_target_and_undo(self):
        self.seed(self.exact_report())
        row = self.fetch()['days'][-1]['plans'][0]
        self.assertIsNone(row['distanceKm'])
        self.assertEqual((row['link']['basis'], row['link']['activityId']), ('report', LONG_ID))
        self.change(row, action='revoke')
        self.assertEqual(self.fetch()['days'][-1]['plans'][0]['link']['state'], 'revoked')

    def test_original_target_retained_even_for_shorter_report(self):
        self.schedule(scheduled(title='🏃 Tempo', km=12), self.exact_report())
        self.activities(activity(meters=7216, duration=2320.8), activity('4', 12001))
        rows = self.fetch()['days'][-1]['plans']
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]['distanceKm'], rows[0]['link']['activityId']), (12, LONG_ID))

    def test_report_requires_all_three_values_and_an_unambiguous_run(self):
        self.seed(self.exact_report(), activity('4'))
        row = self.fetch()['days'][-1]['plans'][0]
        self.assertEqual(row['link']['state'], 'needsReview')
        self.change(row, '4')
        self.assertEqual(self.fetch()['days'][-1]['plans'][0]['link']['state'], 'confirmed')
        from studio_analytics.overview_runna import report_matches
        for changes in (dict(distanceMeters=7226), dict(durationSeconds=2322),
                        dict(date=f'{D} 07:30:01'), dict(date=str(D)), dict(durationSeconds=None)):
            self.assertFalse(report_matches(self.exact_report(), {**activity(), **changes}))
        self.assertFalse(report_matches(self.exact_report(start=f'{D}T07:30:00'), activity()))
        self.assertFalse(report_matches(self.exact_report(date='2026-10-25', start='2026-10-25T02:30:00+02:00'),
                                        {**activity(), 'date':'2026-10-25 02:30:00'}))

    def test_conflicting_reports_block_even_a_distance_match(self):
        self.schedule(self.exact_report(), {**reported('other'), 'start':f'{D}T07:30:00+01:00'})
        self.activities(activity())
        self.assertEqual([p['link']['state'] for p in self.fetch()['days'][-1]['plans']], ['needsReview']*2)

    def test_report_does_not_break_duplicate_title_tie(self):
        self.schedule(scheduled('a','🏃 Tempo'), scheduled('b','🏃 Tempo'), self.exact_report())
        self.activities(activity())
        self.assertEqual([p['link']['state'] for p in self.fetch()['days'][-1]['plans']], ['needsReview']*2)

    def test_week_duration_keeps_measured_zero_and_falls_back_only_for_missing_elapsed(self):
        app = FastAPI()
        router = APIRouter(prefix='/api/analytics')
        register_week(router, core)
        app.include_router(router)
        # Each past week has complete coverage and no overlapping activity IDs.
        cases = [
            ([(0, None)], 0, False),
            ([(0, 60)], 0, False),
            ([(None, 0)], 0, False),
            ([(None, None)], None, True),
            ([(None, 35)], 35, False),
            ([(90, 85)], 90, False),
            ([(0, None), (None, None)], 0, True),
            ([(0, None), (None, 35), (70, 65)], 105, False),
        ]
        for n, (times, expected, partial) in enumerate(cases, 1):
            start = D - (7*n) * DAY
            with core.archive_connection() as db:
                stamp = start.isoformat() + 'T09:00:00+01:00'
                for k in range(7):
                    day = str(start + k*DAY)
                    db.execute('INSERT INTO analytics_activity_coverage VALUES (?,?,?)', (day, 1, stamp))
                    db.execute('INSERT INTO overview_plan_coverage VALUES (?,?,?)', (day, stamp, 1))
                for i, (elapsed, duration) in enumerate(times):
                    ident = str(10*n + i)
                    db.execute('INSERT INTO activities(activity_id,activity_date,name,sport,is_run,duration_seconds) '
                               'VALUES (?,?,?,?,?,?)', (ident, str(start), 'Synthetic ride', 'cycling', 0, duration))
                    db.execute('INSERT INTO analytics_activity_snapshots VALUES (?,?,?)',
                               (ident, json.dumps(dict(date=stamp, elapsedSeconds=elapsed)), stamp))
            with self.subTest(times=times):
                with patch.object(core, 'iso_today', return_value=D), TestClient(app) as client:
                    response = client.get('/api/analytics/overview-week', params={'start': str(start)})
                self.assertEqual(response.status_code, 200)
                week = response.json()
                self.assertTrue(all(d['activityCoverage'] == 'complete' for d in week['days']))
                self.assertCountEqual([(a['elapsedSeconds'], a['durationSeconds'])
                                       for a in week['days'][0]['activities']], times)
                self.assertEqual(week['totals']['seconds'], expected)
                self.assertIs(week['totals']['partial'], partial)

    def test_calendar_has_exact_dates_and_seventh_future_day(self):
        self.seed()
        future = self.fetch(D+DAY)
        self.assertEqual(future['start'], '2026-12-14')
        self.assertEqual(future['end'], '2026-12-20')
        self.assertEqual([d['date'] for d in future['days']], [str(D+n*DAY) for n in range(1,8)])
        self.assertEqual(future['totals'], dict(plannedKm=28, actualKm=None, remainingKm=28, completed=0,
                                                planned=2, seconds=None, partial=False))
        for first in (date(2026,3,26), date(2026,10,23), date(2026,12,29), date(2028,2,26)):
            dates = self.fetch(first)['days']
            self.assertEqual([d['date'] for d in dates], [str(first + n * DAY) for n in range(7)])

    def test_all_sports_and_multiple_runs_count_only_once(self):
        self.seed(None, activity('4', 9000, 1230, sport='indoor_cycling'), activity())
        week = self.fetch()
        self.assertEqual(week['totals'], dict(plannedKm=18, actualKm=18.6, remainingKm=0, completed=3,
                                              planned=3, seconds=8990, partial=False))
        today = week['days'][-1]
        self.assertEqual(len(today['activities']), 2)
        self.assertEqual(today['plans'][0]['link']['state'], 'matched')
        self.assertEqual(today['plans'][0]['link']['activityId'], LONG_ID)
        self.assertTrue(all(isinstance(a['id'], str) for a in today['activities']))
        self.schedule(plan('a', 5, -5), plan('b', 6, -2), plan(), plan('second', 3))
        self.activities(activity('5', 3100, 950), activity(), activity('6', 0, 600, sport='sauna'))
        today = self.fetch()['days'][-1]
        by_km = {p['distanceKm']:p['link']['activityId'] for p in today['plans']}
        self.assertEqual(by_km, {7: LONG_ID, 3:'5'})

    def test_completed_calendar_details_are_not_a_new_prescription(self):
        sparse = {**scheduled(title='Tempo'), 'distanceKm': None, 'title': 'Tempo'}
        full = {**sparse, 'distanceKm': 7, 'description': 'Tempo session', 'durationSeconds': 2300}
        self.seed(sparse)
        self.seed(full)
        result = self.fetch()
        current = result['days'][-1]['plans'][0]
        self.assertFalse(current['changed'])
        self.assertEqual(current['link']['state'], 'matched')
        self.assertEqual(current['link']['activityId'], LONG_ID)
        self.assertEqual(result['totals']['completed'], 3)
        self.assertFalse(result['totals']['partial'])
        self.assertEqual(self.change(current, action='revoke')['days'][-1]['plans'][0]['link']['state'], 'revoked')
        self.seed({**full, 'distanceKm': 8})
        self.assertEqual(self.fetch()['days'][-1]['plans'][0]['link']['state'], 'needsReview')

    def test_missing_distance_does_not_override_an_earlier_manual_choice(self):
        sparse = {**scheduled(title='Tempo'), 'distanceKm': None, 'title': 'Tempo'}
        self.seed(sparse)
        self.change(self.fetch()['days'][-1]['plans'][0])
        self.seed({**sparse, 'distanceKm': 7, 'description': 'Tempo session'})
        self.assertEqual(self.fetch()['days'][-1]['plans'][0]['link']['state'], 'needsReview')

    def test_changed_instructions_without_old_distance_still_require_review(self):
        sparse = {**scheduled(title='Tempo'), 'distanceKm': None, 'title': 'Tempo', 'description': 'Intervals'}
        self.seed(sparse)
        self.seed({**sparse, 'distanceKm': 7, 'description': 'Tempo session'})
        self.assertEqual(self.fetch()['days'][-1]['plans'][0]['link']['state'], 'needsReview')

    def test_change_plan_confirm_reopen_undo_and_retry(self):
        self.seed()
        original = self.fetch()['days'][-1]['plans'][0]
        self.seed(plan(km=10))
        before = self.fetch()
        item = before['days'][-1]['plans'][0]
        self.assertEqual(item['id'], original['id'])
        self.assertNotEqual(item['revision'], original['revision'])
        self.assertTrue(item['changed'])
        self.assertEqual(item['previousKm'], 7)
        self.assertEqual(item['link']['state'], 'needsReview')
        self.assertEqual(before['totals']['actualKm'], 18.6)
        self.assertIsNone(before['totals']['remainingKm'])
        with self.assertRaises(HTTPException) as stale:
            self.change(original)
        self.assertEqual(stale.exception.status_code,409)
        confirmed = self.change(item)
        self.assertEqual(self.change(item),confirmed)
        self.assertEqual(confirmed['totals'],dict(plannedKm=21, actualKm=18.6, remainingKm=2.78,
                                                completed=2, planned=3, seconds=7760, partial=False))
        core._archive_schema_ready = False
        core.initialize_archive()
        self.assertEqual(self.fetch(), confirmed)
        current = confirmed['days'][-1]['plans'][0]
        undone = self.change(current, action='revoke')
        self.assertEqual(self.change(current, action='revoke'), undone)
        self.assertEqual(undone['days'][-1]['plans'][0]['link']['state'], 'revoked')
        self.assertIsNone(undone['totals']['completed'])
        self.assertEqual(undone['totals']['actualKm'], 18.6)
        with self.assertRaises(HTTPException):
            self.change(item)
        with core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM overview_link_history').fetchone()[0], 2)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_repeated_delivery_new_revision_and_reversion(self):
        self.seed()
        first = self.fetch()['days'][-1]['plans'][0]
        self.change(first)
        self.seed()
        self.assertEqual(self.fetch()['days'][-1]['plans'][0]['link']['state'], 'confirmed')
        self.seed(plan(km=7, title='Drugi naziv'))
        review = self.fetch()['days'][-1]['plans'][0]
        self.assertEqual(review['link']['state'],'needsReview')
        self.seed()
        reverted = self.fetch()['days'][-1]['plans'][0]
        self.assertNotEqual(reverted['revision'], first['revision'])
        self.assertEqual(reverted['link']['state'],'needsReview')

    def test_revoke_auto_persists_and_can_be_reassigned(self):
        self.seed()
        p = self.fetch()['days'][-1]['plans'][0]
        self.assertEqual(p['link']['state'], 'matched')
        self.change(p,action='revoke')
        self.seed()
        p2 = self.fetch()['days'][-1]['plans'][0]
        self.assertEqual(p2['link']['state'],'revoked')
        self.assertEqual(self.change(p2)['days'][-1]['plans'][0]['link']['state'],'confirmed')

    def test_out_of_order_sequence_cannot_undo_newer_schedule(self):
        self.schedule({**plan(km=10), 'sequence':3})
        self.schedule({**plan(km=5), 'sequence':2})
        day = self.fetch(D)['days'][0]
        self.assertEqual(day['plans'][0]['distanceKm'], 10)
        self.assertEqual(day['planCoverage'], 'partial')
        self.assertNotIn('_sequence', day['plans'][0])

    def test_two_reports_do_not_multiply_one_plan(self):
        self.activities(activity())
        self.schedule(scheduled())
        for _ in range(2):
            self.schedule(reported("first"), reported("second"))
            data = self.fetch(D)
            self.assertEqual(len(data["days"][0]["plans"]), 1)
            self.assertEqual(data["totals"]["plannedKm"], 7)
        self.assertFalse(is_report(dict(description="Zagrijavanje i 5 km lagano")))

    def test_completion_enriches_one_original_and_keeps_real_target_and_manual_undo(self):
        self.schedule(scheduled())
        self.activities(activity())
        initial = self.fetch(D)['days'][0]['plans'][0]
        self.change(initial, start=D)
        for _ in range(2):
            self.schedule(reported())
            week = self.fetch(D)
            self.assertEqual(week['totals']['planned'], 1)
            self.assertEqual(week['totals']['plannedKm'], 7)
            self.assertEqual(week['totals']['actualKm'], 7.22)
            self.assertFalse(week['totals']['partial'])
            item, = week['days'][0]['plans']
            self.assertEqual(item['id'], initial['id'])
            self.assertEqual(item['revision'], initial['revision'])
            self.assertEqual(item['durationRangeSeconds'], [1800,2100])
            self.assertIsNone(item['durationSeconds'])
            self.assertEqual(item['link']['state'], 'confirmed')
            self.assertEqual(item['description'], '7km easy run at a conversational pace')
            self.assertFalse(any(k.startswith('_') for k in item))
        self.change(item, action='revoke', start=D)
        self.schedule(reported())
        self.assertEqual(self.fetch(D)['days'][0]['plans'][0]['link']['state'], 'revoked')

    def test_supported_pace_headings_preserve_instructions(self):
        self.activities()
        for heading in ("Average Pace", "Avg. Pace", "Avg Pace"):
            with self.subTest(heading=heading):
                report = reported()
                report["description"] = report["description"].replace("Avg Pace", heading)
                self.schedule(report)
                plan, = self.fetch(D)["days"][0]["plans"]
                self.assertEqual(plan["planSource"], "completedInstructions")
                self.assertEqual(plan["distanceKm"], 7)
                self.assertEqual(plan["description"], "7km easy run at a conversational pace")

    def test_standalone_prescription_is_labelled_and_never_uses_recorded_distance_or_time(self):
        self.activities()
        self.schedule({**reported(), 'distanceKm':7.22, 'intervalDistanceKm':3.5})
        day = self.fetch(D)['days'][0]
        item, = day['plans']
        self.assertEqual(item['planSource'], 'completedInstructions')
        self.assertEqual(item['distanceKm'], 7)
        self.assertEqual(item['link']['state'], 'none')
        for key in ('start','durationSeconds','durationRangeSeconds','intervalDistanceKm'):
            self.assertIsNone(item[key])
        self.schedule(reported(title='🏃 Repeats 400m', text='Repeat 6x 400m at target pace'))
        self.assertIsNone(self.fetch(D)['days'][0]['plans'][0]['distanceKm'])
        self.schedule(reported(text=''))
        self.assertEqual(self.fetch(D)['days'][0]['plans'], [])
        self.assertEqual(self.fetch(D)['totals']['actualKm'], 0)

    def test_separate_same_title_sessions_and_ambiguous_real_plans_are_not_collapsed(self):
        a = scheduled('a')
        b = scheduled('b')
        c = dict(plan('c',None,title='Distance intervals'), description='Distance: 1km per repetition, Time: 4:00')
        self.schedule(a,b,c,reported())
        self.activities(activity(),activity('5',7450))
        today = self.fetch(D)['days'][0]
        self.assertEqual(len(today['plans']),3)
        self.assertEqual(len(today['activities']),2)
        self.assertEqual([p['link']['state'] for p in today['plans']],['needsReview']*3)
        self.assertEqual(self.fetch(D)['totals']['actualKm'],14.67)
        self.assertTrue(all(not is_report(p) for p in today['plans']))
        self.assertEqual(sum(p['distanceKm']==7 for p in today['plans']),2)

    def test_v1_migration_recovers_silently_removed_original_and_rehomes_old_confirmation(self):
        # Simulate the earlier V1 import in which the full feed dropped the all-day
        # plan and carried the completion under a different UID.
        original = scheduled(title='🏃 7km Test Long Run', km=None)
        done = reported(title='🏃 7km Test Long Run', text='1km at an easy pace 6km at race pace')
        self.schedule(original)
        self.activities(activity())
        first, = self.fetch(D)['days'][0]['plans']
        with patch('studio_analytics.overview_calendar.reconcile',return_value=set()):
            self.schedule(done)
        old, = self.fetch(D)['days'][0]['plans']
        self.assertNotEqual(first['id'],old['id'])
        self.change(old,start=D)
        for _ in range(2):
            core._archive_schema_ready=False
            core.initialize_archive()
            self.schedule(done)
            week=self.fetch(D)
            restored, = week['days'][0]['plans']
            self.assertEqual(restored['id'],first['id'])
            self.assertEqual(restored['distanceStatus'],'planned_title')
            self.assertEqual(restored['distanceKm'],7)
            self.assertEqual(restored['link']['state'],'confirmed')
            self.assertEqual(week['totals']['remainingKm'],0)
        with self.assertRaises(HTTPException):
            self.change(old,start=D)
        undone = self.change(restored,start=D,action='revoke')
        self.assertEqual(undone['days'][0]['plans'][0]['link']['state'],'revoked')
        with core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM overview_link_history WHERE current=1').fetchone()[0],1)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_completion_same_uid_does_not_replace_schedule_or_explicit_cancellation(self):
        self.schedule(scheduled())
        old, = self.fetch(D)['days'][0]['plans']
        self.schedule(reported(key='scheduled'))
        plan_now, = self.fetch(D)['days'][0]['plans']
        self.assertEqual(plan_now['revision'],old['revision'])
        self.assertEqual(plan_now['distanceKm'],7)
        self.assertEqual(plan_now['durationRangeSeconds'],[1800,2100])
        self.schedule({**scheduled(),'cancelled':True})
        self.schedule(reported())
        self.assertEqual(self.fetch(D)['days'][0]['plans'], [])

    def test_contradictory_targets_and_nonprescriptive_notes_do_not_invent_planned_distance(self):
        self.schedule(reported(title='🏃 7km Easy Run • 10km'))
        self.assertIsNone(self.fetch(D)['days'][0]['plans'][0]['distanceKm'])
        self.schedule(reported(text='Recorded 7.22km without an assigned workout'))
        self.assertFalse(self.fetch(D)['days'][0]['plans'])
        self.schedule({**reported(), 'date':str(D+DAY), 'start':str(D+DAY)+'T07:30:00+01:00'})
        self.assertFalse(self.fetch(D)['days'][1]['plans'])

    def test_old_undo_survives_silent_retirement_and_matching_report(self):
        self.schedule(scheduled())
        self.activities(activity())
        old, = self.fetch(D)['days'][0]['plans']
        self.change(old,start=D,action='revoke')
        self.schedule()
        self.assertEqual(self.fetch(D)['days'][0]['plans'], [])
        self.schedule(reported())
        self.assertEqual(self.fetch(D)['days'][0]['plans'][0]['link']['state'],'revoked')

    def test_dashboard_and_legacy_archive_exclude_report_while_preserving_ambiguous_real_event(self):
        summary = reported()['description'].replace('\n','\\n')
        ical=('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:report\nDTSTART:20261214T070000\n'
              'SUMMARY:7km Easy Run\nDESCRIPTION:'+summary+'\nEND:VEVENT\n'
              'BEGIN:VEVENT\nUID:plan\nDTSTART:20261214T100000\n'
              'SUMMARY:Easy Run\nDESCRIPTION:7km or 8km\nEND:VEVENT\nEND:VCALENDAR')
        result=core.parse_runna_ical(ical, NOW, for_archive=True)
        self.assertEqual(result['nextRun']['uid'],'plan')
        self.assertEqual(result['nextRun']['distanceStatus'],'ambiguous')
        self.assertEqual(len(result['upcomingEvents']),1)
        self.assertEqual(result['plan7d']['runCount'],1)
        self.assertEqual(result['plan14d']['runCount'],1)
        self.assertEqual(len(result['_overviewEvents']),2)
        with core.archive_connection() as db:
            from studio_analytics.overview_runna import legacy_reports
            from studio_analytics.training_decision import decision
            db.execute('INSERT INTO runna_plan VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                       ('legacy','report',reported()['title'],str(D),reported()['start'],0,7.22,None,None,str(D),str(D)))
            observe_plans(db,[reported(),scheduled()],NOW.isoformat(),snapshot=True)
            self.assertEqual(legacy_reports(db,D,D),{(str(D),reported()['title'],reported()['start'])})
            self.assertEqual(decision(db,D,D,runna_only=True)['plans'],[])

    def test_changed_date_requires_review_of_prior_explicit_decision(self):
        self.seed()
        self.change(self.fetch()['days'][-1]['plans'][0])
        self.schedule(plan(offset=-1))
        item = self.fetch()['days'][-2]['plans'][0]
        self.assertEqual(item['link']['state'], 'needsReview')
        self.assertIn(LONG_ID, [a['id'] for a in item['link']['associated']])
        self.assertEqual(self.change(item)['days'][-2]['plans'][0]['link']['state'], 'confirmed')

    def test_duplicate_confirmation_race_does_not_double_count(self):
        self.schedule(plan('x'), plan('y'))
        self.activities(activity())
        choices = self.fetch()['days'][-1]['plans']
        self.assertEqual([p['link']['state'] for p in choices],['needsReview']*2)
        def attempt(p):
            try:
                self.change(p)
                return 200
            except HTTPException as error:
                return error.status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(attempt, choices)), [200,409])
        current = self.fetch()['days'][-1]['plans']
        self.assertEqual(sum(p['link']['state']=='confirmed' for p in current),1)
        self.assertEqual(sum(bool(p['link']['candidates']) for p in current),1)

    def test_adjacent_manual_link_counts_result_only_on_actual_day(self):
        self.schedule(plan(offset=-1), plan('first',3,-7))
        self.activities(activity(),activity('6',3120,1200,-7))
        previous = D - 7 * DAY
        week = self.fetch(previous)
        item = week['days'][-1]['plans'][0]
        self.assertEqual(item['link']['associated'][0]['id'], LONG_ID)
        self.assertEqual(item['link']['state'],'none')
        linked = self.change(item,start=previous)
        self.assertEqual(linked['totals']['actualKm'],3.12)
        self.assertEqual(linked['totals']['completed'],2)
        self.assertEqual(self.fetch(D)['totals']['actualKm'],7.22)

    def test_empty_missing_stale_incomplete_and_no_distance_are_distinct(self):
        today = self.fetch(D)
        self.assertEqual(today['days'][0]['planCoverage'],'missing')
        self.assertIsNone(today['totals']['actualKm'])
        self.assertIsNone(today['totals']['plannedKm'])
        self.schedule()
        self.activities()
        empty = self.fetch(D)['totals']
        self.assertEqual(empty, dict(plannedKm=0,actualKm=0,remainingKm=0,completed=None,planned=0,seconds=0,partial=False))
        self.activities(activity(),partial=True,now=NOW+DAY)
        partial = self.fetch(D)
        self.assertEqual(partial['days'][0]['activityCoverage'],'partial')
        self.assertTrue(partial['totals']['partial'])
        self.assertEqual(partial['totals']['actualKm'],7.22)
        self.assertIsNone(partial['totals']['remainingKm'])
        self.schedule(plan(km=None))
        self.assertIsNone(self.fetch(D)['totals']['plannedKm'])
        self.schedule(plan(), now=NOW-timedelta(hours=2))
        self.assertEqual(self.fetch(D)['days'][0]['planCoverage'],'stale')

    def test_archived_plans_honor_partial_reads_and_explicit_cancellation(self):
        self.schedule(plan(offset=1))
        self.schedule(complete=False)
        self.assertEqual(len(self.fetch(D)['days'][1]['plans']),1)
        self.assertEqual(self.fetch(D)['days'][1]['planCoverage'],'partial')
        self.schedule()
        self.assertFalse(self.fetch(D)['days'][1]['plans'])
        self.schedule(plan())
        self.schedule()
        self.assertEqual(len(self.fetch(D)['days'][0]['plans']),1)
        self.schedule({**plan(),'cancelled':True})
        self.assertFalse(self.fetch(D)['days'][0]['plans'])

    def test_cannot_confirm_non_run_wrong_date_or_future(self):
        self.schedule(plan(),plan('another',8,1))
        self.activities(activity('1',offset=-2),activity('2',sport='cycling'))
        today, future = self.fetch(D)['days'][:2]
        for p, ident in ((today['plans'][0],'1'),(today['plans'][0],'2'),(future['plans'][0],'2')):
            with self.assertRaises(HTTPException):
                self.change(p, ident, start=D)

    def test_complete_reimport_drops_removed_activity_without_deleting_archive(self):
        self.seed()
        self.activities(now=NOW+timedelta(seconds=5))
        self.assertEqual(self.fetch()['totals']['actualKm'],0)
        with core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM activities').fetchone()[0],4)

    def test_ical_archives_all_including_past_but_keeps_live_projection_compact(self):
        def event(i):
            return f'BEGIN:VEVENT\nUID:run-{i}\nDTSTART:202612{12+i:02d}T083000\nSUMMARY:Run 7 km\nDESCRIPTION:7km easy\nEND:VEVENT'
        events = '\n'.join(event(i) for i in range(13))
        ical = f'BEGIN:VCALENDAR\n{events}\nEND:VCALENDAR'
        parsed = core.parse_runna_ical(ical, NOW, for_archive=True)
        self.assertEqual(len(parsed['upcomingRuns']),8)
        self.assertEqual(len(parsed['allUpcomingRuns']),11)
        self.assertEqual(len(parsed['_overviewEvents']),13)
        self.assertTrue(parsed['_overviewComplete'])
        self.schedule(*parsed['_overviewEvents'])
        after = self.fetch(D+7*DAY)
        self.assertEqual(after['days'][3]['plans'][0]['description'],'7km easy')
        self.assertTrue(self.fetch()['days'][-2]['plans'][0]['archived'])

    def test_ical_occurrences_cancellation_and_changed_sequence(self):
        def event(recurrence, sequence, status='CONFIRMED'):
            return ('BEGIN:VEVENT\nUID:same\nRECURRENCE-ID:'+recurrence+
                    '\nSEQUENCE:'+sequence+'\nSTATUS:'+status+'\nDTSTART:'+recurrence+
                    '\nSUMMARY:Run 8 km\nEND:VEVENT\n')
        a='20261215T073000'
        b='20261216T093000'
        c='20261217T093000'
        ical='BEGIN:VCALENDAR\n'+event(a,'2','CANCELLED')+event(a,'1')+event(b,'0')+event(c,'0')+'END:VCALENDAR'
        parsed=core.parse_runna_ical(ical,NOW,for_archive=True)
        self.assertEqual(len(parsed['upcomingRuns']),2)
        self.schedule(*parsed['_overviewEvents'])
        self.assertEqual(sum(len(d['plans']) for d in self.fetch(D)['days']),2)

    def test_cached_runna_snapshot_is_private_and_failed_refresh_marks_stale(self):
        class FixedClock(datetime):
            @classmethod
            def now(cls, tz=None):
                return NOW.astimezone(tz)
        events = '\n'.join(f'BEGIN:VEVENT\nUID:run-{i}\nDTSTART:20261214T{i:02d}3000\n'
                           'SUMMARY:Run 7 km\nEND:VEVENT' for i in range(10))
        source = core.parse_runna_ical(f'BEGIN:VCALENDAR\n{events}\nEND:VCALENDAR', NOW, for_archive=True)
        with (patch.object(core, 'fetch_runna_schedule', side_effect=[source, {'ok':False}]),
              patch.object(core, 'cached_call', side_effect=lambda key, fn, force: fn()),
              patch.object(core, 'datetime', FixedClock), patch.object(core, 'iso_today', return_value=D)):
            compact = core.cached_runna_schedule()
            self.assertTrue(compact['archiveWriteOk'])
            self.assertEqual(len(compact['upcomingRuns']), 8)
            self.assertNotIn('allUpcomingRuns', compact)
            self.assertNotIn('_overviewEvents', compact)
            day = self.fetch(D)['days'][1]
            self.assertEqual(day['planCoverage'], 'complete')
            self.assertEqual(len(day['plans']), 10)
            core.cached_runna_schedule(force_refresh=True)
            day = self.fetch(D)['days'][1]
            self.assertEqual(day['planCoverage'], 'stale')
            self.assertEqual(len(day['plans']), 10)

    def test_api_round_trip_conflict_and_reject_bad_version(self):
        app = FastAPI()
        router = APIRouter(prefix='/api/analytics')
        register_week(router, core)
        app.include_router(router)
        self.seed(plan(km=10))
        with patch.object(core,'iso_today',return_value=D), TestClient(app) as client:
            response = client.get('/api/analytics/overview-week',params=dict(start=str(D-6*DAY)))
            self.assertEqual(response.status_code,200)
            self.assertEqual(response.headers['Cache-Control'],'no-store')
            data = response.json()
            item = data['days'][-1]['plans'][0]
            args = dict(start=data['start'], planId=item['id'],revision=item['revision'],
                        activityId=LONG_ID, expectedVersion=0, action='confirm')
            path = '/api/analytics/overview-links'
            first = client.post(path,json=args)
            self.assertEqual(first.status_code,200)
            self.assertEqual(first.json()['days'][-1]['plans'][0]['link']['state'],'confirmed')
            self.assertEqual(client.post(path,json=args).json(),first.json())
            self.assertEqual(client.post(path,json={**args,'activityId':'3'}).status_code,409)
            self.assertEqual(client.post(path,json={**args,'expectedVersion':-1}).status_code,422)

    def test_upgrade_v21_preserves_equal_uid_latest_state_and_user_version(self):
        with core.archive_connection() as db:
            db.execute('DROP TABLE overview_link_history')
            db.execute('DROP TABLE overview_plan_history')
            db.execute('DROP TABLE overview_plan_coverage')
            db.executemany('INSERT INTO runna_plan VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                [(str(i),'uid',title,str(D),None,1,km,None,None,str(D),str(D)+f'T0{i}:00:00+01:00')
                 for i,title,km in [(1,'Old',7),(2,'New',10)]])
        core._archive_schema_ready = False
        core.initialize_archive()
        plans = self.fetch()['days'][-1]['plans']
        self.assertEqual(len(plans),1)
        self.assertEqual(plans[0]['title'],'New')
        self.assertEqual(plans[0]['previousKm'],7)
        with core.archive_connection() as db:
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0],core._ARCHIVE_SCHEMA_VERSION)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM runna_plan').fetchone()[0],2)
        backup = next(core.BACKUP_DIR.glob('*.sqlite3'))
        with closing(sqlite3.connect(backup)) as prior:
            self.assertEqual(prior.execute("SELECT COUNT(*) FROM sqlite_master WHERE name='overview_plan_history'").fetchone()[0],0)


if __name__ == '__main__':
    unittest.main()
