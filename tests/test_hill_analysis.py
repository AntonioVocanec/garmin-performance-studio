import unittest
from studio_analytics.hill_data import analyze


def activity(rows):
    return analyze(dict(distance=400, kind="run", gain=25, date="2026-04-04"), rows)


def track(grade, missing_hr=False):
    return [[d, d / 4, d*grade/100, None if missing_hr else 140] for d in range(0, 401, 2)]


class HillAnalysis(unittest.TestCase):
    def test_strict_cutoff_and_flat(self):
        for grade in (-5, 0, 2):
            a = activity(track(grade))
            self.assertEqual(a["covered"], 400)
            self.assertEqual(a["climbs"], [])

    def test_contiguous_bins_and_missing_hr(self):
        c, = activity(track(4, True))["climbs"]
        self.assertEqual((c["length"], c["seconds"], c["hr"]), (400, 100, None))
        self.assertAlmostEqual(c["gain"], 15.6)
        self.assertEqual(len(c["bins"]),4)

    def test_dropouts_and_pauses(self):
        for fault in ("time", "missing", "jump"):
            rows = track(6)
            if fault == "time":
                for row in rows[90:]:
                    row[1] += 90
            elif fault == "missing":
                rows[90][2] = None
            else:
                del rows[80:99]
            a = activity(rows)
            self.assertEqual(a["covered"],300)
            self.assertEqual(a["breaks"], [2])
            self.assertEqual([(c["start"], c["length"]) for c in a["climbs"]], [(0,100),(200,200)])
            self.assertEqual(a["climbs"][1]["hr"],140)

    def test_peak_noise_and_empty(self):
        rows = track(0)
        rows[50][2] = 4
        self.assertEqual(activity(rows)["climbs"], [])
        self.assertEqual(activity([])["covered"],0)
        self.assertEqual(activity([])["profile"],[None]*5)

    def test_long_pause_recorded_in_small_steps(self):
        rows = track(5)
        stop = [[150,37.5+i,7.5,110] for i in range(1,61)]
        after = [[d,t+60,z,hr] for d,t,z,hr in rows[76:]]
        self.assertEqual(activity(rows[:76]+stop+after)["breaks"],[2])

    def test_heart_rate_coverage_across_whole_ascent(self):
        rows = [[d,d/4,d*.06,140 if d<400 and d%100<80 else None] for d in range(0,501,4)]
        summary = analyze(dict(date="2026-02-01", distance=500, kind="run", gain=30),rows)
        self.assertIsNone(summary["climbs"][0]["hr"])
