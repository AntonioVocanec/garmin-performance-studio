"""Public food identity: source claims, plain rolled ingredient versus specific prepared product."""
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class RolledOatIdentity(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = self.root / 'foods.sqlite'
        self.core = SimpleNamespace(ARCHIVE_PATH=self.root/'synthetic.sqlite')
        self.enterContext(patch.object(manual.refresh, 'read_active',
            return_value=SimpleNamespace(db_path=self.db, version='QA-oat-identity')))

    def seed(self, labels):
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            for i, label in enumerate(labels, 8001):
                store.put_food(db, dict(fdcId=i, dataType='Foundation', description=label,
                    foodNutrients=[]), 'QA-oat-identity')
            store.finish(db)
            db.commit()

    def hits(self, q):
        return [(r['provider'],r['release'],str(r['sourceId'])) for r in manual.search(self.core,q,set())]

    def test_explicit_and_unqualified_pinned_public_forms(self):
        self.seed(['Oatmeal','Oats baby porridge','Cookies with organic rolled oats'])
        for q in ('Rolled oats, organic','organic rolled oats','  ROLLED   OATS, organic ','rolled-oats, organic'):
            with self.subTest(q=q):
                self.assertEqual([('matvaretabellen','2026','05.497')],self.hits(q))
        for q in ('Rolled oats','zobene pahuljice','oat flakes'):
            with self.subTest(q=q):
                self.assertEqual(('matvaretabellen','2026','05.003'),self.hits(q)[0])
        self.assertEqual([], self.hits('organic rolled oats with 2% fat'))

    def test_explicit_named_composite_preserved_but_not_for_generic_commodity(self):
        self.seed(['Peanut cookies, with rolled oats'])
        self.assertEqual(('matvaretabellen','2026','09.182'),
            self.hits('Date balls, with peanut butter and rolled oats')[0])
        self.assertEqual(('usda','QA-oat-identity','8001'),self.hits('Peanut cookies, with rolled oats')[0])
        self.assertNotIn('09.182',[i for _,_,i in self.hits('rolled oats')])

    def test_primary_before_norway_with_usable_publisher_labels_only(self):
        self.seed(['Cookies, made with rolled oats','Baby porridge with rolled oats',
                   'Rolled oats, organic','Rolled oats','Oatmeal','Oats, raw'])
        self.assertEqual([('usda','QA-oat-identity','8003')],self.hits('organic rolled oats'))
        self.assertEqual(('usda','QA-oat-identity','8004'),self.hits('Rolled oats')[0])
        self.assertEqual({'8003','8004'},{i for _,_,i in self.hits('rolled oats')})
        self.assertEqual(('usda','QA-oat-identity','8005'),self.hits('oatmeal')[0])

    def test_no_invented_qualifiers_or_brands(self):
        self.seed(['Oats','Oatmeal','Brown sugar cookies with rolled oats'])
        for q in ('Quaker organic rolled oats','gluten free rolled oats',
                  'rolled oats, nonorganic','cooked rolled oats','rolled oats without added sugar'):
            with self.subTest(q=q):
                self.assertEqual([], self.hits(q))

    def test_preparation_does_not_conflate_raw_and_cooked(self):
        self.seed(['Rolled oats, raw','Rolled oats, dry','Oatmeal, cooked'])
        self.assertEqual({'8001','8002'},{i for _,_,i in self.hits('uncooked rolled oats')})
        self.assertEqual([],self.hits('cooked rolled oats'))

    def test_organic_is_not_inferred_from_other_food_and_exact_other_label_remains_searchable(self):
        self.seed(['Rolled oats','Rolled oats, nonorganic','Date balls with organic rolled oats'])
        self.assertEqual([('matvaretabellen','2026','05.497')],self.hits('organic rolled oats'))
        self.assertEqual([('usda','QA-oat-identity','8002')],self.hits('Rolled oats, nonorganic'))
