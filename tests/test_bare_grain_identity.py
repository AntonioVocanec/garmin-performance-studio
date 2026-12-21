"""Whole grain is not flour. Keep explicit products, preparation and publishers distinct."""
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from nutrition.providers import usda_manual_local as manual, usda_local_store as store

class BareGrainIdentity(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        self.db=root/'synthetic.sqlite3'
        self.core=SimpleNamespace(ARCHIVE_PATH=root/'unused', ENV={})
        self.enterContext(patch.object(manual.refresh,'read_active',return_value=SimpleNamespace(db_path=self.db,version='sealed')))

    def seed(self,*rows):
        with closing(sqlite3.connect(self.db)) as db:
            store.initialize(db)
            for i,(name,kind,brand,basis) in enumerate(rows,7001):
                store.put_food(db,dict(fdcId=i,description=name,dataType=kind,brandName=brand,_studioBasis=basis,foodNutrients=[]),'fixture')
            store.finish(db)
            db.commit()

    def hits(self,q):
        return [(r['provider'],str(r['sourceId'])) for r in manual.search(self.core,q,set())]

    def test_croatian_grain_head_is_anchored_and_state_is_never_guessed(self):
        self.seed(('Barley flour','Foundation','','100 g'),('Quinoa, dry','Foundation','','100 g'),
                  ('Buckwheat, groats, raw','SR Legacy','','100 g'),('Quinoa, cooked with salsa','Foundation','','100 g'))
        for native,en in [('ječam','barley'),('JECAM','barley'),('heljda','buckwheat'),
                          ('kvinoja','quinoa'),('sirova kvinoja','raw quinoa'),('KVINOJA SIROVA','raw quinoa'),
                          ('kuhana kvinoja','cooked quinoa'),('kvinoja kuhana','cooked quinoa')]:
            self.assertTrue(self.hits(en),en)
            self.assertEqual(self.hits(native),self.hits(en),native)
        self.assertEqual(self.hits('sirova kvinoja'),[('usda','7002')])
        self.assertEqual(self.hits('kuhana kvinoja')[0],('matvaretabellen','06.616'))
        for q in ('Brand Z kvinoja','kvinoja umak','kvinoja brašno','kvinoja pahuljice','kvinoja steamed'):
            self.assertNotIn(('usda','7002'),self.hits(q),q)
            self.assertNotIn(('matvaretabellen','06.616'),self.hits(q),q)

    def test_hr_grain_state_inflections_match_the_same_source_not_a_derivative(self):
        self.seed(('Quinoa, dry','Foundation','','100 g'),('Quinoa, cooked','SR Legacy','','100 g'),
                  ('Barley, uncooked','Foundation','','100 g'),('Pearled barley, cooked','Foundation','','100 g'),
                  ('Buckwheat, groats, raw','SR Legacy','','100 g'),('Quinoa flour dry','Branded','Brand Z','100 g'),
                  ('Dehydrated quinoa meal','Branded','Brand Z','100 g'),
                  ('Quinoa, cooked, uncooked','Foundation','','100 g'),('Barley sauce, cooked','Foundation','','100 g'))
        groups=[('kvinoja',('suha','nekuhana','sirova'),'quinoa','raw',7001),
                ('kvinoja',('kuhana',),'quinoa','cooked',7002),
                ('ječam',('suh','suhi','nekuhan','sirov','sirovi'),'barley','raw',7003),
                ('ječam',('kuhan','kuhani'),'barley','cooked',7004),
                ('heljda',('suha','nekuhana'),'buckwheat','raw',7005)]
        for noun,terms,en,state,expected in groups:
            hits=self.hits(state+' '+en)
            self.assertEqual(hits,[('usda',str(expected))])
            for term in terms:
                for query in (term+' '+noun,noun+' '+term,term.upper()+' '+noun.upper()):
                    self.assertEqual(self.hits(query),hits,query)
        for q in ('Brand Z suha kvinoja','kvinoja sirova kuhana','kuhan ječam s povrćem','sušena kvinoja',
                  'kvinoja brašno','kvinoja suha brašno','dehidrirana kvinoja','ne kuhana kvinoja'):
            self.assertFalse(any(h in self.hits(q) for h in [('usda', str(i)) for i in range(7001,7006)]),q)
        self.assertIn(('usda','7006'),self.hits('Brand Z quinoa flour'))
        self.assertNotIn(('usda','7008'),self.hits('suha kvinoja'))

    def test_hr_raw_grain_falls_back_when_primary_has_only_flour_or_cooked(self):
        # Create a second immutable generation rather than modifying a published fixture.
        self.seed(('Quinoa flour dry','Foundation','','100 g'),('Quinoa, cooked','Foundation','','100 g'))
        self.assertEqual(self.hits('suha kvinoja'),self.hits('raw quinoa'))
        self.assertEqual(self.hits('nekuhana kvinoja')[0],('matvaretabellen','06.615'))

    def test_derivatives_do_not_hide_whole_norwegian_grain(self):
        self.seed(('Quinoa flour','Foundation','','100 g'),('Quinoa, flour, whole grain','SR Legacy','','100 g'),
                  ('Quinoa, cooked with tomato sauce','Foundation','','100 g'),('Quinoa Drink','Branded','Brand Z','100 ml'))
        hits=self.hits(' QUINOA ')
        self.assertIn(hits[0],[('matvaretabellen','06.615'),('matvaretabellen','06.616')])
        self.assertEqual({'matvaretabellen'},{p for p,_ in hits})
        self.assertNotIn(('matvaretabellen','05.527'),hits)
        self.assertIn(('usda','7001'),self.hits('quinoa flour'))
        self.assertIn(('usda','7002'),self.hits('Quinoa, flour, whole grain'))
        self.assertEqual([('matvaretabellen','06.616')],self.hits('Quinoa, cooked')[:1])
        for q in ('Quinoa, uncooked','raw quinoa','Quinoa dry'):
            self.assertEqual([('matvaretabellen','06.615')],self.hits(q)[:1])
            self.assertNotIn(('usda','7003'),self.hits(q))

    def test_real_usda_plain_grain_precedes_secondary_without_source_mixing(self):
        self.seed(('Quinoa flour','Foundation','','100 g'),('Quinoa, uncooked','Foundation','','100 g'),
                  ('Quinoa, cooked','SR Legacy','','100 g'),('Quinoa flour dry','Branded','Acme','100 g'),
                  ('Quinoa, flakes','SR Legacy','','100 g'),('Crackers with quinoa','Foundation','','100 g'),
                  ('Organic red quinoa','Foundation','','100 g'),('Quinoa, flour, organic','Foundation','','100 g'))
        self.assertEqual(set(self.hits('quinoa')),{('usda','7002'),('usda','7003'),('usda','7007')})
        self.assertIn(('usda','7003'),self.hits('Quinoa, cooked'))
        self.assertIn(('usda','7004'),self.hits('Acme quinoa flour'))
        self.assertIn(('usda','7005'),self.hits('Quinoa, flakes'))
        self.assertNotIn(('usda','7002'),self.hits('crackers without quinoa'))

    def test_no_whole_row_never_invents_one_or_uses_volume_or_flour(self):
        self.seed(('Quinoa flour','Foundation','','100 g'),('Quinoa drink','Branded','Volume Foods','100 ml'))
        with patch.object(manual.no,'catalogue',return_value=({}, {}, [('05.527','quinoa flour',set(),set(),{'foodName':'Quinoa flour'})])):
            self.assertEqual([],self.hits('quinoa'))
            self.assertIn(('usda','7001'),self.hits('quinoa flour'))

    def test_policy_is_scoped_to_the_bare_grain_and_preserves_known_foods(self):
        self.seed(('Unrelated thing','Foundation','','100 g'))
        self.assertEqual(('matvaretabellen','05.527'),self.hits('quinoa flour')[0])
        self.assertEqual(('matvaretabellen','02.040'),self.hits('boiled egg yolks')[0])
        self.assertNotIn(('matvaretabellen','06.615'),self.hits('not-a-brand quinoa granola'))
        self.assertEqual(('matvaretabellen','05.003'),self.hits('rolled oats')[0])

    def test_published_plain_buckwheat_and_barley_before_flour(self):
        self.seed(('Barley flour','Foundation','','100 g'),('Organic buckwheat flakes','SR Legacy','','100 g'))
        for term,good,bad in [('buckwheat',{'05.231'},{'05.132','05.529'}),('barley',{'05.001','05.447','05.443'},{'05.002','10.172'})]:
            hits=self.hits(term)
            self.assertTrue(hits and hits[0][1] in good,(term,hits))
            self.assertTrue(all(source=='matvaretabellen' and i not in bad for source,i in hits))
        self.assertIn(('usda','7001'),self.hits('Barley flour'))
        self.assertIn(('usda','7002'),self.hits('Organic buckwheat flakes'))
        self.assertEqual(self.hits('buckwheat flour')[0],('matvaretabellen','05.132'))

    def test_single_croatian_grain_state_alias_preserves_meaning_and_qualifiers(self):
        self.seed(('Quinoa, cooked with tomato sauce','Foundation','','100 g'),('Quinoa, red, uncooked','Foundation','','100 g'),
                  ('Quinoa flour dry','Branded','Brand Z','100 g'),('Quinoa drink','Branded','Brand A','100 ml'))
        for q in ('sirova quinoa','quinoa sirova','SIROVI quinoa','raw quinoa','Quinoa dry'):
            self.assertEqual(self.hits(q),[('usda','7002')],q)
        for q in ('quinoa kuhana','kuhana quinoa','kuhano quinoa'):
            self.assertEqual(self.hits(q)[0],('matvaretabellen','06.616'),q)
            self.assertNotIn(('usda','7001'),self.hits(q))
        # The publisher says cooked, not specifically boiled or steamed.
        self.assertNotIn(('matvaretabellen','06.616'),self.hits('quinoa boiled'))
        self.assertNotIn(('usda','7001'),self.hits('quinoa boiled'))
        self.assertIn(('usda','7003'),self.hits('Brand Z quinoa flour'))
        for q in ('Brand A quinoa drink','no such brand quinoa','quinoa cooked with salsa','without raw quinoa'):
            self.assertNotIn(('usda','7002'),self.hits(q),q)
        self.assertNotIn(('usda','7004'),self.hits('quinoa drink'))

    def test_primary_whole_grain_wins_and_composite_must_not_look_whole(self):
        self.seed(('Barley, hulled','Foundation','','100 g'),('Pearled barley, cooked','SR Legacy','','100 g'),
                  ('Barley sauce, cooked','Foundation','','100 g'),('Buckwheat, groats, raw','Foundation','','100 g'),
                  ('Buckwheat breakfast flakes','Branded','Brand Z','100 g'),('Buckwheat drink','Branded','Brand A','100 ml'))
        self.assertEqual(set(self.hits('barley')),{('usda','7001'),('usda','7002')})
        self.assertEqual(self.hits('kuhani barley'),[('usda','7002')])
        self.assertEqual(self.hits('buckwheat'),[('usda','7004')])
        self.assertEqual(self.hits('sirova buckwheat'),[('usda','7004')])
        self.assertIn(('usda','7005'),self.hits('Brand Z buckwheat breakfast flakes'))
