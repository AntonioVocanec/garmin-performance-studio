"""Qualified phrases keep the same ranked publisher rows as a literal English search."""
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as local, usda_local_store as store, matvaretabellen as no

class TestCroatianDishClauses(unittest.TestCase):
    def test_exact_croatian_ingredient_clauses_match_publisher_record_and_preserve_exclusions(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/'synthetic.sqlite3'
            with closing(sqlite3.connect(db)) as conn:
                store.initialize(conn)
                store.put_food(conn, {'fdcId':97006010,'dataType':'Foundation','description':'Synthetic control banana','foodNutrients':[{'nutrient':{'id':1008,'name':'Energy','unitName':'kcal'},'amount':90}]},'QA R60')
                store.finish(conn);conn.commit()
            core=SimpleNamespace(ARCHIVE_PATH=Path(tmp)/'unused',ENV={})
            with patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=db,version='unit')):
                def hits(q):return local.search(core,q,set())
                for hr,en,yes,no_id in [('kakao s mlijekom','cocoa with milk','01.196','09.012'),
                    ('kakao bez mlijeka','cocoa without milk','09.012','01.196'),
                    ('zobena kaša bez soli','oat porridge without salt','01.337','10.149'),
                    ('zobena kaša s mlijekom','oat porridge with milk','10.149','01.338')]:
                    with self.subTest(q=hr):
                        eng=hits(en);cro=hits(hr)
                        self.assertEqual(cro,eng);self.assertEqual(cro[0]['sourceId'],yes)
                        self.assertEqual((cro[0]['provider'],cro[0]['release']),('matvaretabellen','2026'))
                        self.assertEqual(cro[0]['name'],no.draft(yes).name)
                        self.assertNotIn(no_id,[h['sourceId'] for h in cro])
                for q in ['BrandZ kakao s mlijekom','kakao s mlijekom bez cimeta','zobena kaša bez soli QZX']:
                    self.assertFalse(hits(q),q)
