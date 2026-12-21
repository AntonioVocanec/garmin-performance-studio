import json
from datetime import date, timedelta
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from studio_analytics.native_performance_history import (
    SOURCE, decode_snapshot, exact_day, load_snapshot, measure, normalized_endurance_days,
    normalized_tolerance_days, register_native_performance_history, window,
)

AS_OF=date(2026,12,19)
DAY=AS_OF.isoformat()

def metric_days(days, row):
    return {(AS_OF-timedelta(days=i)).isoformat():row for i in range(days)}

def fixture():
    return {"version":1,"source":SOURCE,"scope":"garmin-account","through":DAY,
            "metrics":{"endurance":metric_days(365,{"score":7_000}),
                       "tolerance":metric_days(205,{"acuteImpactLoad":0,"acuteTolerance":39_000})}}

class NativeHistory(unittest.TestCase):
    def test_exact_date_and_number(self):
        for invalid in ("2026-12-19Z","20261219","2026-02-30",None,{"date":DAY}):
            self.assertIsNone(exact_day(invalid))
        for invalid in (False,True,None,-1,10**900,float("nan"),float("inf"),"2"):
            self.assertIsNone(measure(invalid))
        self.assertEqual(measure(0),0)

    def test_endurance_uses_day_average_not_max_and_rejects_mismatched_days(self):
        raw={"groupMap":{DAY:{"groupAverage":6540,"groupMax":6550},
                         "2026-12-18":{"groupMax":6020},
                         "2026-12-17":{"groupAverage":6030,"calendarDate":DAY},
                         "2026-11-20":{"groupAverage":6000},
                         "2026-12-20":{"groupAverage":6000},
                         "2026-12-16T00:00:00Z":{"groupAverage":6000}}}
        self.assertEqual(normalized_endurance_days(raw,AS_OF),[{"date":DAY,"score":6540}])

    def test_tolerance_no_missing_to_zero_and_no_wrong_date_or_conflicts(self):
        raw=[{"calendarDate":DAY,"acuteImpactLoad":0,"acuteTolerance":45000},
             {"calendarDate":"2026-12-18","acuteTolerance":42000},
             {"calendarDate":"2026-12-17","acuteTolerance":38000},
             {"calendarDate":"2026-12-17","acuteTolerance":38500},
             {"calendarDate":"2026-12-20","acuteTolerance":39000},
             {"calendarDate":"2026-12-16","acuteDistance":False},
             {"calendarDate":"2026-12-15","acuteDistance":"12000"}]
        days=normalized_tolerance_days(raw,AS_OF)
        self.assertEqual([x["date"] for x in days],["2026-12-18",DAY])
        self.assertIsNone(days[0]["acuteImpactLoadKm"])
        self.assertIsNone(days[1]["acuteDistanceKm"])
        self.assertEqual(days[1]["acuteImpactLoadKm"],0)

    def test_snapshot_coverage_and_no_future_or_unknown_rows(self):
        data=decode_snapshot(json.dumps(fixture()))
        e=window(data,"endurance",AS_OF)
        t=window(data,"tolerance",AS_OF)
        self.assertEqual((len(e["rows"]),len(t["rows"])),(365,205))
        self.assertEqual(t["rows"][0],{"date":"2026-05-29","acuteImpactLoadKm":0,"acuteToleranceKm":39})
        h=window(data,"tolerance",date(2026,5,28))
        self.assertEqual(h["rows"],[])
        self.assertEqual(len(window(data,"endurance",AS_OF-timedelta(days=1))["rows"]),364)
        self.assertNotIn("acuteDistanceKm",t["rows"][0])

    def test_snapshot_fail_closed_and_bounds(self):
        data=fixture()
        for bad in (True,"1",2):
            data["version"]=bad
            with self.assertRaises(ValueError): decode_snapshot(json.dumps(data))
        duplicated='{"version":1,"version":1}'
        with self.assertRaises(ValueError):decode_snapshot(duplicated)
        data=fixture()
        data["metrics"]["tolerance"]["2026-12-20"]={"acuteTolerance":39000}
        with self.assertRaises(ValueError):decode_snapshot(json.dumps(data))

    def test_route_no_store_private_file_only_relative_missing_corrupt_and_restarts(self):
        with tempfile.TemporaryDirectory() as td:
            out=Path(td)
            checkout=out/"checkout"
            checkout.mkdir()
            outside=out/"private.json"
            inside=checkout/"data.json"
            inside.write_text(json.dumps(fixture()),encoding="utf-8")
            self.assertRaises(ValueError,load_snapshot,inside,checkout=checkout)
            conf={"GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH":str(outside)}
            core=SimpleNamespace(ROOT=checkout,ENV=conf,iso_today=lambda:AS_OF)
            def app():
                app=FastAPI()
                router=APIRouter(prefix="/api/analytics")
                register_native_performance_history(router,core)
                app.include_router(router)
                return TestClient(app,base_url="https://studio.invalid")
            api="/api/analytics/native-performance-history?metric=tolerance&day="+DAY
            with patch.dict("os.environ",{"GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH":""}):
                empty=app().get(api)
                self.assertEqual(empty.json()["rows"],[])
                self.assertFalse(outside.exists())
                outside.write_text(json.dumps(fixture()),encoding="utf-8")
                prior=outside.read_bytes()
                for _ in range(2):
                    ready=app().get(api)
                    self.assertEqual(ready.headers["cache-control"],"private, no-store")
                    self.assertEqual(len(ready.json()["rows"]),205)
                self.assertEqual(app().post(api).status_code,405)
                self.assertEqual(app().get(api,headers={"Sec-Fetch-Site":"cross-site"}).status_code,403)
                self.assertEqual(app().get(api,headers={"Origin":"https://other.invalid"}).status_code,403)
                self.assertEqual(app().get(api,headers={"Origin":"https://studio.invalid"}).status_code,200)
                self.assertEqual(app().get(api.replace(DAY,"2026-12-20")).status_code,422)
                self.assertEqual(outside.read_bytes(),prior)
                outside.write_bytes(b'{"truncated"')
                self.assertEqual(app().get(api).status_code,503)

