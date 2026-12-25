"""Build a separate, read-only searchable NIH DSLD catalogue from the verified CSV ZIP."""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3
import zipfile


def clean_barcode(value):
    value = re.sub(r'[\s-]+', '', value.strip())
    return value if re.fullmatch(r'(?:[0-9]{8}|[0-9]{12,14})', value) else ''


def entries(z, prefix):
    for name in sorted(v for v in z.namelist() if re.fullmatch(r'[^/]+/'+prefix+r'_\d+\.csv', v)):
        with z.open(name) as raw, io.TextIOWrapper(raw, encoding='utf-8-sig', newline='') as stream:
            yield from csv.DictReader(stream)


def build(archive, target, manifest):
    if target.exists() or target.is_symlink():
        raise ValueError('Refusing to overwrite an existing index')
    with archive.open('rb') as raw:
        digest = hashlib.file_digest(raw, 'sha256').hexdigest()
    if digest != manifest['sha256']:
        raise ValueError('Source ZIP hash mismatch')
    db = sqlite3.connect(target)
    try:
        db.executescript("""PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;
         CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
         CREATE TABLE products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,brand TEXT NOT NULL,barcode TEXT NOT NULL,
            market TEXT NOT NULL,updated TEXT NOT NULL,serving TEXT NOT NULL,form TEXT NOT NULL,contents TEXT NOT NULL);
         CREATE TABLE facts(id INTEGER NOT NULL REFERENCES products(id),serving TEXT NOT NULL,name TEXT NOT NULL,
            amount TEXT NOT NULL,unit TEXT NOT NULL,dv TEXT NOT NULL,category TEXT NOT NULL);
         CREATE VIRTUAL TABLE search USING fts5(name,brand,content='products',content_rowid='id',tokenize='unicode61 remove_diacritics 2');
        """)
        db.execute('PRAGMA foreign_keys=ON')
        with zipfile.ZipFile(archive) as z:
            def products():
                for r in entries(z,'ProductOverview'):
                    yield (int(r['DSLD ID']),r['Product Name'],r['Brand Name'],clean_barcode(r['Bar Code']),r['Market Status'],r['Date Entered into DSLD'],r['Serving Size'],r['Supplement Form [LanguaL]'],r['Net Contents'])
            db.executemany('INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?)',products())
            count=db.execute('SELECT count(*) FROM products').fetchone()[0]
            if count!=manifest['labels']:raise ValueError('Unexpected label count')
            def facts():
                for r in entries(z,'DietarySupplementFacts'):
                    yield (int(r['DSLD ID']),r['Serving Size'],r['Ingredient'],r['Amount Per Serving'],r['Amount Per Serving Unit'],r['% Daily Value per Serving'],r['DSLD Ingredient Categories'])
            db.executemany('INSERT INTO facts VALUES (?,?,?,?,?,?,?)',facts())
        db.executescript("CREATE INDEX product_barcode ON products(barcode); CREATE INDEX facts_product ON facts(id); INSERT INTO search(search) VALUES('rebuild');")
        n=db.execute('SELECT count(*) FROM facts').fetchone()[0]
        db.executemany('INSERT INTO metadata VALUES (?,?)', [('schema','1'),('release','2026-01-16'),('source_sha256',digest),('labels',str(count)),('facts',str(n))]);db.commit()
        if db.execute('PRAGMA quick_check').fetchone()[0]!='ok' or db.execute('PRAGMA foreign_key_check').fetchone():raise ValueError('Invalid index')
        print(json.dumps({'labels':count,'facts':n,'bytes':target.stat().st_size},ensure_ascii=False))
    finally:db.close()


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('source',type=Path);p.add_argument('target',type=Path);a=p.parse_args()
    build(a.source/'DSLD-full-database-CSV.zip',a.target,json.loads((a.source/'manifest.json').read_text(encoding='utf-8')))
