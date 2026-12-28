from contextlib import closing, nullcontext
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch, Mock
from zipfile import ZipFile
from zoneinfo import ZoneInfo
import sqlite3

from garmin_mcp_source import GarminMcp, SourceBlocked
from studio_analytics import mcp_running_economy as e, period_archive_retention as r, daily_source_archive as archive

TODAY=date(2026,12,24)
DAY=str(TODAY)
PREV=str(TODAY-timedelta(days=1))
START=str(TODAY-timedelta(days=2))
TZ=ZoneInfo("Europe/Zagreb")


def point(day=DAY,score=201,classification="WELL_TRAINED"):
    return {"calendarDate":day,"score":score,"classification":classification}


def response(rows=None,**kw):
    return {"contract":e.CONTRACT,"start_date":START,"end_date":DAY,"aggregation":"daily",
            "rows":[point()] if rows is None else rows,"profileId":"666",**kw}


class EconomyHistory(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory();self.addCleanup(tmp.cleanup);self.folder=Path(tmp.name)
        self.db=self.folder/"test.sqlite3"
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("CREATE TABLE fixture (i INT)");db.commit()
        self.scope=(r._ref(self.db),sha256(b"666").hexdigest());self.expected=self.scope
        (self.folder/r.BIND).write_bytes(r._binding(self.db,self.scope[1]))
        self.core=SimpleNamespace(ARCHIVE_PATH=self.db,LOCAL_TZ=TZ,iso_today=lambda:TODAY)
        self.mcp=GarminMcp();self.mcp.configure(self.folder/"guard.json",lambda:self.expected)
        self.mcp.session=object();self.mcp.ratio_generation=1
        self.mcp._owner=(self.mcp.session,1,self.scope);self.marker=(1,self.scope)
        self.now=datetime.now(timezone.utc)-timedelta(minutes=5)
        no_net=Mock(side_effect=AssertionError("External network forbidden"))
        for target in ("socket.socket.connect","socket.socket.connect_ex","socket.create_connection"):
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

    def test_exact_value_missing_today_no_false_row(self):
        self.assertEqual(self.cap(response([point(PREV)])),{"observedDays":1,"savedFields":1})
        rows=self.local()["rows"]
        self.assertEqual([(x["date"],x["score"]) for x in rows],[(PREV,201)])
        self.assertEqual(rows[0]["classification"],"WELL_TRAINED")
        self.assertEqual(self.cap(response([]))["observedDays"],0)
        self.assertEqual(self.local()["rows"],rows)

    def test_invalid_contract_date_score_and_conflicts(self):
        for v in (response(aggregation="weekly"),response(contract="native"),response(start_date=PREV),
                  response(rows=[{**point(),"source":"unexpected"}])):
            with self.assertRaises(ValueError):self.cap(v)
        for day in ("2026-12-25","2026-12-24T00:00:00",None):
            self.assertEqual(self.cap(response([point(day)]))["observedDays"],0)
        for score in (0,-1,None,False,float("nan"),"201",10**50):
            self.assertEqual(self.cap(response([point(score=score)]))["observedDays"],0)
        self.assertEqual(self.cap(response([point(score=200),point(score=201)]))["observedDays"],0)
        self.assertIsNone(self.local())

    def test_score_classification_atomic_and_stamps_preserved(self):
        self.cap(response([point(score=202)]))
        self.cap(response([point(score=200,classification=None)]),20)
        self.cap(response([point(score=198)]),10)
        row=self.local()["rows"][0]
        self.assertEqual(row["score"],200);self.assertIsNone(row["classification"])
        self.assertEqual(self.cap(response([]),30)["observedDays"],0)
        self.assertEqual(self.local()["rows"][0],row)

    def test_owner_generation_and_same_score_different_dates(self):
        with self.assertRaises(SourceBlocked):self.cap(response(profileId="777"))
        self.cap(response([point(PREV),point()]))
        self.assertEqual([(x["date"],x["score"]) for x in self.local()["rows"]],
                         [(PREV,201),(DAY,201)])
        self.mcp.ratio_generation=2
        with self.assertRaises(ValueError):self.cap(response([point(score=202)]),20)
        self.expected=(self.scope[0],sha256(b"other").hexdigest())
        self.assertIsNone(self.local())

    def test_full_native_history_preserved_and_atomic_current_projection(self):
        native_rows=[{"date":str(TODAY-timedelta(days=i)),"score":210,
                      "classification":"TRAINED"} for i in reversed(range(1,365))]
        legacy={"history":native_rows,"date":PREV,"score":210,"classification":"TRAINED",
                "windowStart":str(TODAY-timedelta(days=89)),"windowEnd":PREV}
        self.cap(response([point(PREV,201,None)]))
        result=e.merge_profile(legacy,self.local(),TODAY)
        self.assertEqual(len(result["history"]),364)
        self.assertEqual(result["date"],PREV);self.assertEqual(result["score"],201)
        self.assertIsNone(result["classification"])
        self.assertEqual(legacy["history"][-1]["score"],210)
        self.assertEqual(result["sampleDays90d"],89)
        self.cap(response([point(DAY,200,None)]),10)
        result=e.merge_profile(legacy,self.local(),TODAY)
        self.assertEqual(len(result["history"]),365)
        self.assertEqual(result["date"],DAY);self.assertEqual(result["change90d"],-10)
        self.assertEqual(result["sampleDays90d"],90)
        self.assertEqual(result["history"][0],native_rows[0])
        self.assertIs(e.merge_profile(legacy,{"source":"fake"},TODAY),legacy)

    def job(self,raw):
        self.mcp.tools={e.TOOL};self.mcp.read_bound=Mock(return_value=raw)
        self.mcp.stamps=Mock(return_value=self.stamps(20));self.mcp.marker=Mock(return_value=self.marker)
        self.mcp.refresh_permission=lambda:nullcontext()
        return e.make_job(self.core,self.mcp,lambda:self.scope)

    def test_verified_empty_window_preserves_last_reading_and_retry_interval(self):
        self.cap(response([point(PREV)]))
        before=self.local()
        job=self.job(response([]))
        result=job.run()
        self.assertEqual((result.state,result.retry_after,job.retry),("empty",1800,1800))
        evidence=result.evidence
        self.assertIs(evidence.changed,False)
        self.assertEqual((evidence.coverage,evidence.records,evidence.source_day),("missing",0,None))
        self.assertEqual(evidence.fetched_at,self.stamps(20)[1])
        self.assertEqual(self.local(),before)
        self.mcp.read_bound.assert_called_once_with(e.TOOL,{"start_date":START,"end_date":DAY},self.scope)

    def test_unverified_or_rejected_rows_are_not_a_successful_empty_check(self):
        for raw in (None,{"_studioConfirmedEmpty":True},response([point(score=0)])):
            result=self.job(raw).run()
            self.assertEqual(result.state,"deferred")
            self.assertIsNone(result.evidence)
        with self.assertRaises(SourceBlocked):self.job(response([],profileId="777")).run()
        with self.assertRaises(ValueError):self.job(response([],start_date=PREV)).run()
        self.assertIsNone(self.local())

    def test_received_evidence_uses_only_verified_observation_dates(self):
        result=self.job(response([point(PREV),point(score=0),point(START)])).run()
        self.assertEqual(result.state,"received")
        evidence=result.evidence
        self.assertEqual((evidence.coverage,evidence.records,evidence.source_day),("partial",2,PREV))
        self.assertEqual(evidence.fetched_at,self.stamps(20)[1])
        self.assertIsNone(evidence.changed)

    def test_single_guarded_job_no_provider_when_missing_or_rejected(self):
        job=self.job(response([point(PREV)]))
        self.mcp.tools=set()
        self.assertEqual(job.run().state,"deferred");self.mcp.read_bound.assert_not_called()
        self.mcp.tools={e.TOOL}
        result=job.run()
        self.assertEqual(result.state,"received")
        self.assertEqual((result.evidence.coverage,result.evidence.source_day),("current",PREV))
        self.mcp.read_bound.assert_called_once_with(e.TOOL,{"start_date":START,"end_date":DAY},self.scope)
        self.mcp.read_bound.reset_mock();self.mcp.read_bound.side_effect=SourceBlocked(429,"limited")
        with self.assertRaises(SourceBlocked):job.run()
        self.assertEqual(self.mcp.read_bound.call_count,1)
        self.assertEqual(len(self.local()["rows"]),1)

    def test_archive_namespace_preserves_other_sources_and_backup_all_days(self):
        start,fetched=self.stamps()
        archive.save_day(self.folder,self.db,self.scope,day=DAY,source_date=DAY,source="healthStatus",
                         producer="mcp",values={"nightHeartRate":50},requested_at=start,fetched_at=fetched,zone=TZ)
        other=archive._scope(self.folder,self.db,self.scope)/(DAY+".json")
        before=other.read_bytes()
        self.cap(response([point(PREV),point()]))
        self.assertEqual(other.read_bytes(),before)
        backups=list(archive.iter_backup_entries(self.folder,self.db,self.scope,zone=TZ,
                                         namespace=archive.ECONOMY_FOLDER))
        self.assertEqual({name for name,_ in backups},
                         {archive.ECONOMY_PREFIX+x for x in (PREV+".json",DAY+".json","manifest.json")})
        pack=self.folder/"backup.zip"
        with ZipFile(pack,"w") as z:
            for name,data in backups:z.writestr(name,data)
        dest=self.folder/"restored";dest.mkdir();db=dest/"new.sqlite3"
        scope=(r._ref(db),self.scope[1]);(dest/r.BIND).write_bytes(r._binding(db,self.scope[1]))
        self.assertEqual(archive.restore_economy_entries(pack,dest,db,scope,zone=TZ),2)
        restored=archive.read_range(dest,db,scope,first=PREV,last=DAY,source=e.SOURCE,zone=TZ)
        self.assertEqual(set(restored),{PREV,DAY})
        self.assertEqual(restored[DAY]["mcp"]["reading"]["value"],
                         {"score":201,"classification":"WELL_TRAINED"})
        with self.assertRaises(ValueError):archive.restore_economy_entries(pack,dest,db,scope,zone=TZ)
