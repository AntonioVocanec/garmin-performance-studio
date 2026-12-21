from pathlib import Path
import tempfile, sqlite3, unittest
from contextlib import closing
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as manual, usda_local_store as store

class FreshProduceIdentityTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/'synthetic.sqlite3'
        self.core=SimpleNamespace(ARCHIVE_PATH=self.path, ENV={})
        self.seed(['QA unrelated'])
        pointer=patch.object(manual.refresh,'read_active',side_effect=lambda *a:SimpleNamespace(db_path=self.path,version='produce-qa'))
        pointer.start();self.addCleanup(pointer.stop)
    def seed(self,names,branded=False):
        self.path.unlink(missing_ok=True)
        with closing(sqlite3.connect(self.path)) as db:
            store.initialize(db)
            for i,n in enumerate(names,1):
                store.put_food(db,dict(fdcId=83100+i,description=n,dataType='Foundation',foodNutrients=[]),'qa')
            if branded:store.put_food(db,dict(fdcId=83400,description='ACME CARROT JUICE',brandName='ACME',brandOwner='ACME',dataType='Branded',_studioBasis='100 g',foodNutrients=[]),'qa')
            store.finish(db);db.commit()
    def hits(self,q):return manual.search(self.core,q,set())
    def test_publisher_whole_produce_in_both_languages_and_inflections(self):
        for q,prefix in [('raw tomato','Tomato,'),('raw tomatoes','Tomato,'),('sirova rajčica','Tomato,'),('rajčice','Tomato,'),('tomatoes','Tomato,'),('carrot','Carrot,'),('mrkva','Carrot,'),('apples','Apple,'),('raw peaches','Peach,')]:
            with self.subTest(q=q):
                r=self.hits(q);self.assertTrue(r)
                self.assertTrue(r[0]['name'].startswith(prefix),r[0]);self.assertIn('raw',r[0]['name']);self.assertEqual(r[0]['provider'],'matvaretabellen')
    def test_explicit_cuisines_preparations_and_products_are_not_rewritten(self):
        for q,n in [('Carrot juice','Carrot juice'),('Tomatoes, sun-dried','Tomatoes, sun-dried'),('Tomato ketchup','Tomato ketchup'),('Tomato juice','Tomato juice'),('Potato crisps','Potato crisps'),('raw sweet potato','Sweet potato, raw'),('canned chickpeas','Peas, chick peas, canned'),('Carrot, cooked','Carrot, cooked')]:
            with self.subTest(q=q):self.assertEqual(self.hits(q)[0]['name'],n)
        self.assertEqual(self.hits('unlisted brand raw tomatoes'),[])
        self.seed(['QA unrelated'],branded=True)
        named=self.hits('Acme carrot juice')[0]
        self.assertEqual((named['provider'],named['sourceId'],named['name']),('usda','83400','ACME CARROT JUICE'))
    def test_usda_first_from_source_name_and_derivatives_fall_back(self):
        self.seed(['Carrot juice, raw','Tomatoes, crushed sauce, raw','Peach candy, raw','Tomato, red, raw','Carrots, fresh, raw','Peach, raw'])
        for q,i in [('sirova rajčica','83104'),('raw tomatoes','83104'),('carrot','83105'),('mrkva','83105'),('raw peaches','83106')]:
            with self.subTest(q=q):
                hits=self.hits(q);self.assertTrue(hits);self.assertEqual((hits[0]['provider'],hits[0]['sourceId']),('usda',i))
        self.seed(['Carrot juice, raw','Tomatoes, tomato sauce, raw','Peach, snack bar, raw'])
        for q,p in [('mrkva','Carrot,'),('raw tomatoes','Tomato,'),('raw peaches','Peach,')]:
            with self.subTest(q=q):
                hits=self.hits(q);self.assertTrue(hits);self.assertEqual(hits[0]['provider'],'matvaretabellen');self.assertTrue(hits[0]['name'].startswith(p))

