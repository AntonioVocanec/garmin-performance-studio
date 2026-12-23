import sqlite3,tempfile,unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as local, usda_local_branded as branded, usda_local_store as store, matvaretabellen as no
from nutrition.providers.usda import MICRO_IDS,food_from_usda

LABELS=('sugar free','not sugar free','not a sugar-free product','may not be sugar free',
        'no added sugar','not made without added sugar','with added sugar',
        'prepared with sugar free fruit spread','no sugar added; not sugar free','sugar free; not salt free',
        'zero sugar','without added sugar','includes sugar free sweetener','with a sugar-free topping',
        'sugar free; not sugar free','may be sugar free','made with fruit, without added sugar',
        'unsweetened','with sugar-free syrup; sugar free','Sugar Free Foods')
class SourceSugarAssertionTests(unittest.TestCase):
    def setUp(self):
        scope=Path(self.enterContext(tempfile.TemporaryDirectory()));self.db=scope/'qa.sqlite3';self.core=SimpleNamespace(ENV={},ARCHIVE_PATH=scope/'unused')
        with closing(sqlite3.connect(self.db)) as conn:
            store.initialize(conn)
            for i,label in enumerate(LABELS):
                row=dict(fdcId=9705400+i,dataType='Branded',description='Yogurt, '+label,brandOwner='Sugar Free Foods' if i==19 else 'QA',servingSize=25,servingSizeUnit='g',foodNutrients=[dict(nutrient=dict(id=2000,name='Sugars, total',unitName='g'),amount=0 if i%2 else 4)])
                store.put_food(conn,branded.compact_food(row),'r54')
            store.finish(conn);conn.commit()
        self.enterContext(patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=self.db,version='unit')))
    def test_explicit_positive_at_product_scope_in_both_languages(self):
        for hr,en,want in [('jogurt QZZ bez se\u0107era','yogurt QZZ sugar free',set()),('jogurt bez se\u0107era','yogurt sugar free',{0,9,10,18}),('jogurt bez dodanog se\u0107era','yogurt no added sugar',{4,8,11,16}),('jogurt s dodanim se\u0107erom','yogurt with added sugar',{6})]:
            for q in (hr,en):
                with self.subTest(query=q):
                    hits=local.search(self.core,q,MICRO_IDS);self.assertEqual({int(x['sourceId'])-9705400 for x in hits},want)
                    for hit in hits:
                        i=int(hit['sourceId']);doc=local.preview(self.core,i,hit['release'],food_from_usda)
                        self.assertEqual((doc['sourceId'],doc['name'],doc['release']),(str(i),hit['name'],'unit'))
                        self.assertEqual(doc['nutrients']['sugars'],str(0 if i%2 else 4))
    def test_norwegian_filter_rejects_negated_claim_not_valid_other_clause(self):
        rows=[(str(i),no.normalize('Yogurt, '+s),set(no.normalize('Yogurt, '+s).split()),set(),{'foodName':'Yogurt, '+s}) for i,s in enumerate(LABELS)]
        with patch.object(no,'catalogue',return_value=({}, {}, rows)):
            hs=no.search('yogurt sugar free'); ids={int(h['sourceId']) for h in hs}
            self.assertTrue({0,9,18}<=ids);self.assertFalse({1,2,3,7,8,12,13,14,15}&ids)
    def test_existing_full_negated_publisher_label_still_resolves(self):
        self.assertIn('9705401',[v['sourceId'] for v in local.search(self.core,'Yogurt, not sugar free',MICRO_IDS)])

    def test_exact_component_and_exact_quantity_are_not_a_nutrient_claim(self):
        for suffix,n in [('prepared with sugar free fruit spread',7),('not sugar free',1),('unsweetened',17)]:
            literal='Yogurt, '+suffix
            with self.subTest(literal=literal):
                hits=local.search(self.core,literal,MICRO_IDS)
                self.assertIn('97054'+str(n).zfill(2),[h['sourceId'] for h in hits])
