"""Declined Croatian frozen-food phrases preserve the English publisher identity."""
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
import sqlite3, tempfile, unittest
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual

class FrozenFoodCaseForms(unittest.TestCase):
    def setUp(self):
        scope = tempfile.TemporaryDirectory()
        self.addCleanup(scope.cleanup)
        self.core = SimpleNamespace(ARCHIVE_PATH=Path(scope.name)/'unused', ENV={})
        self.db = Path(scope.name)/'fixture.sqlite3'
        self.enterContext(patch.object(manual.refresh, 'read_active',
            return_value=SimpleNamespace(db_path=self.db,version='r47-synthetic')))
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            for i, label in enumerate(('Carrot, raw', 'Carrot, imported, frozen',
                                        'Carrot soup, frozen', 'Peas and carrots, cooked')):
                store.put_food(db, dict(fdcId=9700001+i,description=label,dataType='Foundation',
                    foodNutrients=[]), 'r47-synthetic')
            store.finish(db)
            db.commit()
    def hits(self, q):
        return [(r['provider'],r['release'],r['sourceId'],r['name']) for r in manual.search(self.core,q,set())]
    def test_declined_state_and_noun_preserve_publisher_row_and_order(self):
        for hr, en in [('smrznutog graška','frozen peas'),('graška zamrznutoga','frozen peas'),
                       ('smrznutu mrkvu','frozen carrot'),('mrkvom zamrznutom','frozen carrot'),
                       ('zamrznutu brokulu','frozen broccoli'),('zamrznutih jagoda','frozen strawberries'),
                       ('smrznutih borovnica','frozen blueberries'),('smrznutih malina','frozen raspberries'),
                       ('smrznutog špinata','frozen spinach'),('mrkvu smrznutu','frozen carrot')]:
            with self.subTest(hr=hr):
                expected=self.hits(en)
                self.assertTrue(expected)
                self.assertEqual(self.hits(hr),expected)
        carrots=self.hits('smrznutu mrkvu')
        self.assertEqual([x[2] for x in carrots],['9700002'])
        self.assertEqual(carrots[0][0],'usda')
    def test_explicit_qualifier_brand_claim_or_unknown_is_never_stripped(self):
        for q in ('Luma smrznutog graška','smrznutog graška s mrkvom','smrznutih ubrusa',
                  'zamrznutoga','zamrznutih jagoda bez šećera','sirovog smrznutog graška'):
            with self.subTest(q=q):
                self.assertIsNone(manual._croatian_name(q))
                self.assertEqual(self.hits(q),[])
