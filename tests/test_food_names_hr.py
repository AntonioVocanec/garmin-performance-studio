"""Croatian queries against isolated, synthetic USDA records."""
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from nutrition.providers import usda_local_store as store, usda_manual_local as manual
from nutrition.providers.usda import MICRO_IDS, food_from_usda


class CroatianFoodNames(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.core = SimpleNamespace(ARCHIVE_PATH=root / 'synthetic.sqlite')
        self.db = root / 'foods.sqlite'
        self.version = 'QA-HR-38'
        self.enterContext(patch.object(manual.refresh, 'read_active',
            return_value=SimpleNamespace(db_path=self.db, version=self.version)))

    def seed(self, labels, brands=None):
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            for i, label in enumerate(labels, 38001):
                row = dict(fdcId=i, dataType='Foundation', description=label,
                           foodNutrients=[dict(nutrient=dict(id=1008, name='Energy', unitName='KCAL'),
                                               amount=i - 37900)])
                if brands and i in brands:
                    row.update(dataType='Branded', brandName=brands[i], _studioBasis='100 g')
                store.put_food(db, row, 'QA-HR-source')
            store.finish(db)
            db.commit()

    def hits(self, query):
        return manual.search(self.core, query, MICRO_IDS)

    def test_names_with_and_without_diacritics_and_case_endings(self):
        cases = [
            ('Onion, raw', ('luk', 'luka', 'onion')),
            ('Garlic, raw', ('češnjak', 'cesnjak', 'češnjaka', 'CESNJAKA', 'garlic')),
            ('Bread, white', ('kruh', 'kruha', 'bread')),
            ('Cucumber, raw', ('krastavac', 'krastavca', 'cucumber')),
            ('Chicken breast skinless boneless raw', ('pileća prsa', 'pileca prsa', 'pilećih prsa')),
            ('Rolled oats', ('zobene pahuljice', 'zobenih pahuljica')),
            ('Salmon, raw', ('losos', 'lososa', 'salmon')),
        ]
        self.seed([label for label, _ in cases])
        for i, (label, queries) in enumerate(cases, 38001):
            for query in queries:
                with self.subTest(query=query):
                    hits = self.hits(query)
                    self.assertTrue(hits)
                    self.assertEqual(('usda', str(i), label),
                                     tuple(hits[0][key] for key in ('provider', 'sourceId', 'name')))

    def test_raw_and_cooked_state_and_preview_keep_the_same_record(self):
        self.seed(['Rice, white, cooked', 'Rice, white, dry, uncooked'])
        for query, source_id in [('kuhana riža', 38001), ('kuhana riza', 38001),
                                 ('sirova riža', 38002), ('sirova riza', 38002)]:
            with self.subTest(query=query):
                hits = self.hits(query)
                self.assertEqual([('usda', str(source_id), self.version)],
                                 [(x['provider'], x['sourceId'], x['release']) for x in hits])
                draft = manual.preview(self.core, int(hits[0]['sourceId']), hits[0]['release'], food_from_usda)
                self.assertEqual(str(source_id), draft['sourceId'])
                self.assertEqual(self.version, draft['nutritionData']['usda']['catalogVersion'])
                self.assertEqual('QA-HR-source', draft['nutritionData']['usda']['catalogRelease'])
                self.assertEqual(source_id - 37900, float(draft['nutrients']['kcal']))

    def test_mixed_products_never_replace_plain_ingredient(self):
        cases = [
            ('mljevene junetine', 'Pork and beef, minced meat, raw'),
            ('pilećih prsa', 'Chicken breast sandwich'),
            ('dimljenog lososa', 'Salad with smoked salmon'),
            ('zobenih pahuljica', 'Cookies with rolled oats'),
            ('bjelanjaka', 'Egg white cookies'),
            ('kozje mlijeko', 'Cheese, goat milk, Feta'),
        ]
        self.seed([label for _, label in cases])
        for query, label in cases:
            with self.subTest(query=query):
                self.assertNotIn(label, [x['name'] for x in self.hits(query)])

    def test_brand_and_percentage_cannot_be_borrowed_from_another_record(self):
        self.seed(['Milk, 2% fat', 'Milk, 1% fat', 'Milk, 2% fat'],
                  {38001: 'TestDairy', 38002: 'TestDairy', 38003: 'OtherDairy'})
        for query in ('TestDairy milk 2%', 'TestDairy mlijeko 2%'):
            with self.subTest(query=query):
                self.assertEqual([('usda', '38001')],
                                 [(x['provider'], x['sourceId']) for x in self.hits(query)])
        self.assertEqual([], self.hits('OtherDairy mlijeko 1%'))
        self.assertEqual([], self.hits('TestDairy mlijeko 5%'))

    def test_publisher_heads_and_ingredient_only_matches(self):
        cases = [
            ('sir mozzarella', 'Cheese, mozzarella', 'Pizza with mozzarella'),
            ('mladi luk', 'Scallion, spring onion, raw', 'Salmon spread with spring onion'),
            ('crveni luk', 'Onions, red, raw', 'Cream cheese, red onion and thyme'),
            ('češnjak', 'Garlic, raw', 'Garlic bread'),
            ('kukuruz', 'Sweet corn, raw', 'Corn starch'),
            ('bakalar', 'Cod, wild, raw', 'Cod liver oil'),
            ('tikvica', 'Squash, zucchini, raw', 'Zucchini soup'),
        ]
        self.seed([name for _, good, bad in cases for name in (good, bad)])
        for query, good, bad in cases:
            with self.subTest(query=query):
                names = [x['name'] for x in self.hits(query)]
                self.assertIn(good, names)
                self.assertNotIn(bad, names)

    def test_exact_publisher_label_survives_translation(self):
        self.seed(['Kreatin', 'Creatine', 'Whey izolat', 'Whey protein isolate'])
        for q in ('Kreatin', 'Whey izolat'):
            with self.subTest(q=q):
                self.assertEqual(q, self.hits(q)[0]['name'])

    def test_publisher_categories_do_not_hide_nuts_or_fruit(self):
        cases = [('oraha', 'Nuts, walnuts, raw'), ('badema', 'Nuts, almonds, raw'),
                 ('lješnjaci', 'Nuts, hazelnuts, raw'), ('tost', 'Toast'),
                 ('višnje', 'Cherries, sour, red, raw'), ('mandarina', 'Tangerines, mandarin oranges, raw')]
        self.seed([name for _, name in cases])
        for q, name in cases:
            with self.subTest(q=q):
                self.assertEqual(name, self.hits(q)[0]['name'])

    def test_plain_local_vegetable_survives_usda_ingredient_match(self):
        self.seed(['Garlic powder', 'Peas, chick peas, canned', 'Sweet pepper, paprika, powder'])
        for q, expected in [('češnjak', 'Garlic, raw'), ('grašak', 'Peas, frozen'),
                            ('slatka paprika', 'Sweet pepper, red, raw')]:
            with self.subTest(q=q):
                self.assertIn(expected, [x['name'] for x in self.hits(q)])

    def test_sour_cherries_do_not_block_plain_cherries(self):
        self.seed(['Cherries, sour, red, raw', 'Cherries, jam'])
        self.assertIn('Cherries, raw', [x['name'] for x in self.hits('trešnje')])
        self.assertEqual('Cherries, sour, red, raw', self.hits('višnje')[0]['name'])
