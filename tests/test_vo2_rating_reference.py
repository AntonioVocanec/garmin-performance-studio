import unittest
from datetime import date
from studio_analytics.vo2_rating_reference import rating_profile as project


def source(gender="MALE", birth="1996-12-19", **fields):
    data = {"gender": gender}
    if birth is not None:
        data["birthDate"] = birth
    return {"ok": True, "data": {"userData": data, "displayName":"synthetic"}, **fields}


class RatingProfileTests(unittest.TestCase):
    def test_calendar_birthday_boundary_and_minimal_output(self):
        day = date(2026, 12, 19)
        self.assertEqual(project(source(), None, day), {"sex":"male","bands":[
            {"from":"2025-12-20","to":"2026-12-18","band":20},
            {"from":"2026-12-19","to":"2026-12-19","band":30}]})
        self.assertEqual(project(source("FEMALE"), None, day)["sex"], "female")

    def test_coverage_bounds(self):
        day = date(2026, 12, 19)
        self.assertEqual(project(source(birth="2006-12-20"), None, day), None)
        self.assertEqual(project(source(birth="2006-12-19"), None, day)["bands"],[
            {"from":"2026-12-19","to":"2026-12-19","band":20}])
        self.assertEqual(project(source(birth="1946-12-19"), None, day)["bands"][-1]["to"], "2026-12-18")
        self.assertEqual(project(source(birth="2000-02-29"), None, day)["bands"][-1]["band"], 20)

    def test_invalid_freshness_or_conflicting_input_never_classified(self):
        day = date(2026, 12, 19)
        disagree=source()
        disagree["data"]["birthDate"]="1999-02-12"
        for item in [None, {}, source(freshness="stale"), source(_pending=True), source(partial=True), source("X"),
                     source(birth="2026-02-31"), source(birth="2099-01-01"), disagree]:
            self.assertIsNone(project(item,None,day))
        bad=source();bad["data"]["gender"]="FEMALE"
        self.assertIsNone(project(bad,None,day))

    def test_age_only_cannot_backfill_historic_band(self):
        day=date(2026,12,19)
        fallback={"ok":True,"data":{"calendarDate":"2026-12-19","chronologicalAge":42,"fitnessAge":32}}
        self.assertEqual(project(source(birth=None),fallback,day),{"sex":"male","bands":[
            {"from":"2026-12-19","to":"2026-12-19","band":40}]})
        for d in [{"calendarDate":"2026-12-18","chronologicalAge":42},{"chronologicalAge":42},
                  {"calendarDate":"2026-12-19","fitnessAge":32},{"calendarDate":"2026-12-19","chronologicalAge":True}]:
            self.assertIsNone(project(source(birth=None),{"ok":True,"data":d},day))


if __name__=="__main__":
    unittest.main()
