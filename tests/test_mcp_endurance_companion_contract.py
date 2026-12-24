from datetime import date
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from studio_analytics import mcp_endurance_companion_contract as c
from studio_analytics.native_performance_history import normalized_endurance_days

START="2026-12-22"
END="2026-12-24"
PREV="2026-12-23"
RAW={"groupMap":{
    START:{"groupAverage":7000,"groupMax":7050,"groupStartDate":START,"groupEndDate":START},
    PREV:{"groupAverage":7020,"groupMax":7100,"calendarDate":PREV}},
    "enduranceScoreDTO":{"calendarDate":PREV,"overallScore":7030,"classification":5,"userProfilePk":666}}


class EnduranceCompanion(unittest.TestCase):
    def setUp(self):
        no_net=Mock(side_effect=AssertionError("External network forbidden"))
        for attr in ("socket.socket.connect","socket.socket.connect_ex","socket.create_connection"):
            p=patch(attr,no_net);p.start();self.addCleanup(p.stop)
        self.addCleanup(no_net.assert_not_called)

    def test_exact_native_daily_parity_but_distinct_current_dto(self):
        method=Mock(return_value=RAW)
        client=SimpleNamespace(profile_id=666,display_name="fixture",get_endurance_score=method)
        result=c.fetch(client,START,END)
        method.assert_called_once_with(START,END,aggregation="daily")
        self.assertEqual(result["rows"],normalized_endurance_days(RAW,date.fromisoformat(END),count=3))
        self.assertEqual(result["current"],{"date":PREV,"score":7030,"classification":5})
        self.assertEqual(result["profileId"],"666")
        self.assertNotIn(END,[r["date"] for r in result["rows"]])

    def test_weekly_wrong_bound_or_inferred_average_never_writes(self):
        with self.assertRaises(ValueError):c.project({**RAW,"aggregation":"weekly"},START,END)
        rows={START:{"groupMax":9999},
              PREV:{"groupAverage":7030,"groupStartDate":START,"groupEndDate":PREV},
              END:{"groupAverage":7100,"aggregation":"weekly"},
              "2026-12-25":{"groupAverage":7200},
              "2026-12-22T00:00:00":{"groupAverage":7000}}
        got=c.project({"groupMap":rows},START,END)
        self.assertEqual(got["rows"],[]);self.assertIsNone(got["current"])
        with self.assertRaises(ValueError):c.project({"groupMap":[]},START,END)

    def test_wrong_profile_and_owner_aliases(self):
        with self.assertRaises(ValueError):c.project(RAW,START,END,client_owner=777)
        for value in (777,True,"abc"):
            raw={**RAW,"ownerId":value}
            with self.assertRaises(ValueError):c.project(raw,START,END)
        payload=c.project(RAW,START,END)
        from hashlib import sha256
        from garmin_mcp_source import GarminMcp,SourceBlocked
        GarminMcp._validate_explicit_owner(payload,("archive",sha256(b"666").hexdigest()))
        with self.assertRaises(SourceBlocked):GarminMcp._validate_explicit_owner(payload,("archive",sha256(b"777").hexdigest()))

    def test_missing_invalid_class_date_and_same_scores(self):
        raw={"groupMap":{START:{"groupAverage":7000},PREV:{"groupAverage":7000}},
             "enduranceScoreDTO":{"calendarDate":PREV,"overallScore":7001,"classification":False}}
        got=c.project(raw,START,END)
        self.assertEqual([(x["date"],x["score"]) for x in got["rows"]],[(START,7000),(PREV,7000)])
        self.assertIsNone(got["current"]["classification"])
        raw["enduranceScoreDTO"]["calendarDate"]="2026-12-25"
        self.assertIsNone(c.project(raw,START,END)["current"])

    def test_invalid_bounds_before_request_and_session_change_no_retry(self):
        method=Mock(return_value=RAW)
        client=SimpleNamespace(profile_id=666,display_name="fixture",get_endurance_score=method)
        for start,end in ((START,"2026-12-25"),(END,START),("20261222",END)):
            with self.assertRaises(ValueError):c.fetch(client,start,end)
        method.assert_not_called()
        def changed(*args,**kwargs):
            client.profile_id=777
            return RAW
        method.side_effect=changed
        with self.assertRaises(ValueError):c.fetch(client,START,END)
        method.assert_called_once_with(START,END,aggregation="daily")
