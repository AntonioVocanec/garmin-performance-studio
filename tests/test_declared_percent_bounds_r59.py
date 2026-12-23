import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from nutrition.providers import matvaretabellen as no
from nutrition.providers import usda_manual_local as local
from nutrition.providers import usda_local_store as store


class TestDeclaredPercentBounds(unittest.TestCase):
    def test_pinned_ice_cream_inequality_is_not_exact(self):
        def ids(q):
            return {hit['sourceId'] for hit in no.search(q)}
        self.assertIn('01.343', ids('vanilla >25%'))
        self.assertIn('01.343', ids('vanilla more than 25.0%'))
        for q in ('vanilla 25%', 'vanilla >=25%', 'vanilla <25%', 'vanilla 0-25%'):
            with self.subTest(q=q):
                self.assertNotIn('01.343', ids(q))

    def test_explicit_bounds_normalize_without_claim_inference(self):
        for text, sentinel in (('<25%', 'lt'), ('less than 25%', 'lt'), ('>25%', 'gt'),
                               ('≥ 25%', 'ge'), ('at least 25%', 'ge'), ('≤25%', 'le'),
                               ('at most 25%', 'le'), ('25%', '')):
            with self.subTest(text=text):
                word = no.normalize(text)
                self.assertEqual('pct' + sentinel + '25z', word)
                self.assertIsNotNone(local._PERCENT.fullmatch(word))
        self.assertEqual('pct0to25z', no.normalize('0–25%'))

    def test_registered_source_search_preserves_less_than_vs_exact_vs_inclusive(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / 'catalog.sqlite3'
            with closing(sqlite3.connect(db)) as conn:
                store.initialize(conn)
                store.put_food(conn, {'fdcId': 97005116, 'dataType': 'Foundation',
                                      'description': 'Oil, sunflower, linoleic (less than 60%)',
                                      'foodNutrients': [{'nutrient': {'id': 1008, 'name': 'Energy',
                                                                     'unitName': 'kcal'}, 'amount': 884}]}, 'QA R59')
                store.finish(conn)
                conn.commit()
            core = SimpleNamespace(ARCHIVE_PATH=Path(tmp)/'unused', ENV={})
            with patch.object(local.refresh, 'read_active', return_value=SimpleNamespace(db_path=db, version='unit')):
                def hits(q):
                    return [(v['provider'], v['sourceId']) for v in local.search(core, q, set())]
                for q in ('sunflower linoleic <60%', 'sunflower linoleic less than 60%', 'sunflower linoleic'):
                    self.assertIn(('usda', '97005116'), hits(q))
                for q in ('sunflower linoleic 60%', 'sunflower linoleic <=60%'):
                    self.assertNotIn(('usda', '97005116'), hits(q))
