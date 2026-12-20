import sqlite3,tempfile,unittest
from datetime import date
from contextlib import contextmanager
from pathlib import Path
from nutrition.models import Food, Log, Recipe
from nutrition.service import NutritionService
from nutrition.migrations import MIGRATIONS
from nutrition.repository import DomainError

class BasisRegression(unittest.TestCase):
 def test_new_label_revision_keeps_stock_recipes_log_and_usda_reference(self):
  with tempfile.TemporaryDirectory() as td:
   @contextmanager
   def conn():
    db=sqlite3.connect(Path(td)/'synthetic.db')
    try:
     with db:yield db
    finally:db.close()
   with conn() as db:
    for m in MIGRATIONS.values():m(db)
   day=date(2026,12,20)
   svc=NutritionService(conn,lambda:day)
   ref=dict(description='Synthetic egg',dataType='Foundation',nutrients={'kcal':'150'},carbDefinition='unknown',energyMethod='unknown')
   data=dict(name='Egg test',unit='piece',gramsPerUnit='50',minimumQuantity='2',source='USDA FoodData Central – /100 g',sourceId='1234',nutrients={'kcal':'150','fat':'0'},nutritionData={'usda':ref})
   food=svc.save_food(Food(**data).model_dump())
   recipe=svc.save_recipe(Recipe(name='Synthetic meal',portions='1',ingredients=[{'foodId':food['id'],'quantity':'1'}]).model_dump())
   recv=dict(foodId=food['id'],quantity='10',location='pantry',cost=None,receivedOn=day)
   svc.repo.operation('receipt','r',recv,lambda db,op:svc.receive(db,op,recv))
   entry=Log(date=day,meal='lunch',kind='food',sourceId=food['id'],quantity='1').model_dump()
   svc.log('old',entry)
   def snapshot():
    with conn() as db:
     return [db.execute('SELECT * FROM '+t).fetchall() for t in ('nutrition_inventory_lots','nutrition_inventory_transactions','nutrition_recipe_ingredients','nutrition_food_log_entries','nutrition_food_log_nutrients')]
   before=snapshot()
   data['nutrients']['kcal']='157.5'
   updated=svc.save_food(Food(**data,expectedVersion=food['version']).model_dump(),food['id'])
   self.assertEqual(updated['unit'],'piece')
   self.assertEqual(updated['sourceId'],'1234')
   self.assertEqual(updated['nutritionData']['usda']['nutrients']['kcal'],'150')
   self.assertEqual(before,snapshot())
   with self.assertRaises(DomainError):svc.save_food(Food(**data,expectedVersion=food['version']).model_dump(),food['id'])
   svc.log('new',entry)
   with conn() as db:
    entries=svc.diary(db,day)['entries']
    self.assertEqual(sorted(x['nutrients']['kcal'] for x in entries),['75','78.75'])
    self.assertEqual(svc.recipe(db,version_id=recipe['versionId'])['perPortion']['kcal'],'75')
    self.assertEqual(svc.inventory(db)[0]['quantity'],'8')
