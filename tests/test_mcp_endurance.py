from contextlib import closing, nullcontext
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch, Mock
from zoneinfo import ZoneInfo
import sqlite3

from garmin_mcp_source import GarminMcp, SourceBlocked
from studio_analytics import mcp_endurance as e, period_archive_retention as r

TODAY = date(2026, 12, 24)
DAY = str(TODAY)
PREV = str(TODAY - timedelta(days=1))
START = str(TODAY - timedelta(days=2))
TZ = ZoneInfo("Europe/Zagreb")


def response(**kw):
    return {"start_date": START, "end_date": DAY, "current_date": DAY,
            "current_score": 7777, "period_avg_score": 99,
            "period_max_score": 9999, "weekly_breakdown": [
                {"week_start": PREV, "avg_score": 1234, "max_score": 5678}],
            **kw}


class EnduranceTest(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.db = self.folder / "test.sqlite3"
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("CREATE TABLE fixture (i INT)")
            db.commit()
        self.scope = (r._ref(self.db), sha256(b"666").hexdigest())
        self.expected = self.scope
        (self.folder / r.BIND).write_bytes(r._binding(self.db,self.scope[1]))
        self.core = SimpleNamespace(ARCHIVE_PATH=self.db, LOCAL_TZ=TZ, iso_today=lambda:TODAY)
        self.mcp = GarminMcp()
        self.mcp.configure(self.folder / "guard.json", lambda:self.expected)
        self.mcp.session = object()
        self.mcp.ratio_generation = 1
        self.mcp._owner = (self.mcp.session, 1, self.scope)
        self.marker = (1, self.scope)
        self.now = datetime.now(timezone.utc) - timedelta(minutes=5)
        no_net = Mock(side_effect=AssertionError("Network forbidden"))
        for target in ("socket.socket.connect", "socket.socket.connect_ex", "socket.create_connection"):
            p=patch(target,no_net);p.start();self.addCleanup(p.stop)
        self.addCleanup(no_net.assert_not_called)
        p=patch.object(r,"root",return_value=self.folder);p.start();self.addCleanup(p.stop)

    def stamps(self,offset=0):
        then=self.now+timedelta(seconds=offset)
        return then.isoformat(),(then+timedelta(milliseconds=5)).isoformat()

    def cap(self,raw,offset=0):
        return e.capture_bound(self.core,self.mcp,raw,START,DAY,self.scope,self.marker,
                               self.stamps(offset),directory=self.folder)

    def local(self):
        return e.read_reported(self.core,TODAY,self.scope,self.mcp.current_scope,directory=self.folder)

    def test_exact_dto_only_not_weekly(self):
        self.assertEqual(self.cap(response(current_date=PREV)),{"observedDays":1,"savedFields":1})
        rows = self.local()["rows"]
        self.assertEqual([(x["date"],x["score"]) for x in rows],[(PREV,7777)])
        self.assertEqual(rows[0]["source"],e.SOURCE_LABEL)
        self.assertEqual(self.cap(response(current_date=None))["observedDays"],0)
        self.assertEqual(self.local()["rows"],rows)

    def test_invalid_date_value_and_envelope_never_writes(self):
        for day in (None, "2026-12-24T00:00:00", "2026-12-25", "2026-12-21"):
            self.assertEqual(e.verified_rows(response(current_date=day),START,DAY),{})
        for score in ("7777", None, True, float("nan"), float("inf"), -1, 10**50):
            self.assertEqual(e.verified_rows(response(current_score=score),START,DAY),{})
        for raw in (response(start_date=PREV), response(request_errors=["429"])):
            with self.assertRaises(ValueError): self.cap(raw)
        self.assertIsNone(self.local())

    def test_owner_generation_and_out_of_order(self):
        with self.assertRaises(SourceBlocked): self.cap(response(ownerId=123))
        self.cap(response(current_score=7000))
        self.cap(response(current_score=7100),20)
        self.cap(response(current_score=6900),10)
        self.assertEqual(self.local()["rows"][0]["score"],7100)
        self.mcp.ratio_generation=2
        with self.assertRaises(ValueError): self.cap(response(current_score=8000),30)
        self.expected=(self.scope[0],sha256(b"other").hexdigest())
        self.assertIsNone(self.local())

    def test_equal_actual_scores_on_separate_dates_preserved(self):
        self.cap(response(current_date=PREV))
        self.cap(response(),10)
        self.assertEqual([(x["date"],x["score"]) for x in self.local()["rows"]],
                         [(PREV,7777),(DAY,7777)])

    def test_registered_job_uses_only_existing_client_recent_range(self):
        self.mcp.tools={e.TOOL}
        self.mcp.read_bound=Mock(return_value=response(current_date=PREV))
        self.mcp.stamps=Mock(return_value=self.stamps())
        self.mcp.marker=Mock(return_value=self.marker)
        self.mcp.refresh_permission=lambda:nullcontext()
        job=e.make_job(self.core,self.mcp,lambda:self.scope)
        self.assertEqual(job.run().state,"received")
        self.mcp.read_bound.assert_called_once_with(e.TOOL,{"start_date":START,"end_date":DAY},self.scope)
        self.assertEqual(self.local()["rows"][0]["date"],PREV)

    def test_native_overlay_is_nonmutating_exact_dated_and_rejects_bad_provider(self):
        self.cap(response(current_date=PREV))
        native=[{"date":START,"score":6100},{"date":PREV,"score":6200}]
        rows=e.overlay(native,self.local(),START,DAY)
        self.assertEqual([(x["date"],x["score"]) for x in rows],[(START,6100),(PREV,7777)])
        self.assertEqual(native[1]["score"],6200)
        self.assertIs(e.overlay(native,{"source":"weekly"},START,DAY),native)
    def test_passive_route_preserves_legacy_bytes_and_provenance(self):
        import json
        from fastapi import APIRouter, Response
        from studio_analytics import native_performance_history as h

        self.cap(response(current_date=PREV))
        checkout=self.folder/"checkout";checkout.mkdir()
        seed=self.folder/"seed.json"
        seed.write_text(json.dumps({"version":1,"source":h.SOURCE,"scope":"garmin-account",
            "through":DAY,"metrics":{"endurance":{START:{"score":6100},PREV:{"score":6200}},
                                      "tolerance":{}}}),encoding="utf-8")
        original=seed.read_bytes()
        self.core.ROOT=checkout
        self.core.ENV={"GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH":str(seed)}
        self.core.GARMIN_MCP_EXECUTABLE="fake"
        self.core.garmin_mcp_source=SimpleNamespace(client=self.mcp)
        router=APIRouter()
        h.register_native_performance_history(router,self.core)
        read=router.routes[0].endpoint
        req=SimpleNamespace(headers={})
        with patch.dict("os.environ",{"GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH":"",
                                      "GARMIN_STUDIO_NATIVE_PERFORMANCE_OBSERVE":""}):
            resp=Response()
            result=read("endurance",TODAY,req,resp)
            self.assertEqual(resp.headers["cache-control"],"private, no-store")
            self.assertTrue(result["scopeAvailable"])
            self.assertEqual(result["legacySource"],"legacy-local")
            self.assertEqual(result["rows"][-1],{"date":PREV,"score":6200})
            self.assertEqual(result["mcpReportedScore"]["rows"][0]["score"],7777)
            self.expected=(self.scope[0],sha256(b"another").hexdigest())
            blocked=read("endurance",TODAY,req,Response())
            self.assertFalse(blocked["scopeAvailable"])
            self.assertEqual(blocked["rows"],[])
            self.assertIsNone(blocked["mcpReportedScore"])
        self.assertEqual(seed.read_bytes(),original)
    def extended(self,rows=None,current=None,**kw):
        return {"contract":e.DAILY_CONTRACT,"aggregation":"daily","start_date":START,"end_date":DAY,
            "rows":[{"date":PREV,"score":7000}] if rows is None else rows,
            "current":{"date":PREV,"score":7100,"classification":5} if current is None else current,
            "profileId":"666",**kw}

    def cap_extended(self,raw,offset=0):
        return e.capture_bound(self.core,self.mcp,raw,START,DAY,self.scope,self.marker,
                               self.stamps(offset),directory=self.folder,extended=True)

    def test_extended_daily_and_dto_distinct_old_stock_preserved(self):
        from studio_analytics import daily_source_archive as archive
        self.cap(response(current_date=PREV,current_score=6999))
        got=self.cap_extended(self.extended(),10)
        self.assertEqual(got,{"observedDays":1,"savedFields":2})
        local=self.local()
        self.assertEqual(local["source"],e.REPORT_LABEL)
        self.assertEqual(local["rows"][0]["score"],7000)
        self.assertEqual(local["rows"][0]["source"],e.DAILY_LABEL)
        self.assertEqual(local["currentDto"]["score"],7100)
        self.assertEqual(local["currentDto"]["classification"],5)
        stock=archive.read_range(self.folder,self.db,self.scope,first=PREV,last=PREV,
                                 source=e.SOURCE,zone=TZ)
        self.assertEqual(stock[PREV]["mcp"]["score"]["value"],6999)
        self.assertEqual(e.overlay([],local,START,DAY)[0]["score"],7000)

    def test_extended_wrong_weekly_owner_and_duplicate_dates_preserved(self):
        with self.assertRaises(ValueError):self.cap_extended(self.extended(aggregation="weekly"))
        with self.assertRaises(SourceBlocked):self.cap_extended(self.extended(profileId="777"))
        rows=[{"date":START,"score":6000},{"date":PREV,"score":7000},{"date":PREV,"score":7100}]
        got=self.cap_extended(self.extended(rows=rows))
        self.assertEqual(got["observedDays"],2)
        local=self.local()
        self.assertEqual([(x["date"],x["source"]) for x in local["rows"]],
                         [(START,e.DAILY_LABEL),(PREV,e.DTO_LABEL)])
        self.assertEqual(local["currentDto"]["date"],PREV)

    def test_same_scheduler_slot_prefers_extended_no_legacy_retry(self):
        self.mcp.tools={e.TOOL,e.DAILY_TOOL}
        self.mcp.read_bound=Mock(return_value=self.extended())
        self.mcp.stamps=Mock(return_value=self.stamps())
        self.mcp.marker=Mock(return_value=self.marker)
        self.mcp.refresh_permission=lambda:nullcontext()
        job=e.make_job(self.core,self.mcp,lambda:self.scope)
        self.assertEqual(job.run().state,"received")
        self.mcp.read_bound.assert_called_once_with(e.DAILY_TOOL,{"start_date":START,"end_date":DAY},self.scope)
        self.mcp.read_bound.reset_mock();self.mcp.read_bound.side_effect=SourceBlocked(429,"limited")
        with self.assertRaises(SourceBlocked):job.run()
        self.mcp.read_bound.assert_called_once_with(e.DAILY_TOOL,{"start_date":START,"end_date":DAY},self.scope)
        self.assertEqual(self.local()["rows"][0]["score"],7000)