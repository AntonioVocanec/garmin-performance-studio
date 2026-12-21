"""Second independent review of the public, offline Matvaretabellen candidate."""
import gzip
import json
import unittest
from collections import Counter
from decimal import Decimal as D
from nutrition.providers import matvaretabellen as n

class NorwayRoundTwo(unittest.TestCase):
    def hits(self, term):
        return [r["sourceId"] for r in n.search(term)]

    def test_fractional_fat_does_not_match_reversed_digits(self):
        for term in ("mlijeko 0,1 %", "milk 0.1%", "mlijeko 0,10%"):
            self.assertEqual(self.hits(term), ["01.237"], term)

    def test_whole_and_fractional_labels_do_not_collide(self):
        self.assertEqual(set(self.hits("mlijeko 1 %")), set(self.hits("milk 1.0%")))
        self.assertGreaterEqual(len(self.hits("mlijeko 1 %")), 3)
        self.assertNotIn("01.237", self.hits("mlijeko 1 %"))
        self.assertEqual(self.hits("milk 1.01%"), [])
        self.assertTrue(all("0,5 %" in r["name"] for r in n.search("mlijeko 0.50%")))
        self.assertTrue(self.hits("mlijeko 0.50%"))

    def test_percent_ranges_are_not_a_nutrient_point_estimate(self):
        exact = set(self.hits("bread 25%"))
        interval = set(self.hits("bread 0-25%"))
        self.assertTrue(exact and interval)
        self.assertFalse(exact & interval)

    def test_cooked_white_rice_does_not_return_uncooked_parboiled(self):
        hits = n.search("kuhana bijela riža")
        self.assertEqual(hits[0]["sourceId"], "05.289")
        self.assertNotIn("05.024", self.hits("kuhana bijela riža"))
        self.assertTrue(all("uncooked" not in hit["name"].lower() for hit in hits))

    def test_consistent_raw_food_identification(self):
        for q, expected in (("sirova riža", "05.212"), ("sirova bijela riža", "05.212"),
                            ("tjestenina sirova", "05.016"), ("sirova piletina", "03.292")):
            self.assertEqual(self.hits(q)[0], expected)
        self.assertNotEqual(n.draft("05.212").nutrients.kcal, n.draft("05.289").nutrients.kcal)

    def test_drained_oil_water_dry_canned_and_cooked(self):
        self.assertEqual(self.hits("drained tuna oil"), ["04.107"])
        self.assertEqual(self.hits("drained tuna water"), ["04.108"])
        for q, expected in (("uncooked chick peas", "06.091"), ("canned chick peas", "06.128"),
                            ("cooked chick peas", "06.213")):
            self.assertEqual(self.hits(q), [expected])
        self.assertGreater(n.draft("06.091").nutrients.kcal, n.draft("06.213").nutrients.kcal)

    def test_recent_corrections_and_no_packaging_inference(self):
        for q, expected in (("kuhano jaje", "02.026"), ("med", "09.003"), ("sol", "12.022"),
                            ("jodirana sol", "12.025"), ("grožđe", "06.528")):
            self.assertEqual(self.hits(q)[0], expected)
        for q in ("4006381333931", "K Plus tuna", "banana 1234567890128"):
            self.assertEqual(self.hits(q), [])
        self.assertTrue(all("without egg" not in r["name"].lower() for r in n.search("kuhano jaje")))

    def test_2121_rows_independent_micronutrient_and_provenance_matrix(self):
        # Use the pinned publisher file directly, not the importer's own mapping.
        fields = {"Vit B1":("Vitamin B1 (tiamin)","mg"),"Vit B2":("Vitamin B2 (riboflavin)","mg"),
            "Vit C":("Vitamin C","mg"),"Vit D":("Vitamin D","ug"),"I":("Jod","ug"),
            "Cu":("Bakar","mg"),"Fe":("Zeljezo","mg"),"NIAEQ":("Niacinski ekvivalenti","mg"),
            "Se":("Selen","ug"),"Folat":("Folat (ukupno)","ug"),"Na":("Natrij","mg")}
        with gzip.open(n.DATA / "foods.en.json.gz","rt",encoding="utf-8") as f:
            rows=json.load(f,parse_float=D)["foods"]
        seen=Counter()
        for row in rows:
            key=row["foodId"].strip()
            food=n.draft(key)
            ds=food.nutritionData
            self.assertEqual((ds.basis,ds.matvaretabellen.foodId,ds.matvaretabellen.url,ds.matvaretabellen.release),
                             ("100g",key,row["uri"],"2026"))
            self.assertIsNone(ds.usda)
            self.assertIsNone(ds.openFoodFacts)
            raw={o["nutrientId"]:o for o in row["constituents"]}
            for field,(label,unit) in fields.items():
                expected=raw[field].get("quantity")
                if expected is None:
                    self.assertNotIn(label,food.micronutrients,(key,label))
                    seen["missing"]+=1
                else:
                    self.assertEqual(raw[field]["unit"].replace("µg","ug").replace("μg","ug"),unit)
                    self.assertEqual((food.micronutrients[label].value,food.micronutrients[label].unit),
                        (expected,unit),(key,field))
                    seen["zero" if expected==0 else "positive"]+=1
        self.assertEqual(sum(seen.values()),2121*len(fields))
        self.assertTrue(all(seen[x]>0 for x in ("missing","zero","positive")))

if __name__ == "__main__":
    unittest.main()

