"""Ordinary HR/English ingredient names must resolve the food, not a derivative."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class LocalIngredientIdentity(unittest.TestCase):
    def setUp(self):
        scope = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.db = scope/'catalog.sqlite3'
        self.core = SimpleNamespace(ARCHIVE_PATH=scope/'unused', ENV={})
        self.read = self.enterContext(patch.object(manual.refresh, 'read_active',
            return_value=SimpleNamespace(db_path=self.db, version='r50-synthetic')))

    def seed(self, *names):
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            for i, name in enumerate(names, 50001):
                store.put_food(db, dict(fdcId=i, description=name, dataType='Foundation',
                    foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=100+i%30)]),
                    'test-source')
            store.finish(db)
            db.commit()

    def hits(self, q):
        return [(x['provider'],x['release'],x['sourceId'],x['name'])
                for x in manual.search(self.core,q,set())]

    def test_cocoa_and_fruit_juice_not_biscuits_drinks_or_canned_fruit(self):
        self.seed('Cocoa powder biscuit','Cocoa, dry powder, unsweetened','Fruit juice, orange, unsweetened',
                  'Orange, juice drink','Apple juice cocktail','Apple juice, fresh','Juice, with apple, carrot, ginger and lemon',
                  'Apple, canned in juice','Cocoa, prepared with low-fat milk','Lemon juice, bottled')
        for q,english,code in [('kakaa u prahu','cocoa powder','50002'),('kakao u prahu','cocoa powder','50002'),
                            ('sok od naranče','orange juice','50003'),('narančinog soka','orange juice','50003'),
                            ('jabučni sok','apple juice','50006'),('limunovog soka','lemon juice','50010')]:
            with self.subTest(q=q):
                hr=self.hits(q)
                self.assertEqual(hr,self.hits(english))
                self.assertEqual([(h[0],h[1],h[2]) for h in hr],[('usda','r50-synthetic',code)])

    def test_whey_is_not_isolate_or_whey_cheese_when_there_is_no_plain_whey(self):
        self.seed('Whey protein isolate powder','Protein drink, with whey isolate','Cheese, whey spread')
        for q in ('sirutka','sirutke','whey'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q),[])
        self.assertIn('50001',[h[2] for h in self.hits('izolat sirutke')])
    def test_whey_when_source_does_have_the_ordinary_ingredient(self):
        self.seed('Whey protein isolate powder','Protein drink, with whey isolate','Cheese, whey spread','Whey, acid, fluid')
        for q in ('sirutka','whey'):
            self.assertEqual([h[2] for h in self.hits(q)],['50004'])

    def test_skim_is_not_semi_powder_flavoured_or_non_dairy(self):
        self.seed('Milk, skim, nonfat, fluid','Milk, semi-skimmed, fluid','Milk, skimmed, chocolate',
                  'Skim milk powder','Milk, almond, skimmed','Skim milk biscuit','Milk, fluid, nonfat, with added vitamin D',
                  'Milk, reduced fat, fluid, 2% milkfat','Milk, semi-skimmed, cultured','Milk, skimmed, coffee beverage')
        for q in ('obrano mlijeko','obranog mlijeka','skim milk','skimmed milk','nonfat milk'):
            with self.subTest(q=q):
                hits=self.hits(q)
                self.assertEqual({r[2] for r in hits},{'50001','50007'})
                self.assertTrue(all(r[:2]==('usda','r50-synthetic') for r in hits))
        for q in ('poluobrano mlijeko','semi-skimmed milk'):
            with self.subTest(q=q):
                self.assertEqual([r[2] for r in self.hits(q)],['50002'])

    def test_wholemeal_pasta_not_infant_meal_or_sauce(self):
        self.seed('Baby food, wholemeal pasta with vegetables','Pasta, whole-wheat, dry',
                  'Pasta salad with whole wheat pasta','Macaroni, whole grain, cooked with salt','Pasta, wheat, plain',
                  'Wholemeal pasta sauce with cheese','Rice noodles')
        for q in ('integralne tjestenine','integralna tjestenina','wholemeal pasta','whole-wheat pasta'):
            with self.subTest(q=q):
                hits=self.hits(q)
                self.assertEqual({r[2] for r in hits},{'50002','50004'})

    def test_fallback_keeps_the_same_ordinary_identity_and_source(self):
        self.seed('Chocolate cake with cocoa powder','Orange juice beverage','Wholemeal pasta baby dinner','Milk, powdered, nonfat dry')
        for q,english,expected_id in [('kakao prah','cocoa powder','09.011'),('soka od naranče','orange juice','06.568'),
                                    ('integralna tjestenina','wholemeal pasta','05.332'),('obrano mlijeko','skim milk','01.003')]:
            with self.subTest(q=q):
                hits=self.hits(q)
                self.assertEqual(hits,self.hits(english))
                self.assertTrue(hits)
                self.assertTrue(all(h[:2]==('matvaretabellen','2026') for h in hits))
                self.assertIn(expected_id,[h[2] for h in hits])
                if english=='cocoa powder':
                    self.assertNotIn('12.018',[h[2] for h in hits], 'Baking powder is not cocoa')
                with patch.object(manual.refresh,'read_active',side_effect=manual.refresh.CatalogUnavailable('fixture unavailable')):
                    self.assertEqual(hits,self.hits(q))

    def test_named_pantry_food_is_the_same_publisher_identity_in_both_languages(self):
        self.seed('Milk, almond','Almond butter','Milk, whole','Flaxseed oil','Flax seeds',
                  'Sesame oil','Pineapple juice','Pineapple, canned, in natural juice')
        for q,english,code in [('bademovo mlijeko','almond milk','50001'),('bademovim mlijekom','almond milk','50001'),
                          ('laneno ulje','flaxseed oil','50004'),('lanenog ulja','flaxseed oil','50004'),
                          ('sok od ananasa','pineapple juice','50007'),('sokom od ananasa','pineapple juice','50007')]:
            with self.subTest(q=q):
                hr=self.hits(q)
                self.assertEqual(self.hits(english),hr)
                self.assertEqual([x[2] for x in hr],[code])
        with patch.object(manual.refresh,'read_active',side_effect=manual.refresh.CatalogUnavailable('fixture unavailable')):
            self.assertEqual([h[2] for h in self.hits('sok od ananasa')],['06.775'])
        for q in ('QZX bademovo mlijeko','laneno ulje QZX','sok od ananasa QZX'):
            self.assertEqual(self.hits(q),[])

    def test_exact_published_or_extra_words_do_not_become_generic(self):
        self.seed('Cocoa powder biscuit','Cocoa, dry powder, unsweetened','Orange, juice drink','Fruit juice, orange, unsweetened',
                  'Milk, powdered, nonfat dry','Milk, skim, nonfat, fluid')
        for text,code in [('Cocoa powder biscuit','50001'),('Orange, juice drink','50003'),('Milk, powdered, nonfat dry','50005')]:
            with self.subTest(text=text):
                self.assertEqual(self.hits(text)[0][2],code)
        for q in ('QZX kakao u prahu','sok od naranče 37,2 % QZX','QZX wholemeal pasta','poluobrano mlijeko QZX'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q),[])
