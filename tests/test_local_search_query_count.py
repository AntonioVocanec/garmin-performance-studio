"""Regression: an unfiltered local FTS query keeps rank/identity and bounded read count."""
import sqlite3
import unittest
from contextlib import closing
from nutrition.providers import usda_local_store as store


class SearchFetchesCompleteRankedRows(unittest.TestCase):
    def test_limit_mixed_types_ties_complete_results_without_per_hit_queries(self):
        with closing(sqlite3.connect(':memory:')) as db:
            store.initialize(db)
            for i in range(125):
                store.put_food(db, dict(fdcId=123000+i,
                    description='Peas, frozen' if i%4 else 'Peas and carrots, cooked',
                    dataType=('SR Legacy','Foundation','Branded')[i%3],
                    foodNutrients=[dict(nutrient=dict(id=1003,unitName='g'),amount=i%13)]),
                    'synthetic-1' if i%3 else 'synthetic-2')
            store.finish(db)
            for bound in (1, 60, 110):
                for types in (None, ('Foundation','SR Legacy'), ('Branded',)):
                    with self.subTest(bound=bound,types=types):
                        expr='{description brand} : ("pea"*)'
                        if types:
                            expr+=' AND kind : ('+' OR '.join(store.KINDS[t] for t in types)+')'
                        identities=[i for (i,) in db.execute(
                            'SELECT rowid FROM foods_fts WHERE foods_fts MATCH ? ORDER BY rank LIMIT ?',
                            (expr,min(100,bound)))]
                        expected=[store.get_food(db,i) for i in identities]
                        statements=[]
                        db.set_trace_callback(statements.append)
                        try:
                            result=store.search(db,'pea',bound,data_types=types)
                        finally:
                            db.set_trace_callback(None)
                        self.assertEqual(result,expected)
                        # FTS internals may issue their own statements. App must not do per-row SELECTs.
                        selects=[q for q in statements if q.strip().upper().startswith('SELECT')
                                 and 'FOODS' in q.upper() and 'FOODS_FTS_' not in q.upper()]
                        self.assertEqual(len(selects),1,selects)

    def test_orphaned_index_identity_is_not_silently_removed(self):
        with closing(sqlite3.connect(':memory:')) as db:
            store.initialize(db)
            store.put_food(db,dict(fdcId=1,description='Peas',dataType='Foundation',foodNutrients=[]),'r')
            store.finish(db)
            db.execute("INSERT INTO foods_fts(rowid,description,brand,kind) VALUES(99,'Vanished','','foundation')")
            self.assertEqual(store.search(db,'Vanished'),[None])


    def test_bad_declaration_identity_is_still_rejected(self):
        with closing(sqlite3.connect(':memory:')) as db:
            store.initialize(db)
            for i,label in ((1,'Peas'),(2,'Beans')):
                store.put_food(db,dict(fdcId=i,description=label,dataType='Foundation',foodNutrients=[]),'r')
            db.execute('UPDATE foods SET detail=(SELECT detail FROM foods WHERE fdc_id=2) WHERE fdc_id=1')
            store.finish(db)
            with self.assertRaisesRegex(ValueError,'identity mismatch'):
                store.search(db,'Peas')
