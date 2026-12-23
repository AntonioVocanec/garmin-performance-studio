"""Whole Croatian preparation phrases: preserve cooked/raw states and publisher IDs."""
from contextlib import closing
from pathlib import Path
import sqlite3, tempfile, unittest
from types import SimpleNamespace
from unittest.mock import patch
from nutrition.providers import usda_local_store as store, usda_manual_local as manual

class PreparationCases(unittest.TestCase):
    def setUp(self):
        scope=tempfile.TemporaryDirectory()
        self.addCleanup(scope.cleanup)
        db=Path(scope.name)/'synthetic.sqlite3'
        self.core=SimpleNamespace(ARCHIVE_PATH=Path(scope.name)/'unused',ENV={})
        self.enterContext(patch.object(manual.refresh,'read_active',
            return_value=SimpleNamespace(db_path=db,version='r48-synthetic')))
        self.labels=['Peas, dry','Chickpeas, dry','Pea soup, frozen','Barley flour',
                     'Barley, pearled, dry','Barley, pearled, cooked',
                     'Salmon, Atlantic, raw','Salmon, Atlantic, smoked','Carrots, cooked','Carrot, raw']
        with closing(sqlite3.connect(db)) as con:
            store.initialize(con)
            for i,label in enumerate(self.labels):
                store.put_food(con,dict(fdcId=97004801+i,description=label,dataType='Foundation',
                               foodNutrients=[]),'r48-synthetic')
            store.finish(con)
            con.commit()
    def hits(self,q):
        return [(h['provider'],h['release'],h['sourceId'],h['name']) for h in manual.search(self.core,q,set())]
    def test_existing_preparations_select_same_complete_rows_in_other_cases(self):
        cases=[
            ('kuhanim ječmom','cooked barley','97004806'),('jecmom kuhanim','cooked barley','97004806'),
            ('ječmu kuhanome','cooked barley','97004806'),('kuhanome ječmu','cooked barley','97004806'),
            ('sirovoga lososa','raw salmon','97004807'),('sirovom lososu','raw salmon','97004807'),
            ('sirovim lososom','raw salmon','97004807'),('kuhanom mrkvom','cooked carrot','97004809'),
            ('sirovoj mrkvi','raw carrot','97004810'),('kuhanoj brokuli','cooked broccoli','06.725'),
            ('sirovom ciklom','raw beetroot','06.057'),('kuhanim slanutkom','cooked chickpeas','06.213')]
        for query,control,id_ in cases:
            with self.subTest(query=query):
                expected=self.hits(control)
                self.assertEqual(expected[0][2],id_)
                self.assertEqual(self.hits(query),expected)
    def test_frozen_forms_still_exclude_dry_peas_chickpeas_and_soup(self):
        expected=self.hits('frozen peas')
        self.assertEqual([x[2] for x in expected],['06.027'])
        for q in ('smrznutom grašku','zamrznutoga graška','graška zamrznutoga','smrznuti grašak'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q),expected)
    def test_negative_qualifiers_remain_load_bearing(self):
        for q in ('Brand Q kuhanim ječmom','sirovoga lososa u umaku','kuhanim ječmom bez soli',
                  'nepoznata kuhanim','ječmom kuhanim s mrkvom','sirovoga smrznutoga lososa'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q),[])
