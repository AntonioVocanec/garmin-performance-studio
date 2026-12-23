"""Search counts only micronutrients the existing food declaration can represent."""
from contextlib import closing
from decimal import Decimal
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from nutrition.providers import usda_local_branded as branded, usda_local_store as store, usda_manual_local as local
from nutrition.providers.usda import MICRO_IDS, food_from_usda


class LocalMicronutrientCountPrecision(unittest.TestCase):
    def test_registered_source_identity_and_coverage_match_its_declaration(self):
        cases = [
            ([(1178, 'Vitamin B-12', 0.0004, 'MG')], {}),
            ([(1178, 'Vitamin B-12', 0, 'MG')], {'Vitamin B-12': ('0', 'mg')}),
            ([(1178, 'Vitamin B-12', 0.0004, 'MG'), (1178, 'Vitamin B-12', 0.4, 'UG')],
             {'Vitamin B-12': ('0.4', 'ug')}),
            ([(1178, 'Vitamin B-12', 0.0005, 'MG')], {'Vitamin B-12': ('0.001', 'mg')}),
            ([(1178, 'Vitamin B-12', 0.0004, 'MG'), (1178, 'Vitamin B-12', 0.5, 'UG')], {}),
            ([(1178, 'Vitamin B-12', 0.0004, 'MG'), (1087, 'Calcium, Ca', 12, 'MG')],
             {'Calcium, Ca': ('12', 'mg')}),
            ([], {}),
        ]
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        database = root / 'food.sqlite3'
        with closing(sqlite3.connect(database)) as conn:
            store.initialize(conn)
            for i, (observations, _) in enumerate(cases):
                row = dict(fdcId=97106200+i, description='Orange juice, fresh', brandOwner='QA scale '+str(i),
                           dataType='Branded', servingSize=25, servingSizeUnit='g',
                           foodNutrients=[dict(nutrient=dict(id=n, name=label, unitName=unit), amount=value)
                                          for n, label, value, unit in observations])
                store.put_food(conn, branded.compact_food(row), 'qa-r62')
            store.finish(conn)
            conn.commit()
        self.enterContext(patch.object(local.refresh, 'read_active',
                                       return_value=SimpleNamespace(db_path=database, version='pinned')))
        core = SimpleNamespace(ARCHIVE_PATH=root/'unused', ENV={})
        for query in ('sokom od naranče', 'orange juice'):
            hits = local.search(core, query, MICRO_IDS)
            self.assertEqual({int(hit['sourceId'])-97106200 for hit in hits}, set(range(len(cases))))
            for hit in hits:
                with self.subTest(id=hit['sourceId'], query=query):
                    obs, want = cases[int(hit['sourceId'])-97106200]
                    result = local.preview(core, int(hit['sourceId']), hit['release'], food_from_usda)
                    self.assertEqual((hit['provider'], hit['release'], result['sourceId'],
                                      result['nutritionData']['usda']['catalogRelease']),
                                     ('usda', 'pinned', hit['sourceId'], 'qa-r62'))
                    self.assertEqual([(o['nutrientId'], o['unit'], Decimal(o['value']))
                                      for o in result['nutritionData']['originalValues']],
                                     [(str(n), u, Decimal(str(v))) for n, _, v, u in obs])
                    self.assertEqual(result['micronutrients'], {k: {'value': v, 'unit': u}
                                                               for k, (v, u) in want.items()})
                    self.assertEqual(hit['micronutrientCount'], len(want))
