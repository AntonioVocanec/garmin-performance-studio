import sqlite3,tempfile,unittest
from pathlib import Path
from contextlib import closing
from types import SimpleNamespace
from nutrition import dsld_catalog as d
from nutrition.supplement_models import Declaration

class DsldTests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);path=Path(t.name)/'test.sqlite3';self.core=SimpleNamespace(ENV={'DSLD_CATALOG_PATH':str(path)})
        with closing(sqlite3.connect(path)) as db, db:
            db.executescript("""CREATE TABLE metadata(key,value); CREATE TABLE products(id INTEGER PRIMARY KEY,name,brand,barcode,market,updated,serving,form,contents); CREATE TABLE facts(id,serving,name,amount,unit,dv,category); CREATE VIRTUAL TABLE search USING fts5(name,brand,content='products',content_rowid='id');""")
            db.executemany('INSERT INTO metadata VALUES (?,?)',[('schema','1'),('release',d.RELEASE),('source_sha256',d.SOURCE_SHA)])
            db.executemany('INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?)',[(1,'Magnesium glycinate','Synthetic','012345678901','On Market','2026-01-01','2 Capsule(s)','Capsule','60'),(2,'Magnesium glycinate','Synthetic','012345678901','Off Market','2025-01-01','2 Capsule(s)','Capsule','60')]);db.execute("INSERT INTO search(search) VALUES('rebuild')")
            db.executemany('INSERT INTO facts VALUES (?,?,?,?,?,?,?)',[(1,'2 Capsule(s)','Magnesium','100','mg','','mineral'),(1,'2 Capsule(s)','Vitamin C','0','mg','','vitamin'),(1,'2 Capsule(s)','Niacin','25','mg NE','','vitamin'),(1,'1 Capsule(s)','Magnesium','50','mg','','mineral'),(2,'unknown','Magnesium','50','mg','','mineral')])
    def test_search_dated_versions_and_barcode(self):
        self.assertEqual([x['id'] for x in d.search(self.core,'Synthetic magnesium')],['1','2'])
        self.assertEqual([x['id'] for x in d.search(self.core,'0012345678901')],['1','2'])
        self.assertEqual(d.search(self.core,'" OR *'),[])
    def test_preview_keeps_only_exact_serving_and_unknown_unit(self):
        p=d.preview(self.core,1);draft=p['draft'];self.assertEqual(draft['servingSize'],'2');self.assertEqual(draft['unit'],'capsule');self.assertEqual(draft['ingredients'][0]['amount'],'100');self.assertEqual(draft['ingredients'][1]['amount'],'0');self.assertIsNone(draft['ingredients'][2]['amount']);self.assertIsNone(draft['ingredients'][2]['unit']);self.assertIsNone(draft['kcal']);self.assertEqual(len(p['facts']),4);Declaration.model_validate(draft)
        self.assertIsNone(d.preview(self.core,2)['draft'])
