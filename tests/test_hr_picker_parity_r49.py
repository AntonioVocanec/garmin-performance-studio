"""Whole Croatian pantry names, egg parts and Greek yoghurt provider priority."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual

class CroatianPickerParity(unittest.TestCase):
    def setUp(self):
        scope = self.enterContext(tempfile.TemporaryDirectory())
        self.db = Path(scope) / 'fixture.sqlite3'
        self.core = SimpleNamespace(ARCHIVE_PATH=Path(scope)/'unused', ENV={})
        self.enterContext(patch.object(manual.refresh, 'read_active',
            return_value=SimpleNamespace(db_path=self.db, version='r49-fixture')))

    def seed(self,*labels):
        with closing(sqlite3.connect(self.db)) as cx:
            store.initialize(cx)
            for i,label in enumerate(labels,49001):
                store.put_food(cx,dict(fdcId=i,description=label,dataType='Foundation',foodNutrients=[]),'r49-fixture')
            store.finish(cx)
            cx.commit()

    def hits(self,q):
        return [(h['provider'],h['release'],h['sourceId'],h['name']) for h in manual.search(self.core,q,set())]

    def test_pantry_names_preserve_ids_and_state(self):
        self.seed('Barley flour','Barley, pearled, cooked','Barley, hulled, dry','Eggs, yolks, raw',
                  'Eggs, whites, raw','Peas, dry','Chickpeas, dry','Pea soup','Rice, white, dry, uncooked','Rice, brown, cooked')
        for q,english,code in [
            ('ječmeno brašno','barley flour','49001'),('jecmenoga brasna','barley flour','49001'),
            ('ječmenim brašnom','barley flour','49001'),('sirovim bjelanjkom','raw egg white','49005'),
            ('bjelanjku','egg white','49005'),('žumanjkom','egg yolk','49004'),('zumanjku','egg yolk','49004'),
            ('suhom grašku','dried peas','49006'),('suhim graškom','dried peas','49006'),
            ('sušenog graška','dried peas','49006'),('suhim slanutkom','dry chickpeas','49007'),
            ('bijelom rižom','white rice','49009')]:
            with self.subTest(q=q):
                control=self.hits(english)
                self.assertEqual(control[0][2],code)
                self.assertEqual(self.hits(q),control)

    def test_plain_greek_same_id_and_source_across_queries(self):
        self.seed('Greek yogurt with strawberry','Greek yogurt, plain','Greek yogurt dressing',
                  'Cookie with Greek yogurt','Yoghurt, vanilla','Milk, whole')
        for q in ('grčki jogurt','grčkog jogurta','grčkoga jogurta','grčkim jogurtom','jogurt grčki',
                  'Greek yogurt','Greek yoghurt','yoghurt greek'):
            with self.subTest(q=q):
                hits=self.hits(q)
                self.assertEqual(hits,[('usda','r49-fixture','49002','Greek yogurt, plain')])

    def test_fallback_only_and_literal_source_identity(self):
        self.seed('Yogurt, Greek, dressing','Yogurt, Greek, frozen dessert','Cookie with Greek yogurt','Yoghurt, vanilla')
        expected=self.hits('grčki jogurt')
        self.assertTrue(expected)
        self.assertEqual(expected[0][0],'matvaretabellen')
        self.assertIn('Greek',expected[0][3])
        for q in ('grčkim jogurtom','Greek yogurt','jogurt grčki'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q),expected)
        self.assertEqual(self.hits(expected[0][3])[0],expected[0])

    def test_unknown_qualifiers_never_become_generic(self):
        self.seed('Greek yogurt, plain','Barley flour','Eggs, whites, raw','Peas, dry')
        for q in ('BrandXYZ grčkim jogurtom','grčki jogurt 99.3%','BrandXYZ ječmenog brašna',
                  'žumanjkom bez jaja','bjelanjkom QZX','suhom grašku u umaku QZX'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q),[])
