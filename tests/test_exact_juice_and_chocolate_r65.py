"""Read-only local picker eligibility must be checked before cutting the result page."""
from contextlib import closing
from pathlib import Path
import tempfile, sqlite3, unittest
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class ExactJuiceAndChocolate(unittest.TestCase):
    def setUp(self):
        scope=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.file=scope/'fixture.sqlite3'
        self.core=SimpleNamespace(ARCHIVE_PATH=scope/'unused', ENV={})
        self.enterContext(patch.object(manual.refresh,'read_active',
            return_value=SimpleNamespace(db_path=self.file, version='r65-local')))
    def seed(self,records):
        with closing(sqlite3.connect(self.file)) as conn:
            store.initialize(conn)
            for i,(name,meta) in enumerate(records,1):
                store.put_food(conn,dict(dict(fdcId=i,dataType='Foundation',description=name,
                    foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=10+i%75)]),**meta),'r51-fixture')
            store.finish(conn);conn.commit()
    def hits(self,q):
        return [(r['provider'],r['release'],r['sourceId'],r['name']) for r in manual.search(self.core,q,set())]


    def test_derivative_only_primary_must_fall_back_to_the_named_food(self):
        self.seed([('Cake with pear juice',{}),('White chocolate beverage',{}),
                   ('Pears, canned, in natural juice',{}),('Chocolate, white chips with nuts',{})])
        for q,publisher,label in [('pear juice','13.155','Pear juice'),('sok od kruške','13.155','Pear juice'),
                                  ('Chocolate, white','09.134','Chocolate, white'),('white chocolate','09.134','Chocolate, white'),
                                  ('bijela čokolada','09.134','Chocolate, white')]:
            with self.subTest(q=q):
                self.assertEqual(self.hits(q), [('matvaretabellen','2026',publisher,label)])
        self.assertEqual(self.hits('Cake with pear juice')[0][2], '1')
        self.assertEqual(self.hits('White chocolate beverage')[0][2], '2')
        self.assertEqual(self.hits('MissingBrand bijela čokolada'), [])

    def test_matching_primary_stays_primary_and_keeps_source_id(self):
        self.seed([('Cake with pear juice',{}),('White chocolate beverage',{}),
                   ('Juice, pear, unsweetened',{}),('Candies, white chocolate',{}),
                   ('White chocolate bar',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'Synthetic Orchard'})])
        for q in ('pear juice','sok od kruške'):
            self.assertEqual(self.hits(q), [('usda','r65-local','3','Juice, pear, unsweetened')])
        for q in ('white chocolate','Chocolate, white','bijela čokolada'):
            self.assertEqual({(r[0],r[1],r[2]) for r in self.hits(q)}, {('usda','r65-local','4'),('usda','r65-local','5')})
        self.assertEqual(self.hits('Synthetic Orchard white chocolate bar')[0][2], '5')
