"""One normal worker pass, real local writers, synthetic Garmin responses only."""
import asyncio
import unittest
from unittest.mock import patch

import server as core
import test_mcp_activity_gps as gps_test
import test_mcp_activity_refresh as baseline
import test_mcp13_activity_fit as fit_test
from studio_analytics import gps_private as gps, mcp_activity_refresh as refresh
from studio_analytics import local_mcp_refresh as worker
from studio_analytics import run_insights_api, run_insights_catalog
from studio_analytics.run_purpose import _save

CATALOGUE = gps_test.wire.CATALOGUE
GPS = gps_test.wire.TRACK
FIT = refresh.RICH_FIT_TOOL
SUMMARY, LAPS, INTERVALS, GEAR = (refresh.TOOLS[key] for key in ('summary', 'splits', 'typed', 'gear'))


class ReadyRun(unittest.TestCase):
    stored = gps_test.ActivityGps.stored
    row = baseline.Activity.row

    def setUp(self):
        gps_test.ActivityGps.setUp(self)
        self.rows = [gps_test.activity('321', True, sport='running')]
        self.mcp.tools.update((LAPS, INTERVALS, GEAR))
        self.mcp.raw[SUMMARY].update(type='running', has_splits=True, lap_count=3)
        opening, pages = fit_test.wire()
        for page in pages:
            for record in page['records']:
                record[-4:] = [1120., 262., 70., 6.25]
        fit_test.FitWorker.enable(self, opening, pages)
        self.waits = []
        self.after_wait = None

    def delay(self, seconds):
        self.assertFalse(self.mcp.permitted)
        self.assertFalse(self.mcp.leased)
        self.waits.append(seconds)
        self.clock.advance(seconds)
        if self.after_wait:
            self.after_wait()

    def job(self):
        return refresh.activity_job(core, self.mcp, self.mcp.current_scope, self.history,
                                    clock=lambda: self.clock.wall, monotonic=lambda: self.clock.elapsed,
                                    sleep=self.delay)

    def state(self):
        return refresh.read_state(self.store.folder, refresh.NAME)

    def record(self):
        return refresh.read_record(core, '321', self.scope)

    def test_one_job_one_activity_all_projections_and_no_duplicate_on_restart(self):
        self.rows[:0] = [gps_test.activity('323', False), gps_test.activity('322', True)]
        result = self.job().run()
        self.assertEqual(result.state, 'received')
        self.assertTrue(result.evidence.changed)
        self.assertEqual(result.evidence.event, 'activity')
        self.assertEqual(list(dict.fromkeys(self.mcp.calls)), [CATALOGUE, SUMMARY, LAPS, FIT, GPS, INTERVALS])
        self.assertEqual(self.downloads, ['321'])
        self.assertEqual(sum('token' not in args for args in self.rich_calls), 1)
        self.assertEqual(self.stored()['points'], gps_test.points(gps_test.DAY))
        self.assertEqual(self.state()['used'], 6)
        self.assertEqual(self.waits, [4, 4, 4, 4, 4])
        self.assertFalse(result.single_read)
        entry = self.record()
        self.assertEqual(len(entry['splitDTOs']), 3)
        self.assertEqual(len(entry['actualBlocks']), 3)
        self.assertEqual(len(entry['fitTrace']['samples']), 901)
        self.assertFalse(refresh.read_record(core, '322', self.scope))
        row = next(r for r in run_insights_catalog._rows(core) if str(r['activity_id']) == '321')
        view = run_insights_api.one(row, self.store, self.scope, {'account': self.scope[1]})
        self.assertEqual((len(view['laps']), len(view['bins'])), (3, 60))
        self.assertEqual(view['km'][0]['groundContactTime'], 262)
        self.assertNotIn(GEAR, self.mcp.calls)
        self.assertEqual(self.job().run().state, 'deferred')
        self.assertEqual(self.state()['used'], 6)

    def test_no_gps_no_typed_and_gear_waits_one_slot_without_repeating_fit(self):
        self.rows[0]['hasPolyline'] = False
        self.mcp.tools.remove(INTERVALS)
        self.assertEqual(self.job().run().state, 'received')
        self.assertEqual(self.stored()['state'], 'no_gps')
        self.assertEqual(self.downloads, [])
        self.assertEqual(self.state()['used'], 4)
        self.assertEqual(len(self.record()['splitDTOs']), 3)
        self.clock.advance(600)
        self.assertEqual(self.job().run().state, 'received')
        self.assertEqual(self.mcp.calls[-2:], [CATALOGUE, GEAR])
        self.clock.advance(600)
        idle = self.job().run()
        self.assertEqual(idle.state, 'received')
        self.assertTrue(idle.single_read)
        self.assertEqual(self.starts, [0, 0, 0])
        self.assertEqual(self.mcp.calls.count(GEAR), 1)
        self.assertEqual(sum('token' not in args for args in self.rich_calls), 1)
        self.assertEqual(self.state()['used'], 7)

    def test_preexisting_summary_and_route_only_fetch_missing_parts_even_during_backlog(self):
        self.mcp.tools.remove(FIT)
        for _ in range(3):
            self.assertEqual(self.job().run().state, 'received')
            self.clock.advance(600)
        self.assertEqual(self.mcp.calls, [CATALOGUE, SUMMARY, GPS])
        self.rows.insert(0, gps_test.activity('322', False))
        self.clock.advance(1800)
        # Reproduce a newer non-run with only equipment left in the queue.
        self.job().run()
        with core.archive_connection() as db:
            recent = refresh._current(db, '322')
        self.store.update(recent, mcpActivity={'schema': 1, 'scope': list(self.scope), 'summaryDTO': {},
            'attempts': {'summary': {'state': 'verified'}, 'fit': {'state': 'bounded'}}})
        self.assertEqual(list(refresh._missing(recent, self.store.read(recent), self.scope,
                                               self.clock.wall, self.mcp.tools)), ['gear'])
        self.mcp.tools.add(FIT)
        self.clock.advance(600)
        self.mcp.calls.clear()
        result = self.job().run()
        self.assertTrue(result.evidence.changed)
        self.assertEqual(list(dict.fromkeys(self.mcp.calls)), [CATALOGUE, LAPS, FIT, INTERVALS])
        self.assertEqual(self.downloads, ['321'])
        self.assertEqual(len(self.record()['fitTrace']['samples']), 901)
        self.assertEqual(len(self.record()['splitDTOs']), 3)

    def test_empty_laps_do_not_fabricate_intervals_or_hide_valid_fit(self):
        self.mcp.raw[LAPS] = dict(activity_id='321', lap_count=0, laps=[])
        self.job().run()
        self.assertEqual(self.record()['attempts']['splits']['state'], 'confirmed-absent')
        self.assertEqual(self.record()['attempts']['fit']['state'], 'verified')
        self.assertNotIn(INTERVALS, self.mcp.calls)
        self.assertEqual(self.downloads, ['321'])

    def test_partial_laps_still_allow_independent_fit_and_route(self):
        self.mcp.raw[LAPS]['laps'][0]['distance_meters'] = 550
        result = self.job().run()
        self.assertEqual(self.record()['attempts']['splits']['state'], 'partial')
        self.assertEqual(self.record()['attempts']['fit']['state'], 'verified')
        self.assertEqual(self.downloads, ['321'])
        self.assertEqual(result.state, 'deferred')
        self.assertTrue(result.evidence.changed)
        self.assertEqual(result.evidence.coverage, 'partial')

    def test_partial_laps_do_not_skip_the_next_catalogue_or_shorten_retry(self):
        async def pace(seconds):
            self.clock.advance(seconds)
        self.mcp.raw[LAPS]['laps'][0]['distance_meters'] = 550
        service = worker.ServerRefresh(self.folder / 'refresh.json', (self.job(),),
            enabled=True, available=lambda: True, clock=lambda: self.clock.wall,
            monotonic=lambda: self.clock.elapsed, sleep=pace, initial_delay=0)
        self.assertEqual(asyncio.run(service.cycle()), 1)
        self.assertEqual(service.last_state, 'deferred')
        finished = self.clock.elapsed
        self.clock.advance(600 - (finished - 1000))
        self.assertEqual(asyncio.run(service.cycle()), 1)
        self.assertGreaterEqual(self.clock.elapsed, finished + 600)
        self.assertEqual(self.starts, [0, 0])
        self.assertEqual(self.mcp.calls.count(LAPS), 1)

    def test_cooldown_during_gap_cannot_start_another_request(self):
        self.after_wait = lambda: self.enterContext(patch.object(core, '_cooldown', return_value=60))
        self.assertEqual(self.job().run().state, 'blocked')
        self.assertEqual(self.mcp.calls, [CATALOGUE])
        self.assertEqual(self.state()['used'], 1)
        self.assertFalse(self.history.busy.locked())

    def test_marker_change_inside_batch_stops_before_fit_and_can_resume(self):
        def retire():
            if LAPS in self.mcp.calls:
                self.mcp.generation += 1
        self.after_wait = retire
        self.assertEqual(self.job().run().state, 'blocked')
        self.assertEqual(self.mcp.calls, [CATALOGUE, SUMMARY, LAPS])
        self.assertNotIn('fitTrace', self.record())
        self.assertEqual(self.state()['used'], 3)
        self.after_wait = None
        self.mcp.generation = 1
        self.clock.advance(600)
        self.job().run()
        self.assertEqual(self.mcp.calls.count(LAPS), 1)
        self.assertEqual(self.mcp.calls.count(SUMMARY), 1)
        self.assertEqual(self.downloads, ['321'])

    def test_mid_sequence_daily_limit_retired_admissions_and_next_utc_day(self):
        retired = self.store.folder / 'activity-sync-v2.json'
        _save(retired, dict(day=str(gps_test.DAY), used=refresh.LIMIT-3, nextActivity=0, until=0))
        original = retired.read_bytes()
        result = self.job().run()
        self.assertEqual(result.state, 'deferred')
        self.assertTrue(result.evidence.changed)
        self.assertEqual(self.mcp.calls, [CATALOGUE, SUMMARY, LAPS])
        self.assertEqual(self.state()['used'], 3)
        self.assertEqual(retired.read_bytes(), original)
        self.clock.advance(600)
        self.assertEqual(self.job().run().state, 'deferred')
        self.assertEqual(len(self.mcp.calls), 3)
        self.clock.advance(86400)
        self.job().run()
        self.assertEqual(self.downloads, ['321'])
        self.assertEqual(self.state()['used'], 4)
        self.assertEqual(retired.read_bytes(), original)

    def test_changed_ledger_and_backward_clock_never_continue(self):
        def altered():
            data = self.state()
            _save(self.store.folder / refresh.NAME, {**data, 'used': data['used']+1})
        self.after_wait = altered
        self.assertEqual(self.job().run().state, 'deferred')
        self.assertEqual(self.mcp.calls, [CATALOGUE])
        self.clock.advance(600)
        self.after_wait = lambda: self.clock.advance(-20)
        self.assertEqual(self.job().run().state, 'deferred')
        self.assertEqual(self.mcp.calls, [CATALOGUE, CATALOGUE])

    def test_latest_head_does_not_discard_pending_page(self):
        queue = gps.TrackQueue(self.db, self.scope)
        queue.offset = 20
        queue._commit(self.mcp.current_producer)
        self.job().run()
        self.assertEqual(self.starts, [0])
        self.assertEqual(gps.TrackQueue(self.db, self.scope).offset, 20)
        self.clock.advance(600)
        self.job().run()
        self.assertEqual(self.starts, [0, 0, 20])
        self.assertEqual(gps.TrackQueue(self.db, self.scope).offset, 0)

    def test_single_scheduler_job_signals_while_other_work_is_still_running(self):
        observations = []
        async def pace(seconds):
            self.clock.advance(seconds)
        def after():
            observations.append(service.status()['activeCycle'])
            return worker.Outcome('received')
        service = worker.ServerRefresh(self.folder / 'refresh.json',
            (self.job(), worker.RefreshJob('weight', 600, after)), enabled=True, available=lambda: True,
            clock=lambda: self.clock.wall, monotonic=lambda: self.clock.elapsed, sleep=pace, initial_delay=0,
            pacing_snapshot=lambda reset: (1, self.scope, len(self.mcp.calls), bool(self.mcp.calls)))
        self.assertEqual(asyncio.run(service.cycle()), 2)
        self.assertEqual(observations[0]['processed'], 1)
        self.assertEqual(observations[0]['activityRevision'], str(service.observe(['recent_activity'], hint=False)[0]))
        self.assertEqual(self.clock.elapsed, 1000 + sum(self.waits) + worker.DISPATCH_GAP)
        self.assertIsNone(service.status()['activeCycle'])
        self.assertEqual(self.starts, [0])
        self.clock.advance(600 - (self.clock.elapsed - 1000))
        self.assertEqual(asyncio.run(service.cycle()), 2)
        self.assertEqual(self.starts, [0, 0])
        self.assertEqual(self.downloads, ['321'])

    def test_refusal_propagates_and_never_uses_an_alternate_download(self):
        from garmin_mcp_source import SourceLimited
        def refuse(tool):
            if tool == LAPS:
                raise SourceLimited()
        self.mcp.onread = refuse
        with self.assertRaises(SourceLimited):
            self.job().run()
        self.assertEqual(self.mcp.calls, [CATALOGUE, SUMMARY, LAPS])
        self.assertEqual(self.state()['used'], 3)
        self.assertEqual(self.record()['attempts']['summary']['state'], 'verified')
        self.assertFalse(self.history.busy.locked())
        self.assertFalse(self.mcp.permitted)
        self.assertFalse(self.downloads)

    def test_background_work_reserves_space_for_the_next_catalogues(self):
        self.rows[0]['hasPolyline'] = False
        self.job().run()
        self.clock.advance(600)
        # Synthetic noon. Reserve just enough to discover new runs for
        # the rest of the UTC day. Gear cannot take the last free slot.
        remaining = int((86400 - self.clock.wall % 86400) // 600)
        state = self.state()
        _save(self.store.folder / refresh.NAME, {**state, 'used': refresh.LIMIT - remaining - 1})
        self.assertEqual(self.job().run().state, 'received')
        self.clock.advance(600)
        self.assertEqual(self.job().run().state, 'received')
        self.assertEqual(self.mcp.calls[-2:], [CATALOGUE, CATALOGUE])
        self.assertNotIn(GEAR, self.mcp.calls)

    def test_full_tools_still_respect_retired_hold_during_sequence(self):
        def hold():
            _save(self.store.folder / 'activity-sync-v2.json', dict(
                day=str(gps_test.DAY), used=1, nextActivity=self.clock.wall+180, until=0))
        self.after_wait = hold
        self.assertEqual(self.job().run().state, 'deferred')
        self.assertEqual(self.mcp.calls, [CATALOGUE])
        self.assertEqual(self.state()['used'], 1)
