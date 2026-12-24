"""Synthetic food catalogue removal: guards and immutable history."""
import sqlite3
import tempfile
import unittest
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from fastapi import FastAPI
from fastapi.testclient import TestClient
from nutrition.migrations import MIGRATIONS
from nutrition.models import Food, Log, Recipe
from nutrition.repository import DomainError
from nutrition.routes import create_router
from nutrition.service import NutritionService


class FoodArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / 'archive.sqlite3'
        self.day = date(2026, 11, 14)
        with self.connection() as db:
            for migrate in MIGRATIONS.values():
                migrate(db)
        self.service = NutritionService(self.connection, lambda: self.day)
        self.food = self.service.save_food(self.food_data('Synthetic removed'))
        self.other = self.service.save_food(self.food_data('Synthetic retained'))

    def tearDown(self):
        self.temp.cleanup()

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path)
        db.execute('PRAGMA foreign_keys=ON')
        try:
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def food_data(name):
        return Food(name=name, source='Synthetic', nutrients={'kcal':'120','protein':'2','carbs':'10','fat':'4'}).model_dump()

    def archive(self, version=None):
        return self.service.archive_food(self.food['id'], version or self.food['version'])

    def log(self, key, consume=False):
        return self.service.log(key, Log(date=self.day, meal='lunch', kind='food', sourceId=self.food['id'],
                                         quantity=10, consumeInventory=consume).model_dump())

    def receipt(self, key, quantity):
        data={'foodId':self.food['id'],'quantity':quantity,'location':'pantry','cost':None}
        return self.service.repo.operation('receipt', key, data, lambda db,op:self.service.receive(db,op,data))

    def test_api_archive_is_idempotent_and_preserves_history(self):
        self.log('history')
        with self.connection() as db:
            before = db.execute('SELECT snapshot_json FROM nutrition_food_log_entries').fetchall()
            versions = db.execute('SELECT * FROM nutrition_nutrition_versions').fetchall()
        app = FastAPI()
        app.include_router(create_router(SimpleNamespace(archive_connection=self.connection,iso_today=lambda:self.day,
            initialize_archive=lambda:None,ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='')))
        with TestClient(app) as client:
            target='/api/nutrition/foods/'+self.food['id']
            conflict=client.request('DELETE',target,json={'expectedVersion':999})
            self.assertEqual(conflict.status_code,409)
            result=client.request('DELETE',target,json={'expectedVersion':self.food['version']})
            self.assertEqual(result.status_code,200,result.text)
            self.assertEqual(client.request('DELETE',target,json={'expectedVersion':self.food['version']}).json(),result.json())
            self.assertEqual([x['id'] for x in client.get('/api/nutrition/foods').json()['data']],[self.other['id']])
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT snapshot_json FROM nutrition_food_log_entries').fetchall(),before)
            self.assertEqual(db.execute('SELECT * FROM nutrition_nutrition_versions').fetchall(),versions)
            self.assertEqual(self.service.diary(db,self.day)['entries'][0]['name'],self.food['name'])
        with self.assertRaisesRegex(DomainError,'uklonjena'):
            self.log('stale-new')
        with self.assertRaisesRegex(DomainError,'uklonjena'):
            self.receipt('stale-stock',10)
        with self.assertRaisesRegex(DomainError,'uklonjena'):
            self.service.save_food({**self.food_data('Stale edit'),'expectedVersion':self.food['version']+1},self.food['id'])

    def test_physical_stock_blocks_and_explicit_reversal_restores_catalogue(self):
        self.receipt('stock',10)
        with self.assertRaisesRegex(DomainError,'zalihu'):
            self.archive()
        log=self.log('eat',True)
        with self.connection() as db:
            history=db.execute('SELECT * FROM nutrition_inventory_transactions').fetchall()
        self.archive()
        with self.connection() as db:
            self.assertEqual(db.execute('SELECT * FROM nutrition_inventory_transactions').fetchall(),history)
        self.service.reverse('undo',log['operationId'])
        with self.connection() as db:
            self.assertIn(self.food['id'],[f['id'] for f in self.service.foods(db)])
            self.assertEqual(self.service.inventory(db)[0]['quantity'],'10')

    def test_active_recipe_and_old_planned_version_are_protected(self):
        def recipe(food):
            return Recipe(name='Synthetic recipe',portions=2,minutes=5,ingredients=[{'foodId':food['id'],'quantity':100}],
                          steps=['Mix.']).model_dump()
        original=self.service.save_recipe(recipe(self.food))
        with self.assertRaisesRegex(DomainError,'Synthetic recipe'):
            self.archive()
        plan=self.service.save_plan({'date':self.day,'meal':'lunch','recipeVersionId':original['versionId'],'portions':1})
        revised=self.service.save_recipe({**recipe(self.other),'expectedVersion':original['version']},original['id'])
        with self.assertRaisesRegex(DomainError,'planu'):
            self.archive()
        self.service.delete_plan(plan['id'],1)
        self.archive()
        with self.connection() as db:
            self.assertEqual(self.service.recipe(db,version_id=original['versionId'])['perPortion'],original['perPortion'])
            self.assertEqual(self.service.recipe(db,revised['id'])['versionId'],revised['versionId'])
        with self.assertRaisesRegex(DomainError,'uklonjenu'):
            self.service.save_plan({'date':self.day,'meal':'lunch','recipeVersionId':original['versionId'],'portions':1})
        with self.assertRaisesRegex(DomainError,'uklonjena'):
            self.service.save_recipe(recipe(self.food))

    def test_open_shopping_and_stale_reservation_guard(self):
        with self.connection() as db:
            db.execute("INSERT INTO nutrition_shopping_lists VALUES ('list','Test','2026-11-14',1)")
            db.execute("INSERT INTO nutrition_shopping_items (id,list_id,food_id,required,quantity) VALUES ('item','list',?,0,1000)",
                       (self.food['id'],))
        with self.assertRaisesRegex(DomainError,'kupovine'):
            self.archive()
        with self.connection() as db:
            db.execute("UPDATE nutrition_shopping_items SET received=1 WHERE id='item'")
        lot=self.receipt('original',10)['lotId']
        self.log('eat-all',True)
        recipe=self.service.save_recipe(Recipe(name='Other recipe',portions=1,minutes=5,
            ingredients=[{'foodId':self.other['id'],'quantity':100}],steps=['Mix.']).model_dump())
        plan=self.service.save_plan({'date':self.day,'meal':'lunch','recipeVersionId':recipe['versionId'],'portions':1})
        with self.connection() as db:
            db.execute("INSERT INTO nutrition_inventory_reservations VALUES ('reservation',?,?,1000)",(plan['id'],lot))
        with self.assertRaisesRegex(DomainError,'rezerviranu'):
            self.archive()
        with self.connection() as db:
            self.assertEqual(self.service.inventory(db),[])
            db.execute("DELETE FROM nutrition_inventory_reservations WHERE id='reservation'")
        self.archive()

    def test_archive_and_receipt_race_cannot_both_succeed(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        barrier=Barrier(2)
        def run(action):
            barrier.wait(timeout=5)
            try:
                action()
                return True
            except DomainError:
                return False
        with ThreadPoolExecutor(2) as pool:
            archive=pool.submit(run,self.archive)
            receipt=pool.submit(run,lambda:self.receipt('race',10))
            self.assertNotEqual(archive.result(),receipt.result())
        with self.connection() as db:
            archived=db.execute('SELECT archived FROM nutrition_foods WHERE id=?',(self.food['id'],)).fetchone()[0]
            self.assertEqual(archived, int(not self.service.inventory(db)))
