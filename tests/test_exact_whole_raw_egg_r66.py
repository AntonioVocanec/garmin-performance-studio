"""Whole raw eggs and separated parts must not exchange source identities."""
from contextlib import closing
from pathlib import Path
import tempfile, sqlite3, unittest
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class ExactWholeRawEgg(unittest.TestCase):
    def setUp(self):
        scope=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.file=scope/'fixture.sqlite3'
        self.core=SimpleNamespace(ARCHIVE_PATH=scope/'unused', ENV={})
        self.enterContext(patch.object(manual.refresh,'read_active',
            return_value=SimpleNamespace(db_path=self.file, version='r66-local')))
    def seed(self,records):
        with closing(sqlite3.connect(self.file)) as conn:
            store.initialize(conn)
            for i,(name,meta) in enumerate(records,1):
                store.put_food(conn,dict(dict(fdcId=i,dataType='Foundation',description=name,
                    foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=10+i%75)]),**meta),'r51-fixture')
            store.finish(conn);conn.commit()
    def hits(self,q):
        return [(r['provider'],r['release'],r['sourceId'],r['name']) for r in manual.search(self.core,q,set())]



    def test_only_parts_or_recipes_means_use_the_real_whole_egg_from_fallback(self):
        self.seed([('Eggs, yolks, raw',{}),('Eggs, whites, raw',{}),('Egg noodles, raw',{}),
                   ('Egg substitute, raw',{}),('Egg, whole, cooked',{}),('Egg, whole, raw, with cheese',{})])
        for q in ('sirovo jaje','sirova jaja','Egg, raw','raw egg','raw whole egg'):
            with self.subTest(q=q):
                rows=self.hits(q)
                self.assertEqual(rows[0],('matvaretabellen','2026','02.001','Egg, raw'))
                self.assertEqual({r[2] for r in rows},{'02.001','02.030'})
        self.assertEqual(self.hits('raw egg yolks')[0][2], '1')
        self.assertEqual(self.hits('raw egg whites')[0][2], '2')
        self.assertEqual(self.hits('Egg substitute, raw')[0][2],'4')

    def test_equivalent_primary_preserves_original_id_and_brand_queries_keep_own_path(self):
        self.seed([('Eggs, yolks, raw',{}), ('Egg, whole, raw, fresh',{}),
                   ('Organic eggs, raw',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'Seed Farm'}),
                   ('Egg noodles, raw',{}),('Duck egg, raw',{})])
        for q in ('sirovo jaje','Egg, raw','raw egg'):
            self.assertEqual({(r[0],r[1],r[2]) for r in self.hits(q)}, {('usda','r66-local','2'),('usda','r66-local','3')})
        self.assertEqual(self.hits('Seed Farm organic eggs raw')[0][2],'3')
        self.assertEqual(self.hits('Duck egg, raw')[0][2],'5')
