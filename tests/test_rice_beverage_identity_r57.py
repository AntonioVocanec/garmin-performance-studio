from pathlib import Path
import tempfile,unittest,sqlite3
from contextlib import closing
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import matvaretabellen as no,usda_manual_local as local,usda_local_store as store
class RiceDrinkIdentity(unittest.TestCase):
 def setUp(self):
  self.t=Path(self.enterContext(tempfile.TemporaryDirectory()));self.core=SimpleNamespace(ARCHIVE_PATH=self.t/'unused',ENV={})
 def active(self,names):
  db=self.t/'catalog.sqlite3'
  with closing(sqlite3.connect(db)) as conn:
   store.initialize(conn)
   for i,name in enumerate(names):
    store.put_food(conn,{'fdcId':97105700+i,'description':name,'dataType':'Foundation','foodNutrients':[{'nutrient':{'id':1008,'name':'Energy','unitName':'kcal'},'amount':47}]},'QA R57')
   store.finish(conn);conn.commit()
  self.enterContext(patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=db,version='unit')))
 def find(self,q):return [(h['provider'],h['sourceId'],h['name']) for h in local.search(self.core,q,set())]
 def test_genuine_pinned_rice_beverage_not_rice_porridge(self):
  self.active(['Porridge, rice, whole milk','Rice with milk','Rice cream','Rice milk chocolate cookies'])
  for term in ('rižino mlijeko','mlijeko od riže','rižin napitak','rice milk','rice drink','rice based beverage'):
   with self.subTest(term=term):self.assertEqual(self.find(term),[('matvaretabellen','13.100','Rice based beverage')])
  draft=no.draft('13.100');self.assertEqual(draft.nutrients.kcal,47);self.assertEqual(draft.nutritionData.matvaretabellen.release,'2026')
 def test_actual_usda_beverage_first_without_dairy_desserts_or_brand(self):
  self.active(['Milk, rice, unsweetened','Porridge, rice, whole milk','Rice with milk','Rice milk chocolate cookies','Rice cream','Beverages, rice milk, unsweetened','Rice pudding drink with milk'])
  for term in ('rice drink','rice milk','rižino mlijeko','rižinim mlijekom'):
   with self.subTest(term=term):
    self.assertEqual(set(self.find(term)),{('usda','97105700','Milk, rice, unsweetened'),('usda','97105705','Beverages, rice milk, unsweetened')})
 def test_full_source_names_and_other_existing_foods_unchanged(self):
  self.active(['Peas, fresh'])
  self.assertEqual(self.find('Porridge, prepared with rice and whole milk')[0],('matvaretabellen','05.245','Porridge, prepared with rice and whole milk'))
  self.assertEqual(self.find('rice cream')[0][1],'10.142')
  self.assertEqual(self.find('rice based beverage')[0][1],'13.100')
  self.assertNotEqual(self.find('rižino brašno'),self.find('rice milk'))
