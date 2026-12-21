"""Manual disconnected search: retain literally declared food identities, never infer an exclusion."""
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

from nutrition.providers import matvaretabellen as no, usda_manual_local as manual


class ExactPublishedIdentityTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        self.core = SimpleNamespace(ENV={})
        env = patch.dict('os.environ', {'GPS_USDA_CATALOG_ROOT': self.home.name})
        env.start()
        self.addCleanup(env.stop)

    def hits(self, q):
        return [(r['provider'], str(r['sourceId'])) for r in manual.search(self.core, q, set())]

    def test_explicit_cooking_state_and_absence_survive_canonical_names(self):
        for q, i in [('Omelette, fried without fat', '02.007'),
                     ('  EGG , SCRAMBLED,  FRIED WITHOUT FAT  ', '02.009'),
                     ('Chicken, fillet, without skin, raw', '03.205'),
                     ('Rice, white, pre-boiled, uncooked', '05.024'),
                     ('Noodles, wheat, without egg, cooked', '05.243'),
                     ('Sweets mix, without chocolate', '09.106')]:
            with self.subTest(q=q):
                self.assertEqual(self.hits(q)[0], (no.PROVIDER,i))

    def test_no_claim_dropping_brand_match_or_substitution(self):
        for q, forbidden in [('Omelette, fried with fat','02.007'),
                              ('NoBrand Omelette, fried without fat','02.007'),
                              ('Omelette, fried without added sugar','02.007'),
                              ('Noodles, wheat, with egg, cooked','05.243'),
                              ('Noodles, wheat, without egg, uncooked','05.243'),
                              ('Rice, white, pre-boiled, cooked','05.024'),
                              ('Quaker organic rolled oats','05.497'),
                              ('strawberry jam sugar free','06.807')]:
            with self.subTest(q=q):
                self.assertNotIn((no.PROVIDER,forbidden),self.hits(q))

    def test_nonempty_normal_results_do_not_consult_secondary_identity(self):
        primary=[{'provider':'usda','release':'fixture','sourceId':'123','name':'Egg, scrambled, fried without fat'}]
        with patch.object(manual, '_search_ranked',return_value=primary), patch.object(manual,'_exact_public_rows',side_effect=AssertionError):
            self.assertIs(manual.search(self.core,primary[0]['name'],set()),primary)

    def test_all_equivalent_complete_ids_remain_distinct_punctuation_and_claims_are_not_erased(self):
        labels=[('11.111','Egg, free range'),('11.112','Egg, free range'),('11.113','Egg-free range'),('11.114','Dish without eggs, and wheat'),('11.115','Dish without eggs and wheat')]
        index=[(i,no.normalize(name),set(),set(),{'foodName':name}) for i,name in labels]
        with patch.object(no,'catalogue',return_value=({}, {}, index)):
            for q,exp in [(' EGG ,  FREE RANGE  ',['11.111','11.112']),('Egg-free range',['11.113']),('Egg free range',[]),('Dish without eggs and wheat',['11.115']),('Egg-free, range',[])]:
                with self.subTest(q=q):
                    self.assertEqual([x['sourceId'] for x in manual._exact_public_rows(q)],exp)

    def test_pinned_public_catalogue_complete_eligible_names_retain_all_exact_identities(self):
        # The public table has one label longer than the 100-character picker
        # limit. Do not truncate it into a misleading exact match.
        groups = {}
        for source_id, row in no.catalogue()[0].items():
            text = row['foodName']
            if 2 <= len(text) <= 100:
                groups.setdefault(manual._complete_publisher_label(text), []).append((source_id, text))
        for records in groups.values():
            source_id, text = records[0]
            with self.subTest(id=source_id):
                leading = self.hits(text)[:len(records)]
                self.assertEqual(set(leading), {(no.PROVIDER,i) for i,_ in records})

    def test_exact_primary_has_precedence_but_ineligible_and_commercial_claims_do_not(self):
        import sqlite3
        from contextlib import closing
        from pathlib import Path
        from nutrition.providers import usda_local_store as store
        db_path=Path(self.home.name)/'synthetic.sqlite3'
        records=[
            ('Omelette, fried without fat',{}),
            ('Sweets mix, without chocolate',{}),
            ('Chicken, fillet, without skin, raw',{}),
            ('Rice, white, pre-boiled, uncooked',{}),
            ('Almonds, without peel',{'discontinuedDate':'2020-01-01'}),
            ('Pancakes, fried without fat',{'dataType':'Branded','_studioBasis':'100 ml'}),
            ('SUGAR FREE, candy without chocolate',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'SUGAR FREE'}),
            ('GLUTEN FREE, bread',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'GLUTEN FREE'}),
            ('SUGAR FREE, chocolate candy',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'SUGAR FREE'}),
            ('Chocolate candy, sugar free',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'Verified'}),
            ('FRUIT SPREAD WITHOUT ADDED SUGAR',{'dataType':'Branded','_studioBasis':'100 g','brandName':'Verified'}),
            ('SUGAR FREE, berry candy with sugar-free label',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'SUGAR FREE'}),
        ]
        with closing(sqlite3.connect(db_path)) as db:
            store.initialize(db)
            for i,(name,overrides) in enumerate(records,8101):
                store.put_food(db, dict({'fdcId':i,'description':name,'dataType':'Foundation','foodNutrients':[]}, **overrides),'QA')
            store.finish(db);db.commit()
        with patch.object(manual.refresh,'read_active',return_value=SimpleNamespace(db_path=db_path,version='controlled')):
            for i,(q,_) in enumerate(records[:4],8101):
                with self.subTest(q=q):
                    self.assertEqual(self.hits(q)[0],('usda',str(i)))
            self.assertEqual(self.hits(records[4][0])[0],('matvaretabellen','06.555'))
            self.assertEqual(self.hits(records[5][0])[0],('matvaretabellen','05.515'))
            self.assertNotIn(('usda','8107'),self.hits(records[6][0]))
            self.assertNotIn(('usda','8108'),self.hits(records[7][0]))
            self.assertNotIn(('usda','8101'),self.hits('Omelette, fried with fat'))
            self.assertEqual(self.hits('sugar free chocolate candy'),[('usda','8110')])
            self.assertEqual(self.hits('fruit spread without added sugar'),[('usda','8111')])
            self.assertNotIn(('usda','8111'),self.hits('sugar free fruit spread'))


            # Same company, but a separate product clause DOES declare the claim.
            # Contrast that with the bare first company segment at row 8109.
            self.assertIn(('usda','8112'),self.hits('sugar free berry candy'))
            self.assertNotIn(('usda','8109'),self.hits(records[8][0]))
