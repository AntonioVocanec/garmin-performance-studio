import unittest
from datetime import timedelta
from types import SimpleNamespace
from fastapi import HTTPException


class MealGroupUndoTests(unittest.TestCase):
    def setUp(self):
        from test_nutrition import NutritionTests
        from nutrition.routes import create_router
        f=self.fixture=NutritionTests()
        f.setUp()
        self.addCleanup(f.tearDown)
        self.service=f.service
        self.day=self.service.today()
        core=SimpleNamespace(archive_connection=f.connection,iso_today=self.service.today,
            initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='test')
        routes=create_router(core).routes
        self.routes={r.name:r.endpoint for r in routes}
        self.accept_text=next(r.endpoint for r in routes if r.path.endswith('/diary/ai-meal-entries'))

    def snapshot(self):
        with self.fixture.connection() as db:
            return tuple(tuple(db.execute(sql)) for sql in [
                'SELECT id,operation_type,idempotency_key,reversed_by FROM nutrition_operations ORDER BY rowid',
                'SELECT id,quantity,version FROM nutrition_inventory_lots ORDER BY id',
                'SELECT id,operation_id,delta,event_date FROM nutrition_inventory_transactions ORDER BY id',
                'SELECT id,quantity,entry_date,voided FROM nutrition_food_log_entries ORDER BY id'])

    def require_individual_undo(self,group):
        before=self.snapshot()
        for key in ('undo-group','undo-group','new-undo-key'):
            with self.assertRaises(HTTPException) as rejection:
                self.routes['reverse'](group['operationId'],key)
            self.assertEqual(rejection.exception.status_code,409)
            self.assertIn('pojedine',str(rejection.exception.detail).lower())
            self.assertEqual(before,self.snapshot())

    def test_repeat_parent_never_claims_to_reverse_committed_children(self):
        from nutrition.models import Food,Log,RepeatMeal
        f=self.fixture;s=self.service;previous=self.day-timedelta(days=1)
        other=s.save_food(Food(name='Other synthetic food',source='Fake label',nutrients={'kcal':100}).model_dump())
        ids=[];lots=[]
        for i,food in enumerate((f.food,other)):
            body={'foodId':food['id'],'quantity':100,'location':'pantry','receivedOn':str(previous)}
            lots.append(s.repo.operation('receipt','lot-'+str(i),body,lambda db,op:s.receive(db,op,body))['lotId'])
            ids.append(s.log('source-'+str(i),Log(date=previous,meal='lunch',kind='food',
                sourceId=food['id'],quantity=10).model_dump())['entryId'])
        req=RepeatMeal(date=self.day,sourceDate=previous,meal='lunch',entries=[{'entryId':i,'quantity':20} for i in ids])
        group=self.routes['repeat_meal'](req,'repeat')['data']
        self.assertEqual(group,self.routes['repeat_meal'](req,'repeat')['data'])
        self.require_individual_undo(group)
        with f.connection() as db:
            self.assertEqual(sorted(l['quantity'] for l in s.inventory(db) if l['id'] in lots),['70','70'])
            self.assertEqual(len(s.diary(db,self.day)['entries']),2)
        for i,e in enumerate(group['entries']):
            first=self.routes['reverse'](e['operationId'],'undo-'+str(i))
            self.assertEqual(first,self.routes['reverse'](e['operationId'],'undo-'+str(i)))
        with f.connection() as db:
            self.assertEqual(sorted(l['quantity'] for l in s.inventory(db) if l['id'] in lots),['90','90'])
            self.assertEqual(len(s.diary(db,previous)['entries']),2)
            self.assertFalse(s.diary(db,self.day)['entries'])

    def check_existing(self,kind):
        from nutrition.models import PhotoLog
        from nutrition.meal_text import AcceptedMeal
        f=self.fixture
        req=dict(date=self.day,meal='lunch',entries=[dict(kind='food',foodId=f.food['id'],
            unit='g',quantity=3,expectedVersion=f.food['version'],consumeInventory=False)])
        group=(self.routes['log_photo'](PhotoLog(**req),'photos') if kind=='photo'
            else self.accept_text(AcceptedMeal(**req),'accepted'))['data']
        self.require_individual_undo(group)
        with f.connection() as db:self.assertEqual(len(self.service.diary(db,self.day)['entries']),1)
        self.routes['reverse'](group['entries'][0]['operationId'],'child')
        with f.connection() as db:self.assertFalse(self.service.diary(db,self.day)['entries'])

    def test_text_parent_policy_is_unchanged(self):
        self.check_existing('text')

    def test_photo_parent_policy_is_unchanged(self):
        self.check_existing('photo')
