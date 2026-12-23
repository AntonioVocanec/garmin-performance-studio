"""The canned salmon query targets salmon, not the raw fish or a fish cake."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from nutrition.providers import usda_local_store as store, usda_manual_local as local
from nutrition.providers.usda import MICRO_IDS, food_from_usda


class CannedSalmonIdentity(unittest.TestCase):
    def test_exact_croatian_phrase_selects_same_declaration_as_english(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        database = root / 'food.sqlite3'
        records = [(97106220, 'Canned salmon, drained', 129),
                   (97106221, 'Salmon, Atlantic, raw', 197), (97106222, 'Salmon, Atlantic, smoked', 115)]
        def row(id_, label, energy):
            return dict(fdcId=id_, description=label, dataType='Foundation', _studioBasis='100 g',
                        foodNutrients=[dict(nutrient=dict(id=1008, name='Energy', unitName='KCAL'), amount=energy)])
        with closing(sqlite3.connect(database)) as conn:
            store.initialize(conn)
            for record in records:
                store.put_food(conn, row(*record), 'qa-r62')
            store.finish(conn)
            conn.commit()
        self.enterContext(patch.object(local.refresh, 'read_active',
                                       return_value=SimpleNamespace(db_path=database, version='pinned')))
        core = SimpleNamespace(ARCHIVE_PATH=root/'unused', ENV={})
        english = local.search(core, 'canned salmon', MICRO_IDS)
        croatian = local.search(core, 'losos iz konzerve', MICRO_IDS)
        self.assertEqual([(h['provider'], h['sourceId'], h['release'], h['name']) for h in english],
                         [('usda', '97106220', 'pinned', 'Canned salmon, drained')])
        self.assertEqual(croatian, english)
        food = local.preview(core, int(croatian[0]['sourceId']), croatian[0]['release'], food_from_usda)
        self.assertEqual((food['nutrients']['kcal'], food['nutritionData']['usda']['description'],
                          food['nutritionData']['usda']['catalogRelease']), ('129', records[0][1], 'qa-r62'))
        self.assertEqual(local.search(core, 'NepostojećiBrend losos iz konzerve', MICRO_IDS), [])
        second = root / 'cake-control.sqlite3'
        with closing(sqlite3.connect(second)) as conn:
            store.initialize(conn)
            for record in [*records, (97106223, 'Fish cake, with canned salmon', 250)]:
                store.put_food(conn, row(*record), 'qa-r62-control')
            store.finish(conn)
            conn.commit()
        # A separate sealed generation; never mutate the original source archive.
        with patch.object(local.refresh, 'read_active', return_value=SimpleNamespace(db_path=second, version='v2')):
            self.assertEqual([x['sourceId'] for x in local.search(core, 'losos iz konzerve', MICRO_IDS)], ['97106220'])
