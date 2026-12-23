import unittest
from types import SimpleNamespace
from fastapi import HTTPException
from nutrition.models import Cook, Plan
from nutrition.routes import create_router

class RealizedPlanIdentityTests(unittest.TestCase):
    def setUp(self):
        from test_nutrition import NutritionTests
        self.f = NutritionTests()
        self.f.setUp()
        self.addCleanup(self.f.tearDown)
        self.s = self.f.service
        self.day = self.s.today()
        self.f.receipt('synthetic receipt', 200)
        api = create_router(SimpleNamespace(archive_connection=self.f.connection,iso_today=self.s.today,
            initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='test'))
        self.routes = {r.name:r.endpoint for r in api.routes}

    def plan(self, status='planned', portions=1):
        p = Plan(date=self.day,meal='dinner',recipeVersionId=self.f.recipe['versionId'],portions=portions,status=status)
        return self.s.save_plan(p.model_dump())['id']

    def state(self):
        with self.f.connection() as db:
            return tuple(tuple(db.execute(sql)) for sql in (
                'SELECT id,status,version FROM nutrition_meal_plan_entries ORDER BY rowid',
                'SELECT id,operation_id,snapshot_json,voided FROM nutrition_food_log_entries ORDER BY rowid',
                'SELECT id,version,quantity FROM nutrition_inventory_lots ORDER BY rowid',
                'SELECT id,operation_id,delta FROM nutrition_inventory_transactions ORDER BY rowid'))

    def protected(self, pid, v=2):
        before=self.state()
        for attempt in range(2):
            with self.assertRaises(HTTPException) as e:self.routes['delete_plan'](pid,v)
            self.assertEqual(e.exception.status_code,409)
            self.assertIn('dnevniku',str(e.exception.detail))
        self.assertEqual(self.state(),before)

    def test_consumed_plan_preserves_archived_source_until_last_entry_is_void(self):
        for i in range(2):
            self.s.cook('batch'+str(i),Cook(recipeVersionId=self.f.recipe['versionId'],portions=1,
                asOf=self.day,location='fridge').model_dump())
        pid=self.plan('prepared',2)
        self.s.consume_plan('eat',pid,dict(expectedVersion=1,allowShortage=False))
        self.protected(pid)
        with self.f.connection() as db: es=self.s.diary(db,self.day)['entries']
        self.assertEqual(len(es),2);self.assertEqual({e['nutrients']['planId'] for e in es},{pid})
        self.s.reverse('undo1',es[0]['operation_id']);self.protected(pid)
        self.s.reverse('undo2',es[1]['operation_id'])
        with self.f.connection() as db: self.assertEqual(self.s.diary(db,self.day)['planHistory'][0]['id'],pid)
        self.assertEqual(self.routes['delete_plan'](pid,2)['data']['id'],pid)

    def test_planned_skipped_or_historical_status_without_realization_is_unchanged(self):
        for status in ('planned','prepared','skipped','consumed'):
            pid=self.plan(status)
            with self.assertRaises(HTTPException) as err:self.routes['delete_plan'](pid,2)
            self.assertEqual(err.exception.status_code,409)
            self.assertEqual(self.routes['delete_plan'](pid,1)['data']['id'],pid)
