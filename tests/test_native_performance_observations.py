import hashlib
import json
import sqlite3
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
import tempfile
from threading import Event
from time import monotonic
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from studio_analytics import native_performance_observations as o
from studio_analytics.native_performance_history import SOURCE, normalized_tolerance_days, register_native_performance_history

SEED_DAY=date(2026,12,19)
DAY=date(2026,12,20)
PROFILE=44272291  # fictional test account, must never be serialized
KEY="46"*32
ACTIVE="GARMIN_STUDIO_NATIVE_PERFORMANCE_OBSERVE"
SECRET="GARMIN_STUDIO_NATIVE_PERFORMANCE_BINDING_KEY"
PATH="GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH"

class PassiveHistory(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.checkout=self.root/"checkout"
        self.checkout.mkdir()
        self.today=DAY
        self.p=patch.dict("os.environ",{ACTIVE:"",PATH:"",SECRET:""})
        self.p.start()
        self.addCleanup(self.p.stop)
        self.core=self.make_core()
        self.config=o.settings(self.core)
        self.account=o.binding(self.config,PROFILE)
        self.initial_bytes=self.config.sealed.read_bytes()
        self.queue=o.Queue()
        self.addCleanup(self.queue.wait_idle)
        q=patch.object(o,"_QUEUE",self.queue)
        q.start()
        self.addCleanup(q.stop)

    def make_core(self,sub="data"):
        private=self.root/sub
        private.mkdir()
        seed=private/"seed.json"
        seed.write_text(json.dumps({"version":1,"source":SOURCE,"scope":"garmin-account","through":str(SEED_DAY),
          "metrics":{"endurance":{str(SEED_DAY):{"score":6800}},
                     "tolerance":{str(SEED_DAY):{"acuteImpactLoad":100,"acuteTolerance":2500}}}},sort_keys=True),encoding="utf-8")
        return SimpleNamespace(ROOT=self.checkout,ENV={ACTIVE:"1",PATH:str(seed),SECRET:KEY},
              iso_today=lambda:self.today,_garmin_connect_api=SimpleNamespace(profile_id=PROFILE))

    def submit(self,d=DAY,observed=DAY,tol=0,score=7000,profile=PROFILE):
        return o.enqueue_received(self.core,profile,d,observed,
                 [{"date":str(d),"score":score}],
                 [{"date":str(d),"acuteImpactLoad":tol,"acuteTolerance":2000}])

    def view(self,metric="endurance",day=DAY,core=None):
        app=FastAPI()
        router=APIRouter()
        register_native_performance_history(router,core or self.core)
        app.include_router(router)
        return TestClient(app,base_url="https://studio.invalid").get("/native-performance-history",
                      params={"metric":metric,"day":str(day)})

    def journal(self):
        return json.loads(self.config.journal.read_bytes())

    def test_strict_date_native_units_and_bounded_metric_fields(self):
        t=normalized_tolerance_days([
           {"calendarDate":str(DAY),"acuteImpactLoad":0,"acuteTolerance":4321.125,"acuteDistance":False},
           {"calendarDate":str(DAY)+"T00:00:00Z","acuteDistance":100},  # unverified date
           ],DAY,native_units=True)
        self.assertEqual(t[0]["acuteTolerance"],4321.125)
        batch=o.accept_batch(DAY,DAY,[{"date":str(DAY+timedelta(days=1)),"score":999},
                      {"date":"2026-12-19","score":6800},{"date":"2026-10-19","score":6500}],t)
        self.assertEqual(set(batch),{
           ("endurance","2026-12-19","score"),("tolerance",str(DAY),"acuteImpactLoad"),
           ("tolerance",str(DAY),"acuteTolerance")})
        self.assertEqual(batch["tolerance",str(DAY),"acuteImpactLoad"],(str(DAY),0))
        self.assertEqual(o.accept_batch(DAY,SEED_DAY,[],[]),{})

    def test_disabled_missing_identity_and_read_only_no_file(self):
        self.core.ENV[ACTIVE]="0"
        self.assertFalse(self.submit())
        self.assertEqual(len(self.view().json()["rows"]),1)
        self.assertFalse(self.config.journal.exists())
        self.core.ENV[ACTIVE]="1"
        self.assertFalse(self.submit(profile=None))
        self.assertFalse(self.submit(profile=True))
        self.assertFalse(self.config.journal.exists())

    def test_durable_rollover_zero_missing_and_sealed_precedence(self):
        self.assertTrue(self.submit())
        self.assertTrue(self.queue.wait_idle())
        self.assertTrue(self.submit(tol=100,score=7010))
        self.assertTrue(self.queue.wait_idle())
        self.today+=timedelta(days=1)
        self.assertTrue(self.submit(observed=self.today,tol=200,score=7050))
        self.assertTrue(self.queue.wait_idle())
        self.today+=timedelta(days=1)
        self.assertTrue(self.submit(observed=self.today,tol=300,score=8800))
        self.assertTrue(self.submit(SEED_DAY,observed=self.today,score=9999))
        self.assertTrue(self.queue.wait_idle())
        t=self.view("tolerance",self.today)
        e=self.view(day=self.today)
        self.assertEqual(t.headers["cache-control"],"private, no-store")
        self.assertEqual(t.json()["rows"][-1],{"date":str(DAY),"acuteImpactLoadKm":0.2,"acuteToleranceKm":2})
        self.assertEqual(t.json()["snapshotThrough"],str(DAY))
        self.assertEqual(e.json()["rows"],[{"date":str(SEED_DAY),"score":6800},{"date":str(DAY),"score":7050}])
        self.assertEqual(self.config.sealed.read_bytes(),self.initial_bytes)
        self.assertNotIn(str(PROFILE),self.config.journal.read_text(encoding="utf-8"))
        self.assertNotIn(KEY,self.config.journal.read_text(encoding="utf-8"))

    def test_different_profile_key_or_seed_cannot_mutate_archive(self):
        self.assertTrue(self.submit())
        self.assertTrue(self.queue.wait_idle())
        before=self.config.journal.read_bytes()
        with self.assertLogs(o._LOG,level="WARNING") as logs:
            self.assertTrue(self.submit(profile=PROFILE+1,tol=9000))
            self.assertTrue(self.queue.wait_idle())
        self.assertNotIn(str(PROFILE+1)," ".join(logs.output))
        self.core._garmin_connect_api.profile_id=PROFILE+1
        self.assertEqual(len(self.view().json()["rows"]),1)
        self.assertEqual(self.config.journal.read_bytes(),before)
        self.core.ENV[SECRET]="75"*32
        self.assertEqual(len(self.view().json()["rows"]),1)
        self.assertEqual(self.config.journal.read_bytes(),before)

    def test_coalescing_do_not_wait_for_disk_or_spawn_repeated_jobs(self):
        release,start=Event(),Event()
        calls=[]
        def block(cfg,account,today,rows):
            calls.append(rows)
            start.set()
            release.wait(2)
        with patch.object(o,"_commit",side_effect=block):
            try:
                begin=monotonic()
                self.assertTrue(self.submit())
                self.assertLess(monotonic()-begin,0.5)
                self.assertTrue(start.wait(1))
                for i in range(50):
                    self.assertTrue(self.submit(tol=i))
                self.assertFalse(self.submit(profile=PROFILE+1))
                self.assertEqual(len(self.queue.pending),3)
            finally:
                release.set()
                self.assertTrue(self.queue.wait_idle())
        self.assertEqual(len(calls),2)
        self.assertEqual(calls[-1]["tolerance",str(DAY),"acuteImpactLoad"][1],49)

    def test_retention_limits_file_and_clock_regression_does_not_prune(self):
        for d in (SEED_DAY, DAY, DAY+timedelta(days=365)):
            self.today=d
            self.assertTrue(self.submit(d,d))
            self.assertTrue(self.queue.wait_idle())
        state=self.journal()
        self.assertEqual(set(state["metrics"]["endurance"]),{str(self.today)})
        earlier=DAY+timedelta(days=364)
        before=self.config.journal.read_bytes()
        self.assertTrue(self.submit(earlier,earlier))
        self.assertTrue(self.queue.wait_idle())
        self.assertEqual(self.config.journal.read_bytes(),before)

    def test_backup_restore_only_matching_empty_account_and_atomic_failure(self):
        dest=self.root/"safe-copy.sqlite3"
        self.assertIsNone(o.backup(self.core,dest))
        self.assertTrue(self.submit())
        self.assertTrue(self.queue.wait_idle())
        original=self.config.journal.read_bytes()
        copy=o.backup(self.core,dest)
        self.assertEqual(copy.read_bytes(),original)
        with self.assertRaises(FileExistsError):
            o.backup(self.core,dest)
        restored=self.make_core("restore")
        with self.assertRaises(ValueError):
            o.restore(restored,copy,profile_id=PROFILE+1)
        newpath=o.restore(restored,copy,profile_id=PROFILE)
        self.assertEqual(newpath.read_bytes(),original)
        self.assertEqual(len(self.view(core=restored).json()["rows"]),2)
        with self.assertRaises(FileExistsError):
            o.restore(restored,copy,profile_id=PROFILE)
        with patch.object(o.os,"replace",side_effect=OSError("Synthetic disk failure")):
            with self.assertLogs(o._LOG,level="WARNING"):
                self.assertTrue(self.submit(tol=17))
                self.assertTrue(self.queue.wait_idle())
        self.assertEqual(self.config.journal.read_bytes(),original)
        self.assertFalse(list(self.config.journal.parent.glob("*.part")))

    def test_corrupt_journal_never_overwritten_and_sealed_still_visible(self):
        self.config.journal.write_bytes(b'{"truncated"')
        initial=hashlib.sha256(self.config.journal.read_bytes()).digest()
        self.assertEqual(len(self.view().json()["rows"]),1)
        with self.assertLogs(o._LOG,level="WARNING"):
            self.assertTrue(self.submit(tol=17))
            self.assertTrue(self.queue.wait_idle())
        self.assertEqual(hashlib.sha256(self.config.journal.read_bytes()).digest(),initial)
        with self.assertRaises(ValueError):
            o.backup(self.core,self.root/"failed.sqlite3")

    def test_restore_cannot_point_to_public_static_output(self):
        out=self.checkout/"dist"
        out.mkdir()
        self.assertTrue(self.submit())
        self.assertTrue(self.queue.wait_idle())
        with self.assertRaises(ValueError):
            o.backup(self.core,out/"unsafe.sqlite3")
        self.assertEqual(list(out.iterdir()),[])

    def test_existing_cache_hit_and_failed_native_fetch_do_not_repeat_or_replay(self):
        import server
        self.enterContext(patch('studio_analytics.period_archive_retention.root',return_value=self.root))
        self.enterContext(patch.object(server,'GARMIN_MCP_EXECUTABLE',''))
        self.enterContext(patch.object(server.garmin_mcp_source,'client',server.garmin_mcp_source.GarminMcp()))
        calls=[]
        class SDK:
            profile_id=PROFILE
            fail=False
            def return_for(self,key,rows):
                calls.append(key)
                if self.fail:
                    raise RuntimeError("Synthetic failed request")
                return rows
            def get_training_status(self,day):
                return self.return_for("status",None)
            def get_running_tolerance(self,start,end,*,aggregation):
                assert aggregation=="daily"
                return self.return_for("tolerance",[{"calendarDate":end,"acuteImpactLoad":208.125,"acuteTolerance":2500}])
            def get_endurance_score(self,start,end,*,aggregation):
                assert aggregation=="daily"
                return self.return_for("endurance",{"groupMap":{end:{"groupAverage":7040,"groupMax":8080}},
                      "enduranceScoreDTO":{"calendarDate":end,"overallScore":7040}})
            def get_max_metrics_range(self,*args,**kwargs):
                return self.return_for("vo2",[])
        sdk=SDK()
        with patch.object(server,"ROOT",self.checkout),patch.object(server,"ENV",self.core.ENV),\
             patch.object(server,"_get_garmin_connect_client",return_value=sdk),\
             patch.object(server,"iso_today",return_value=DAY),\
             patch.dict(server._data_cache,{},clear=True),patch.dict(server._source_limits,{},clear=True),\
             patch.object(o,"enqueue_received",wraps=o.enqueue_received) as capture:
            self.assertTrue(server.safe_garmin_training_call(DAY)["ok"])
            self.assertTrue(self.queue.wait_idle())
            self.assertEqual(len(calls),4)
            self.assertEqual(capture.call_count,1)
            unchanged=self.config.journal.read_bytes()
            self.assertTrue(server.safe_garmin_training_call(DAY).get("_cacheHit"))
            self.assertEqual(len(calls),4)
            self.assertEqual(capture.call_count,1)
            sdk.fail=True
            server.safe_garmin_training_call(DAY,force_refresh=True)
            self.assertEqual(len(calls),8)
            self.assertEqual(capture.call_count,1)
            self.assertEqual(self.config.journal.read_bytes(),unchanged)
            row=self.journal()["metrics"]["tolerance"][str(DAY)]
            self.assertEqual(row["acuteImpactLoad"],[str(DAY),208.125])

    def test_existing_studio_backup_includes_private_companion_without_db_edits(self):
        import server
        db=self.root/"isolated.sqlite3"
        copies=self.root/"backups"
        with closing(sqlite3.connect(db)) as con:
            con.execute("CREATE TABLE sample(i INTEGER)")
            con.execute("INSERT INTO sample VALUES (42)")
            con.commit()
        original=db.read_bytes()
        self.assertTrue(self.submit())
        self.assertTrue(self.queue.wait_idle())
        with patch.object(server,"ROOT",self.checkout),patch.object(server,"ENV",self.core.ENV),\
             patch.object(server,"ARCHIVE_PATH",db),patch.object(server,"BACKUP_DIR",copies),\
             patch("studio_analytics.run_queue.backup_runs") as queue_backup,\
             patch("studio_analytics.summary_goals.backup_goal_settings") as goals_backup:
            destination=server.backup_archive()
        queue_backup.assert_called_once()
        goals_backup.assert_called_once()
        companion=destination.with_suffix(o._SUFFIX)
        self.assertEqual(companion.read_bytes(),self.config.journal.read_bytes())
        self.assertEqual(db.read_bytes(),original)
        with closing(sqlite3.connect(destination)) as con:
            self.assertEqual(con.execute("select i from sample").fetchone(),(42,))

if __name__=="__main__":
    unittest.main()

