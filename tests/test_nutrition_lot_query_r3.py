"""Known, undated and future receipts must remain distinct in batched FIFO accounting."""
import sqlite3
import unittest
from contextlib import contextmanager
from datetime import date
from nutrition.availability import available_lots,lot_availability
from nutrition.repository import rows
from nutrition.migrations import MIGRATIONS
from nutrition.service import NutritionService
from nutrition.models import Food,Log,Cook,Recipe

class BatchedAvailability(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:');self.addCleanup(self.db.close)
        self.db.execute('PRAGMA foreign_keys=ON')
        for migration in MIGRATIONS.values():migration(self.db)
        self.db.commit()
        @contextmanager
        def connection():
            with self.db:yield self.db
        self.service=NutritionService(connection,lambda:date(2026,1,16))
        self.food=self.service.save_food(Food(name='Synthetic R3 grain',source='Synthetic label',nutrients={'kcal':100}).model_dump())
        for i,day in enumerate([1,1,2,2,3,7,10,12,16,16]):
            data=dict(foodId=self.food['id'],quantity=100,location='pantry',cost=None,receivedOn=date(2026,1,day))
            self.service.repo.operation('receipt','r'+str(i),data,lambda db,op:self.service.receive(db,op,data))
        self.lots=rows(self.db,"SELECT l.*,NULL AS recipe_version_id FROM nutrition_inventory_lots l ORDER BY l.available_on,l.received_at,l.id")
        with self.db:
            # Unknown receipt date, and unknown event date even though the receipt date is present.
            self.db.execute("UPDATE nutrition_inventory_lots SET available_on=NULL WHERE id=?",(self.lots[0]['id'],))
            self.db.execute("UPDATE nutrition_inventory_transactions SET event_date=NULL WHERE lot_id=?",(self.lots[1]['id'],))
            self.service.repo.record_operation(self.db,'synthetic-adjust','future-dip',{},lambda db,op:self.mutate(db,op))

    def mutate(self,db,op):
        # A later deduction and replenishment must limit backdated availability even when current stock is higher.
        self.service.change(db,op,self.lots[3]['id'],-100000,'consumption',date(2026,1,7))
        self.service.change(db,op,self.lots[2]['id'],-90000,'consumption',date(2026,1,14))
        self.service.change(db,op,self.lots[2]['id'],60000,'receipt',date(2026,1,15))
        return {}
    def test_fifo_history_dates_n_plus_one(self):
        for day in (date(2025,12,31),date(2026,1,4),date(2026,1,14),date(2026,1,16)):
            with self.subTest(day=day):
                physical=rows(self.db,"SELECT l.*,NULL AS recipe_version_id FROM nutrition_inventory_lots l WHERE l.quantity>0 ORDER BY l.available_on,l.received_at,l.id")
                expected=[{**lot,'quantity':n} for lot in physical if (n:=lot_availability(self.db,lot,day)['available'])]
                statements=[];self.db.set_trace_callback(statements.append)
                try:actual=available_lots(self.db,day,food_id=self.food['id'])
                finally:self.db.set_trace_callback(None)
                self.assertEqual(actual,expected)
                self.assertLessEqual(sum('FROM nutrition_inventory_transactions' in q for q in statements),1)
    def test_food_log_entry_commits_one_deduction_and_replays_unchanged(self):
        d=date(2026,1,14);body=Log(date=d,meal='dinner',kind='food',sourceId=self.food['id'],quantity=110,consumeInventory=True).model_dump()
        before=self.db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0]
        r=self.service.log('book',body);r2=self.service.log('book',body)
        self.assertEqual(r,r2)
        self.assertEqual(self.db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],before-110000)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM nutrition_food_log_entries').fetchone()[0],1)
        self.assertEqual(self.service.reverse('undo',r['operationId'])['operationId'] is not None,True)
        self.assertEqual(self.db.execute('SELECT SUM(quantity) FROM nutrition_inventory_lots').fetchone()[0],before)

    def test_prepared_portions_stay_scoped_to_recipe_version(self):
        def recipe(label):
            return self.service.save_recipe(Recipe(name=label,portions=2,minutes=1,ingredients=[{'foodId':self.food['id'],'quantity':1}],steps=['Pripremi.']).model_dump())
        a,b=recipe('Synthetic R3 meal A'),recipe('Synthetic R3 meal B')
        for i,r in enumerate((a,b,a)):
            self.service.cook(f'c{i}',Cook(recipeVersionId=r['versionId'],portions=2,location='fridge',asOf=date(2026,1,16)).model_dump())
        for r,num in ((a,2),(b,1)):
            lots=available_lots(self.db,date(2026,1,16),recipe_version_id=r['versionId'])
            self.assertEqual(len(lots),num)
            self.assertTrue(all(x['quantity']==2000 and x['recipe_version_id']==r['versionId'] for x in lots))
            self.assertEqual(available_lots(self.db,date(2026,1,15),recipe_version_id=r['versionId']),[])
        self.assertEqual(available_lots(self.db,date(2026,1,16),food_id='absent'),[])
