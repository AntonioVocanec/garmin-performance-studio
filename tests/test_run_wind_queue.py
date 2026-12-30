"""Synthetic, offline tests of the existing history queue with local MCP inputs."""
from contextlib import nullcontext
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_queue import Control, History


class RecentWeather(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = LocalRuns(Path(folder.name) / 'test.sqlite3')
        self.core = SimpleNamespace(iso_today=lambda: date(2026, 3, 14),
                                    archive_connection=lambda: nullcontext(None))
        self.row = dict(id='1', date='2026-03-14', type='running', isRun=True,
                        distanceMeters=2300, durationSeconds=700, plan=dict(intent='easy'))
        self.loaded = []
        self.metrics = []
        self.inputs = True
        self.queue = self.restart()
        self.queue.control(Control(action='start', days=90))
        self.store.update(self.row, mcpActivity={'schema': 1})

    def restart(self):
        q = History(self.core, self.store, lambda *_: [self.row], self.metrics.append)
        q.wind_ready = lambda run, data: self.inputs
        q.wind_load = self.loaded.append
        return q

    def tick(self, now):
        with patch('studio_analytics.run_queue.time', return_value=now):
            self.queue.tick()

    def save_weather(self, run, state='available', route='available'):
        self.loaded.append(run)
        self.store.update(run, temperature=0, humidity=74,
                          km=[dict(km=n, head=0) for n in range(1, int(run['distanceMeters']//1000)+1)])
        self.store.write(run, 'wind', dict(version=1, summary=dict(
            wind=dict(status=route),
            weather=dict(status=state, temp=0, humidity=74, wind=0, direction=None, gust=0, rain=0))))

    def test_wait_for_local_sources_and_ignore_deferred_base_metrics(self):
        self.inputs = False
        self.tick(1)
        self.assertEqual(self.metrics, [self.row])
        self.assertEqual(self.queue.status(50)['windUsed'], 0)
        self.inputs = True
        self.queue.wind_load = self.save_weather
        self.tick(60)
        state = self.restart().status(90)
        self.assertEqual((state['windUsed'], state['bothDone'], state['windPending']), (1, 1, 0))
        self.assertEqual(state['done'], 0)  # No pulse or ascent in this fixture.
        self.assertEqual(self.loaded, [self.row])

    def test_short_run_counts_only_for_weather_and_needs_route_coverage(self):
        self.row['distanceMeters'] = 550
        self.store.update(self.row, mcpActivity={'schema': 1})
        self.queue.wind_load = lambda r: self.save_weather(r, route='partial')
        self.assertEqual(self.queue.status(0)['priorityPlan']['next'], 'weather')
        self.assertEqual(self.queue.status(0, True)[0], self.row)
        self.tick(1)
        s = self.queue.status(30)
        self.assertEqual((s['total'], s['windTotal'], s['windDone'], s['windDeferred']), (0, 1, 0, 1))
        self.queue.wind_load = self.save_weather
        self.tick(3700)
        self.assertEqual(self.restart().status(3800)['bothDone'], 1)
        self.assertEqual(self.store.read(self.row)['km'], [])
        self.assertEqual(self.metrics, [])

    def test_interval_weather_does_not_wait_for_training_details_or_duplicate(self):
        self.row['plan']['intent'] = 'intervals'
        self.queue.wind_load = self.save_weather
        self.tick(1)
        self.assertEqual(self.loaded, [self.row])
        self.assertFalse(self.metrics)
        self.tick(30)
        self.assertEqual(self.loaded, [self.row])
        self.assertEqual(self.metrics, [self.row])

    def test_partial_weather_retries_in_existing_budget_after_restart(self):
        self.queue.wind_load = lambda r: self.save_weather(r, state='partial')
        self.tick(1)
        self.queue = self.restart()
        self.queue.wind_load = self.save_weather
        self.tick(300)
        self.assertEqual(self.queue.status(320)['windUsed'], 1)
        self.tick(3700)
        self.assertEqual(self.queue.status(3800)['windUsed'], 2)
        self.assertEqual(self.queue.status(3800)['bothDone'], 1)

    def test_incomplete_kilometre_set_is_not_complete(self):
        self.save_weather(self.row)
        saved = self.store.read(self.row)
        saved['km'] = [dict(km=1, head=0), dict(km=3, head=4)]
        self.store.write(self.row, 'metrics', saved)
        self.assertEqual(self.queue.status(1)['windPending'], 1)

    def test_completed_runs_do_not_read_gps_again_and_missing_gust_is_retried(self):
        self.save_weather(self.row)
        with patch.object(self.queue, 'wind_ready', side_effect=AssertionError):
            self.assertEqual(self.queue.status(1)['bothDone'], 1)
            self.assertEqual(self.queue.status(2)['bothDone'], 1)
        wind = self.store.read(self.row, 'wind')
        wind['summary']['weather']['gust'] = None
        self.store.write(self.row, 'wind', wind)
        self.assertEqual(self.queue.status(3)['windPending'], 1)

    def test_legacy_classification_survives_cached_status(self):
        self.store.update(self.row, multisport={'track': {'bins': [1]}},
                          km=[dict(km=n, head=0, pulse=115, ascent=0) for n in (1, 2)],
                          temperature=0, humidity=75)
        self.queue.wind_ready = lambda run, data: None if data.get('multisport') else True
        for now in (1, 2):
            s = self.queue.status(now)
            self.assertEqual((s['windPending'], s['bothDone']), (0, 1))

    def test_opt_out_pause_budget_and_forget(self):
        self.queue.set_wind(False)
        self.tick(1)
        self.queue.set_wind(True)
        self.queue.control(Control(action='pause', days=90))
        self.tick(60)
        self.queue.control(Control(action='start', days=90))
        self.queue.save(dict(self.queue.state(), windDay='2026-03-14', windLimit=4, windUsed=4))
        self.tick(100)
        self.assertEqual(self.queue.status(110)['windUsed'], 4)
        self.core.iso_today = lambda: date(2026, 3, 15)
        self.store.update(self.row, windForgotten=True)
        self.tick(130)
        self.assertEqual(self.queue.status(150)['windUsed'], 0)
        self.assertFalse(self.loaded)

    def test_legacy_or_outside_weather_window_do_not_start_new_work(self):
        self.inputs = None
        self.tick(1)
        self.inputs = True
        self.queue.control(Control(action='start', days=180))
        self.core.iso_today = lambda: date(2026, 7, 1)
        self.tick(100)
        self.assertFalse(self.loaded)
        self.assertEqual(self.queue.status(120)['windTotal'], 0)
