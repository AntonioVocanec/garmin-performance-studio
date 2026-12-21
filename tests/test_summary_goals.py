import json
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient

import server
from studio_analytics import summary_goals as goals

TODAY = date(2026, 12, 19)
PRIVATE = "private, no-store"
ORIGIN = "http://127.0.0.1:8899"
PATH = "/api/analytics/summary-goals"
HEADERS = {"Origin": ORIGIN, "Sec-Fetch-Site": "same-origin"}
BODY = lambda **changes: dict(id="sample-one", sport="run", period="week", metric="days", target=5) | changes


def core(base):
    return SimpleNamespace(ROOT=base, ARCHIVE_PATH=base / "test.sqlite3", iso_today=lambda: TODAY)


def payload(revision="empty", action="create", record=None, day="2026-12-19", record_id=None):
    if action == "remove":
        return dict(revision=revision, action=action, id=record_id or "sample-one")
    record = BODY() if record is None else record
    return dict(revision=revision, action=action, id=record["id"], goal=record, day=day)


def make_client(source, *, origin=ORIGIN):
    app = FastAPI()
    router = APIRouter(prefix="/api/analytics")
    goals.register_summary_goals(router, source)
    app.include_router(router)
    return TestClient(app, base_url=origin)


class SummaryGoalTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.core = core(self.root)
        self.file = goals.settings_path(self.core)
        self.client = make_client(self.core)

    def send(self,*args,**kwargs):
        return self.client.post(PATH, json=payload(*args, **kwargs), headers=HEADERS)

    def test_empty_web_read_private_no_touch_and_restart_durable(self):
        first=self.client.get(PATH)
        self.assertEqual(first.headers["cache-control"], PRIVATE)
        self.assertEqual(first.json(), {"schemaVersion":1,"revision":"empty","goals":[]})
        self.assertFalse(self.file.exists())
        self.assertFalse(self.file.with_name(self.file.name+".lock").exists())
        created=self.send()
        self.assertEqual(created.status_code,200)
        self.assertEqual(created.headers["cache-control"],PRIVATE)
        self.assertEqual(created.json()["goals"],[BODY()])
        # A fresh app/router bound to the same folder (no memory store).
        other=make_client(self.core)
        self.assertEqual(other.get(PATH).json(),created.json())
        self.assertFalse(self.core.ARCHIVE_PATH.exists())

    def test_fresh_os_process_reads_existing_goals_after_previous_process_exits(self):
        # Both invocations start with no Python memory; the second reads the first process's sidecar.
        script = """
import sys
from pathlib import Path
from types import SimpleNamespace
from datetime import date
from studio_analytics.summary_goals import Change,apply_change,load_state
archive=Path(sys.argv[1])
core=SimpleNamespace(ROOT=archive.parent,ARCHIVE_PATH=archive,iso_today=lambda:date(2026,12,19))
if sys.argv[2]=='write':
    c=Change.model_validate(dict(action='create',revision='empty',id='persist',day='2026-12-19',
        goal=dict(id='persist',sport='run',period='week',metric='days',target=4)))
    saved,status,reason=apply_change(core,c)
    assert status==200 and reason is None
else:
    saved=load_state(core)
print(saved.model_dump_json())
"""
        def run(action):
            return json.loads(subprocess.check_output([sys.executable,"-X","utf8","-c",script,str(self.core.ARCHIVE_PATH),action],timeout=15))
        self.assertEqual(run("write"),run("read"))

    def test_revision_conflict_never_undoes_or_resurrects(self):
        original=self.send().json()
        stale=original["revision"]
        newer=self.send(stale,"update",BODY(target=4)).json()
        loser=self.send(stale,"update",BODY(target=7))
        self.assertEqual(loser.status_code,409)
        self.assertEqual(loser.headers["cache-control"],PRIVATE)
        self.assertEqual(loser.json()["current"],newer)
        removed=self.send(newer["revision"],"remove")
        self.assertEqual(removed.json()["goals"],[])
        cannot_resurrect=self.send(newer["revision"],"update",BODY(target=6))
        self.assertEqual(cannot_resurrect.status_code,409)
        self.assertEqual(cannot_resurrect.json()["current"]["goals"],[])
        self.assertNotEqual(removed.json()["revision"],"empty")
        self.assertEqual(self.send(removed.json()["revision"],"update",BODY(target=6)).json()["reason"],"missing")
        self.assertEqual(self.client.get(PATH).json(),removed.json())

    def test_two_devices_at_five_cannot_create_seven(self):
        revision="empty"
        for i in range(5):
            out=self.send(revision,record=BODY(id=f"sample-{i}"))
            revision=out.json()["revision"]
        barrier=threading.Barrier(2)
        def writer(i):
            client=make_client(self.core)
            barrier.wait(timeout=5)
            return client.post(PATH,json=payload(revision,record=BODY(id=f"race-{i}")),headers=HEADERS)
        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes=list(pool.map(writer,range(2)))
        self.assertEqual(sorted(r.status_code for r in outcomes),[200,409])
        current=self.client.get(PATH).json()
        self.assertEqual(len(current["goals"]),6)
        self.assertEqual([g["id"] for g in current["goals"][:5]],[f"sample-{i}" for i in range(5)])
        self.assertEqual(self.send(current["revision"],record=BODY(id="new")).json()["reason"],"cap")

    def test_guard_rejects_cross_origin_and_wrong_payload_size_or_type(self):
        body=payload()
        for headers in [
            {"Origin":"https://external.example","Sec-Fetch-Site":"cross-site"},
            {"Origin":"https://external.example","Sec-Fetch-Site":"same-origin"},
            {"Origin":ORIGIN,"Sec-Fetch-Site":"same-site"},
            {"Origin":"https://127.0.0.1:8899","Sec-Fetch-Site":"same-origin"},
            {"Sec-Fetch-Site":"same-origin"},
        ]:
            with self.subTest(headers=headers):
                r=self.client.post(PATH,json=body,headers=headers)
                self.assertEqual(r.status_code,403)
                self.assertEqual(r.headers["cache-control"],PRIVATE)
        external=self.client.get(PATH,headers={"Sec-Fetch-Site":"cross-site","Origin":"https://external.example"})
        self.assertEqual(external.status_code,403)
        self.assertEqual(self.client.post(PATH,content="x",headers=HEADERS).status_code,415)
        self.assertEqual(self.client.post(PATH,content=b" "*1026,headers={**HEADERS,"Content-Type":"application/json"}).status_code,413)
        self.assertFalse(self.file.exists())
        # Exact scheme/host equality also applies to the private HTTPS origin.
        tls="https://studio.demo-tailnet.ts.net"
        self.assertEqual(make_client(self.core,origin=tls).post(PATH,json=body,headers={"Origin":tls,"Sec-Fetch-Site":"same-origin"}).status_code,200)

    def test_strict_scope_validation_and_calendar_limits(self):
        for record,arg_day in [
            (BODY(target=True),"2026-12-19"),(BODY(target="5"),"2026-12-19"),(BODY(target=0),"2026-12-19"),
            (BODY(target=5.1),"2026-12-19"),(BODY(target=8),"2026-12-19"),
            (BODY(metric="days",period="month",target=30),"2024-02-29"),
            (BODY(metric="days",period="year",target=366),"2026-12-19"),
            (BODY(metric="duration",target=.005),"2026-12-19"),
            (BODY(metric="distance",sport="workout"),"2026-12-19"),
            (BODY(metric="intensity"),"2026-12-19"),(BODY(sport="sauna"),"2026-12-19"),
            (BODY(id="<img>"),"2026-12-19"),(BODY(foo="secret"),"2026-12-19"),
            (BODY(),"2026-12-20"),(BODY(),"2026-02-29")
        ]:
            with self.subTest(record=record,day=arg_day):
                r=self.send(record=record,day=arg_day)
                self.assertEqual(r.status_code,422)
                self.assertEqual(r.headers["cache-control"],PRIVATE)
        self.assertFalse(self.file.exists())
        self.assertEqual(self.send(record=BODY(period="month",target=29),day="2024-02-29").status_code,200)

    def test_invalid_store_fails_closed_also_in_backup(self):
        for raw in [b"{}",b" ",b"foo",b'{"revision":"empty","goals":[]}',b"x"*(goals.MAX_BYTES+1)]:
            with self.subTest(size=len(raw)):
                self.file.write_bytes(raw)
                self.assertEqual(self.client.get(PATH).status_code,503)
                self.assertEqual(self.send().status_code,503)
                self.assertEqual(self.file.read_bytes(),raw)
                with self.assertRaises(HTTPException):goals.backup_goal_settings(self.core,self.root/"backup.sqlite3")

    def test_path_cannot_be_a_public_asset_destination(self):
        self.core.ARCHIVE_PATH=self.root/"dist"/"other.sqlite3"
        self.core.ARCHIVE_PATH.parent.mkdir()
        self.assertEqual(make_client(self.core).get(PATH).status_code,503)
        self.assertFalse(self.core.ARCHIVE_PATH.with_name("other.sqlite3-summary-goals.json").exists())

    def test_atomic_failure_retains_the_original_file_and_no_pending_artifact(self):
        current=self.send().json()
        old=self.file.read_bytes()
        with patch.object(goals.os,"replace",side_effect=OSError("test")):
            failed=self.send(current["revision"],"update",BODY(target=7))
        self.assertEqual(failed.status_code,503)
        self.assertEqual(self.file.read_bytes(),old)
        self.assertEqual(list(self.file.parent.glob(self.file.name+"-*")),[])

    def test_companion_only_when_present_then_validated_restore_to_a_new_store(self):
        backup=self.root/"backup.sqlite3"
        self.assertIsNone(goals.backup_goal_settings(self.core,backup))
        self.assertFalse(backup.with_suffix(".summary-goals.json").exists())
        saved=self.send().json()
        companion=goals.backup_goal_settings(self.core,backup)
        self.assertEqual(companion.name,"backup.summary-goals.json")
        self.assertEqual(json.loads(companion.read_bytes()),saved)
        target=self.root/"restore"
        target.mkdir()
        restored=goals.restore_goal_settings(core(target),companion)
        self.assertNotEqual(restored.revision,saved["revision"])
        self.assertEqual(restored.model_dump()["goals"],saved["goals"])
        self.assertEqual(make_client(core(target)).get(PATH).json(),restored.model_dump())
        with self.assertRaises(HTTPException) as error:goals.restore_goal_settings(core(target),companion)
        self.assertEqual(error.exception.status_code,409)

    def test_real_studio_backup_hook_preserves_sqlite_and_adds_only_available_companion(self):
        # The production backup function is exercised against a new disposable database.
        archive=self.core.ARCHIVE_PATH
        with closing(sqlite3.connect(archive)) as c:
            c.execute("create table marker (value text)")
            c.execute("insert into marker values ('separate')")
            c.commit()
        with patch.multiple(server,ARCHIVE_PATH=archive,BACKUP_DIR=self.root/"backup-root"):
            plain=server.backup_archive()
            self.assertFalse(plain.with_suffix(".summary-goals.json").exists())
            saved=self.send().json()
            copy=server.backup_archive()
        self.assertEqual(json.loads(copy.with_suffix(".summary-goals.json").read_bytes()),saved)
        with closing(sqlite3.connect(copy)) as c:self.assertEqual(c.execute("select value from marker").fetchone()[0],"separate")


if __name__=="__main__":
    unittest.main()

