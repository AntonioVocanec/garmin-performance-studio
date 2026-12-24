from datetime import date
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from studio_analytics import mcp_economy_companion_contract as c
from server import _normalize_running_economy as native

START="2026-12-22"
END="2026-12-24"
PREV="2026-12-23"
RAW=[{"calendarDate":START,"score":202,"classification":"WELL_TRAINED","userProfilePk":666},
     {"calendarDate":PREV,"score":201,"classification":"WELL_TRAINED","userProfilePk":666}]


class EconomyCompanion(unittest.TestCase):
    def setUp(self):
        no_net=Mock(side_effect=AssertionError("External network forbidden"))
        for attr in ("socket.socket.connect","socket.socket.connect_ex","socket.create_connection"):
            p=patch(attr,no_net);p.start();self.addCleanup(p.stop)
        self.addCleanup(no_net.assert_not_called)

    def test_exact_native_method_parity_one_request_no_missing_today(self):
        mock=Mock(return_value=RAW)
        client=SimpleNamespace(profile_id=666,display_name="fixture",
                               get_running_economy_range=mock)
        result=c.fetch(client,START,END)
        mock.assert_called_once_with(START,END,aggregation="daily")
        self.assertEqual(result["profileId"],"666")
        self.assertEqual(result["aggregation"],"daily")
        self.assertEqual(native(result["rows"],date.fromisoformat(END)),
                         native(RAW,date.fromisoformat(END)))
        self.assertEqual(result["rows"][-1]["calendarDate"],PREV)

    def test_stock_compatibility_one_fixed_route_same_session(self):
        mock=Mock(return_value=RAW)
        client=SimpleNamespace(display_name="fixture",connectapi=mock)
        result=c.fetch(client,START,END)
        mock.assert_called_once_with("/metrics-service/metrics/runningeconomy/daily",
                                    params={"startDate":START,"endDate":END})
        self.assertEqual(result["profileId"],"666")
        self.assertEqual(result["contract"],c.CONTRACT)

    def test_bad_dates_ranges_and_identity_fail_closed_before_transport(self):
        mock=Mock(return_value=RAW)
        client=SimpleNamespace(display_name="fixture",connectapi=mock)
        for start,end in ((START,"2026-12-25"),(END,START),("20261222",END),
                          (START,"2026-02-31")):
            with self.assertRaises(ValueError):c.fetch(client,start,end)
        mock.assert_not_called()
        for bad in ({"calendarDate":END,"score":200,"ownerId":777},
                    {"calendarDate":END,"score":200,"profileId":True},
                    {"calendarDate":END,"score":200,"extra":{"userProfileId":"unknown"}}):
            with self.assertRaises(ValueError):c.project(RAW+[bad],START,END)
        with self.assertRaises(ValueError):c.project(RAW,START,END,client_owner=777)

    def test_missing_and_conflicting_rows_not_synthetic(self):
        bad=[{"calendarDate":"2026-12-24T00:00:00","score":210},
             {"calendarDate":"2026-12-25","score":210},
             {"calendarDate":END,"score":False},
             {"calendarDate":END,"score":"201"},
             {"calendarDate":END,"score":210,"groupEndDate":"2026-12-25"},
             {"calendarDate":START,"score":222}]
        result=c.project(RAW+bad,START,END)
        self.assertEqual([x["calendarDate"] for x in result["rows"]],[PREV])
        empty=c.project([],START,END)
        self.assertEqual(empty["rows"],[])
        self.assertNotIn("profileId",empty)

    def test_same_score_different_dates_distinct_and_optional_class_preserved(self):
        rows=[{"calendarDate":START,"score":202,"classification":"WELL_TRAINED"},
              {"calendarDate":START,"score":202},
              {"calendarDate":PREV,"score":202}]
        got=c.project(rows,START,END)["rows"]
        self.assertEqual([(x["calendarDate"],x["score"]) for x in got],[(START,202),(PREV,202)])
        self.assertEqual(got[0]["classification"],"WELL_TRAINED")
        self.assertIsNone(got[1]["classification"])

    def test_session_switch_rejects_and_failure_no_fallback(self):
        client=SimpleNamespace(profile_id=666,display_name="fixture")
        def changed(*args,**kwargs):
            client.profile_id=777
            return RAW
        client.get_running_economy_range=Mock(side_effect=changed)
        client.connectapi=Mock()
        with self.assertRaises(ValueError):c.fetch(client,START,END)
        client.connectapi.assert_not_called()
        client.get_running_economy_range=Mock(side_effect=RuntimeError("source"))
        with self.assertRaises(RuntimeError):c.fetch(client,START,END)
        client.connectapi.assert_not_called()

    def test_explicit_alias_owner_survives_outer_bound_gate(self):
        from hashlib import sha256
        from garmin_mcp_source import GarminMcp, SourceBlocked
        payload=c.project(RAW,START,END)
        GarminMcp._validate_explicit_owner(payload,("archive",sha256(b"666").hexdigest()))
        with self.assertRaises(SourceBlocked):
            GarminMcp._validate_explicit_owner(payload,("archive",sha256(b"777").hexdigest()))