"""Isolated API checks. No application lifespan, live providers or private data."""
from contextlib import closing, contextmanager
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
from studio_analytics import gps_private, run_insights_api as api

DAY = "2026-01-01"
KEY = "42"
RUN = dict(id=KEY, date=DAY, type="running", distanceMeters=1000, durationSeconds=300)


class RunInsightsAPI(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(TemporaryDirectory()))
        self.db = folder / "test.sqlite3"
        owner = "a" * 64
        self.scope = (api.retention._ref(self.db), owner)
        (folder / api.retention.BIND).write_bytes(api.retention._binding(self.db, owner))
        self.hill = dict(account=owner, profiles={})
        self.store = api.LocalRuns(self.db)
        self.enterContext(patch.object(api.retention, "root", return_value=folder))
        self.enterContext(patch.object(app.core, "ARCHIVE_PATH", self.db))
        self.enterContext(patch.object(app.core, "archive_connection", self.readonly))
        self.enterContext(patch.object(app.app.state, "hill", SimpleNamespace(data=self.hill), create=True))
        self.enterContext(patch.object(api.osm_local, "URI", (folder/"absent.gpkg").as_uri()+"?mode=ro"))
        self.enterContext(patch.object(app.core, "safe_call", side_effect=AssertionError("network")))
        self.enterContext(patch.object(app.core, "_get_garmin_connect_client", side_effect=AssertionError("network")))
        with closing(sqlite3.connect(self.db)) as db:
            db.executescript("""
                CREATE TABLE activities(activity_id TEXT PRIMARY KEY, activity_date TEXT, sport TEXT, is_run INTEGER,
                    name TEXT, distance_meters REAL, duration_seconds REAL, average_heart_rate REAL,
                    training_load REAL, elevation_gain REAL);
                CREATE TABLE analytics_activity_snapshots(activity_id TEXT PRIMARY KEY, data_json TEXT);
                CREATE TABLE activity_reviews(activity_id TEXT PRIMARY KEY, manual_rpe INTEGER, manual_feel INTEGER,
                    watch_rpe INTEGER, watch_feel INTEGER, checked_at INTEGER);
                CREATE TABLE activity_rpe(activity_id TEXT PRIMARY KEY, activity_date TEXT, rpe INTEGER);
                INSERT INTO activities VALUES('42','2026-01-01','running',1,'Test A',1000,300,120,40,0);
                INSERT INTO activities VALUES('43','2026-01-01','running',1,'Test B',2000,600,130,80,10);
                INSERT INTO activities VALUES('44','2026-01-01','cycling',0,'Test C',2000,500,130,80,10);
                INSERT INTO activity_reviews VALUES('42',0,0,2,75,1);
            """)
            snapshot = {**RUN, "isRun": True, "averagePower": 210, "zoneSeconds": [0,140,160,0,0],
                        "date": DAY + "T01:00:00", "private": "do-not-export"}
            db.execute("INSERT INTO analytics_activity_snapshots VALUES(?,?)", (KEY, json.dumps(snapshot)))
            db.commit()
        self.client = TestClient(app.app)
        self.addCleanup(self.client.close)
        self.enterContext(patch.object(app.app.state, "run_catalog_counts", {}, create=True))

    @contextmanager
    def readonly(self):
        with closing(sqlite3.connect(self.db.as_uri()+"?mode=ro", uri=True)) as db:
            db.execute("PRAGMA query_only=ON")
            yield db

    def get(self, endpoint="run-insights", key=KEY, **query):
        response = self.client.get(f"/api/analytics/{endpoint}/{key}",
                                   params={"day": DAY, "type": "running", **query})
        self.assertIn("no-store", response.headers["cache-control"])
        return response

    def catalog(self, *, picker=False):
        headers = {"Prefer": "return=minimal"} if picker else {}
        response = self.client.get("/api/analytics/run-catalog", headers=headers)
        self.assertIn("no-store", response.headers["cache-control"])
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("do-not-export", response.text)
        self.assertNotIn(self.scope[1], response.text)
        return response.json()

    def test_quick_picker_never_projects_fit_or_accesses_gps(self):
        with patch.object(api.LocalRuns, "read", side_effect=AssertionError), patch.object(
                gps_private, "read", side_effect=AssertionError):
            preview = self.catalog(picker=True)
        self.assertTrue(preview["pending"])
        self.assertEqual([x["id"] for x in preview["items"]], [KEY, "43"])
        self.assertTrue(all("bins" not in x and "km" not in x for x in preview["items"]))
        full = self.catalog()
        self.assertNotIn("pending", full)
        self.assertEqual([{k: row[k] for k in first} for first, row in zip(
            preview["items"], full["items"], strict=True)], preview["items"])
        with patch.object(api, "one", side_effect=AssertionError):
            self.assertEqual(self.catalog(picker=True)["items"], full["items"])
            self.assertEqual(self.catalog()["items"], full["items"])
        for counts in app.app.state.run_catalog_counts.values():
            self.assertEqual(set(counts), {"bins", "laps", "km", "hill", "weather"})

    def test_changed_files_hill_and_row_recompute_the_affected_activity_only(self):
        self.catalog()
        def recheck(field, expected):
            quick = self.catalog(picker=True)
            self.assertTrue(quick["pending"])
            self.assertNotIn("km", quick["items"][0])
            self.assertIn("km", quick["items"][1])
            with patch.object(api, "one", wraps=api.one) as read:
                self.assertEqual(self.catalog()["items"][0][field], expected)
                self.assertEqual(read.call_count, 1)
                self.assertEqual(read.call_args.args[0]["activity_id"], KEY)
        self.store.update(RUN, km=[dict(km=1, pace=300, coverage=1)])
        recheck("km", 1)
        self.store.write(RUN, "wind", dict(version=1, summary={
            "weather": {"status": "available", "wind": 0}}))
        recheck("weather", True)
        self.store.path(RUN, "wind").unlink()
        recheck("weather", False)
        file = sha256(KEY.encode()).hexdigest()[:20] + ".json"
        source = dict(date=DAY, kind="run", distance=1000)
        self.hill["profiles"][file] = dict(metadata=dict(source, file=file),
                                           summary=dict(source, profile=[0, 7, 5]))
        recheck("hill", 3)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE activities SET name='Dugi trening' WHERE activity_id=?", (KEY,))
            db.commit()
        recheck("name", "Dugi trening")
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE activities SET duration_seconds=0 WHERE activity_id=?", (KEY,))
            db.commit()
        for picker in [True, False]:
            result = self.catalog(picker=picker)
            self.assertEqual((len(result["items"]), result["skipped"]), (1, 1))

    def test_picker_does_not_wait_for_full_catalog_or_cache_an_interleaved_update(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event
        entered, resume = Event(), Event()
        one = api.one
        def delayed(*args):
            run = one(*args)
            if run["id"] == KEY:
                entered.set()
                if not resume.wait(8):
                    raise AssertionError("picker blocked by full projection")
            return run
        with patch.object(api, "one", side_effect=delayed), ThreadPoolExecutor(1) as pool:
            result = pool.submit(self.catalog)
            try:
                self.assertTrue(entered.wait(5))
                self.assertTrue(self.catalog(picker=True)["pending"])
                self.store.update(RUN, humidity=0)
            finally:
                resume.set()
            result.result(timeout=5)
        self.assertTrue(self.catalog(picker=True)["pending"])
        self.assertTrue(self.catalog()["items"][0]["weather"])

    def test_cached_picker_rechecks_scope_before_responding(self):
        self.catalog()
        path = "/api/analytics/run-catalog"
        headers = {"Prefer": "return=minimal"}
        with patch.object(api.retention, "checked_bound_scope",
                          side_effect=[self.scope, ("other", self.scope[1])]):
            self.assertEqual(self.client.get(path, headers=headers).status_code, 503)
        self.hill["account"] = "b" * 64
        self.assertEqual(self.client.get(path, headers=headers).status_code, 503)
        self.assertEqual(self.client.get(path).status_code, 503)

    def test_only_selected_run_and_no_implicit_gps_or_external_review(self):
        checked = []
        def read(store, run, kind="metrics"):
            checked.append((run["id"], kind))
            return {}
        with patch.object(api.LocalRuns, "read", read), patch.object(gps_private, "read") as gps:
            reply = self.get()
        self.assertEqual(reply.status_code, 200)
        data = reply.json()
        self.assertTrue(data["ok"])
        self.assertEqual(checked, [(KEY, "metrics"), (KEY, "wind")])
        gps.assert_not_called()
        self.assertEqual(data["run"]["s"]["power"], 210)
        self.assertEqual(data["run"]["s"]["elevationGain"], 0)
        self.assertEqual(data["run"]["s"]["rpe"], 0)
        self.assertEqual(data["run"]["s"]["feel"], 0)
        self.assertEqual(data["review"], dict(watchRpe=2, watchFeel=75, manualRpe=0, manualFeel=0, checkedAt=1))
        self.assertNotIn("do-not-export", reply.text)
        self.assertNotIn(self.scope[1], reply.text)

    def test_recovery_is_local_and_rechecked_against_other_sports(self):
        snapshot = dict(RUN, date=DAY + "T01:00:00", elapsedSeconds=300, isRun=True)
        reading = dict(timestampLocal=DAY + "T01:05:45", context="AFTER_POST_EXERCISE_RESET",
                       recoveryHours=0)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("DELETE FROM activities WHERE activity_id <> ?", (KEY,))
            db.execute("UPDATE analytics_activity_snapshots SET data_json=?", (json.dumps(snapshot),))
            db.commit()
        with patch.object(api.run_recovery_time.archive, "read_day",
                          return_value={"mcp": {"readings": {"value": [reading]}}}) as source:
            self.assertEqual(self.get().json()["run"]["s"]["recoveryHours"], 0)
            self.assertEqual(source.call_args.kwargs["source"], "postExerciseRecovery")
            with closing(sqlite3.connect(self.db)) as db:
                db.execute("INSERT INTO activities VALUES('44',?,'cycling',0,'Test C',2000,300,130,80,10)", (DAY,))
                db.execute("INSERT INTO analytics_activity_snapshots VALUES('44',?)",
                           (json.dumps(dict(snapshot, id="44", type="cycling", isRun=False)),))
                db.commit()
            self.assertNotIn("recoveryHours", self.get().json()["run"]["s"])
            with closing(sqlite3.connect(self.db)) as db:
                db.execute("DELETE FROM analytics_activity_snapshots WHERE activity_id='44'")
                db.execute("UPDATE analytics_activity_snapshots SET data_json=?", (json.dumps(RUN),))
                db.commit()
            def bound(start, meters):
                dto = dict(startTimeLocal=DAY+"T"+start, startTimeGMT=DAY+"T00:00:00",
                           duration=300, elapsedDuration=300, distance=meters)
                return dict(scope=list(self.scope), schema=1, attempts={"summary":{"state":"verified"}},
                            summaryDTO=dto)
            self.store.update(RUN, mcpActivity=bound("01:00:00",1000))
            self.assertNotIn("recoveryHours", self.get().json()["run"]["s"])
            other = dict(RUN, id="44", type="cycling", distanceMeters=2000)
            self.store.update(other, mcpActivity=bound("00:20:00",2000))
            response = self.get()
            self.assertEqual(response.json()["run"]["s"]["recoveryHours"], 0)
            self.assertNotIn("summaryDTO", response.text)

    def test_unaligned_watch_measurements_are_separate_and_only_for_this_run(self):
        rows=[dict(lap=i, distanceMeters=520, durationSeconds=150, power=0, private='hidden') for i in [1,2]]
        entry=dict(scope=list(self.scope),schema=1,attempts={'splits':{'state':'partial'}},splits=rows)
        self.store.update(RUN,mcpActivity=entry)
        result=self.get().json()['run']
        self.assertEqual(result['laps'],[])
        self.assertEqual([x['distanceMeters'] for x in result['unalignedLaps']],[520,520])
        self.assertEqual(result['unalignedLaps'][0]['power'],0)
        self.assertNotIn('private',result['unalignedLaps'][0])
        self.assertEqual(result['s']['distanceMeters'],1000)
        self.assertFalse(self.get(key='43').json()['run']['unalignedLaps'])
        self.store.update(RUN,mcpActivity={**entry, 'scope':[self.scope[0],'b'*64]})
        self.assertFalse(self.get().json()['run']['unalignedLaps'])

    def test_aligned_laps_keep_their_axis_and_are_not_duplicated(self):
        rows=[dict(lap=i, distanceMeters=500, durationSeconds=150) for i in [1,2]]
        entry=dict(scope=list(self.scope),schema=1,attempts={'splits':{'state':'verified'}},splits=rows)
        self.store.update(RUN,mcpActivity=entry)
        result=self.get().json()['run']
        self.assertEqual(len(result['laps']),2)
        self.assertEqual(result['unalignedLaps'],[])
        rows[1]['durationSeconds']=152
        self.store.update(RUN,mcpActivity=entry)
        result=self.get().json()['run']
        self.assertEqual(result['laps'],[])
        self.assertEqual(len(result['unalignedLaps']),2)

    def test_standalone_laps_need_source_order_and_valid_measurements(self):
        first=dict(lap=0,distanceMeters=980,durationSeconds=290)
        last=dict(lap=1,distanceMeters=0,durationSeconds=10)
        entry=dict(attempts={'splits':{'state':'verified'}},splits=[first,last])
        self.assertEqual(len(api._unaligned_laps(entry)),2)
        for bad in [dict(lap=0),dict(lap=3),dict(durationSeconds=-1),dict(distanceMeters=None)]:
            self.assertFalse(api._unaligned_laps({**entry,'splits':[first,{**last,**bad}]}))

    def watch(self, roles, **extra):
        rows=[dict(lap=i, intensity=role, distanceMeters=1000/len(roles),
                   durationSeconds=300/len(roles), avgHeartRate=100+10*i)
              for i,role in enumerate(roles,1)]
        return dict(scope=list(self.scope),schema=1,attempts={'splits':{'state':'verified'}},
                    splits=rows,**extra)

    def test_watch_interval_roles_and_measured_boundaries_on_treadmill(self):
        sport='treadmill_running'
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE activities SET sport=? WHERE activity_id=?", (sport,KEY))
            db.commit()
        entry=self.watch(['WARMUP','ACTIVE','REST','ACTIVE','RECOVERY','COOLDOWN'])
        self.store.update({**RUN,'type':sport},mcpActivity=entry)
        result=self.get(type=sport).json()['run']
        self.assertTrue(result['indoor'])
        self.assertEqual([x['kind'] for x in result['laps']],
                         ['warmup','work','rest','work','recovery','cooldown'])
        a,b=result['watchWork']
        self.assertAlmostEqual(a['startMeters'],1000/6)
        self.assertAlmostEqual(b['endMeters'],4000/6)
        self.assertAlmostEqual(b['pace'],300)
        self.assertEqual((a['pulse'],b['pulse']),(120,140))
        self.assertIsNone(a['target'])

    def test_watch_actual_blocks_can_join_auto_laps_but_never_shift_a_phase(self):
        entry=self.watch(['WARMUP','ACTIVE','ACTIVE','RECOVERY','ACTIVE','COOLDOWN'])
        entry['splits'][1].update(durationSeconds=30)
        entry['splits'][2].update(durationSeconds=70)
        phases=[dict(kind=k,startMeters=round(a*1000/6,3),endMeters=round(b*1000/6,3),seconds=(b-a)*50)
                for k,a,b in [('warmup',0,1),('active',1,3),('recovery',3,4),('active',4,5),('cooldown',5,6)]]
        self.store.update(RUN,mcpActivity=entry,actualBlocks=phases)
        run=self.get().json()['run']
        self.assertEqual(len(run['laps']),6)
        a,b=run['watchWork']
        self.assertEqual((a['pulse'],a['seconds'],a['endMeters']),(127,100,500))
        self.assertAlmostEqual(b['startMeters'],4000/6)
        for bad in (dict(seconds=97),dict(endMeters=499),dict(kind='recovery'),dict(startMeters=10)):
            self.store.update(RUN,actualBlocks=[phases[0],{**phases[1],**bad},*phases[2:]])
            self.assertEqual(self.get().json()['run']['watchWork'],[])
        entry['attempts']['typed']={'state':'verified'}
        entry['actualBlocks']=phases
        self.store.update(RUN,mcpActivity=entry)
        self.assertEqual(self.get().json()['run']['watchWork'],[a,b])

    def test_watch_saved_series_requires_all_work_laps_in_order(self):
        entry=self.watch(['ACTIVE','RECOVERY','ACTIVE','REST','ACTIVE'])
        work=[dict(number=i,seconds=60,meters=200,target=260+i) for i in [1,2,3]]
        self.store.update(RUN,mcpActivity=entry,protocol='saved',work=work,easy=[2])
        run=self.get().json()['run']
        self.assertEqual([r['target'] for r in run['watchWork']],[261,263])
        self.assertEqual(run['laps'][2]['kind'],'recovery')
        for bad in (dict(number=1),dict(seconds=65),dict(meters=215)):
            self.store.update(RUN,work=[work[0],{**work[1],**bad},work[2]])
            self.assertFalse(self.get().json()['run']['watchWork'])

    def test_watch_saved_series_can_identify_consecutive_active_laps_without_steps(self):
        entry=self.watch(['WARMUP','ACTIVE','ACTIVE','ACTIVE','COOLDOWN'])
        self.store.update(RUN,mcpActivity=entry)
        self.assertFalse(self.get().json()['run']['watchWork'])
        work=[dict(number=i,seconds=60,meters=200) for i in [1,2,3]]
        self.store.update(RUN,protocol='saved',work=work)
        self.assertEqual(len(self.get().json()['run']['watchWork']),3)
        entry['attempts']['splits']['state']='partial'
        self.store.update(RUN,mcpActivity=entry)
        run=self.get().json()['run']
        self.assertFalse(run['watchWork'])
        self.assertTrue(all('kind' not in row for row in run['laps']))

    def test_watch_interval_type_needs_structured_steps_and_pulse_needs_complete_coverage(self):
        entry=self.watch(['INTERVAL','INTERVAL','RECOVERY','INTERVAL'])
        self.store.update(RUN,mcpActivity=entry)
        self.assertFalse(self.get().json()['run']['watchWork'])
        for i in [0,1,3]:entry['splits'][i]['workoutStep']=0
        entry['splits'][1].pop('avgHeartRate')
        self.store.update(RUN,mcpActivity=entry)
        a,b=self.get().json()['run']['watchWork']
        self.assertEqual([a['seconds'],b['seconds']],[150,75])
        self.assertEqual([a['pulse'],b['pulse']],[None,140])

    def test_watch_ambiguous_or_unaligned_laps_do_not_imply_work(self):
        for roles in (['ACTIVE']*4,['INTERVAL']*4,['ACTIVE','REST','UNKNOWN','ACTIVE'],
                      ['ACTIVE','ACTIVE','REST','ACTIVE']):
            self.store.update(RUN,mcpActivity=self.watch(roles))
            self.assertFalse(self.get().json()['run']['watchWork'])
        entry=self.watch(['ACTIVE','ACTIVE','REST','ACTIVE'])
        for i in [0,1]:entry['splits'][i]['workoutStep']=1
        self.store.update(RUN,mcpActivity=entry)
        self.assertEqual([r['seconds'] for r in self.get().json()['run']['watchWork']],[150,75])
        entry['splits'][2]['lap']=5
        self.store.update(RUN,mcpActivity=entry)
        self.assertFalse(self.get().json()['run']['watchWork'])
        entry['splits'][2].update(lap=3,distanceMeters=300)
        self.store.update(RUN,mcpActivity=entry)
        run=self.get().json()['run']
        self.assertEqual(run['unalignedLaps'][2]['kind'],'rest')
        self.assertFalse(run['watchWork'])
        entry['scope']=[self.scope[0],'b'*64]
        self.store.update(RUN,mcpActivity=entry)
        run=self.get().json()['run']
        self.assertFalse(run['watchWork'] or run['laps'] or run['unalignedLaps'])
        self.assertFalse(api._unaligned_laps({**entry,'attempts':{}}))

    def test_mismatch_and_nonrun_rejected_before_private_reads(self):
        with patch.object(gps_private, "read") as gps, patch.object(api.LocalRuns, "read") as store:
            for endpoint in ("run-insights", "run-map"):
                for query in ({"day":"2025-12-31"}, {"type":"trail_running"},
                              {"key":"44", "type":"cycling"}, {"key":"99"}, {"key":"042"}):
                    self.assertEqual(self.get(endpoint, **query).status_code, 404)
        gps.assert_not_called()
        store.assert_not_called()

    def test_verified_profile_required_before_and_after(self):
        with patch.object(api, "config", side_effect=self.change_profile):
            self.assertEqual(self.get().status_code, 503)
        with patch.object(gps_private, "read") as gps:
            for endpoint in ("run-insights", "run-map"):
                self.assertEqual(self.get(endpoint).status_code, 503)
            gps.assert_not_called()

    def change_profile(self, core, scope):
        self.hill["account"] = "b" * 64
        return {}, {}

    def add_gps(self):
        points = [[1767225600000 + 1000*i, 1, 1 + .00002*i] for i in range(10)]
        gps_private.save(self.db, self.scope, KEY, DAY, points, "full_resolution", lambda:self.scope)

    def test_verified_gps_only_returns_relative_projection(self):
        self.add_gps()
        run = self.get(route=True).json()["run"]
        self.assertEqual(run["gpsState"], "recorded")
        self.assertEqual(len(run["path"]), 10)
        self.assertEqual(set(run["gps"]), {"times", "fractions", "breaks", "meters", "offset"})
        self.assertEqual(run["gps"]["times"], list(range(10)))
        self.assertEqual(run["gps"]["offset"], 0)
        self.assertEqual(run["gps"]["fractions"][-1], 1)
        self.assertNotIn("points", run)

    def test_missing_and_confirmed_absence_are_distinct(self):
        self.assertEqual(self.get(route=True).json()["run"]["gpsState"], "unavailable")
        gps_private.save(self.db, self.scope, KEY, DAY, [], "no_polyline", lambda:self.scope)
        self.assertEqual(self.get(route=True).json()["run"]["gpsState"], "no_gps")
        self.assertFalse(self.get("run-map").json()["available"])

    def test_map_requires_bound_gps_and_limited_viewport(self):
        self.add_gps()
        with patch.object(api.osm_local, "packet", return_value={"available":True, "features":[]}) as packet:
            for w,h in ((249,300),(301,179),(500,500),(1401,200)):
                self.assertEqual(self.get("run-map", w=w, h=h).status_code, 400)
            packet.assert_not_called()
            self.assertEqual(self.get("run-map").json(), dict(ok=True,available=True,features=[]))
            self.assertIsInstance(packet.call_args.args[0], tuple)
            packet.assert_called_once()
        self.assertEqual(self.get("run-map").json(), dict(ok=True,available=False))

    def test_unrelated_mcp_and_snapshot_are_ignored(self):
        self.store.update(RUN, mcpActivity={"scope":[self.scope[0],"b"*64],"schema":1,
                         "summary":{**RUN, "calories":900}})
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE analytics_activity_snapshots SET data_json='{}'")
            db.commit()
        payload = self.get().json()["run"]["s"]
        self.assertNotIn("calories", payload)
        self.assertNotIn("power", payload)

    def test_only_exact_profile_and_height_measurements(self):
        name = sha256(KEY.encode()).hexdigest()[:20]+".json"
        summary = dict(date=DAY, kind="run", distance=1000)
        self.hill["profiles"][name] = dict(metadata={**summary,"file":name},
            summary={**summary,"profile":[0,None,1],"breaks":[1,2]})
        weights = [dict(calendarDate=DAY,weight=70000)]
        with patch.object(api.mcp_profile_refresh, "read", return_value=weights):
            run = self.get().json()["run"]
            self.assertEqual(run["hill"], dict(points=[0,None,1],gaps=[1,2]))
            self.assertEqual(run["s"]["powerPerKg"], 3)
            weights.append(dict(calendarDate=DAY,weight=68000))
            self.hill["profiles"][name]["metadata"]["date"]="2025-12-31"
            run = self.get().json()["run"]
            self.assertNotIn("powerPerKg", run["s"])
            self.assertFalse(run["hill"])
