"""Read-only local picker eligibility must be checked before cutting the result page."""
from contextlib import closing
from pathlib import Path
import tempfile, sqlite3, unittest
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class CroatianLocalCatalogue(unittest.TestCase):
    def setUp(self):
        scope=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.file=scope/'fixture.sqlite3'
        self.core=SimpleNamespace(ARCHIVE_PATH=scope/'unused', ENV={})
        self.enterContext(patch.object(manual.refresh,'read_active',
            return_value=SimpleNamespace(db_path=self.file, version='r51-local')))
    def seed(self,records):
        with closing(sqlite3.connect(self.file)) as conn:
            store.initialize(conn)
            for i,(name,meta) in enumerate(records,1):
                store.put_food(conn,dict(dict(fdcId=i,dataType='Foundation',description=name,
                    foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=10+i%75)]),**meta),'r51-fixture')
            store.finish(conn);conn.commit()
    def hits(self,q):
        return [(r['provider'],r['release'],r['sourceId'],r['name']) for r in manual.search(self.core,q,set())]
    def test_correct_primary_beyond_unrelated_first_page(self):
        brand=dict(dataType='Branded',_studioBasis='100 g')
        long='Orange juice, frozen, from concentrate, unsweetened, with added calcium and vitamin D'
        self.seed([('Orange juice drink',dict(brand,brandOwner='Test producer '+str(i))) for i in range(145)]+[(long,brand)])
        with closing(store.open_readonly(self.file)) as db:
            page=store.search(db,'orange juice',100)
            self.assertEqual(len(page),100)
            self.assertNotIn(146,[r['fdcId'] for r in page])
        for q in ('sok od naranče','orange juice'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q),[('usda','r51-local','146',long)])
    def test_100_ineligible_declarations_do_not_hide_later_eligible_one(self):
        brand=dict(dataType='Branded')
        self.seed([('Cocoa powder',dict(brand,_studioBasis='100 ml')) for _ in range(70)]+
            [('Cocoa powder',dict(brand,_studioBasis='100 g',discontinuedDate='2024-01-01')) for _ in range(61)]+
            [('Cocoa, dry powder, unsweetened',dict(brand,_studioBasis='100 g'))])
        for q in ('kakao u prahu','cocoa powder'):
            with self.subTest(q=q):
                self.assertEqual([r[2] for r in self.hits(q)],['132'])
    def test_crowding_without_real_equivalent_still_uses_fallback(self):
        self.seed([('Orange juice drink',dict(dataType='Branded',_studioBasis='100 g',brandOwner='QA'+str(i))) for i in range(125)])
        for q in ('soka od naranče','orange juice'):
            self.assertEqual(self.hits(q)[0][:3],('matvaretabellen','2026','06.568'))
    def test_oat_beverage_and_vinegar_are_not_gummies_coffee_or_mixed_dressings(self):
        names=['Apple cider vinegar gummies','Oil and vinegar, balsamic dressing','Coffee with oat milk',
               'Milk, oat, unsweetened, plain','Vinegar, apple cider, unfiltered','Oat milk powder','Oat and almond based beverage',
               'Oat milk ice cream','Vinegar, balsamic','Milk, almond, plain']
        self.seed([(s,{}) for s in names])
        for hr,en,i in [('jabučnoga octa','apple cider vinegar','5'),('balsamico','balsamic vinegar','9'),('zobenog mlijeka','oat milk','4'),('napitak od zobi','oat based beverage','4')]:
            with self.subTest(hr=hr):
                self.assertEqual([r[2] for r in self.hits(hr)],[i]);self.assertEqual(self.hits(hr),self.hits(en))
        for q in ('BrandXYZ zobeno mlijeko','oat milk BrandXYZ','jabučni ocat BrandXYZ'):
            self.assertEqual(self.hits(q),[])
    def test_undiluted_fallback_and_explicit_derivative_name_stays_searchable(self):
        self.seed([('Apple cider vinegar gummies',{}),('Cafe with oat milk',{}),('Oat and almond based beverage',{})])
        for hr,en,code in [('jabučni ocat','apple cider vinegar','10.178'),('zobeni napitak','oat milk','13.125')]:
            with self.subTest(q=hr):
                hits=self.hits(hr);self.assertEqual(hits,self.hits(en));self.assertEqual(hits[0][:3],('matvaretabellen','2026',code))
        self.assertIn('1',[row[2] for row in self.hits('Apple cider vinegar gummies')])
    def test_english_plural_of_pistachios_and_croatian_share_whole_nuts(self):
        self.seed([('Nuts, pistachio nuts, raw',{}),('Pistachio cream',{}),('Pistachio nut ice cream',{})])
        for q in ('pistacije','pistacijama','pistachio','pistachios','pistachio nuts'):
            with self.subTest(q=q):self.assertEqual([r[2] for r in self.hits(q)],['1'])
    def test_ordinary_existing_pantry_items_do_not_require_english(self):
        self.seed([(q,{}) for q in ('Baking powder, double acting',"Yeast, baker's, active dry",'Flour, oat, whole grain',
            'Chickpea flour','Ginger, ground','Oil, avocado','Walnut oil','Egg noodles, enriched, dry','Flaxseed oil')])
        for hr,en,i in [('praskom za pecivo','baking powder',1),('suhim kvascem','active dry yeast',2),('zobenim brašnom','oat flour',3),
            ('slanutkovo brašno','chickpea flour',4),('mljeveni đumbir','ground ginger',5),('ulje od avokada','avocado oil',6),
            ('orahovim uljem','walnut oil',7),('tjestenina s jajima','egg noodles',8),('lanenim uljem','flaxseed oil',9)]:
            with self.subTest(q=hr):
                self.assertEqual(self.hits(hr)[0][:3],('usda','r51-local',str(i)));self.assertEqual(self.hits(hr)[0],self.hits(en)[0])
