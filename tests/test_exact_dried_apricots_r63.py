import sqlite3,tempfile,unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as local, usda_local_store as store, matvaretabellen as no
from nutrition.providers.usda import MICRO_IDS, food_from_usda

class DriedApricotsPickerTerms(unittest.TestCase):
    def generation(self, path, rows):
        with closing(sqlite3.connect(path)) as db:
            store.initialize(db)
            for i,desc,kcal in rows:
                store.put_food(db,dict(fdcId=i,dataType='Foundation',description=desc,
                    foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='kcal'),amount=kcal)]),'test-r63')
            store.finish(db);db.commit()

    def test_explicit_croatian_dried_apricots_use_the_pinned_source(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);db=root/'a.sqlite3';core=SimpleNamespace(ARCHIVE_PATH=root/'not-used',ENV={})
            self.generation(db,[(97106301,'Cake, with dried apricots',312),(97106302,'Apricots, raw',43)])
            with patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=db,version='test-a')):
                for term in ('suhe marelice','sušene marelice'):
                    with self.subTest(term=term):
                        found=local.search(core,term,MICRO_IDS)
                        self.assertEqual([(r['provider'],r['release'],r['sourceId'],r['name']) for r in found],
                            [(no.PROVIDER,no.RELEASE,'06.523','Apricots, dried')])
                self.assertEqual(local.search(core,'NepostojeciBrend suhe marelice',MICRO_IDS),[])
                self.assertEqual(local.search(core,'suhe marelice s kokosom XYZ',MICRO_IDS),[])
                raw=no.draft('06.523')
                self.assertEqual((raw.nutritionData.matvaretabellen.foodId,raw.nutritionData.matvaretabellen.release,str(raw.nutrients.kcal)),('06.523',no.RELEASE,'207'))

    def test_primary_direct_declaration_with_competing_preparations(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);db=root/'b.sqlite3';core=SimpleNamespace(ARCHIVE_PATH=root/'not-used',ENV={})
            self.generation(db,[(97106301,'Cake, with dried apricots',312),(97106302,'Apricots, raw',43),(97106303,'Apricots, dried',241)])
            with patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=db,version='test-b')):
                found=local.search(core,'suhe marelice',MICRO_IDS)
                self.assertEqual([x['sourceId'] for x in found],['97106303'])
                self.assertEqual(found[0]['release'],'test-b')
                self.assertEqual(local.preview(core,97106303,'test-b',food_from_usda)['nutrients']['kcal'],'241')
