import sqlite3,tempfile,unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as local, usda_local_branded as branded, usda_local_store as store
from nutrition.providers.usda import MICRO_IDS,food_from_usda
class ExactPublisherQuantityTests(unittest.TestCase):
 def setUp(self):
  self.tmp=Path(self.enterContext(tempfile.TemporaryDirectory()));self.db=self.tmp/'food.sqlite3';self.core=SimpleNamespace(ENV={},ARCHIVE_PATH=self.tmp/'unused');self.readings=[
   [(0.0004,'G')],[(0,'G')],[(0.004,'G')],[(0.4,'MG'),(0,'G')],[(0.4,'MG'),(0.0004,'G')],[(4,'MG'),(0.004,'G')],[(0.00001,'G')],[(0.00401,'G'),(0.00402,'G')],[(0.0016,'G')],[]]
  with closing(sqlite3.connect(self.db)) as db:
   store.initialize(db)
   for i,rs in enumerate(self.readings):
    rows=[dict(nutrient=dict(id=1008,name='Energy',unitName='kcal'),amount=48)]
    for v,u in rs:rows.append(dict(nutrient=dict(id=1079,name='Fiber, total dietary',unitName=u),amount=v))
    f=dict(fdcId=97105500+i,description='Orange juice, fresh',brandOwner='QA'+str(i),dataType='Branded',servingSize=25,servingSizeUnit='g',foodNutrients=rows)
    if i in (0,3): f['labelNutrients']={'fiber':{'value':0}}  # Rounded per-serving text cannot override the recorded /100 g readings.
    store.put_food(db,branded.compact_food(f),'synthetic-r55')
   store.finish(db);db.commit()
  self.enterContext(patch.object(local.refresh,'read_active',return_value=SimpleNamespace(db_path=self.db,version='unit')))
 def test_positive_trace_remains_in_original_units_not_a_measured_zero(self):
  for i in [0,4,6]:
   with self.subTest(id=i):
    d=local.preview(self.core,97105500+i,'unit',food_from_usda);self.assertIsNone(d['nutrients']['fiber']);self.assertIsNone(d['nutritionData']['usda']['nutrients']['fiber'])
    rows=[(float(x['value']),x['unit']) for x in d['nutritionData']['originalValues'] if x['nutrientId']=='1079'];self.assertEqual(rows,self.readings[i])
 def test_compare_duplicate_readings_before_display_rounding(self):
  for i in (3,7):
   d=local.preview(self.core,97105500+i,'unit',food_from_usda);self.assertIsNone(d['nutrients']['fiber'])
 def test_usable_coverage_matches_real_preview_for_every_hr_and_en_hit(self):
  want=[None,'0','0.004',None,None,'0.004',None,None,'0.002',None]
  for q in ('sokom od narance','orange juice'):
   hits=local.search(self.core,q,MICRO_IDS);self.assertEqual({int(h['sourceId'])-97105500 for h in hits},set(range(len(want))))
   for h in hits:
    i=int(h['sourceId'])-97105500
    with self.subTest(query=q, id=i):
     d=local.preview(self.core,int(h['sourceId']),h['release'],food_from_usda)
     self.assertEqual((h['provider'],h['release'],d['sourceId'],d['nutritionData']['usda']['catalogRelease']),('usda','unit',h['sourceId'],'synthetic-r55'))
     self.assertEqual((h['hasFiber'],d['nutrients']['fiber']),(want[i] is not None,want[i]))
 def test_same_numeric_values_apply_to_both_publisher_sugar_ids_and_units(self):
  from nutrition.providers.usda import food_from_usda
  def sugars(a,b):
   f=dict(fdcId=100,description='QA declaration',dataType='Foundation',foodNutrients=[dict(nutrient=dict(id=i,name='Sugars, total',unitName=u),amount=v) for i,(v,u) in zip([1063,2000],(a,b))])
   return food_from_usda(f,100,'label').nutrients.sugars
  from decimal import Decimal
  self.assertIsNone(sugars((0.0004,'G'),(0,'G')));self.assertIsNone(sugars((0.00401,'G'),(0.00402,'G')))
  self.assertEqual(sugars((0.004,'G'),(4,'MG')),Decimal('0.004'))
