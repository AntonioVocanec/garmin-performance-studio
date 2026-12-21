from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class FrozenProduceIdentity(unittest.TestCase):
    def setUp(self):
        scope = tempfile.TemporaryDirectory()
        self.addCleanup(scope.cleanup)
        self.db = Path(scope.name)/'synthetic.sqlite3'
        self.core = SimpleNamespace(ARCHIVE_PATH=Path(scope.name)/'unused',ENV={})
        self.active = patch.object(manual.refresh,'read_active',
            return_value=SimpleNamespace(db_path=self.db,version='unit-frozen'))
        self.active.start()
        self.addCleanup(self.active.stop)

    def seed(self, rows):
        with closing(sqlite3.connect(self.db)) as conn:
            store.initialize(conn)
            for i,(name,typ,basis) in enumerate(rows):
                store.put_food(conn,dict(fdcId=5721001+i,description=name,dataType=typ,
                    _studioBasis=basis,foodNutrients=[]),'unit')
            store.finish(conn)
            conn.commit()

    def hits(self,q):
        return [(x['provider'], x['sourceId']) for x in manual.search(self.core,q,set())]

    def test_derivative_only_primary_uses_plain_fallback(self):
        cases=[('Carrot cake, frozen','smrznuta mrkva','frozen carrot','06.743'),
               ('Spinach pie, frozen','smrznut špinat','frozen spinach','06.065'),
               ('Strawberry ice cream, frozen','smrznute jagode','frozen strawberries','06.840'),
               ('Broccoli, frozen, in cheese sauce','smrznuta brokula','frozen broccoli','06.740')]
        self.seed([(n,'SR Legacy','100 g') for n,*_ in cases])
        for number,(name,hr,en,expected) in enumerate(cases):
            with self.subTest(hr=hr):
                self.assertEqual(self.hits(hr),self.hits(en))
                self.assertEqual(self.hits(hr)[0],('matvaretabellen',expected))
                self.assertNotIn(('usda',str(5721001+number)),self.hits(hr))
                self.assertEqual(self.hits(name)[0],('usda',str(5721001+number)))

    def test_verified_primary_beats_fallback_and_preserves_named_dishes(self):
        self.seed([('Broccoli and cheese sauce, frozen','Foundation','100 g'),
                   ('Broccoli, frozen, chopped, unprepared','Foundation','100 g'),
                   ('Broccoli, imported, frozen','Branded','100 ml'),
                   ('Broccoli, frozen, in sauce','Foundation','100 g'),
                   ('Carrots, frozen, unprepared','Foundation','100 g'),
                   ('Blueberries, frozen, unsweetened','SR Legacy','100 g'),
                   ('Carrot, not frozen','Foundation','100 g'),
                   ('Frozen Spinach','Branded','100 g')])
        self.assertEqual(self.hits('brokula smrznuta'),[('usda','5721002')])
        self.assertEqual(self.hits('frozen carrot'),[('usda','5721005')])
        self.assertEqual(self.hits('smrznute borovnice'),[('usda','5721006')])
        self.assertEqual(self.hits('frozen spinach'),[('usda','5721008')])
        self.assertEqual(self.hits('Broccoli and cheese sauce, frozen')[0],('usda','5721001'))
        self.assertEqual(self.hits('smrznuta brokula bez šećera'),[])
