"""Both food pickers must retain equivalent mass declarations and reject contradictory ones."""
import sqlite3,tempfile,unittest
from contextlib import closing
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as local, usda_local_branded as branded, usda_local_store as store
from nutrition.providers.usda import MICRO_IDS,food_from_usda

class PublisherMicronutrientUnits(unittest.TestCase):
 cases=[
  (1178,'Vitamin B-12',[(2.4,'MCG')],('2.4','ug')),
  (1087,'Calcium, Ca',[(120,'MG'),(0.12,'G')],('120','mg')),
  (1178,'Vitamin B-12',[(2.4,'MCG'),(1.7,'UG')],None),
  (1087,'Calcium, Ca',[(0,'MG')],('0','mg')),
  (1104,'Vitamin A, IU',[(15,'IU')],('15','IU')),
  (1087,'Calcium, Ca',[(0.12,'G'),(120,'MG')],('120','mg')),
  (1178,'Vitamin B-12',[(2.4,'\u00b5g'),(2.4,'\u03bcg')],('2.4','ug')),
  (1087,'Calcium, Ca',[(2.4,'MG'),(2.5,'MG')],None),
 ]
 @classmethod
 def product(cls,i):
  n,name,obs,_=cls.cases[i];rows=[dict(nutrient=dict(id=1008,name='Energy',unitName='kcal'),amount=48)]
  rows.extend(dict(nutrient={'id':n,'name':name,'unitName':unit},amount=value) for value,unit in obs)
  return dict(fdcId=97105600+i,description='Orange juice, fresh',brandOwner='QA micro '+str(i),dataType='Branded',servingSize=25,servingSizeUnit='g',foodNutrients=rows)
 def setUp(self):
  self.tmp=Path(self.enterContext(tempfile.TemporaryDirectory()));self.db=self.tmp/'food.sqlite3';self.core=SimpleNamespace(ENV={},ARCHIVE_PATH=self.tmp/'unused')
  with closing(sqlite3.connect(self.db)) as db:
   store.initialize(db)
   for i in range(len(self.cases)):store.put_food(db,branded.compact_food(self.product(i)),'qa-r56')
   store.finish(db);db.commit()
  self.enterContext(patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=self.db,version='unit')))
 def test_macro_picker_row_and_physical_declaration_share_source_micros(self):
  for q in ('sokom od naran\u010de','orange juice'):
   hits=local.search(self.core,q,MICRO_IDS);self.assertEqual({int(x['sourceId'])-97105600 for x in hits},set(range(len(self.cases))))
   for hit in hits:
    i=int(hit['sourceId'])-97105600;n,name,observations,want=self.cases[i];d=local.preview(self.core,97105600+i,hit['release'],food_from_usda)
    with self.subTest(term=q,fdc=97105600+i):
     self.assertEqual((hit['provider'],hit['name'],d['release'],d['nutritionData']['usda']['catalogRelease']),('usda','Orange juice, fresh','unit','qa-r56'))
     self.assertEqual(hit['micronutrientCount'],int(want is not None))
     self.assertEqual([(Decimal(x['value']),x['unit']) for x in d['nutritionData']['originalValues'] if int(x['nutrientId'])==n],[(Decimal(str(v)),u) for v,u in observations])
     self.assertEqual(d['micronutrients'],{} if want is None else {name:{'value':want[0],'unit':want[1]}})
 def test_controls_different_sources_and_iu_do_not_convert_between_forms(self):
  raw=self.product(4);raw['foodNutrients'].append(dict(nutrient=dict(id=1106,name='Vitamin A, RAE',unitName='UG'),amount=2))
  f=food_from_usda(raw,raw['fdcId'],'label')
  self.assertEqual(set(f.micronutrients),{'Vitamin A, RAE','Vitamin A, IU'})
  self.assertEqual(f.micronutrients['Vitamin A, IU'].unit,'IU')
  self.assertEqual(f.micronutrients['Vitamin A, RAE'].unit,'ug')

 def test_never_merge_different_ids_with_same_visible_name(self):
  raw=self.product(1);raw['foodNutrients'] += [dict(nutrient=dict(id=1093,name='Calcium, Ca',unitName='MG'),amount=120)]
  self.assertNotIn('Calcium, Ca',food_from_usda(raw,raw['fdcId'],'label').micronutrients)
 def test_unsupported_unit_stays_unavailable_and_not_replaced_by_zero(self):
  for nutrient,name,unit in [(1178,'Vitamin B-12','IU'),(1104,'Vitamin A, IU','MG')]:
   raw=self.product(1);raw['foodNutrients']=[dict(nutrient=dict(id=nutrient,name=name,unitName=unit),amount=0)]
   f=food_from_usda(raw,raw['fdcId'],'label');self.assertEqual(f.micronutrients,{})
   self.assertEqual([(o.nutrientId,o.unit,o.value) for o in f.nutritionData.originalValues],[(str(nutrient),unit,Decimal(0))])


 def test_same_id_with_two_publisher_spellings_remains_one_measurement(self):
  raw=self.product(1);raw['foodNutrients'][-1]['nutrient']['name']='Calcium'
  f=food_from_usda(raw,raw['fdcId'],'label')
  self.assertEqual(f.model_dump(mode='json')['micronutrients'],{'Calcium, Ca':{'value':'120','unit':'mg'}})
  self.assertEqual([o.name for o in f.nutritionData.originalValues[-2:]],['Calcium, Ca','Calcium'])
  raw['foodNutrients'][-1]['amount']=0.2
  self.assertFalse(food_from_usda(raw,raw['fdcId'],'label').micronutrients)
