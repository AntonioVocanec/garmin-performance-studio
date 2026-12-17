from collections import OrderedDict
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import FrozenInstanceError
from datetime import datetime
from io import BytesIO
import json
from threading import Event
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from studio_analytics import run_weather as weather


HOUR = 3600
DAY = 24 * HOUR
TODAY = int(datetime.fromisoformat("2026-10-25T00:00:00Z").timestamp())


def sample(midnight=TODAY):
    hourly = {"time": list(range(midnight, midnight + DAY, HOUR)),
              "temperature_2m": [12.5] * 24, "relative_humidity_2m": [80] * 24,
              "wind_speed_10m": [15] * 24, "wind_direction_10m": [270] * 24,
              "wind_gusts_10m": [30] * 24, "rain": [1.5] * 24, "showers": [0.5] * 24}
    units = {"time": "unixtime", "temperature_2m": "°C", "relative_humidity_2m": "%",
             "wind_speed_10m": "km/h", "wind_direction_10m": "°", "wind_gusts_10m": "km/h",
             "rain": "mm", "showers": "mm"}
    return {"utc_offset_seconds": 0, "hourly": hourly, "hourly_units": units}


def response(url, *, timeout):
    day = parse_qs(urlsplit(url).query)["start_date"][0]
    midnight = int(datetime.fromisoformat(day + "T00:00:00Z").timestamp())
    return BytesIO(json.dumps(sample(midnight)).encode())


class RunWeatherTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(weather, "_cache", OrderedDict()))
        self.enterContext(patch.object(weather, "_pending", {}))
        self.now = self.enterContext(patch.object(weather, "time", return_value=TODAY + 12 * HOUR))
        self.timer = self.enterContext(patch.object(weather, "monotonic", return_value=100))
        self.http = self.enterContext(patch.object(weather, "urlopen", side_effect=response))

    def lookup(self, day=TODAY, lat=10.17386, lon=-20.69341):
        return weather.history(lat, lon, day + 300.75, day + HOUR)

    def test_forecast_sends_only_rounded_region_and_utc_day_and_combines_liquid_rain(self):
        rows = self.lookup()
        self.assertEqual(list(rows), [TODAY, TODAY + HOUR])
        self.assertEqual(rows[TODAY], weather.Hour(12.5, 80, 2, 15, 270, 30, "Open-Meteo Forecast"))
        with self.assertRaises(FrozenInstanceError):
            rows[TODAY].temp = 3
        url = urlsplit(self.http.call_args.args[0])
        self.assertEqual((url.scheme, url.netloc, url.path), ("https", "api.open-meteo.com", "/v1/forecast"))
        query = parse_qs(url.query)
        self.assertEqual((query["latitude"], query["longitude"]), (["10.2"], ["-20.7"]))
        self.assertEqual(query["start_date"], ["2026-10-25"])
        self.assertEqual(query["end_date"], query["start_date"])
        self.assertEqual((query["timezone"], query["timeformat"]), (["GMT"], ["unixtime"]))
        self.assertIn("showers", query["hourly"][0].split(","))
        self.assertNotIn("precipitation", query["hourly"][0].split(","))
        self.assertGreater(self.http.call_args.kwargs["timeout"], 0)

    def test_utc_midnight_and_archive_boundary_do_not_mix_or_double_count_showers(self):
        midnight = TODAY - 6 * DAY
        rows = weather.history(10, -20, midnight - 60, midnight + 60)
        self.assertEqual(list(rows), [midnight - HOUR, midnight, midnight + HOUR])
        self.assertEqual([r.rain for r in rows.values()], [1.5, 2, 2])
        self.assertEqual(rows[midnight - HOUR].source, "Open-Meteo Archive")
        urls = [urlsplit(call.args[0]) for call in self.http.call_args_list]
        self.assertEqual([url.netloc for url in urls], ["archive-api.open-meteo.com", "api.open-meteo.com"])
        self.assertNotIn("showers", parse_qs(urls[0].query)["hourly"][0].split(","))

    def test_incomplete_or_invalid_fields_stay_unknown_and_zeros_survive(self):
        payload = sample()
        data = payload["hourly"]
        data["temperature_2m"][:2] = [0, float("nan")]
        data["relative_humidity_2m"][:2] = [0, 101]
        data["wind_speed_10m"][:2] = [0, -1]
        data["wind_direction_10m"][:2] = [0, 361]
        data["wind_gusts_10m"][:2] = [0, True]
        data["rain"][:2] = [0, 0]
        data["showers"][:2] = [0, None]
        rows = weather._parse(payload, TODAY, True)
        self.assertEqual(rows[TODAY], weather.Hour(0, 0, 0, 0, 0, 0, "Open-Meteo Forecast"))
        self.assertNotIn(TODAY + HOUR, rows)
        payload["hourly_units"]["wind_speed_10m"] = "mph"
        data["showers"].pop()
        row = weather._parse(payload, TODAY, True)[TODAY]
        self.assertEqual((row.wind, row.rain, row.temp), (None, None, 0))

    def test_wrong_date_offset_and_misaligned_hours_are_rejected(self):
        self.assertEqual(weather._parse(sample(TODAY - DAY), TODAY, True), {})
        self.assertEqual(weather._parse({**sample(), "utc_offset_seconds": 7200}, TODAY, True), {})
        for invalid in [TODAY, TODAY + 1, None, "01:00"]:
            payload = sample()
            payload["hourly"]["time"][1] = invalid
            self.assertEqual(weather._parse(payload, TODAY, True), {})
        self.http.side_effect = lambda *a, **kw: BytesIO(b"bad json")
        self.assertEqual(self.lookup(), {})

    def test_invalid_queries_never_leave_the_process(self):
        for lat, lon in [(90.001, 12), (1, -180.001), (None, 1), (False, 1), (float("nan"), 1)]:
            self.assertEqual(self.lookup(lat=lat, lon=lon), {})
        for start, end in [(None, TODAY), (TODAY, float("inf")), (TODAY, TODAY + DAY),
                           (TODAY, TODAY - 5), (TODAY - 3 * DAY, TODAY)]:
            self.assertEqual(weather.history(10, -20, start, end), {})
        self.http.assert_not_called()

    def test_cache_is_bounded_and_never_uses_stale_data_after_failure(self):
        with patch.object(weather, "_MAX_DAYS", 2):
            rows = self.lookup()
            rows.clear()
            self.assertTrue(self.lookup(lat=10.21345))
            self.http.assert_called_once()
            self.lookup(day=TODAY - DAY)
            self.lookup(lon=1)
            self.lookup()
            self.assertEqual(self.http.call_count, 4)
        self.timer.return_value += 601
        self.http.side_effect = TimeoutError()
        self.assertEqual(self.lookup(), {})
        self.timer.return_value += 31
        self.http.side_effect = response
        self.assertTrue(self.lookup())

    def test_simultaneous_queries_for_one_region_share_one_request(self):
        waiting = Event()

        class ObservedFuture(Future):
            def result(self, timeout=None):
                waiting.set()
                return super().result(timeout)

        def delayed(*args, **kwargs):
            self.assertTrue(waiting.wait(2))
            return response(*args, **kwargs)

        self.http.side_effect = delayed
        with patch.object(weather, "Future", ObservedFuture), ThreadPoolExecutor(2) as pool:
            a, b = [pool.submit(self.lookup) for _ in range(2)]
            self.assertTrue(a.result())
            self.assertEqual(a.result(), b.result())
        self.http.assert_called_once()


    def test_manual_retry_replaces_negative_and_incomplete_cache_but_reuses_zero_wind(self):
        args=(10,20,TODAY,TODAY+600)
        self.http.side_effect=TimeoutError()
        self.assertFalse(weather.history(*args))
        self.assertFalse(weather.history(*args))
        self.http.assert_called_once()
        values=sample()
        values['hourly']['wind_direction_10m'][0]=None
        self.http.side_effect=lambda *a,**kw:BytesIO(json.dumps(values).encode())
        self.assertIsNone(weather.history(*args,retry=True)[TODAY].direction)
        values['hourly']['wind_speed_10m'][0]=0
        self.assertEqual(weather.history(*args,retry=True)[TODAY].wind,0)
        self.assertEqual(weather.history(*args,retry=True)[TODAY].wind,0)
        self.assertEqual(self.http.call_count,3)
