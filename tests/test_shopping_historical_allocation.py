import unittest
from datetime import timedelta
from types import SimpleNamespace


class ShoppingHistoricalAllocationTests(unittest.TestCase):
    def setUp(self):
        from test_nutrition import NutritionTests
        from nutrition.routes import create_router
        f = self.fixture = NutritionTests()
        f.setUp()
        self.addCleanup(f.tearDown)
        self.service = f.service
        self.today = self.service.today()
        self.past = self.today - timedelta(days=2)
        core = SimpleNamespace(archive_connection=f.connection, iso_today=self.service.today,
            initialize_archive=lambda:None, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='test')
        self.endpoints = {route.name:route.endpoint for route in create_router(core).routes}

    def plan(self, recipe, day, meal):
        return self.service.save_plan(dict(date=day,meal=meal,recipeVersionId=recipe['versionId'],portions='1'))

    def adjust(self, lot_id, quantity):
        with self.fixture.connection() as db:
            v = next(r['version'] for r in self.service.inventory(db) if r['id']==lot_id)
        self.service.lot_change('adjustment','qa-'+lot_id,dict(lotId=lot_id, quantity=quantity, expectedVersion=v, reason='Synthetic count'))

    def preview(self, day):
        from nutrition.models import ShoppingBuild
        result = self.endpoints['shopping_preview'](ShoppingBuild(start=self.past,end=day),True)['data']
        return result

    def snapshot(self):
        with self.fixture.connection() as db:
            return tuple(tuple(db.execute(sql)) for sql in [
                'SELECT id,quantity,version FROM nutrition_inventory_lots ORDER BY id',
                'SELECT id,lot_id,delta,event_date FROM nutrition_inventory_transactions ORDER BY id',
                'SELECT id,entry_date,recipe_version_id,portions,status,version FROM nutrition_meal_plan_entries ORDER BY id'])

    def test_upward_recount_cannot_supply_a_second_earlier_meal(self):
        from nutrition.models import ShoppingCreate
        f = self.fixture
        raw = f.receipt('raw',50,str(self.past))['lotId']
        a=self.plan(f.recipe,self.past,'breakfast'); b=self.plan(f.recipe,self.past,'dinner')
        self.assertEqual(self.preview(self.past)['items'][0]['quantity'],'50')
        self.adjust(raw,100)
        self.plan(f.recipe,self.today,'lunch')
        snapshot=self.snapshot()
        early = self.preview(self.past)
        item = early['items'][0]
        self.assertEqual((item['required'],item['available'],item['quantity']),('100','50','50'))
        self.assertEqual(set(item['planIds']),{a['id'],b['id']})
        mixed = self.preview(self.today)['items'][0]
        self.assertEqual((mixed['required'],mixed['available'],mixed['quantity']),('150','100','50'))
        body=ShoppingCreate(start=self.past,end=self.past,previewToken=early['token'])
        first=self.endpoints['shopping_create'](body,'create-list')
        self.assertEqual(first,self.endpoints['shopping_create'](body,'create-list'))
        lists = self.endpoints['shopping_lists']()['data']
        self.assertEqual(len(lists),1)
        self.assertEqual([(i['food_id'],i['quantity']) for i in lists[0]['items']],[(f.food['id'],'50')])
        self.assertEqual(self.snapshot(),snapshot)

    def test_cooked_lots_are_allocated_once_per_meal_date_and_recipe(self):
        from nutrition.models import Recipe,Cook
        f=self.fixture; f.receipt('raw',100,str(self.past))
        other = self.service.save_recipe(Recipe(name='Second synthetic meal',portions=1,
            ingredients=[dict(foodId=f.food['id'],quantity=50)]).model_dump())
        for i,rec in enumerate([f.recipe,other]):
            made=self.service.cook('made-'+str(i),Cook(recipeVersionId=rec['versionId'],portions=1,
                location='fridge',asOf=self.past).model_dump())
            if i==0: first=made['lotId']
        self.plan(f.recipe,self.past,'breakfast');self.plan(f.recipe,self.past,'lunch')
        self.plan(other,self.past,'dinner')
        self.adjust(first,2)
        self.plan(f.recipe,self.today,'dinner')
        snapshot = self.snapshot()
        for day in (self.past,self.today):
            shortage=self.preview(day)['items'][0]
            self.assertEqual((shortage['required'],shortage['available'],shortage['quantity']),('50','0','50'))
        self.assertEqual(self.snapshot(),snapshot)
