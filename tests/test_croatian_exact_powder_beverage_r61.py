"""Qualified phrases keep the same ranked publisher rows as a literal English search."""
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as local, usda_local_store as store, matvaretabellen as no

class TestCroatianExactFoodNames(unittest.TestCase):
    def test_exact_ground_spice_and_beverage_preserve_publisher_results(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=Path(tmp)/'synthetic.sqlite3'
            with closing(sqlite3.connect(db)) as conn:
                store.initialize(conn)
                for n,label in enumerate(('Milk, almond','Almond butter','Almond flour','Almond milk chocolate')):
                    store.put_food(conn,{'fdcId':97006120+n,'dataType':'Foundation','description':label,'foodNutrients':[{'nutrient':{'id':1008,'name':'Energy','unitName':'kcal'},'amount':20+n}]},'QA R61')
                store.finish(conn);conn.commit()
            core=SimpleNamespace(ARCHIVE_PATH=Path(tmp)/'unused',ENV={})
            with patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=db,version='unit')):
                def hits(q):return local.search(core,q,set())
                for hr,en,id,name in [('cimet u prahu','ground cinnamon','06.156','Cinnamon, ground'),('bademov napitak','almond milk','97006120','Milk, almond')]:
                    with self.subTest(q=hr):
                        eng=hits(en);cro=hits(hr);self.assertEqual(cro,eng)
                        self.assertEqual((cro[0]['sourceId'],cro[0]['name']),(id,name))
                        self.assertNotIn('97006121',[h['sourceId'] for h in cro]);self.assertNotIn('97006122',[h['sourceId'] for h in cro])
                for q in ['BrandZ bademov napitak','cimet u prahu QZX','bademov napitak od cokolade QZX']:
                    self.assertFalse(hits(q),q)
