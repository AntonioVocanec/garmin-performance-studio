"""One recent_activity job, with a synthetic Garmin source and a private test archive."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import server as core
import test_mcp_activity_refresh as baseline
from studio_analytics import gps_private as gps, mcp_gps_companion_contract as wire
from studio_analytics import period_archive_retention as retention
from studio_analytics.mcp_activity_refresh import NAME, SPACING, read_state


DAY = baseline.DAY
EARLIER = DAY - timedelta(days=8)


def activity(aid, flag=True, day=DAY, sport='cycling'):
    row = dict(activityId=int(aid), activityType={'typeKey': sport}, activityName='Synthetic trip',
               startTimeLocal=f'{day} 10:00:00', duration=900, distance=3000, calories=200)
    if flag is not None:
        row['hasPolyline'] = flag
    return row


def points(day):
    ms = int(datetime(day.year, day.month, day.day, 9, tzinfo=timezone.utc).timestamp() * 1000)
    return [[ms, 1.1, 2.2], [ms + 1000, 1.2, 2.3]]


class ActivityGps(unittest.TestCase):
    job = baseline.Activity.job
    run_slot = baseline.Activity.run_slot

    def setUp(self):
        baseline.Activity.setUp(self)
        self.enterContext(patch.object(retention, 'root', return_value=self.folder))
        (self.folder / retention.BIND).write_bytes(retention._binding(self.db, self.scope[1]))
        self.rows = [activity('321')]
        self.downloads, self.starts, self.routes = [], [], {'321': points(DAY)}
        self.mcp.tools = {wire.CATALOGUE, wire.TRACK, 'get_activity'}
        self.mcp.raw['get_activity'].update(type='cycling', has_splits=False, lap_count=0)
        stock = self.mcp.read_bound

        def download(aid):
            self.downloads.append(str(aid))
            return {'activityId': aid, 'polyline': self.routes[str(aid)]}

        provider = SimpleNamespace(get_activities=lambda start, limit: self.rows[start:start+limit],
                                   get_activity_polyline_full_resolution=download)
        pages = wire.TrackPages(provider)

        def read(tool, args, scope):
            if tool not in (wire.CATALOGUE, wire.TRACK):
                return stock(tool, args, scope)
            self.assertTrue(self.mcp.permitted)
            self.assertEqual(scope, self.scope)
            self.mcp.calls.append(tool)
            if self.mcp.onread:
                self.mcp.onread(tool)
            if tool == wire.CATALOGUE:
                self.assertIn(args['limit'], (20, 100) if args['start'] else (20,))
                self.starts.append(args['start'])
                return wire.catalogue(provider, **args)
            return pages.read(**args)

        self.mcp.read_bound = read

    def stored(self, aid='321', day=DAY):
        return gps.read(self.db, self.scope, aid, str(day))

    def test_summary_then_cycling_track_once_across_restarts(self):
        self.rows.append(activity('322', False, EARLIER, 'strength_training'))
        self.assertEqual(self.job().run().state, 'received')
        self.assertEqual(self.stored('322', EARLIER)['state'], 'no_gps')
        self.clock.advance(SPACING - 1)
        self.assertEqual(self.job().run().state, 'deferred')
        self.assertEqual(self.mcp.calls, [wire.CATALOGUE])
        self.clock.advance(601 - SPACING)
        self.run_slot()
        with patch.object(core, '_cooldown', return_value=60):
            self.assertEqual(self.job().run().state, 'blocked')
        self.assertEqual(self.mcp.calls, [wire.CATALOGUE, 'get_activity'])
        self.assertEqual(self.run_slot().state, 'received')
        self.assertEqual(self.stored()['points'], points(DAY))
        self.assertEqual(read_state(self.store.folder, NAME)['used'], 3)
        self.run_slot()
        self.assertEqual(self.starts, [0, 0])
        self.assertEqual(self.downloads, ['321'])
        self.assertEqual(self.mcp.calls, [wire.CATALOGUE, 'get_activity', wire.TRACK, wire.CATALOGUE])

    def test_pending_survives_days_without_the_id_in_the_next_catalogue(self):
        self.rows = [activity('456', True, EARLIER, 'hiking')]
        self.routes['456'] = points(EARLIER)
        self.run_slot()
        self.rows = []
        self.clock.advance(3*86400)
        core.iso_today.return_value = DAY + timedelta(days=3)
        self.run_slot()
        self.run_slot()
        self.assertEqual(self.mcp.calls, [wire.CATALOGUE, wire.CATALOGUE, wire.TRACK])
        self.assertEqual(self.stored('456', EARLIER)['points'], points(EARLIER))

    def test_unknown_confirmed_empty_is_not_retried(self):
        self.rows = [activity('456', None, EARLIER)]
        self.routes['456'] = []
        self.run_slot()
        self.assertEqual(self.run_slot().state, 'empty')
        self.assertEqual(self.stored('456', EARLIER)['state'], 'no_gps')
        self.run_slot()
        self.run_slot()
        self.assertEqual(self.downloads, ['456'])

    def test_completed_file_wins_if_pending_queue_survives_restart(self):
        self.rows = [activity('456', True, EARLIER)]
        self.run_slot()
        gps.save(self.db, self.scope, '456', str(EARLIER), points(EARLIER),
                 'full_resolution', self.mcp.current_producer)
        self.run_slot()
        self.assertEqual(self.downloads, [])
        self.assertEqual(self.stored('456', EARLIER)['points'], points(EARLIER))

    def test_local_pages_keep_one_reservation_and_one_remote_read(self):
        self.rows = [activity('456', True, EARLIER)]
        self.routes['456'] = points(EARLIER)
        self.run_slot()
        with patch.object(wire, 'PAGE', 1):
            self.assertEqual(self.run_slot().state, 'received')
        self.assertEqual(self.mcp.calls, [wire.CATALOGUE, wire.TRACK, wire.TRACK])
        self.assertEqual(self.downloads, ['456'])
        self.assertEqual(self.stored('456', EARLIER)['points'], points(EARLIER))
        self.assertEqual(read_state(self.store.folder, NAME)['used'], 2)

    def test_stale_generation_cannot_publish_track(self):
        self.run_slot()
        self.run_slot()
        self.mcp.onread = lambda tool: setattr(self.mcp, 'generation', 2)
        self.assertEqual(self.run_slot().state, 'blocked')
        self.assertIsNone(self.stored())

    def test_full_page_of_new_activities_does_not_hide_the_next_track(self):
        gps.save(self.db, self.scope, '800', str(EARLIER), points(EARLIER),
                 'full_resolution', self.mcp.current_producer)
        self.rows = [activity(i, False, EARLIER) for i in range(821, 801, -1)]
        self.rows.extend([activity('801', True, EARLIER), activity('800', True, EARLIER)])
        self.routes['801'] = points(EARLIER)
        for _ in range(5):
            self.run_slot()
            if self.downloads:
                break
        self.assertIn(20, self.starts)
        self.assertEqual(self.downloads, ['801'])
        self.assertEqual(self.stored('801', EARLIER)['points'], points(EARLIER))

    def test_late_upload_behind_known_page_uses_only_an_idle_slot(self):
        self.rows = [activity(i, False, EARLIER) for i in range(830, 810, -1)]
        for _ in range(6):
            self.run_slot()
        self.assertEqual(self.starts, [0]*6)
        self.rows.append(activity(800, True, EARLIER, 'rowing'))
        self.routes['800'] = points(EARLIER)
        self.run_slot()
        self.assertEqual(self.starts[-1], 20)
        self.run_slot()
        self.assertEqual(self.downloads, ['800'])
        self.assertEqual(read_state(self.store.folder, NAME)['used'], 8)
        self.assertEqual(self.stored('800', EARLIER)['points'], points(EARLIER))
