from datetime import date
import unittest
from unittest.mock import patch, Mock

import server


class EcgSelectionTest(unittest.TestCase):
    def test_selected_id_matches_signal(self):
        def row(key, time):
            return dict(detailId=key, startTimeLocal=time)
        day = date(2026, 12, 16)
        early = row("A", "2026-12-16T08:00:00")
        late = row("B", "2026-12-16T13:00:00")
        future = row("C", "2026-12-17T10:00:00")
        for order in [[early, late], [future, early, late], [late, early]]:
            records = dict(content=order)
            result = server._normalize_ecg_readings(records, None, day)
            self.assertEqual(result["latest"]["id"], "B")
            for summary in [early, late, future]:
                signal = dict(summary=summary, reading=dict(samples=[11, 12]))
                pair = server._normalize_ecg_readings(records, signal, day)
                if summary == late:
                    self.assertEqual(pair["waveform"]["samples"], [11, 12])
                else:
                    self.assertIsNone(pair["waveform"])

    def test_detail_id_mismatch(self):
        client = Mock()
        client.get_ecg.return_value = dict(detailId="B", reading=dict(samples=[4, 6]))
        with patch.object(server, "_get_garmin_connect_client", return_value=client), \
                patch.object(server, "cached_call", side_effect=lambda key, fetch, force: fetch()):
            self.assertFalse(server.safe_garmin_ecg_detail_call("A")["ok"])

    def test_profile_fetch_uses_latest_eligible_id(self):
        client = Mock()
        for method in ["get_gear_list", "get_race_predictions", "get_running_economy_range",
                       "get_personal_record", "get_body_composition", "get_activity_types"]:
            getattr(client, method).return_value = []
        rows = [dict(detailId=key, startTimeLocal=when) for key, when in [
            ("C", "2026-03-02T07:00:00"), ("A", "2026-03-01T07:00:00"), ("B", "2026-03-01T09:00:00")]]
        client.get_ecg_list.return_value = dict(content=rows)
        client.get_ecg.return_value = dict(summary=rows[-1], reading=dict(samples=[10, 22]))
        with patch.object(server, "_get_garmin_connect_client", return_value=client), \
                patch.object(server, "cached_call", side_effect=lambda key, fetch, force: fetch()):
            result = server.safe_garmin_connect_profile_call(date(2026, 3, 1))
            client.get_ecg.assert_called_once_with("B")
            self.assertEqual(result["data"]["ecg"]["latest"]["id"], "B")
            self.assertEqual(result["data"]["ecg"]["waveform"]["samples"], [10, 22])
