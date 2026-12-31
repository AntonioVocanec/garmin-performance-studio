from datetime import date
import unittest
from types import SimpleNamespace
from fastapi import FastAPI
from fastapi.testclient import TestClient
import test_nutrition as existing
from nutrition.routes import create_router

class RepeatedEatenRecipe(unittest.TestCase):
    def setUp(self):
        ref = existing.NutritionTests()
        ref.setUp()
        self.addCleanup(ref.tearDown)
        self.s = ref.service
        self.con = ref.connection
        self.food = ref.food
        self.recipe = ref.recipe
        self.now = date(2026, 11, 14)
        self.s.today = lambda: self.now
        app = FastAPI()
        app.include_router(create_router(SimpleNamespace(archive_connection=self.con,initialize_archive=lambda:None,iso_today=lambda:self.now, ENV={}, OPENAI_API_KEY='', OPENAI_LAB_MODEL='qa')))
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
    def post(self, url, key, data, ok=True):
        res = self.client.post('/api/nutrition'+url,headers={'Idempotency-Key':key},json=data)
        if ok: self.assertEqual(res.status_code,200,res.text)
        return res

    def _previous_breakfast(self):
        self.now = date(2026, 11, 17)
        recipe = self.post('/recipes', 'breakfast-recipe', dict(
            name='Kaša od zobi', iconId='bowl', portions=2,
            ingredients=[dict(foodId=self.food['id'], quantity='100')])).json()['data']
        ids = []
        for i, (kind, source, quantity) in enumerate((
                ('food', self.food['id'], '20'), ('recipe', recipe['versionId'], '1'),
                ('food', self.food['id'], '10'))):
            row = self.post('/diary/entries', f'source-{i}', dict(
                date='2026-11-16', meal='breakfast', kind=kind, sourceId=source,
                quantity=quantity, consumeInventory=False)).json()['data']
            ids.append(row['entryId'])
        contents = dict(date='2026-11-17', meal='breakfast', sourceDate='2026-11-16',
                        entries=[dict(entryId=ids[0], quantity='12.125')], excludedEntryIds=ids[1:])
        return ids, contents

    def test_explicit_omissions_keep_history_portions_and_one_operation(self):
        ids, contents = self._previous_breakfast()
        def diary(day):
            return self.client.get('/api/nutrition/diary', params={'date':day}).json()['data']['entries']
        previous = diary(contents['sourceDate'])
        options = self.client.get('/api/nutrition/diary/previous-meals', params={
            'date':contents['date'], 'meal':'breakfast'}).json()['data'][0]['entries']
        self.assertEqual([x['id'] for x in options], ids)
        self.assertEqual(options[1]['recipeIconId'], 'bowl')
        ack = self.post('/diary/repeat-meal', 'partial', contents).json()['data']
        self.assertEqual(ack, self.post('/diary/repeat-meal', 'partial', contents).json()['data'])
        self.assertEqual(len(ack['entries']), 1)
        self.assertEqual([(x['quantity'], x['nutrients']['kcal']) for x in diary(contents['date'])],
                         [('12.125', '48.5')])
        self.assertEqual(previous, diary(contents['sourceDate']))

    def test_partial_repeat_rejects_stale_unknown_duplicate_overlapping_or_empty_selection(self):
        ids, contents = self._previous_breakfast()
        for i, (entries, omitted) in enumerate((
                (contents['entries'], []), (contents['entries'], ids[1:]+['foreign']),
                (contents['entries'], ids), (contents['entries'], ids[1:]+[ids[-1]]),
                (contents['entries']*2, ids[1:]), ([], ids))):
            response = self.post('/diary/repeat-meal', f'bad-{i}', {
                **contents, 'entries':entries, 'excludedEntryIds':omitted}, False)
            self.assertIn(response.status_code, (409, 422))
        self.post('/diary/entries', 'later', dict(date='2026-11-16', meal='breakfast',
                  kind='food', sourceId=self.food['id'], quantity='25', consumeInventory=False))
        self.assertEqual(self.post('/diary/repeat-meal', 'stale', contents, False).status_code, 409)
        self.assertFalse(self.client.get('/api/nutrition/diary', params={'date':'2026-11-17'}).json()['data']['entries'])

    def test_eaten_recipe_repeated_to_future_is_planned_like_normal_add(self):
        day='2026-11-17'
        self.now=date(2026,11,16)
        diary='/diary/entries'
        old=self.post(diary,'eat',dict(date='2026-11-16',meal='breakfast',kind='recipe',sourceId=self.recipe['versionId'],quantity='1',consumeInventory=False)).json()['data']['entryId']
        payload=dict(date=day,meal='breakfast',sourceDate='2026-11-16',entries=[dict(entryId=old,quantity='2')],allowShortage=False)
        ack=self.post('/diary/repeat-meal','repeat',payload).json()['data']
        self.assertEqual(ack,self.post('/diary/repeat-meal','repeat',payload).json()['data'])
        original=self.client.get('/api/nutrition/diary',params={'date':'2026-11-16'}).json()['data']
        self.assertEqual(len(original['entries']),1)
        self.assertEqual(original['entries'][0]['id'],old)
        self.assertEqual(original['nutrients']['kcal'],'200')
        entries=self.client.get('/api/nutrition/diary',params={'date':day}).json()['data']['entries']
        self.assertEqual(len(entries),1)
        plans=self.client.get('/api/nutrition/plan',params={'week':day,'days':1}).json()['data']
        self.assertEqual(len(plans),1,'A repeat of an eaten recipe onto tomorrow must match a normal future recipe addition')
        self.assertEqual(plans[0]['status'],'planned')
        self.assertEqual(entries[0]['id'],plans[0]['id'])
        with self.con() as db:
            remaining=self.s.shopping(db,date.fromisoformat(day),date.fromisoformat(day))
            self.assertEqual([(i['foodId'],i['quantity']) for i in remaining],[(self.food['id'],'100')])
            self.assertEqual(db.execute('SELECT COUNT(*) FROM nutrition_food_log_entries').fetchone()[0],1)
        self.now=date.fromisoformat(day)
        self.post('/plan/entries/'+plans[0]['id']+'/consume','realize',dict(expectedVersion=1,allowShortage=True))
        self.assertEqual(self.client.get('/api/nutrition/plan',params={'week':day,'days':1}).json()['data'][0]['status'],'consumed')
        self.assertEqual(len(self.client.get('/api/nutrition/diary',params={'date':day}).json()['data']['entries']),1)

    def test_archived_eaten_variant_is_not_offered_for_a_new_future_plan(self):
        self.now=date(2026,11,16)
        variant=self.post('/recipes','variant',dict(name='Archived variant',portions=1,variantOf=self.recipe['versionId'],ingredients=[dict(foodId=self.food['id'],quantity='50')])).json()['data']
        old=self.post('/diary/entries','eat',dict(date='2026-11-16',meal='breakfast',kind='recipe',sourceId=variant['versionId'],quantity='1',consumeInventory=False)).json()['data']['entryId']
        deleted=self.client.request('DELETE','/api/nutrition/recipes/'+variant['id']+'/variant',json={'expectedVersion':variant['version']})
        self.assertEqual(deleted.status_code,200,deleted.text)
        options=self.client.get('/api/nutrition/diary/previous-meals',params={'date':'2026-11-17','meal':'breakfast'}).json()['data'][0]['entries']
        self.assertEqual([(i['id'],i['repeatable']) for i in options],[(old,False)])
        result=self.post('/diary/repeat-meal','stale',dict(date='2026-11-17',meal='breakfast',sourceDate='2026-11-16',entries=[dict(entryId=old,quantity='1')]),False)
        self.assertEqual(result.status_code,409)
        future=self.client.get('/api/nutrition/diary',params={'date':'2026-11-17'}).json()['data']['entries']
        self.assertEqual(future,[])

    def test_same_recipe_repeated_on_actual_day_still_logs_eaten_food(self):
        self.now=date(2026,11,17)
        old=self.post('/diary/entries','eat',dict(date='2026-11-16',meal='breakfast',kind='recipe',sourceId=self.recipe['versionId'],quantity='1',consumeInventory=False)).json()['data']['entryId']
        self.post('/diary/repeat-meal','repeat',dict(date='2026-11-17',meal='breakfast',sourceDate='2026-11-16',entries=[dict(entryId=old,quantity='0.5')]))
        day=self.client.get('/api/nutrition/diary',params={'date':'2026-11-17'}).json()['data']
        self.assertEqual((len(day['entries']),day['nutrients']['kcal']),(1,'100'))
        self.assertEqual(self.client.get('/api/nutrition/plan',params={'week':'2026-11-17','days':1}).json()['data'],[])
