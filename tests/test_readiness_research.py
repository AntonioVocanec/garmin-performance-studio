import unittest

from scripts.readiness_research import diary, earlier_matches, night_metric


class PersonalReadinessTest(unittest.TestCase):
    def test_only_one_complete_recorded_total_is_used(self):
        item = {"value": "44.125", "covered": 2}
        food = {"date":"2026-03-14", "complete": True, "entryCount": 2, "estimates": 0,
                "metrics": {"carbs":dict(value="41",recorded=item), "protein":item,
                            "kcal":item, "fat":dict(value="0",covered=2)}}
        self.assertEqual(diary(food)["carbs"], 44.125)
        self.assertEqual(diary(food)["fat"], 0)
        item["covered"] = 1
        self.assertIsNone(diary(food)["carbs"])
        self.assertIsNone(diary(dict(food,entryCount=0))["kcal"])

    def test_night_is_not_replaced_by_retained_averages(self):
        item = {"retained":True,"reference":{"current":80}}
        row = {"metrics":{"hrv":item}}
        self.assertIsNone(night_metric(row,"hrv"))
        item["retained"] = False
        self.assertEqual(night_metric(row,"hrv"),80)

    def test_compare_different_outcomes_and_exclude_same_day_or_other_plan(self):
        base = dict(date="2026-03-31",type="running",intent="easy",isRun=True,
                    avgHeartRate=130, paceSecondsPerKm=335, distanceMeters=10000,
                    elevationGain=30,id="1",index=0)
        def run(i,**kwargs):
            return {**base,"id":str(i),"index":i,"date":"2026-03-%02d"%i,**kwargs}
        rows = [run(2, avgHeartRate=136),run(3, paceSecondsPerKm=346),run(4,distanceMeters=11001),
                run(5,elevationGain=51),run(6,intent="long"),run(7,date=base["date"]),
                run(8,date="2026-04-04"),run(9),run(10,date="2026-03-09"),
                run(11,elevationGain=50,distanceMeters=9000,avgHeartRate=135,paceSecondsPerKm=345)]
        self.assertEqual(earlier_matches(base,rows),{"pace":[3,11],"pulse":[2,11]})
        self.assertEqual(earlier_matches(dict(base,intent="undecided"),rows),{"pace":[],"pulse":[]})
