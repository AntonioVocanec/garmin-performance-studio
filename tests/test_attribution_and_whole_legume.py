"""Label identity, commercial text versus a separate food declaration, and qualified legumes."""
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from nutrition.providers import usda_local_store as store, usda_manual_local as manual


class AttributionAndWholeLegume(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        self.db = Path(self.home.name) / 'catalog.sqlite3'
        self.core = SimpleNamespace(ARCHIVE_PATH=self.db, ENV={})
        self.active = patch.object(manual.refresh,'read_active',return_value=SimpleNamespace(db_path=self.db,version='fixture'))
        self.active.start()
        self.addCleanup(self.active.stop)

    def catalogue(self,rows):
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            for i,desc,options in rows:
                store.put_food(db,dict({'fdcId':i,'description':desc,'dataType':'Foundation','foodNutrients':[]},**options),'fixture')
            store.finish(db)
            db.commit()

    def hits(self,q):
        return [(h['provider'],str(h['sourceId'])) for h in manual.search(self.core,q,set())]

    def test_commercial_claim_must_be_separate_from_food_claim(self):
        brand=lambda s:{'dataType':'Branded','_studioBasis':'100 g','brandName':s}
        rows=[
            (9001,'SUGAR FREE KITCHEN CHOCOLATE CANDY',brand('Sugar Free Kitchen')),
            (9002,'SUGAR FREE KITCHEN - CHOCOLATE CANDY',brand('Sugar Free Kitchen')),
            (9003,'SUGAR FREE KITCHEN: CHOCOLATE CANDY',brand('Sugar Free Kitchen')),
            (9004,'SUGAR FREE KITCHEN, CHOCOLATE CANDY',brand('Sugar Free Kitchen')),
            (9005,'CHOCOLATE CANDY, SUGAR FREE',brand('Verified')),
            (9006,'SUGAR-FREE KITCHEN CHOCOLATE CANDY, SUGAR FREE',brand('Sugar Free Kitchen')),
            (9007,'CHOCOLATE CANDY',brand('Sugar Free Kitchen')),
            (9008,'CHOCOLATE CANDY - SUGAR FREE KITCHEN',brand('Sugar Free Kitchen')),
            (9009,'CHOCOLATE CANDY WITH NO ADDED SUGAR',brand('Verified')),
            (9010,'NO ADDED SUGAR KITCHEN CHOCOLATE CANDY',brand('No Added Sugar Kitchen')),
            (9011,'SUGAR FREE, CHOCOLATE CANDY, SUGAR FREE',brand('Sugar Free')),
            (9012,'GLUTEN FREE KITCHEN OAT CRACKERS',brand('Gluten Free Kitchen')),
            (9013,'GLUTEN FREE KITCHEN: OAT CRACKERS',{'dataType':'Branded','_studioBasis':'100 g','brandOwner':'Gluten Free Kitchen'}),
            (9014,'OAT CRACKERS, GLUTEN FREE',brand('Verified')),
            (9015,'GLUTEN-FREE KITCHEN OAT CRACKERS, FREE FROM GLUTEN',brand('Gluten Free Kitchen')),
            (9016,'SUGAR FREE KITCHEN™ CHOCOLATE CANDY',{'dataType':'Branded','_studioBasis':'100 g','brandName':'Sugar free','brandOwner':'Sugar Free Kitchen'}),
            (9017,'SUGAR FREE KITCHEN CHOCOLATE CANDY, SUGAR FREE',{'dataType':'Branded','_studioBasis':'100 g','brandName':'Sugar free','brandOwner':'Sugar Free Kitchen'}),
        ]
        self.catalogue(rows)
        def usda(q):return {i for p,i in self.hits(q) if p=='usda'}
        self.assertEqual(usda('sugar free chocolate candy'),{'9005','9006','9011','9017'})
        self.assertEqual(usda('bez šećera chocolate candy'),{'9005','9006','9011','9017'})
        self.assertEqual(usda('gluten free oat crackers'),{'9014','9015'})
        self.assertEqual(usda('oat crackers without gluten'),{'9014','9015'})
        self.assertEqual(usda('chocolate candy with no added sugar'),{'9009'})
        self.assertNotIn('9005',usda('unrecorded brand sugar free chocolate candy'))
        # Exact token boundary and unrelated overlapping ordinary product/brand name.
        self.assertIn('kitchenette',manual._label_without_mark({'description':'Sugar Free Kitchenette Candy','brandName':'Sugar Free Kitchen'}).lower())
        self.assertEqual(manual._label_without_mark({'description':'Milk chocolate, sugar free','brandName':'Milk'}).lower(),'milk chocolate, sugar free')

    def test_norwegian_qualified_identity(self):
        self.catalogue([(9099, 'Unrelated synthetic oats', {})])
        for query,first in [('canned chickpeas','06.128'),('chick peas canned','06.128'),
                ('garbanzo beans tinned','06.128'),('konzervirani slanutak','06.128'),
                ('uncooked chickpeas','06.091'),('boiled chickpeas','06.213'),
                ('peas frozen','06.027'),('peas, green, canned, drained','06.028')]:
            with self.subTest(query=query):
                self.assertEqual(self.hits(query)[0],('matvaretabellen',first))
        for query in ('canned drained chickpeas','canned Brand-X chickpeas','frozen green peas'):
            with self.subTest(query=query): self.assertEqual(self.hits(query),[])
        for q in ('frozen peas','frozen green peas','peas green'):
            self.assertNotIn(('matvaretabellen','06.075'),self.hits(q))
        # Deliberately requested mixed dish remains independently selectable.
        self.assertEqual(self.hits('Carrot, cauliflower, green beans, peas, frozen')[0],('matvaretabellen','06.075'))

    def test_croatian_frozen_legume_adjective_keeps_whole_food_qualifiers(self):
        self.catalogue([(9612,'Carrot, peas, frozen',{}), (9613,'Chickpeas, frozen',{})])
        for q in ('zamrznuti grašak','grašak zamrznuti','zamrznut grašak','grašak smrznut',
                  'smrznuti grasak', 'frozen peas'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q), [('matvaretabellen','06.027')])
        self.assertEqual(self.hits('zamrznuti slanutak'), [('usda','9613')])
        for q in ('zamrznuti žuti grašak','zamrznuti grašak sa slaninom','boiled and frozen peas'):
            with self.subTest(q=q):
                self.assertEqual(self.hits(q), [])
        self.assertEqual(self.hits('Carrot, peas, frozen')[0],('usda','9612'))

    def test_usda_first_for_the_same_qualified_identity_and_state(self):
        self.catalogue([
            (9101,'Chickpeas (garbanzo beans, bengal gram), mature seeds, canned, drained solids',{}),
            (9102,'Garbanzo beans, uncooked',{}),
            (9103,'Green peas, frozen, unprepared',{}),
            (9104,'Carrot, green beans, peas, frozen',{}),
            (9105,'Peas, yellow, frozen',{}),
            (9106,'Chickpea puree, canned',{}),
            (9107,'Chickpeas, with carrots, canned',{}),
            (9108,'Chickpeas, canned',{'discontinuedDate':'2020-01-01'}),
            (9109,'Chickpeas, canned',{'dataType':'Branded','_studioBasis':'100 ml'}),
        ])
        for q,ids in [('canned chickpeas',{'9101'}),('tinned garbanzo beans',{'9101'}),
                      ('drained chickpeas',{'9101'}),('chickpeas uncooked',{'9102'}),
                      ('frozen green peas',{'9103'}),('frozen yellow peas',{'9105'})]:
            with self.subTest(q=q):
                self.assertEqual(set(self.hits(q)),{('usda',i) for i in ids})
        self.assertNotIn(('usda','9101'),self.hits('chickpeas frozen'))
        # Raw cannot become a cooked dish just because it has an earlier raw ingredient.
        self.assertNotIn(('usda','9101'),self.hits('raw cooked chickpeas'))
