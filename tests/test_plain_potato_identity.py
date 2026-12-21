"""An ordinary potato isn't a sweet potato, a bag of crisps, or a soup."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual

class PotatoIdentityTests(unittest.TestCase):
    def setUp(self):
        home=tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.home=Path(home.name);self.path=self.home/"first.sqlite3"
        self.core=SimpleNamespace(ARCHIVE_PATH=self.path, ENV={})
        self.seed([])
        active=patch.object(manual.refresh,"read_active",side_effect=lambda *args:SimpleNamespace(db_path=self.path,version="test-release"))
        active.start();self.addCleanup(active.stop)
    def hits(self,query):
        return manual.search(self.core,query,set())
    def seed(self,records):
        self.path=self.home/("catalog-"+str(len(list(self.home.glob("catalog-*"))))+".sqlite3")
        with closing(sqlite3.connect(self.path)) as db:
            store.initialize(db)
            store.put_food(db,dict(fdcId=8000,description="Unrelated fixture plum",dataType="Foundation",foodNutrients=[]),"fixture")
            for i,desc in enumerate(records,8101):
                store.put_food(db,dict(fdcId=i,description=desc,dataType="Foundation",foodNutrients=[]),"fixture")
            store.finish(db);db.commit()
    def test_singular_plural_raw_cooked_in_both_languages_keep_whole_food_as_first_choice(self):
        for q,state in [("potato",""),("potatoes",""),("krumpir",""),("raw potato","raw"),("potato, raw","raw"),("raw potatoes","raw"),("sirovi krumpir","raw"),("cooked potato",""),("cooked potatoes",""),("kuhani krumpir",""),("boiled potato","boiled")]:
            with self.subTest(q=q):
                rows=self.hits(q)
                self.assertTrue(rows)
                self.assertTrue(rows[0]["name"].startswith("Potatoes, "), rows[0])
                self.assertNotRegex(rows[0]["name"].lower(),r"fries|gratin|powder|mashed|carrot")
                self.assertIn(state,rows[0]["name"].lower())
                if q in ("cooked potato","cooked potatoes","kuhani krumpir"):
                    self.assertRegex(rows[0]["name"],r"boiled|baked|cooked")
    def test_named_dishes_and_distinct_sweet_species_not_rewritten(self):
        for query,first in [("raw sweet potato","06.136"),("Potato crisps","06.007"),("Potato starch","05.020"),("Potatoes, baked",None),("Potato, carrot, celeriac root, swede, leek, frozen",None)]:
            with self.subTest(q=query):
                r=self.hits(query)[0]
                if first is None:
                    self.assertEqual(r["name"],query)
                else:self.assertEqual((r["provider"],r["sourceId"]),("matvaretabellen",first))
        self.assertFalse(self.hits("no-such-brand raw potato"))
    def test_usda_varieties_and_state_preserved_without_main_food_substitution(self):
        self.seed(["Sweet potato, cooked, boiled","Potato crisps, plain","Potatoes, red, flesh and skin, raw","Potatoes, white, flesh, boiled, without salt","Potato, carrot, frozen","Potatoes, french fried, cooked","Potato starch"])
        for q,want in [("raw potato","8103"),("sirovi krumpir","8103"),("cooked potato","8104"),("kuhani krumpir","8104"),("boiled potatoes","8104")]:
            with self.subTest(q=q):
                r=self.hits(q);self.assertEqual([(i["provider"],i["sourceId"]) for i in r],[("usda",want)])
                self.assertEqual(r[0]["release"],"test-release")
        self.assertTrue({"8103","8104"}<=set(i["sourceId"] for i in self.hits("potato")))
        self.assertEqual(self.hits("Sweet potato, cooked, boiled")[0]["sourceId"],"8101")
        self.assertEqual(self.hits("Potato starch")[0]["sourceId"],"8107")
    def test_only_dishes_in_primary_fall_back_to_whole_norwegian_ingredient(self):
        self.seed(["Sweet potato, raw","Sweet potato, cooked, without salt","Potato crisps, thin","Potato starch","Potatoes, scalloped, cooked","Potato, carrot, celeriac root, frozen"])
        for q in ["potato","raw potato","cooked potato","kuhani krumpir"]:
            with self.subTest(q=q):
                first=self.hits(q)[0];self.assertEqual(first["provider"],"matvaretabellen")
                self.assertTrue(first["name"].startswith("Potatoes, "),first)
