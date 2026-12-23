"""Read-only local picker eligibility must be checked before cutting the result page."""
from contextlib import closing
from pathlib import Path
import tempfile, sqlite3, unittest
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class ExactCiderVinegar(unittest.TestCase):
    def setUp(self):
        scope=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.file=scope/'fixture.sqlite3'
        self.core=SimpleNamespace(ARCHIVE_PATH=scope/'unused', ENV={})
        self.enterContext(patch.object(manual.refresh,'read_active',
            return_value=SimpleNamespace(db_path=self.file, version='r64-local')))
    def seed(self,records):
        with closing(sqlite3.connect(self.file)) as conn:
            store.initialize(conn)
            for i,(name,meta) in enumerate(records,1):
                store.put_food(conn,dict(dict(fdcId=i,dataType='Foundation',description=name,
                    foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=10+i%75)]),**meta),'r51-fixture')
            store.finish(conn);conn.commit()
    def hits(self,q):
        return [(r['provider'],r['release'],r['sourceId'],r['name']) for r in manual.search(self.core,q,set())]

    def test_whole_publisher_label_cannot_be_substituted_by_gummies(self):
        self.seed([('Apple cider vinegar gummies',{}),('Oil and apple cider vinegar dressing',{})])
        expected=[('matvaretabellen','2026','10.178','Vinegar, apple cider')]
        for query in ('Vinegar, apple cider','VINEGAR,  APPLE CIDER','jabucni ocat','apple cider vinegar'):
            with self.subTest(query=query):
                self.assertEqual(self.hits(query),expected)
        self.assertEqual(self.hits('Apple cider vinegar gummies')[0][2], '1')
        self.assertEqual(self.hits('NotARealBrand apple cider vinegar'), [])

    def test_real_primary_still_precedes_the_pinned_fallback(self):
        self.seed([('Apple cider vinegar gummies',{}),('Vinegar, apple cider, unfiltered',{})])
        self.assertEqual(self.hits('Vinegar, apple cider'), [('usda','r64-local','2','Vinegar, apple cider, unfiltered')])
        self.assertEqual(self.hits('Vinegar, apple cider'),self.hits('jabucni ocat'))
