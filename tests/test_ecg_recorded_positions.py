from datetime import date
import unittest
import server


class EcgRecordedPositionsTest(unittest.TestCase):
    def test_missing_slot_does_not_shift_clock_or_turn_into_zero(self):
        result = server._normalize_ecg_waveform({"reading": {"samples": [10, 11, None, 33, 0, 44], "sampleRate": 10}}, None)
        self.assertEqual(result["samples"], [10, 11, None, 33, 0, 44])
        self.assertEqual(result["sampleCount"], 5)
        self.assertEqual(result["sampleStride"], 1)
        self.assertIsNone(server._normalize_ecg_waveform({"reading": {"samples": [None, None]}}, None))

    def test_repeated_last_value_still_has_its_own_original_timestamp(self):
        data = [1] * 1202
        w = server._normalize_ecg_waveform({"reading": {"samples": data, "sampleRate": 10}}, None)
        self.assertEqual(w["sampleStride"], 2)
        self.assertEqual(w["sampleCount"], 1202)
        self.assertEqual(w["sampleIndices"][-3:], [1198, 1200, 1201])
        self.assertEqual(w["samples"][-2:], [1, 1])

    def test_gap_between_retained_samples_survives_without_unbounded_payload(self):
        data = [8, None, 6, 9] * 12_000
        w = server._normalize_ecg_waveform({"reading": {"samples": data, "sampleRate": 1000}}, None)
        indices = w["sampleIndices"]
        self.assertLessEqual(len(indices), 1201)
        self.assertEqual(w["samples"], [data[i] for i in indices])
        for a,b in zip(indices, indices[1:]):
            if data[a] is not None and data[b] is not None:
                self.assertNotIn(None, data[a:b+1])
        self.assertEqual(w["sampleCount"], 36_000)
        self.assertEqual(indices[-1],len(data)-1)

    def test_normal_dense_signal_preserves_previous_wire_contract(self):
        w = server._normalize_ecg_waveform({"reading": {"samples":[10,0,-10], "sampleRate":10}}, None)
        self.assertEqual(w["samples"],[10,0,-10])
        self.assertEqual(w["sampleCount"],3)
        self.assertNotIn("sampleIndices",w)


class EcgProvenChronologyTest(unittest.TestCase):
    def test_fold_aware_latest_and_source_waveform_are_paired(self):
        early=dict(detailId="first",startTimeLocal="2026-10-25T02:50:00+02:00")
        late=dict(detailId="later",startTimeLocal="2026-10-25T02:10:00+01:00")
        future=dict(detailId="tomorrow",startTimeLocal="2026-10-26T02:00:00+01:00")
        for rows in ([early,late,future], [late,early,future]):
            actual=server._normalize_ecg_readings({"content":rows},{"summary":late,"reading":{"samples":[20,0]}},date(2026,10,25))
            self.assertEqual([r["id"] for r in actual["readings"]],["later","first"])
            self.assertEqual(actual["waveform"]["samples"],[20,0])
            self.assertIsNone(server._normalize_ecg_readings({"content":rows},{"summary":early,"reading":{"samples":[42,4]}},date(2026,10,25))["waveform"])

    def test_unknown_offsets_are_not_guessed(self):
        rows=[dict(detailId=x,startTimeLocal=y) for x,y in [
            ("first","2026-10-25T02:50:00+02:00"),("ambiguous","2026-10-25T02:20:00"),("later","2026-10-25T02:10:00+01:00"),
            ("unknown","2026-10-25")]]
        result=server._normalize_ecg_readings(dict(content=rows),None,date(2026,10,25))
        self.assertEqual([r["id"] for r in result["readings"]],["later","ambiguous","first","unknown"])
        self.assertIsNone(result["waveform"])
