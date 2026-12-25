import io
import json
import sqlite3
from contextlib import closing
import tempfile
import unittest
import zipfile
from pathlib import Path
from nutrition.providers.usda_local_branded import BrandedInvalid, compact_food, import_branded, iter_branded_objects, iter_branded_zip, nutrient_basis

DATE='2026-10-29'
NAME='FoodData_Central_branded_food_json_'+DATE+'.json'


def item(id=123, unit='g', desc='Test 0.1% Milk'):
    return {'fdcId':id,'dataType':'Branded','description':desc,'brandOwner':'Example Foods','brandName':'Example',
            'gtinUpc':'000001112223','marketCountry':'United States','servingSize':125,'servingSizeUnit':unit,
            'householdServingFullText':'1 cup','foodNutrients':[{'nutrient':{'id':1003,'name':'Protein','unitName':'g'},'amount':0},
                                                                {'nutrient':{'id':1089,'name':'Iron','unitName':'mg'}}],
            'labelNutrients':{'protein':{'value':0}}}


class BrandedTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.p=Path(self.tmp.name)/'archive.zip'

    def tearDown(self):
        self.tmp.cleanup()

    def archive(self, rows, name=NAME):
        with zipfile.ZipFile(self.p,'w',zipfile.ZIP_DEFLATED) as z:
            z.writestr(name,json.dumps({'BrandedFoods':rows},ensure_ascii=False))

    def test_exact_brand_variant_country_identity(self):
        a,b=item(),item(999,desc='Test 1% Milk')
        self.archive([a,b])
        out=list(iter_branded_zip(self.p,expected_release=DATE))
        self.assertEqual([(x['fdcId'],x['description']) for x in out],[(123,'Test 0.1% Milk'),(999,'Test 1% Milk')])
        self.assertEqual([out[0][k]for k in('brandOwner','brandName','gtinUpc','marketCountry')],['Example Foods','Example','000001112223','United States'])

    def test_volumetric_liquid_retains_basis_no_density(self):
        f=compact_food(item(unit='mL')); self.assertEqual(f['_studioBasis'],'100 ml')
        self.assertFalse(any(k in f for k in ('foodPortions','gramWeight','weightPerPiece','density')))

    def test_observed_label_never_normalized_to_piece(self):
        f=compact_food(item()); self.assertEqual(f['householdServingFullText'],'1 cup')
        self.assertEqual(f['servingSize'],125); self.assertNotIn('foodPortions',f)

    def test_bounded_fiber_not_exact_or_reconstructed_from_label_zero(self):
        f=item(); row={'amount':0.7,'nutrient':{'id':1079,'name':'Fiber','unitName':'g'},
                       'foodNutrientDerivation':{'code':'LCSL'}}
        f['foodNutrients']=[row]
        f['labelNutrients']={'fiber':{'value':0},'protein':{'value':3}}
        got=compact_food(f); obs=got['foodNutrients'][0]
        self.assertIsNone(obs['amount']); self.assertEqual((obs['_sourceAmount'],obs['_sourceQualifier']),(0.7,'less_than'))
        self.assertEqual(got['_sourceBoundedLabelFiber'],{'value':0});self.assertNotIn('fiber',got['labelNutrients'])
        self.assertEqual(got['labelNutrients']['protein'],{'value':3})
        self.assertEqual(f['labelNutrients']['fiber'],{'value':0})

    def test_upper_lower_bound_and_negative_not_values(self):
        for d,amt,want in (({'code':'LCGL'},5,'less_than'),({'code':'LCSG'},1,'greater_than'),
                           ({'code':'NEW','description':'Given as a greater than value'},1,'greater_than'),
                           ({'code':'LCCS'},-0.1,'negative_source_value')):
            f=item();f['foodNutrients'][0].update(amount=amt,foodNutrientDerivation=d)
            obs=compact_food(f)['foodNutrients'][0]
            self.assertIsNone(obs['amount']);self.assertEqual((obs['_sourceAmount'],obs['_sourceQualifier']),(amt,want))

    def test_regular_provider_estimate_retains_approximate_reported_value(self):
        f=item(); f['foodNutrients'][0].update(amount=1.2,foodNutrientDerivation={'code':'LCGA'})
        self.assertEqual(compact_food(f)['foodNutrients'][0]['amount'],1.2)

    def test_unknown_unit_not_assumed(self):
        for v in (None, '', 'fl oz','pieces','ml/g','tbsp','100 g'):
            with self.subTest(v=v):
                self.assertEqual(nutrient_basis(v),'unknown')
        self.assertEqual(nutrient_basis(' GRM '),'100 g'); self.assertEqual(nutrient_basis('MLT'),'100 ml')

    def test_unknown_zero_and_qualifier_separate(self):
        f=item(); f['foodNutrients'][1]['loq']=0.2
        f=compact_food(f); first,second=f['foodNutrients']
        self.assertEqual(first['amount'],0);self.assertIsNone(second['amount']);self.assertEqual(second['loq'],0.2)
        self.assertIn('labelNutrients',f);self.assertNotIn('fiber',f['labelNutrients'])

    def test_no_source_mixing_even_with_same_gtin(self):
        r=[item(),item(999,unit='ml',desc='Independently sourced version')]
        self.archive(r); written=[]
        stats=import_branded(None,self.p,DATE,writer=lambda c,f,d:written.append((f,d)))
        self.assertEqual(stats,{'records':2,'markets':{'United States':2},'basis':{'100 g':1,'100 ml':1}})
        self.assertEqual([f['fdcId'] for f,_ in written],[123,999]); self.assertTrue(all(d==DATE for _,d in written))

    def test_no_country_inference(self):
        f=item(); del f['marketCountry'];self.assertNotIn('marketCountry',compact_food(f))

    def test_unicode_and_object_delimiters_inside_strings(self):
        f=item(desc='Müsli, jelo \"A\" }, { čć[]')
        src=json.dumps({'BrandedFoods':[f]},ensure_ascii=False)
        self.assertEqual(list(iter_branded_objects(io.StringIO(src),chunk=3,max_record=20000)),[f])

    def test_truncation_or_trailing_invalidates_stage(self):
        f=json.dumps(item())
        for data in ('{"BrandedFoods":['+f, '{"BrandedFoods":['+f+']}x',
                     '{"BrandedFoods":['+f+',]}','{"BrandedFoods":[]}','{"Other":['+f+']}'):
            with self.subTest(data=data[:16]),self.assertRaises(BrandedInvalid):
                list(iter_branded_objects(io.StringIO(data),chunk=40))

    def test_require_complete_supported_release(self):
        self.archive([item()])
        with self.assertRaises(BrandedInvalid): list(iter_branded_zip(self.p, expected_release='2027-01-01'))
        self.archive([item()],'unexpected.json')
        with self.assertRaises(BrandedInvalid): list(iter_branded_zip(self.p))
        self.archive([item()])
        with zipfile.ZipFile(self.p,'a') as z: z.writestr('metadata.txt','unexpected')
        with self.assertRaises(BrandedInvalid): list(iter_branded_zip(self.p))

    def test_bounded_record(self):
        with self.assertRaises(BrandedInvalid):
            list(iter_branded_objects(io.StringIO(json.dumps({'BrandedFoods':[item()]})),chunk=8,max_record=30))

    def test_wrong_foodtype_rejected(self):
        f=item();f['dataType']='SR Legacy';self.archive([f])
        with self.assertRaises(BrandedInvalid):list(iter_branded_zip(self.p))

    def test_invalid_fdc_id_rejected(self):
        for v in (False,0,'123',-5):
            f=item(id=v)
            with self.subTest(v=v),self.assertRaises(BrandedInvalid):compact_food(f)

    def test_streamed_rows_roll_back_unpublished_generation_on_error(self):
        f=item(999); f['dataType']='Foundation';self.archive([item(),f])
        with closing(sqlite3.connect(':memory:')) as c:
            c.execute('CREATE TABLE staged(id INTEGER PRIMARY KEY)')
            with self.assertRaises(BrandedInvalid), c:
                import_branded(c,self.p,DATE,writer=lambda c,row,d:c.execute('INSERT INTO staged VALUES (?)',(row['fdcId'],)))
            self.assertEqual(c.execute('SELECT COUNT(*) FROM staged').fetchone()[0],0)


if __name__=='__main__':unittest.main()

