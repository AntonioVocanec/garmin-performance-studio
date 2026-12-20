import sqlite3,tempfile,unittest
from datetime import date
from contextlib import contextmanager
from pathlib import Path
from pydantic import ValidationError
from nutrition.models import Food, Log, Recipe
from nutrition.service import NutritionService
from nutrition.migrations import MIGRATIONS
from nutrition.repository import DomainError

class PieceQuantityLinks(unittest.TestCase):
 def test_cross_device_default_is_versioned_and_history_unchanged(self):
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
   data=dict(name='Egg test',unit='piece',gramsPerUnit='50',source='Synthetic',nutrients={'kcal':'150'},nutritionData={'preferredQuantityUnit':'piece'})
   egg=svc.save_food(Food(**data).model_dump())
   recv=dict(foodId=egg['id'],quantity='10',location='pantry',cost=None,receivedOn=day)
   svc.repo.operation('receipt','r',recv,lambda db,op:svc.receive(db,op,recv))
   inp=dict(date=day,meal='lunch',kind='food',sourceId=egg['id'],quantity='1')
   old=svc.log('old',Log(**inp).model_dump())['entryId']
   ingredient=dict(foodId=egg['id'],quantity='1')
   old_recipe=svc.save_recipe(Recipe(name='Old recipe',portions='1',ingredients=[ingredient]).model_dump())
   def read_history():
    with conn() as db:
     return [db.execute('SELECT * FROM '+t).fetchall() for t in ('nutrition_inventory_lots','nutrition_inventory_transactions','nutrition_recipe_ingredients','nutrition_food_log_entries','nutrition_food_log_nutrients')]
   before=read_history()
   data['nutritionData']={'preferredQuantityUnit':'g'}
   updated=svc.save_food(Food(**data,expectedVersion=egg['version']).model_dump(),egg['id'])
   self.assertEqual(read_history(),before)
   other=NutritionService(conn,lambda:day)
   with conn() as db:
    self.assertEqual(other.food(db,egg['id'])['nutritionData']['preferredQuantityUnit'],'g')
   older_client_data={**data,'nutritionData':{}}
   kept=svc.save_food(Food(**older_client_data,expectedVersion=updated['version']).model_dump(),egg['id'])
   self.assertEqual(kept['nutritionData']['preferredQuantityUnit'],'g')
   new=svc.log('new',Log(**{**inp,'quantity':'1.5'},quantityInputUnit='g').model_dump())['entryId']
   new_recipe=svc.save_recipe(Recipe(name='Weighed recipe',portions='1',ingredients=[{**ingredient,'quantity':'1.5','quantityInputUnit':'g'}]).model_dump())
   with conn() as db:
    records={e['id']:e for e in svc.diary(db,day)['entries']}
    self.assertNotIn('quantityInputUnit',records[old]['nutrients'])
    self.assertEqual(records[old]['nutrients']['kcal'],'75')
    self.assertEqual((records[new]['quantity'],records[new]['unit'],records[new]['nutrients']['quantityInputUnit'],records[new]['nutrients']['kcal']),('1.5','piece','g','112.5'))
    new_view=svc.recipe(db,version_id=new_recipe['versionId'])
    old_view=svc.recipe(db,version_id=old_recipe['versionId'])
    self.assertEqual((new_view['cookingIngredients'][0]['unit'],new_view['cookingIngredients'][0]['quantity'],new_view['perPortion']['kcal']),('g','75','112.5'))
    self.assertEqual((old_view['cookingIngredients'][0]['unit'],old_view['cookingIngredients'][0]['quantity'],old_view['perPortion']['kcal']),('piece','1','75'))
    self.assertEqual(svc.inventory(db)[0]['quantity'],'7.5')
   no_weight=svc.save_food(Food(name='Unknown weight',source='Synthetic',unit='piece').model_dump())
   with self.assertRaises(DomainError):
    svc.log('unknown',Log(**{**inp,'sourceId':no_weight['id']},quantityInputUnit='g').model_dump())
   with self.assertRaises(DomainError):
    svc.save_recipe(Recipe(name='Unknown',portions='1',ingredients=[{'foodId':no_weight['id'],'quantity':'1','quantityInputUnit':'g'}]).model_dump())
   with self.assertRaises(ValidationError):
    Food(name='Invalid',source='Synthetic',unit='piece',nutritionData={'preferredQuantityUnit':'g'})
