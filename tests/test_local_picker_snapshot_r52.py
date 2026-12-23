"""A named picker response must never merge two local USDA generations."""
from pathlib import Path
import tempfile, sqlite3, unittest
from contextlib import closing
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_manual_local as manual, usda_local_store as store
from nutrition.providers.usda import food_from_usda
from nutrition.repository import DomainError


class SearchSnapshotTests(unittest.TestCase):
    def setUp(self):
        scope=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.core=SimpleNamespace(ARCHIVE_PATH=scope/'unused', ENV={})
        self.editions=[]
        for v, energy in [('old',76),('new',91)]:
            file=scope/(v+'.sqlite3')
            with closing(sqlite3.connect(file)) as db:
                store.initialize(db)
                for i,label in enumerate(('Greek yogurt','Yogurt, Greek, plain','Greek yogurt dressing',
                                'Red onion, raw','Onions, red, raw','Sweet corn, raw','Chicken breast, raw',
                                'Chicken breast sandwich with cheese','Cooked chickpea flour pasta'),1):
                    store.put_food(db,dict(fdcId=i,dataType='Foundation',description=label,
                        foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=energy)]),v)
                store.finish(db);db.commit()
            self.editions.append(SimpleNamespace(version=v,db_path=file))

    def test_literal_and_multiple_hr_spellings_do_not_mix_during_one_search(self):
        for term,flip_after,first_id in [('Greek yogurt',1,'1'),('crveni luk',2,'4'),('crvenim lukom',2,'4'),('kukuruzom',2,'6')]:
            with self.subTest(term=term):
                calls=[]
                def read(_):
                    item=self.editions[int(len(calls)>=flip_after)];calls.append(item.version);return item
                with patch.object(manual.refresh,'read_active',side_effect=read):
                    hits=[r for r in manual.search(self.core,term,set()) if r['provider']=='usda']
                ids=[r['sourceId'] for r in hits]
                self.assertIn(first_id,ids)
                self.assertEqual(len(ids),len(set(ids)))
                self.assertEqual({r['release'] for r in hits},{'old'})
                self.assertEqual(calls,['old'])

    def test_new_request_and_preview_see_new_release_and_stale_preview_is_refused(self):
        for generation in self.editions:
            with patch.object(manual.refresh,'read_active',return_value=generation):
                hits=manual.search(self.core,'grčkim jogurtom',set())
                self.assertEqual({x['release'] for x in hits},{generation.version})
        with patch.object(manual.refresh,'read_active',return_value=self.editions[1]):
            with self.assertRaises(DomainError) as err: manual.preview(self.core,1,'old',food_from_usda)
            self.assertEqual(err.exception.status,409)
            chosen=manual.preview(self.core,1,'new',food_from_usda)
            self.assertEqual((chosen['sourceId'],chosen['release'],str(chosen['nutrients']['kcal'])),('1','new','91'))

    def test_disconnected_lookup_is_consistent_and_recovers_on_a_new_request(self):
        attempts=[]
        def one(_):
            attempts.append(True)
            if len(attempts)==1:raise manual.refresh.CatalogUnavailable('fixture publisher unavailable')
            return self.editions[1]
        with patch.object(manual.refresh,'read_active',side_effect=one):
            initial=manual.search(self.core,'grčki jogurt',set())
            self.assertTrue(initial)
            self.assertEqual({row['provider'] for row in initial},{'matvaretabellen'})
            recovered=manual.search(self.core,'grčki jogurt',set())
            self.assertEqual(recovered[0]['provider'],'usda')
            self.assertEqual(recovered[0]['release'],'new')

    def test_plain_breast_and_declined_forms_choose_the_same_existing_cut_not_a_sandwich(self):
        with patch.object(manual.refresh,'read_active',return_value=self.editions[0]):
            for term in ('pileća prsa','pileći file','pilećim prsima','chicken breast','chicken fillet','sirova pileća prsa','raw chicken breast'):
                with self.subTest(term=term):
                    hits=manual.search(self.core,term,set())
                    self.assertEqual((hits[0]['provider'],hits[0]['sourceId']),('usda','7'))
                    self.assertNotIn('8',[r['sourceId'] for r in hits if r['provider']=='usda'])
            self.assertIn('8',[r['sourceId'] for r in manual.search(self.core,'Chicken breast sandwich with cheese',set())])
