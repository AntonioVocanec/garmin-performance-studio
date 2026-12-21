"""An ordinary Croatian food-state inflection must select the same publisher row."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from nutrition.providers import matvaretabellen as no, usda_local_store as store, usda_manual_local as manual


class CroatianFoodStateAgreement(unittest.TestCase):
    def setUp(self):
        scope = tempfile.TemporaryDirectory()
        self.addCleanup(scope.cleanup)
        self.db = Path(scope.name) / 'catalog.sqlite3'
        self.core = SimpleNamespace(ARCHIVE_PATH=Path(scope.name) / 'unused', ENV={})
        active = patch.object(manual.refresh, 'read_active',
                              return_value=SimpleNamespace(db_path=self.db, version='test-catalog'))
        active.start()
        self.addCleanup(active.stop)
    def seed(self, extra=()):
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            store.put_food(db, dict(fdcId=5500001, description='Plums, canned',
                           dataType='Foundation', foodNutrients=[]), 'test-catalog')
            for i, desc, typ, basis in extra:
                store.put_food(db, dict(fdcId=i, description=desc, dataType=typ,
                               _studioBasis=basis, foodNutrients=[]), 'test-catalog')
            store.finish(db)
            db.commit()

    def ids(self, query):
        return [(row['provider'], row['sourceId']) for row in manual.search(self.core, query, set())]

    def test_normal_food_forms_before_and_after_the_noun(self):
        self.seed()
        for hr, en, food_id in [
            ('Smrznuta brokula', 'frozen broccoli', '06.740'),
            ('brokula smrznuta', 'frozen broccoli', '06.740'),
            ('smrznuta mrkva', 'frozen carrot', '06.743'),
            ('sirove jagode', 'raw strawberries', '06.504'),
            ('smrznut špinat', 'frozen spinach', '06.065'),
        ]:
            with self.subTest(hr=hr):
                self.assertEqual(self.ids(hr), self.ids(en))
                self.assertEqual(self.ids(hr)[0], (no.PROVIDER, food_id))

    def test_source_prefers_matching_usda_but_not_raw_or_ml(self):
        self.seed([
            (5500002, 'Broccoli, imported, raw', 'Foundation', '100 g'),
            (5500003, 'Broccoli, imported, frozen', 'Foundation', '100 g'),
            (5500004, 'Broccoli, imported, frozen', 'Branded', '100 ml'),
        ])
        self.assertEqual(self.ids('smrznuta brokula'), [('usda', '5500003')])

    def test_unknowns_extra_qualifiers_and_claims_are_not_dropped(self):
        self.seed()
        for q in ['Brand Q smrznuta brokula', 'smrznuta brokula u umaku',
                  'smrznuta brokula sa sirom', 'smrznuta sirova brokula',
                  'smrznuta bez šećera', 'smrznuta izmišljena', 'Smrznuta']:
            with self.subTest(q=q):
                self.assertIn('smrznuta', no.query_words(q))
                self.assertEqual(self.ids(q), [])

