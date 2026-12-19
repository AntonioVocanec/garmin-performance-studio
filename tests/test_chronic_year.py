import copy
from datetime import date, timedelta
import json
from pathlib import Path
import tempfile
import unittest

from studio_analytics.chronic_snapshot import SOURCE, YEAR_CONTRACT, validate, view

TODAY = date(2026, 12, 19)
FIRST = TODAY - timedelta(days=364)


def row(day, value):
    return {"date": str(day), "sourceDate": str(day), "source": SOURCE, "primaryDeviceVerified": True, "chronicLoad": value}


def doc(rows):
    return {"contract": YEAR_CONTRACT, "startDate": str(FIRST), "endDate": str(TODAY), "observations": rows}


class ConfirmedChronicYear(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.file = Path(temp.name) / "only-in-tests.json"

    def test_exact_year_scope_and_observed_zero(self):
        rows = [row(FIRST+timedelta(days=i), i) for i in range(365)]
        self.file.write_text(json.dumps(doc(rows)), encoding="utf-8")
        before = self.file.read_bytes()
        out = view(TODAY, TODAY, self.file)
        self.assertEqual(out["chronicSnapshot"]["confirmedDays"], 365)
        self.assertEqual(out["chronicObservations"], rows)
        self.assertEqual(view(FIRST, TODAY, self.file)["chronicObservations"], [rows[0]])
        self.assertEqual(view(TODAY+timedelta(days=1), TODAY+timedelta(days=1), self.file)["chronicObservations"], rows[1:])
        self.assertEqual(self.file.read_bytes(), before)

    def test_sparse_has_no_interpolation(self):
        rows = [row(FIRST, 0), row(TODAY, 4)]
        self.file.write_text(json.dumps(doc(rows)), encoding="utf-8")
        self.assertEqual(view(TODAY, TODAY, self.file)["chronicObservations"], rows)
        self.assertEqual(view(TODAY, TODAY, self.file)["chronicSnapshot"]["confirmedDays"], 2)

    def test_unverified_duplicate_future_oversized_and_overspan_invalid(self):
        rows = [row(FIRST, 0), row(TODAY, 2)]
        base = doc(rows)
        invalid = [dict(base, startDate=str(FIRST-timedelta(days=1))), dict(base, observations=rows+rows),
                   dict(base, observations=[row(TODAY+timedelta(days=1), 2)])]
        bad = copy.deepcopy(base)
        bad["observations"][0]["primaryDeviceVerified"] = False
        for item in [*invalid, bad]:
            with self.assertRaises(ValueError):
                validate(item)

if __name__ == "__main__":
    unittest.main()
