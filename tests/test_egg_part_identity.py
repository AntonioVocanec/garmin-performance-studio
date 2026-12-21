"""An ordinary grammatical plural must not drop or change a selected egg part."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual

class EggPartIdentityTests(unittest.TestCase):
    def setUp(self):
        scope=tempfile.TemporaryDirectory()
        self.addCleanup(scope.cleanup)
        self.root=Path(scope.name)
        self.core=SimpleNamespace(ARCHIVE_PATH=self.root/'unused', ENV={})
        self.db=self.root/'fixture.db'
        self.active=patch.object(manual.refresh,'read_active',side_effect=lambda *a:SimpleNamespace(db_path=self.db,version='part-test'))
        self.active.start()
        self.addCleanup(self.active.stop)
    def seed(self,more=()):
        with closing(sqlite3.connect(self.db)) as con:
            store.initialize(con)
            for i,desc in enumerate(('Plums, canned',*more),5000):
                store.put_food(con,dict(fdcId=i,description=desc,dataType='Foundation',foodNutrients=[]),'test')
            store.finish(con);con.commit()
    def hits(self,query):
        return [(v['provider'],str(v['sourceId'])) for v in manual.search(self.core,query,set())]
    def test_norwegian_witness_both_parts_states_and_real_ids(self):
        self.seed()
        for part,ids in [('white',('02.002','02.039')),('yolk',('02.003','02.040'))]:
            for n in (part,part+'s'):
                with self.subTest(n=n):
                    self.assertEqual(set(self.hits('egg '+n)),{('matvaretabellen',k) for k in ids})
                    self.assertEqual(self.hits('raw egg '+n),[('matvaretabellen',ids[0])])
                    self.assertEqual(self.hits('egg '+n+' boiled'),[('matvaretabellen',ids[1])])
    def test_usda_local_first_real_identity_not_a_dish_or_other_part(self):
        self.seed(['Egg, white, raw, fresh','Egg, yolk, raw, fresh','Egg, whole, raw, fresh',
                   'Egg whites, cooked','Egg yolks, boiled','Cake with egg whites','Egg whites, with bacon',
                   'Dessert, egg white, raw','Egg yolk sauce','Egg substitute, liquid'])
        for q,ids in [('egg whites',{'5001','5004'}),('egg yolks',{'5002','5005'}),('raw egg whites',{'5001'}),
                      ('boiled egg yolks',{'5005'}),('cooked egg whites',{'5004'})]:
            with self.subTest(query=q):
                self.assertEqual(set(self.hits(q)),{('usda',i) for i in ids})
    def test_false_usda_dish_does_not_hide_a_supported_norwegian_egg_part(self):
        self.seed(['Cake, egg whites','Egg whites, with bacon','Egg, whole, raw, fresh','Egg, yolk, raw, fresh'])
        self.assertEqual(self.hits('raw egg whites'),[('matvaretabellen','02.002')])
        self.assertEqual(self.hits('raw egg yolks'),[('usda','5004')])
    def test_explicit_dish_and_exclusions_are_not_rewritten(self):
        self.seed(['Cake with egg whites','Egg, white, raw','Noodles, without egg'])
        for q in ['cake with egg whites','branded egg whites coconut','without egg whites','egg-free noodles','gluten free egg whites','egg whites or yolks']:
            with self.subTest(q=q):
                ranked=manual._search_ranked(self.core,q,set())
                self.assertEqual(self.hits(q),[(v['provider'],str(v['sourceId'])) for v in ranked or manual._exact_public_rows(q)])
        self.assertIn(('usda','5001'),self.hits('cake with egg whites'))


    def test_exact_brand_unaffected_and_unconfirmed_volume_not_used_as_grams(self):
        with closing(sqlite3.connect(self.db)) as con:
            store.initialize(con)
            for i,desc,basis in ((6001,'Bravo Egg Whites Omelet','100 g'),(6002,'Egg whites, raw','100 ml')):
                store.put_food(con,dict(fdcId=i,description=desc,dataType='Branded',brandName='Bravo',
                                        _studioBasis=basis,foodNutrients=[]),'test')
            store.finish(con);con.commit()
        self.assertIn(('usda','6001'),self.hits('Bravo Egg Whites Omelet'))
        self.assertEqual(self.hits('raw egg whites'),[('matvaretabellen','02.002')])
