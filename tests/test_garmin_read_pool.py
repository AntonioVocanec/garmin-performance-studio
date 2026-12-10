import unittest
from threading import Event
from garmin_reads import GarminReadPool


class GarminReadTests(unittest.TestCase):
    def test_selected_day_can_finish_while_a_majority_of_secondary_reads_are_pending(self):
        from concurrent.futures import Future
        from time import monotonic
        pool = GarminReadPool()
        try:
            jobs = {k: Future() for k in ('day', 'history', 'zones', 'profile', 'archive')}
            jobs['day'].set_result({'ok': True, 'data': 0})
            started = monotonic()
            result = pool.collect_dashboard(jobs, timeout=1.5, grace=0, critical={jobs['day']})
            self.assertLess(monotonic() - started, .5)
            self.assertEqual(result['day']['data'], 0)
            self.assertTrue(all(result[k]['status'] == 504 for k in jobs if k != 'day'))
            for job in list(jobs.values())[1:]:
                job.set_result({'ok': True})
            self.assertTrue(all(v['ok'] for v in pool.collect_dashboard(jobs, 1).values()))
        finally:
            pool.executor.shutdown()

    def test_failure_of_core_sources_keeps_the_existing_majority_window(self):
        from concurrent.futures import Future
        from threading import Timer
        pool = GarminReadPool()
        jobs = {k: Future() for k in ('day', 'history', 'zones')}
        jobs['day'].set_result({'ok': False, 'status': 503})
        ready = Timer(.04, jobs['history'].set_result, args=({'ok': True, 'data': 17},))
        ready.start()
        try:
            result = pool.collect_dashboard(jobs, timeout=1, grace=0, critical={jobs['day']})
            self.assertEqual(result['history']['data'], 17)
            self.assertEqual(result['zones']['status'], 504)
        finally:
            ready.join()
            pool.executor.shutdown()

    def test_fast_timeout_shared_saturation_and_recovery(self):
        pool = GarminReadPool(workers=2, capacity=2)
        release, started = Event(), Event()
        def slow():
            started.set()
            release.wait(5)
            return {'ok': True, 'data': 0}
        try:
            a = pool.submit('one-date', slow)
            self.assertTrue(started.wait(1))
            self.assertIs(pool.submit('one-date', slow), a)
            fast = pool.submit('fast', lambda: {'ok': True, 'data': []})
            fast.result(timeout=1)
            result = pool.collect({'fast': fast, 'slow': a}, .01)
            self.assertEqual(result['fast'], {'ok': True, 'data': []})
            self.assertEqual(result['slow']['status'], 504)
            b = pool.submit('other-date', slow)
            for _ in range(20):
                self.assertEqual(pool.submit('full', slow).result()['status'], 503)
            release.set()
            self.assertEqual(pool.collect({'a': a, 'b': b}, 1)['a']['data'], 0)
            again = pool.submit('full', lambda: {'ok': True})
            self.assertTrue(again.result(timeout=1)['ok'])
        finally:
            release.set()
            pool.executor.shutdown(wait=True)


    def test_dashboard_returns_other_metrics_and_recovers_after_a_timeout(self):
        from contextlib import ExitStack
        from datetime import date
        from unittest.mock import patch
        import sqlite3
        import server
        day = date(2026, 12, 3)
        blocked = Event()
        started = Event()
        calls = []
        def source(path, params, force_refresh=False):
            calls.append(path)
            if 'dailyHeartRate' in path:
                started.set()
                blocked.wait(2)
            return {'ok': True, 'data': []}
        def no_archive():
            raise sqlite3.OperationalError('isolated test')
        pool = GarminReadPool()
        try:
            with ExitStack() as stack:
                for name, value in {
                    'API_KEY': 'fixture', 'dashboard_reads': pool, 'DASHBOARD_SOURCE_BUDGET': 3.0,
                    'initialize_archive': no_archive, 'safe_call': source,
                    'cached_runna_schedule': lambda *_: {'ok': True, 'configured': False},
                    'safe_garmin_training_call': lambda *_: {'ok': True, 'data': {}},
                    'fetch_activity_history': lambda *_: {'ok': True, 'data': []}
                }.items():
                    stack.enter_context(patch.object(server, name, value))
                from time import monotonic
                start = monotonic()
                partial = server.build_dashboard(day)
                self.assertLess(monotonic()-start, 1.8)
                self.assertTrue(started.is_set())
                self.assertEqual(partial['date'], str(day))
                self.assertEqual(partial['sources']['heartRate']['status'], 504)
                self.assertTrue(partial['sources']['dailySummaries']['ok'])
                self.assertEqual(partial['sources']['activities']['count'], 0)
                blocked.set()
                count = len(calls)
                healthy = server.build_dashboard(day, continuation=partial["continuation"])
                self.assertEqual(len(calls), count)
                self.assertIsNone(healthy["continuation"])
                with self.assertRaises(server.GarminError):
                    server.build_dashboard(date(2026, 12, 4), continuation=partial["continuation"])
                self.assertTrue(healthy['sources']['heartRate']['ok'])
        finally:
            blocked.set()
            pool.executor.shutdown(wait=True)

    def test_daily_route_preserves_known_zero_during_activity_timeout_and_recovers(self):
        from datetime import date
        from fastapi import APIRouter
        from unittest.mock import patch
        from nutrition.garmin_adapter import attach_energy_routes
        import server
        router = APIRouter()
        attach_energy_routes(router, server, None, lambda work: work())
        energy = next(route.endpoint for route in router.routes if route.name == 'energy')
        slow = Event()
        day = date(2026, 12, 3)
        def activities(*args, **kwargs):
            slow.wait(4)
            return {'ok': True, 'data': []}
        def summary(path, params, force):
            return {'ok': True, 'data': [{'calendarDate': params['endDate'], 'calories': {'burnedTotal': 2125, 'burnedActive': 0}}]}
        try:
            with patch.object(server, 'fetch_activity_history', side_effect=activities), patch.object(server, 'safe_call', side_effect=summary):
                result = energy(day, daily=True)
                self.assertEqual((result['date'],result['activeCalories'],result['totalCalories']), (str(day),0,2125))
                self.assertEqual((result['workoutStatus'],result['availabilityReason']),('unavailable','timeout'))
                slow.set()
                refreshed = energy(day, daily=True,continuation=result["continuation"])
                self.assertIsNone(refreshed["continuation"])
                self.assertEqual((refreshed['workoutStatus'],refreshed['workouts']),('available',[]))
                self.assertIsNone(refreshed['availabilityReason'])
        finally:
            slow.set()
