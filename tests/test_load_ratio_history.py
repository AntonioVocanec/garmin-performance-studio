import asyncio
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from studio_analytics.load_ratio_history import (
    CONTRACT, FAILED_RETRY, LIMIT_RETRY, REQUEST_INTERVAL, ContractMissing,
    LoadRatioHistory, NoMeasurement, RateLimited, RatioArchive, checked_ratio,
)

END = date(2026, 12, 19)


def verified(day, ratio, **kwargs):
    return {"date": str(day), "source_calendar_date": str(day), "source_primary_tracker_verified": True,
            "load_ratio_provenance": CONTRACT, "load_ratio": ratio, **kwargs}


class ProvenanceTests(unittest.TestCase):
    def test_exact_native_stamp_and_primary_evidence(self):
        day = END
        self.assertEqual(checked_ratio(verified(day, 0), day), ("verified", 0.0))
        self.assertEqual(checked_ratio(verified(day, None), day), ("verified", None))
        raw = verified(day, .8)
        self.assertEqual(checked_ratio(dict(raw, source_calendar_date=str(day-timedelta(days=1))), day)[0], "unverified_date")
        self.assertEqual(checked_ratio(dict(raw, source_calendar_date=None), day)[0], "unverified_date")
        self.assertEqual(checked_ratio(dict(raw, source_primary_tracker_verified=False), day)[0], "unverified_device")
        self.assertEqual(checked_ratio(dict(raw, source_primary_tracker_verified=1), day)[0], "unverified_device")
        for value in (True, "0.8", float("inf"), -.1):
            self.assertEqual(checked_ratio(dict(raw, load_ratio=value), day)[0], "invalid_value")
        with self.assertRaises(ContractMissing):
            checked_ratio({"date": str(day), "load_ratio": .8}, day)

    def test_http_private_cache_and_explicit_same_origin_admission(self):
        from types import SimpleNamespace
        from unittest.mock import Mock, patch
        from fastapi.testclient import TestClient
        import app
        route='/api/analytics/garmin-load-ratio-history?day='+str(END)
        worker=SimpleNamespace(result=Mock(return_value={'ok':True,'state':'idle'}),
                               start=Mock(return_value={'ok':True,'state':'running'}))
        with patch.object(app.app.state,'load_ratio_history',worker,create=True), patch.object(app.core,'iso_today',return_value=END):
            client=TestClient(app.app)
            response=client.get(route)
            self.assertEqual(response.headers['Cache-Control'],'private, no-store')
            worker.result.assert_called_once_with(END)
            worker.start.assert_not_called()
            self.assertEqual(client.post(route,json={},headers={'Sec-Fetch-Site':'cross-site'}).status_code,403)
            self.assertEqual(client.post(route,data={}).status_code,403)
            worker.start.assert_not_called()
            self.assertEqual(client.post(route,json={},headers={'Sec-Fetch-Site':'same-origin'}).json()['state'],'running')
            worker.start.assert_called_once_with(END)

    def test_bounded_private_file_preserves_known_value_on_missing_repeat(self):
        with TemporaryDirectory() as work:
            a = RatioArchive(Path(work) / "isolated.sqlite3")
            a.add(END, .81, END, 1800000001)
            a.add(END, None, END, 1800000002)
            a.add(END-timedelta(days=365), 9, END, 1800000003)
            self.assertEqual(a.read(), {str(END): {"ratio": .81, "checkedAt": "2027-01-15T08:00:01+00:00"}})
            self.assertNotIn(b"device", a.path.read_bytes())
            self.assertFalse((Path(work) / "isolated.sqlite3").exists())


class QueueTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "isolated.sqlite3"
        self.t = 1800000000
        self.delays = []

    async def advance(self, seconds):
        self.delays.append(seconds)
        self.t += seconds
        await asyncio.sleep(0)

    def service(self, read, **kwargs):
        instance = LoadRatioHistory(self.path, lambda: END, read, clock=lambda:self.t, sleep=self.advance,
                                    **{"enabled": True, **kwargs})
        self.addAsyncCleanup(instance.close)
        return instance

    async def test_verified_chronic_is_independent_and_survives_missing_refresh(self):
        async def online(day):
            return verified(day, None, chronic_load=500)
        s = self.service(online)
        s.start_today()
        await s.task
        row = dict(date=str(END), sourceDate=str(END), chronicLoad=500,
                   primaryDeviceVerified=True, source='garmin-primary-chronic-load-v1')
        self.assertEqual(s.result(END)['chronicObservations'], [row])
        self.assertEqual(s.result(END-timedelta(days=1))['chronicObservations'], [])
        _, received = s.archive.read_chronic(END)
        self.assertIsNotNone(received)
        for patch in [dict(chronic_load=None), dict(chronic_load=True), dict(chronic_load=-1),
                      dict(source_primary_tracker_verified=False), dict(source_calendar_date='2026-01-01')]:
            async def missing(day):
                return {**verified(day, .9, chronic_load=999), **patch}
            self.t += 3601
            s = self.service(missing)
            s.start_today()
            await s.task
            self.assertEqual(s.result(END)['chronicObservations'], [row])
            self.assertEqual(s.archive.read_chronic(END)[1], received)
        self.assertEqual(s.result(END)['observations'][-1]['ratio'], .9)

    async def test_daily_only_today_resumes_after_restart_and_rolls_over(self):
        calls = []
        today = END
        async def online(day):
            calls.append(day)
            return verified(day, len(calls) / 10)
        s = self.service(online)
        s.today = lambda: today
        s.start_today()
        first = s.task
        s.start_today()
        s.start(END-timedelta(days=1))
        self.assertIs(s.task, first)
        await first
        self.assertEqual(calls, [END])
        self.assertTrue(s.result(today)["daily"])
        self.assertFalse(s.result(today-timedelta(days=1))["daily"])
        self.assertTrue(s.result(today)["canStart"])  # Older history is still missing.
        s = self.service(online)
        s.today = lambda: today
        self.t += 3599
        s.start_today()
        self.assertIsNone(s.task)
        self.t += 1
        s.start_today()
        await s.task
        self.assertEqual(calls, [END, END])
        self.t += 900
        today += timedelta(days=1)
        s.start_today()
        await s.task
        self.assertEqual(calls, [END, END, today])
        self.assertEqual(s.result(END)["observations"], [{"date":str(END), "ratio":.2}])
        self.assertEqual(s.result(today)["observations"][-1], {"date":str(today), "ratio":.3})

    async def test_daily_respects_admission_backoff_and_source_proof(self):
        calls = []
        async def limited(day):
            calls.append(day)
            if len(calls)==1:
                raise RateLimited
            return dict(verified(day, .8), source_primary_tracker_verified=False)
        for kwargs in ({"enabled":False}, {"available":lambda:False}, {"contract_available":lambda:False}):
            s = self.service(limited, **kwargs)
            s.start_today()
            self.assertIsNone(s.task)
        s = self.service(limited)
        s.start_today()
        await s.task
        self.t += LIMIT_RETRY - 1
        s.start_today()
        self.assertEqual(s.result(END)["state"], "rate_limited")
        self.t += 1
        s.start_today()
        await s.task
        self.assertEqual(s.result(END)["observations"], [])
        s.start_today()
        await s.task
        self.assertEqual(calls, [END, END])

    async def test_daily_service_waits_for_mcp_and_never_walks_the_window(self):
        calls = []
        async def online(day):
            calls.append(day)
            return verified(day, 0)
        s = self.service(online, available=lambda:len(self.delays)>1)
        async def tick(seconds):
            await self.advance(seconds)
            if len(self.delays) == 4:
                raise asyncio.CancelledError
        s.sleep = tick
        with self.assertRaises(asyncio.CancelledError):
            await s.serve()
        self.assertEqual(calls, [END])
        self.assertEqual(self.delays, [60, 900, 900, 900])

    async def test_passive_and_disabled_are_read_only(self):
        async def remote(_):self.fail("Passive local GET must not call MCP")
        s = self.service(remote, enabled=False)
        self.assertEqual(s.result(END)["state"], "disabled")
        self.assertFalse(s.start(END)["canStart"])
        self.assertIsNone(s.task)
        self.assertFalse(s.archive.path.exists())

    async def test_serial_window_same_job_gaps_and_cached_repeat(self):
        calls = []
        gate = asyncio.Event()
        async def online(day):
            calls.append(day)
            if day == END:
                await gate.wait()
                return verified(day, 0)
            age = (END-day).days
            if age == 1:raise NoMeasurement
            if age == 2:return dict(verified(day, 8), source_calendar_date=None)
            if age == 3:return dict(verified(day, 8), source_primary_tracker_verified=False)
            if age == 4:return verified(day, None)
            return verified(day, .81)
        s = self.service(online)
        self.assertEqual(s.result(END)["state"], "idle")
        self.assertEqual(s.start(END)["state"], "running")
        first = s.task
        self.assertEqual(s.start(END)["state"], "running")
        self.assertEqual(s.start(END-timedelta(days=1))["state"], "running")
        self.assertIs(s.task, first)
        await asyncio.sleep(0)
        self.assertEqual(calls, [END])
        self.assertEqual(s.result(END)["observations"], [])
        gate.set()
        await first
        self.assertEqual(len(calls), 28)
        self.assertEqual(self.delays, [REQUEST_INTERVAL]*27)
        rows = {r["date"]:r["ratio"] for r in s.result(END)["observations"]}
        self.assertEqual(len(rows), 25)
        self.assertEqual(rows[str(END)], 0)
        self.assertIsNone(rows[str(END-timedelta(days=4))])
        self.assertNotIn(str(END-timedelta(days=2)),rows)
        self.assertEqual(s.start(END)["state"], "cached")
        self.assertIs(s.task,first)

    async def test_aggregate_diagnostics_never_preserve_raw_payloads(self):
        async def sample(day):
            if day == END:
                return dict(verified(day, .9), verification_reason="SHOULD NOT LEAK")
            if day == END-timedelta(days=1):
                return dict(verified(day, None), source_calendar_date=None,
                    verification_reason="contradictory_primary_device")
            if day == END-timedelta(days=2):
                return dict(verified(day, None), source_calendar_date=None, verification_reason={"device":123})
            return verified(day, None)
        service = self.service(sample)
        before = service.result(END)["fill"]
        self.assertEqual(before, {"attempted":0,"outcomes":{}})
        service.start(END)
        await service.task
        self.assertEqual(service.result(END)["fill"], {"attempted":28, "outcomes":{
            "verified":1,"contradictory_primary_device":1,"unverified_date":1,"native_ratio_unavailable":25}})
        self.assertNotIn("SHOULD NOT LEAK", str(service.result(END)["fill"]))

    async def test_timeout_and_rate_limits_do_not_walk_other_days(self):
        for error,state,wait in [(TimeoutError(),"backoff",FAILED_RETRY),(RateLimited(),"rate_limited",LIMIT_RETRY)]:
            calls=[]
            async def fail(day):
                calls.append(day)
                raise error
            s=self.service(fail)
            s.start(END)
            await s.task
            self.assertEqual(s.result(END)["state"],state)
            self.assertEqual(s.result(END)["retryAfter"],wait)
            self.assertEqual(s.start(END)["state"],state)
            self.assertEqual(calls,[END])

    async def test_unadvertised_contract_stops_without_an_account_call(self):
        async def old(day):self.fail("Do not read an unadvertised MCP workload contract")
        s=self.service(old,contract_available=lambda:False)
        self.assertEqual(s.start(END)["state"],"contract_missing")
        self.assertIsNone(s.task)

    async def test_contract_recovery_requires_new_session(self):
        calls=[]
        async def read(day):
            calls.append(day)
            return {} if len(calls)==1 else verified(day, .8)
        generation=[1]
        s=self.service(read, generation=lambda:generation[0])
        s.start_today()
        await s.task
        self.t+=86400
        s.start_today()
        self.assertEqual(s.result(END)["state"],"contract_missing")
        generation[0]+=1
        s.start_today()
        await s.task
        self.assertEqual(calls,[END,END])
        self.assertEqual(s.archive.read()[str(END)]["ratio"],.8)

    async def test_manual_chronic_gap(self):
        calls=[]
        async def read(day):
            calls.append(day)
            return verified(day,None,chronic_load=400 if len(calls)>1 else None)
        s=self.service(read)
        end=END-timedelta(days=1)
        for day in s.days(end):
            s.archive.add(day,.8,END,self.t-86400)
            if day!=end:s.archive.add_chronic(day,350,END)
        s.start(end)
        await s.task
        self.assertFalse(s.start(end)["canStart"])
        self.t+=86400
        s.start(end)
        await s.task
        self.assertEqual(calls,[end,end])
        self.assertEqual(len(s.result(end)["chronicObservations"]),28)
        self.assertEqual(s.archive.read()[str(end)]["ratio"],.8)

    async def test_unpatched_source_stops_after_first_answer(self):
        calls=[]
        async def old(day):
            calls.append(day)
            return {"date":str(day), "load_ratio": .8}
        s=self.service(old)
        s.start(END)
        await s.task
        self.assertEqual(s.result(END)["state"],"contract_missing")
        self.assertEqual(calls,[END])
        self.assertFalse(s.archive.path.exists())

    async def test_mcp_adapter_uses_one_named_tool_and_rejects_throttle(self):
        from types import SimpleNamespace
        from unittest.mock import AsyncMock
        from garmin_mcp_source import GarminMcp
        import json
        mcp = GarminMcp()
        mcp.ratio_capability = True
        base = SimpleNamespace(isError=False, content=[SimpleNamespace(text=json.dumps(verified(END,.8)))])
        mcp.session = SimpleNamespace(call_tool=AsyncMock(return_value=base))
        value = await mcp.ratio_status(END)
        self.assertEqual(value["load_ratio"],.8)
        mcp.session.call_tool.assert_awaited_once_with("get_studio_dated_load_ratio", {"date":str(END)})
        mcp.session.call_tool.return_value = SimpleNamespace(isError=True,content=[SimpleNamespace(text="Error: 429")])
        with self.assertRaises(RateLimited):
            await mcp.ratio_status(END)
        with self.assertRaises(RateLimited):
            await mcp.ratio_status(END)
        self.assertEqual(mcp.session.call_tool.await_count,2)

    async def test_shutdown_cancels_worker(self):
        gate=asyncio.Event()
        async def wait(_):await gate.wait()
        s=self.service(wait)
        s.start(END)
        await asyncio.sleep(0)
        await s.close()
        self.assertTrue(s.task.cancelled())
        self.assertFalse(s.archive.path.exists())

