"""Search coverage orders candidates only. Preview still owns the declaration."""
import unittest
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from nutrition.providers.usda import attach_food_routes
from nutrition.providers.usda import MICRO_IDS
from nutrition.providers.usda_search import coverage, ranked_results, search_terms


def nutrient(key, value=0, unit='g'):
    return dict(nutrientId=key, value=value, unitName=unit)


def food(key, name='Milk, whole', *, brand=None, micros=0):
    result = dict(fdcId=key, description=name, dataType='SR Legacy',
                  foodNutrients=[nutrient(1008, 64, 'kcal'), nutrient(1003, 3), nutrient(1004, 3),
                                 nutrient(1005, 5), nutrient(1079)] +
                                [nutrient(i, 0, 'mg') for i in [1087, 1089, 1090, 1091][:micros]])
    if brand:
        result.update(dataType='Branded', brandOwner=brand)
    return result


def search(query, primary, extra=()):
    term, staple = search_terms(query)
    return ranked_results(term, primary, extra, staple, MICRO_IDS)


class SearchTests(unittest.TestCase):
    def test_search_energy_matches_detail_priority_and_unknown(self):
        from nutrition.providers.usda_search import search_energy_per_100g
        def hit(kind, rows):
            return {'dataType':kind,'foodNutrients':[dict(nutrientId=i,value=v,unitName=u) for i,v,u in rows]}
        rows=[(1008,42,'kcal'),(2048,44,'kcal'),(2047,176.0,'kJ')]
        self.assertEqual(search_energy_per_100g(hit('Foundation',rows)), '44')
        self.assertEqual(search_energy_per_100g(hit('SR Legacy',rows)), '42')
        self.assertEqual(search_energy_per_100g(hit('SR Legacy',[(1008,0,'kcal')])), '0')
        self.assertIsNone(search_energy_per_100g(hit('SR Legacy',[(1008,20,'kcal'),(1008,30,'kcal')])))
        self.assertIsNone(search_energy_per_100g(hit('SR Legacy',[(1008,100,'g')])))
        self.assertIsNone(search_energy_per_100g({**hit('Branded',rows),'_studioBasis':'100 ml'}))
        self.assertIsNone(search_energy_per_100g({**hit('Branded',rows),'servingSizeUnit':'ml'}))
        self.assertIsNone(search_energy_per_100g(hit('Branded',rows)))
        self.assertEqual(search_energy_per_100g({**hit('Branded',rows),'servingSizeUnit':'g'}),'42')
        self.assertEqual(search_energy_per_100g({**hit('Branded',rows),'_studioBasis':'100 g'}),'42')

    def test_auto_norway_energy_is_batch_local_and_unknown_is_not_zero(self):
        from nutrition.providers import matvaretabellen as no
        from decimal import Decimal
        entries={'01.001':{'calories':{'quantity':Decimal('123.5'),'unit':'kcal'}},
                 '01.002':{'calories':{'quantity':0,'unit':'kcal'}},
                 '01.003':{'calories':{'quantity':5,'unit':'kJ'}}}
        hits=[dict(provider=no.PROVIDER,sourceId=i,name='QA '+i,release=no.RELEASE) for i in entries]
        app=FastAPI()
        attach_food_routes(app,None,None,lambda action:action())
        with patch('nutrition.providers.usda_manual_local.search',return_value=hits), patch.object(no,'catalogue',return_value=(entries,{},[])) as catalog, TestClient(app) as client:
            response=client.get('/food-search?q=qa&provider=auto')
            self.assertEqual(response.status_code,200)
            self.assertEqual([x['kcalPer100g'] for x in response.json()],['123.5','0',None])
            catalog.assert_called_once()

    def test_quality_preview_is_opt_in_and_keeps_source_zero(self):
        app = FastAPI()
        attach_food_routes(app, None, None, lambda action: action())
        sample = dict(fdcId=123, description='QA', dataType='Foundation', foodNutrients=[
            dict(nutrient=dict(id=1079, name='Fiber', unitName='g'), amount=0),
            dict(nutrient=dict(id=1087, name='Calcium, Ca', unitName='mg'), amount=12)])
        with patch('nutrition.providers.usda.fetch_usda', return_value=sample), TestClient(app) as client:
            url = '/food-imports/123/preview'
            ordinary = client.get(url).json()
            review = client.get(url+'?quality=true').json()
        aliases = review.pop('microAliases')
        self.assertEqual(aliases['calcium, ca'], 'Kalcij')
        self.assertNotEqual(aliases['vitamin a, iu'], aliases['vitamin a, rae'])
        self.assertEqual(ordinary, review)
        self.assertEqual(float(review['nutrients']['fiber']), 0)
        self.assertEqual(review['nutritionData']['basis'], '100g')
        self.assertEqual(review['sourceId'], '123')

    def test_promote_matching_complete_records_only(self):
        branded = food(1, 'Whole milk', brand='Test')
        rich = food(2, micros=3)
        poor = food(3, micros=1)
        missing = food(4, micros=4)
        missing['foodNutrients'].pop(1)
        hits = search('Punomasno mlijeko', [branded, poor],
                      [food(5, 'Cheese, mozzarella, whole milk', micros=4), missing, rich, rich, None,
                       food(6, 'Milk, lowfat', micros=4), food(7, brand='Test', micros=4)])
        self.assertEqual([x['sourceId'] for x in hits], ['2', '3', '1'])
        self.assertEqual(hits[0]['micronutrientCount'], 3)
        self.assertTrue(hits[0]['hasFiber'])
        self.assertEqual(hits[2]['nutrients'], branded['foodNutrients'])
        self.assertEqual(hits[2]['micronutrientCount'], 0)

    def test_matching_foods_and_stable_ties(self):
        self.assertEqual(search_terms('ŠEĆER')[0], 'sugar')
        self.assertEqual(search_terms('Zobene pahuljice')[0], 'rolled oats')
        candidates = [food(1, 'Kale chips'), food(2, 'Kale, raw', micros=1),
                      food(3, 'Kale, raw', micros=3), food(4, 'Kale, raw', micros=3)]
        self.assertEqual([x['sourceId'] for x in search('kale', candidates)], ['3','4','2','1'])
        self.assertEqual([x['sourceId'] for x in search('Kale, raw', candidates)], ['1','3','4','2'])

    def test_brand_variant_and_exact_barcode(self):
        product = dict(food(2, 'Whole milk', brand='Farm'), gtinUpc='012345678901')
        plain = food(1, micros=4)
        for q in ['Farm Whole milk', 'Farm', '0012345678901', '012345678901']:
            self.assertIsNone(search_terms(q)[1])
            hit = search(q, [plain, product])[0]
            self.assertEqual((hit['sourceId'], hit['gtinUpc']), ('2', '012345678901'))
            self.assertEqual(hit['nutrients'], product['foodNutrients'])
        for q in ['whole milk 2%', 'Farm organic', 'sweetened almond milk', 'chicken breast cooked']:
            self.assertEqual(search_terms(q), (q, None))
            self.assertEqual(search(q, [product, plain])[0]['sourceId'], '2')

    def test_unique_valid_values_and_zero(self):
        rows = [nutrient(1087, 0, 'mg'), nutrient(1087, 0, 'mg'), nutrient(1089, None),
                nutrient(1090, -1), nutrient(1091, 2, 'ml'), nutrient(1104, 2, 'mg'),
                nutrient(1092, 1), nutrient(1092, 2), nutrient(1162, 2, 'µg'),
                nutrient(1079, None), nutrient(123456), {}, None]
        self.assertEqual(coverage(dict(foodNutrients=rows), MICRO_IDS), (0, False, 2))

    def test_do_not_mix_preparations_or_overflow_the_page(self):
        candidates = [food(i, 'Rice cake', brand='Grain') for i in range(1,16)]
        hits = search('cooked white rice', candidates,
                      [food(20, 'Rice, white, long grain, raw', micros=4),
                       food(21, 'Rice, white, long grain, cooked', micros=2)])
        self.assertEqual(len(hits), 15)
        self.assertEqual(hits[0]['sourceId'], '21')
        self.assertNotIn('20', [h['sourceId'] for h in hits])
