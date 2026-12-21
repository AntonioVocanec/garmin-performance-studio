"""Public, pinned offline Norway data. Never calls USDA or reads a Studio archive."""
import gzip
import hashlib
import json
from decimal import Decimal as D
from pathlib import Path
import unittest
from nutrition.providers import matvaretabellen as n
from nutrition.normalization import comparison
from nutrition.micronutrients import recipe_detail_nutrients

class NorwayDataQA(unittest.TestCase):
    def test_exact_published_snapshot(self):
        for name,expected in [('foods','89b8f5f494a79731bf7d8d98065ee66c55263ccdbb519e7c87941218be6c948d'),('nutrients','15a95f0ebd0682daa293685203dad9aaa28b07df4e9b943ca03269161fbefd91')]:
            with gzip.open(n.DATA / (name+'.en.json.gz'),'rb') as f:raw=f.read()
            self.assertEqual(hashlib.sha256(raw).hexdigest(),expected)
        note=(n.DATA/'README.md').read_text('utf8')
        for credit in ('Norwegian Food Safety Authority','creativecommons.org/licenses/by/4.0','matvaretabellen.no/en/api/','edible food'):self.assertIn(credit,note)

    def test_all_2121_foods_reconcile_without_filling_gaps(self):
        with gzip.open(n.DATA/'foods.en.json.gz','rt',encoding='utf8') as f:rows=json.load(f,parse_float=D)['foods']
        self.assertEqual(len(rows),2121)
        fields={'Protein':'protein','Fett':'fat','Karbo':'carbs','Fiber':'fiber','Sukker':'addedSugars','Mono+Di':'sugars','Mettet':'saturatedFat'}
        checked=0
        for row in rows:
            src={c['nutrientId']:c for c in row['constituents']}; obj=n.draft(row['foodId'].strip());srcid=obj.sourceId
            self.assertIsNone(obj.gramsPerUnit,srcid)
            self.assertEqual(obj.nutrients.kcal,row['calories'].get('quantity'),srcid)
            self.assertEqual(obj.nutritionData.matvaretabellen.url,row['uri'],srcid)
            obs={o.nutrientId:o for o in obj.nutritionData.originalValues}
            for k,c in src.items():self.assertEqual(obs['NO:'+k].value,c.get('quantity'),(srcid,k));checked+=1
            for k,field in fields.items():self.assertEqual(getattr(obj.nutrients,field),src[k].get('quantity'),(srcid,k))
            if obj.nutrients.carbs is not None:
                self.assertEqual(comparison(obj.nutrients.model_dump(),obj.nutritionData.model_dump())[0]['carbs'],src['Karbo'].get('quantity'),srcid)
        self.assertEqual(checked,212100)

    def test_egg_source_keeps_forms_and_uses_edible_100_g(self):
        food=n.draft('02.001');self.assertEqual((food.nutrients.kcal,food.nutrients.protein,food.nutrients.fat,food.nutrients.carbs),(D('149'),D('13'),D('10.7'),D('0.3')))
        self.assertEqual((food.micronutrients['Jod'].value,food.micronutrients['Jod'].unit),(D('60'),'ug'))
        self.assertEqual((food.micronutrients['Kalcij'].value,food.micronutrients['Kalcij'].unit),(D('55'),'mg'))
        obs={o.nutrientId:(o.value,o.unit) for o in food.nutritionData.originalValues};self.assertEqual(obs['NO:Vit A'],(D('175'),'RAE'));self.assertEqual(obs['NO:Vit A RE'],(D('175'),'RE'));self.assertEqual(obs['NO:Vit E'][1],'mg-ATE');self.assertNotIn('Vitamin E (alfa-tokoferol)',food.micronutrients)

    def test_croatian_search_excludes_explicitly_absent_ingredient(self):
        hits=n.search('kuhano jaje');self.assertEqual(hits[0]['sourceId'],'02.026');self.assertNotIn('05.243',[r['sourceId'] for r in hits]);self.assertTrue(all('without egg' not in r['name'].lower() for r in hits))
        self.assertFalse(any('honeydew' in r['name'].lower() for r in n.search('med')));self.assertEqual(n.search('jodirana sol')[0]['sourceId'],'12.025')
        self.assertTrue(any(r['sourceId']=='05.243' for r in n.search('without egg')))
        for term,expected in [('jabuka','06.758'),('zob','05.004'),('gro\u017e\u0111e','06.528')]:self.assertEqual(n.search(term)[0]['sourceId'],expected)

    def test_recipe_source_detail_scales_grams_not_whole_meal(self):
        food=n.draft('02.001').model_dump(mode='json');result=recipe_detail_nutrients(food,D('.75'),[])
        self.assertEqual(result,{'transFat':D(0),'monounsaturatedFat':D('3'),'polyunsaturatedFat':D('1.575')})

    def test_recipe_preserves_missing_vs_zero_and_no_wrong_provider(self):
        food=n.draft('06.225').model_dump(mode='json');result=recipe_detail_nutrients(food,D(1),[]);self.assertNotIn('transFat',result);self.assertIn('monounsaturatedFat',result)
        food['nutritionData']['originalValues'].append({'nutrientId':'1257','unit':'g','value':'3'})
        self.assertNotIn('transFat',recipe_detail_nutrients(food,D(1),[]))
        food['nutrients']['fat']='0';self.assertEqual(recipe_detail_nutrients(food,D(1),[]),{})
