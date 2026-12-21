"""Functional relevance of qualified standalone dairy, using the shipped Norwegian snapshot."""
import sqlite3
from contextlib import closing
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from nutrition.providers import usda_manual_local as manual
from nutrition.providers import usda_local_store as store


class DairyIdentity(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = self.root / 'food.db'
        self.core = SimpleNamespace(ARCHIVE_PATH=self.root/'owner-free.sqlite')
        self.gen = patch.object(manual.refresh, 'read_active',
                                return_value=SimpleNamespace(db_path=self.db, version='QA'))
        self.gen.start()
        self.addCleanup(self.gen.stop)
        self.make_index([(5551, 'Bakery item')])

    def make_index(self, foods):
        if self.db.exists():
            self.db.unlink()
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            for i, name in foods:
                store.put_food(db, dict(fdcId=i, dataType='Foundation', description=name,
                               foodNutrients=[]), 'QA')
            store.finish(db)
            db.commit()

    def hits(self, term):
        return manual.search(self.core, term, set())

    def test_explicit_milk_identity_across_query_wording(self):
        for q in ('lactose free milk', 'lactose-free milk', 'Milk without lactose',
                  'milk free of lactose', 'MLIJEKO BEZ LAKTOZE'):
            with self.subTest(q=q):
                rows=self.hits(q)
                self.assertEqual('01.272', rows[0]['sourceId'])
                self.assertTrue(all(x['name'].startswith('Milk,') for x in rows))
                self.assertTrue(all(x['provider']=='matvaretabellen' and x['release']=='2026' for x in rows))

    def test_fat_precision_and_true_no_match(self):
        for q in ('lactose free milk 1.0%', 'milk 1 % without lactose'):
            with self.subTest(q=q):
                self.assertEqual(['01.215'], [x['sourceId'] for x in self.hits(q)])
        self.assertEqual([], self.hits('skimmed milk without lactose'))
        self.assertTrue(self.hits('semi skimmed lactose free milk'))
        self.assertEqual([], self.hits('milk 2% without lactose'))

    def test_qualified_yogurt_is_not_flavoured_and_aliases_remain(self):
        for q in ('lactose-free yoghurt','Yogurt without lactose','jogurt bez laktoze'):
            with self.subTest(q=q):
                self.assertEqual('01.275', self.hits(q)[0]['sourceId'])
        self.assertEqual('13.132', self.hits('cafe au lait with lactose free milk')[0]['sourceId'])
        self.assertEqual('01.279', self.hits('vanilla lactose free yoghurt')[0]['sourceId'])
        self.assertTrue(self.hits('gammelost'))
        self.assertTrue(self.hits('gr\u010dki jogurt'))

    def test_publisher_whole_label_is_required_even_after_matching_first_clause(self):
        self.make_index([(5551,'Cafe au lait, with lactose free milk'),
                         (5552,'Milk, lactose free, infant formula'),
                         (5553,'Milk, lactose free, soy alternative'),
                         (5554,'Milk, lactose free, powder'),
                         (5555,'Milk, whole, lactose reduced'),
                         (5556,'Milk, whole 1% milkfat, with added vitamins A and D, lactose free')])
        self.assertEqual(['5556'], [str(x['sourceId']) for x in self.hits('lactose free milk')])
        self.assertTrue(all(x['provider']=='usda' for x in self.hits('lactose free milk')))
        self.assertEqual(['5551'], [str(x['sourceId']) for x in self.hits('cafe au lait with lactose free milk')])
        self.assertEqual(['5552'], [str(x['sourceId']) for x in self.hits('lactose free infant formula milk')])
        self.assertEqual(['5553'], [str(x['sourceId']) for x in self.hits('soy alternative milk lactose free')])
        self.assertEqual(['5555'], [str(x['sourceId']) for x in self.hits('lactose reduced whole milk')])

    def test_unqualified_search_does_not_invent_an_absence_claim(self):
        self.make_index([(5560,'Milk'),(5561,'Milk, not lactose free'),
                         (5562,'Milk, may be lactose free')])
        self.assertEqual('5560', str(self.hits('mlijeko')[0]['sourceId']))
        rows=self.hits('lactose-free milk')
        self.assertTrue(rows)
        self.assertEqual({'matvaretabellen'}, {x['provider'] for x in rows})
        self.assertNotIn('5560', {str(x['sourceId']) for x in rows})

