from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class FrozenSingleCropFallback(unittest.TestCase):
    def setUp(self):
        scope = tempfile.TemporaryDirectory()
        self.addCleanup(scope.cleanup)
        self.db = Path(scope.name)/'synthetic.sqlite3'
        self.core = SimpleNamespace(ARCHIVE_PATH=Path(scope.name)/'unused', ENV={})
        active = patch.object(manual.refresh, 'read_active',
            return_value=SimpleNamespace(db_path=self.db, version='qa'))
        active.start()
        self.addCleanup(active.stop)

    def seed(self, whole=False):
        with closing(sqlite3.connect(self.db)) as c:
            store.initialize(c)
            store.put_food(c, dict(fdcId=5722001, description='Cauliflower cheese bake, frozen',
                                   dataType='SR Legacy', foodNutrients=[]), 'qa')
            if whole:
                store.put_food(c, dict(fdcId=5722002, description='Cauliflower, frozen, florets, unprepared',
                                       dataType='Foundation', foodNutrients=[]), 'qa')
            store.finish(c)
            c.commit()

    def hits(self, q):
        return [(x['provider'],x['sourceId']) for x in manual.search(self.core,q,set())]

    def test_single_english_and_croatian_ingredient_without_mixes(self):
        self.seed()
        for q, expected in [('frozen cauliflower','06.746'),('smrznuta cvjetača','06.746'),
                            ('karfiol smrznuti','06.746'),('frozen mango','06.839'),
                            ('smrznuti ananas','06.842'),('frozen leek','06.255'),
                            ('frozen pomegranates','06.845'),('frozen kale','06.208')]:
            with self.subTest(q=q):
                self.assertEqual(self.hits(q), [('matvaretabellen',expected)])
        self.assertEqual(self.hits('Cauliflower, broccoli, frozen')[0],('matvaretabellen','06.214'))
        self.assertEqual(self.hits('Cauliflower cheese bake, frozen')[0],('usda','5722001'))
        self.assertEqual(self.hits('frozen cauliflower with cheddar'),[])

    def test_common_frozen_words_keep_the_same_crop_and_not_a_dish(self):
        self.seed()
        for term in ('zamrznuta cvjetača', 'cvjetača zamrznuta', 'karfiol zamrznuti'):
            self.assertEqual(self.hits(term), [('matvaretabellen','06.746')])
        self.assertEqual(self.hits('frozen Brussels sprouts'), [('matvaretabellen','06.056')])
        self.assertEqual(self.hits('Brussel sprouts, frozen'), [('matvaretabellen','06.056')])
        for term in ('frozen Brussels sprouts with bacon', 'zamrznuta cvjetača sa sirom'):
            self.assertEqual(self.hits(term), [])

    def test_whole_sprouts_from_primary_still_win_over_a_named_dish(self):
        with closing(sqlite3.connect(self.db)) as c:
            store.initialize(c)
            for n,name in enumerate(('Brussels sprouts, frozen, unprepared',
                                     'Brussels sprouts with bacon, frozen')):
                store.put_food(c, dict(fdcId=5722011+n,description=name,dataType='Foundation',
                                      foodNutrients=[]), 'qa')
            store.finish(c)
            c.commit()
        self.assertEqual(self.hits('frozen Brussels sprouts'), [('usda','5722011')])
        self.assertEqual(self.hits('Brussel sprouts, frozen'), [('usda','5722011')])
        self.assertEqual(self.hits('Brussels sprouts with bacon, frozen')[0], ('usda','5722012'))

    def test_frozen_croatian_brussels_sprouts_without_qualifier_loss(self):
        self.seed()
        for term in ('smrznute prokulice', 'zamrznute prokulice', 'prokulice zamrznute',
                     'smrznuta prokulica', 'prokulica zamrznuta'):
            with self.subTest(term=term):
                self.assertEqual(self.hits(term), [('matvaretabellen','06.056')])
        self.assertEqual(self.hits('smrznute prokulice sa slaninom'), [])
        self.assertEqual(self.hits('Cauliflower, carrot, brussel sprouts, frozen')[0],
                         ('matvaretabellen','06.220'))

    def test_frozen_croatian_brussels_sprouts_keep_primary_whole_priority(self):
        with closing(sqlite3.connect(self.db)) as c:
            store.initialize(c)
            for i, name in enumerate(('Brussels sprouts, frozen, unprepared',
                                      'Brussels sprouts with bacon, frozen')):
                store.put_food(c, dict(fdcId=5722011+i,description=name,dataType='Foundation',
                                      foodNutrients=[]), 'qa')
            store.finish(c)
            c.commit()
        self.assertEqual(self.hits('zamrznute prokulice'), [('usda','5722011')])
        self.assertEqual(self.hits('Brussels sprouts with bacon, frozen')[0], ('usda','5722012'))

    def test_matching_primary_retains_its_own_id(self):
        self.seed(whole=True)
        self.assertEqual(self.hits('frozen cauliflower'), [('usda','5722002')])
