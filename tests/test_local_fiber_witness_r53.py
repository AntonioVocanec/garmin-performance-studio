import json
from pathlib import Path
import tempfile, sqlite3, unittest
from contextlib import closing
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as manual, usda_local_branded as branded, usda_local_store as store
from nutrition.providers.usda import food_from_usda, MICRO_IDS
from nutrition.providers.food_names_hr import HR_FOODS
from nutrition.providers.matvaretabellen import normalize

class FiberSearchAndDeclarationTests(unittest.TestCase):
    def setUp(self):
        scope=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.file=scope/'synthetic.sqlite3'
        self.core=SimpleNamespace(ENV={},ARCHIVE_PATH=scope/'not-used')
        cases=[(1,0,[],25,'g'),(2,None,[],25,'g'),(3,1,[],25,'g'),(4,0,[(0,{}),(3,{})],25,'g'),
               (5,0,[(0,{'loq':0.3})],25,'g'),(6,0,[],0,'g'),(7,0,[],25,'ml'),
               (8,0,[(2,{})],25,'g'),(9,0,[],25,'GRM'),(10,None,[(0,{})],25,'g')]
        with closing(sqlite3.connect(self.file)) as conn:
            store.initialize(conn)
            for i,z,arr,portion,unit in cases:
                rows=[dict(nutrient=dict(id=1008,name='Energy',unitName='kcal'),amount=92)]
                rows += [dict(nutrient=dict(id=1079,name='Fiber, total dietary',unitName='g'),amount=v,**extra) for v,extra in arr]
                record=dict(fdcId=i,dataType='Branded',description='Orange juice, fresh',brandOwner='QA synthetic',
                            servingSize=portion,servingSizeUnit=unit,foodNutrients=rows)
                if z is not None:record['labelNutrients']={'fiber':{'value':z}}
                store.put_food(conn,branded.compact_food(record),'fixture')
            store.finish(conn);conn.commit()
        self.enterContext(patch.object(manual.refresh,'read_active',return_value=SimpleNamespace(db_path=self.file,version='exact')))

    def test_badge_matches_its_own_declared_value_never_another_identity_or_serving(self):
        expected={1:'0',2:None,3:None,4:None,5:None,6:None,8:'2',9:'0',10:'0'}
        for q in ('sok od naranče','orange juice','sokom od naranče'):
            hits=manual.search(self.core,q,MICRO_IDS)
            with self.subTest(q=q):
                self.assertEqual({int(h['sourceId']) for h in hits},set(expected))
            for h in hits:
                i=int(h['sourceId'])
                with self.subTest(q=q,id=i):
                    preview=manual.preview(self.core,i,h['release'],food_from_usda)
                    self.assertEqual((preview['provider'],preview['sourceId'],preview['release']),
                                     (h['provider'],h['sourceId'],h['release']))
                    self.assertEqual(preview['nutrients']['fiber'],expected[i])
                    self.assertEqual(h['hasFiber'],expected[i] is not None)
                    if i==1:
                        self.assertFalse(any(x.get('nutrientId')==1079 for x in h['nutrients']))
                        self.assertFalse(any(x.get('nutrientId')=='1079' for x in preview['nutritionData']['originalValues']))

    def test_plain_instrumental_does_not_ignore_modifiers(self):
        for hr,en in [('sokom od naranče','orange juice'),('sokom od ananasa','pineapple juice'),
                      ('sokom od jabuke','apple juice'),('sokom od limuna','lemon juice')]:
            with self.subTest(hr=hr):
                self.assertEqual(HR_FOODS.get(normalize(hr)),en)
                self.assertNotIn(normalize('BrandQX '+hr+' bez šećera'),HR_FOODS)
        self.assertNotIn('1',[x['sourceId'] for x in manual.search(self.core,'sokom od naranče bez šećera',MICRO_IDS)])

    def test_online_summary_does_not_claim_an_unverified_weight_basis(self):
        from nutrition.providers.usda_search import coverage
        base=dict(dataType='Branded',servingSize=25,servingSizeUnit='g',labelNutrients={'fiber':{'value':0}},foodNutrients=[])
        self.assertFalse(coverage(base,set())[1])
        for bad in [None,'0',False]:
            self.assertFalse(coverage({**base,'_studioBasis':'100 g','labelNutrients':{'fiber':{'value':bad}}},set())[1])
