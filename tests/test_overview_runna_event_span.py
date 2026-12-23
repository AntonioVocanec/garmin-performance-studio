"""Observed calendar duration is elapsed time; floating/all-day values remain civil."""
import unittest
from datetime import datetime, timezone

import server


def parse(start, end=None, duration=None):
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:r60-span",
             "SUMMARY:QA Run 7 km", "DTSTART" + start]
    if end is not None:
        lines.append("DTEND" + end)
    if duration is not None:
        lines.append("DURATION:" + duration)
    lines += ["END:VEVENT", "END:VCALENDAR", ""]
    result = server.parse_runna_ical("\r\n".join(lines), datetime(2026, 1, 1, tzinfo=timezone.utc), for_archive=True)
    parsed = result["_overviewEvents"][0]
    assert result["nextRun"]["durationSeconds"] == parsed["durationSeconds"]
    return parsed["durationSeconds"]


class RunnaEventSpanTests(unittest.TestCase):
    def test_explicit_zoned_endpoints_measure_elapsed_seconds_not_wall_clock(self):
        for start, end, seconds in [
            (":20260329T005000Z", ":20260329T011000Z", 1200),
            (":20261025T005000Z", ":20261025T011000Z", 1200),
            (":20261025T003000Z", ":20261025T013000Z", 3600),
            (":20261024T233000Z", ":20261025T023000Z", 10800),
            (";TZID=Europe/Zagreb:20260329T014500", ";TZID=Europe/Zagreb:20260329T031500", 1800),
            (":20261216T225500Z", ":20261216T231000Z", 900),
            (";TZID=America/New_York:20260308T014500", ";TZID=America/New_York:20260308T031500", 1800),
            (":20261216T060000Z", ":20261216T063000Z", 1800),
        ]:
            with self.subTest(start=start, end=end):
                self.assertEqual(parse(start, end), seconds)

    def test_end_absence_negative_unknown_and_explicit_duration_fallback(self):
        for end, fallback, expected in [
            (None, None, None), (None, "PT17M", 1020),
            (":bad", None, None), (":20261216T060000Z", None, None),
            (":20261216T055959Z", None, None),
            (":20261216T055959Z", "PT10M", 600),
            (":20261216T060001Z", "PT10M", 1),
        ]:
            with self.subTest(end=end, fallback=fallback):
                self.assertEqual(parse(":20261216T060000Z", end, fallback), expected)

    def test_floating_and_date_only_inputs_do_not_acquire_an_offset(self):
        for start, end, expected in [
            (";VALUE=DATE:20260329", ";VALUE=DATE:20260330", 86400),
            (";VALUE=DATE:20261025", ";VALUE=DATE:20261026", 86400),
            (":20260329T015000", ":20260329T031000", 4800),
            (":20261025T024500", ":20261025T021500", None),
            (":20261216T070000", ":20261216T073000", 1800),
            (";TZID=Unknown/City:20260329T015000", ";TZID=Unknown/City:20260329T031000", 4800),
        ]:
            with self.subTest(start=start, end=end):
                self.assertEqual(parse(start, end), expected)


class RunnaSpanArchiveCompatibilityTests(unittest.TestCase):
    def test_one_time_same_definition_correction_does_not_consume_a_manual_link(self):
        import sqlite3
        from studio_analytics import overview_calendar as calendar
        import json

        def event(end, sequence=1):
            lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:r60-existing",
                     "SUMMARY:QA Run 7 km", "SEQUENCE:" + str(sequence), "DTSTART:20260329T005000Z",
                     "DTEND:" + end, "END:VEVENT", "END:VCALENDAR", ""]
            parsed = server.parse_runna_ical("\r\n".join(lines), datetime(2026, 3, 28, tzinfo=timezone.utc), for_archive=True)
            for public in (parsed["nextRun"], *parsed["upcomingEvents"], *parsed["allUpcomingRuns"]):
                self.assertNotIn("_priorCivilSeconds", public)
                self.assertNotIn("_calendarEndUtc", public)
            return parsed["_overviewEvents"][0]

        for end, seq, previous, keep in [
            ("20260329T011000Z", 1, 4800, True),  # unchanged R59 civil representation
            ("20260329T011000Z", 1, None, True),  # previously no measured end
            ("20260329T012000Z", 1, 4800, False), # different wall end regardless of SEQUENCE
            ("20260329T011000Z", 2, 4800, False), # cannot prove same source version
        ]:
            with self.subTest(end=end, seq=seq, previous=previous):
                db = sqlite3.connect(":memory:")
                self.addCleanup(db.close)
                server._migration_1(db)
                calendar.install(db)
                first = event("20260329T011000Z")
                legacy = {k:v for k,v in first.items() if not k.startswith("_")}
                legacy["durationSeconds"] = previous
                key = calendar._observe(db, legacy, "2026-03-28T07:00:00+01:00")
                rev = db.execute("SELECT revision FROM overview_plan_history WHERE current=1").fetchone()[0]
                db.execute("INSERT INTO overview_link_history VALUES (?,?,?,1,'confirm',?,1)",
                           (key, rev, "6001", "2026-03-28T07:05:00+01:00"))
                fresh = event(end, seq)
                calendar._observe(db, fresh, "2026-03-29T04:00:00+02:00")
                cur, raw = db.execute("SELECT revision,payload FROM overview_plan_history WHERE current=1").fetchone()
                self.assertEqual(cur == rev, keep)
                self.assertEqual(db.execute("SELECT current FROM overview_link_history").fetchone()[0], int(keep))
                self.assertEqual(json.loads(raw)["durationSeconds"], 1200 if end == "20260329T011000Z" else 1800)
                calendar._observe(db, fresh, "2026-03-29T04:10:00+02:00")
                self.assertEqual(db.execute("SELECT revision FROM overview_plan_history WHERE current=1").fetchone(), (cur,))
                if keep:
                    # After the first re-observation, even if an old civil value
                    # happens to match, compare the actual source end.
                    later = event("20260329T012000Z", 2)
                    calendar._observe(db, later, "2026-03-29T04:15:00+02:00")
                    self.assertEqual(db.execute("SELECT current FROM overview_link_history").fetchone()[0], 0)


    def test_legacy_repeated_end_or_unknown_identity_never_grants_new_link(self):
        import sqlite3
        from studio_analytics import overview_calendar as calendar
        text = "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:r60-fold-uncertain",
            "DTSTART:20261025T004000Z", "DTEND:20261025T015000Z", "SUMMARY:QA Run 7 km",
            "SEQUENCE:3", "END:VEVENT", "END:VCALENDAR", ""])
        parsed = server.parse_runna_ical(text, datetime(2026, 10, 24, tzinfo=timezone.utc), for_archive=True)
        event = parsed["_overviewEvents"][0]
        self.assertEqual(event["durationSeconds"], 4200)
        self.assertNotIn("_priorCivilSeconds", event)
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        server._migration_1(db)
        calendar.install(db)
        # 02:50 repeated. Ten minutes from first 02:40 is consistent with the
        # first endpoint, not proof this was an unchanged 70-minute prescription.
        previous = {k:v for k,v in event.items() if not k.startswith("_")}
        previous["durationSeconds"] = 600
        key = calendar._observe(db, previous, "2026-10-24T11:00:00+02:00")
        rev = db.execute("SELECT revision FROM overview_plan_history WHERE current=1").fetchone()[0]
        db.execute("INSERT INTO overview_link_history VALUES (?,?,?,1,'confirm',?,1)",
                   (key, rev, "6001", "2026-10-24T11:01:00+02:00"))
        calendar._observe(db, event, "2026-10-25T05:10:00+01:00")
        self.assertNotEqual(db.execute("SELECT revision FROM overview_plan_history WHERE current=1").fetchone()[0], rev)
        self.assertEqual(db.execute("SELECT current FROM overview_link_history").fetchone()[0], 0)
