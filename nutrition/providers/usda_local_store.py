"""Private staging writer and read-only reader for the public FoodData Central snapshot.

No network, user records, or API keys. Only the publisher can switch generations.
The same FDC ID identifies one complete provider declaration; never merge by brand,
similar name, or barcode. Dates, source basis and nutrient units travel with it.
"""
import json
from pathlib import Path
import re
import sqlite3
import zlib

SCHEMA_VERSION = 1
KINDS = {'Foundation': 'foundation', 'SR Legacy': 'srlegacy', 'Branded': 'branded'}
_MAX_DETAIL = 2 * 1024 * 1024


def initialize(conn):
    """Only call on a new private candidate file, not active/writable application data."""
    if conn.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone():
        raise ValueError('catalog destination must be empty')
    conn.executescript("""
        CREATE TABLE catalog_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO catalog_meta VALUES ('state','building');
        CREATE TABLE foods(
          fdc_id INTEGER PRIMARY KEY CHECK(fdc_id>0),
          data_type TEXT NOT NULL CHECK(data_type IN ('Foundation','SR Legacy','Branded')),
          description TEXT NOT NULL, brand TEXT NOT NULL, release TEXT NOT NULL, detail BLOB NOT NULL
        );
        CREATE VIRTUAL TABLE foods_fts USING fts5(description,brand,kind,
          content='', tokenize='unicode61 remove_diacritics 2');
        PRAGMA user_version=1;
    """)


def put_food(conn, compact_detail_dict, release):
    d = compact_detail_dict
    if not isinstance(d, dict) or type(d.get('fdcId')) is not int or not (0 < d['fdcId'] < 2**63):
        raise ValueError('invalid FDC identity')
    if not isinstance(d.get('description'), str) or not d['description'].strip() or d.get('dataType') not in KINDS:
        raise ValueError('invalid FDC type or description')
    if not isinstance(release, str) or not 1 <= len(release.strip()) <= 256:
        raise ValueError('invalid FDC release')
    if not isinstance(d.get('foodNutrients'), list):
        raise ValueError('missing USDA observations')
    brand = ' '.join(dict.fromkeys(x.strip() for x in (d.get('brandName'), d.get('brandOwner'))
                                   if isinstance(x,str) and x.strip()))
    blob = json.dumps(d, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf-8')
    if len(blob)>_MAX_DETAIL:
        raise ValueError('unexpectedly large FDC detail')
    # No INSERT OR REPLACE: conflicting release archives cannot silently clobber any record.
    conn.execute('INSERT INTO foods VALUES(?,?,?,?,?,?)',
                 (d['fdcId'], d['dataType'], d['description'], brand, release, zlib.compress(blob, 1)))


def finish(conn):
    if conn.execute("SELECT value FROM catalog_meta WHERE key='state'").fetchone()[0] != 'building':
        raise ValueError('catalog not under construction')
    if not conn.execute('SELECT 1 FROM foods LIMIT 1').fetchone():
        raise ValueError('empty catalog')
    conn.execute("""INSERT INTO foods_fts(rowid,description,brand,kind)
        SELECT fdc_id,description,brand,CASE data_type WHEN 'Foundation' THEN 'foundation'
            WHEN 'SR Legacy' THEN 'srlegacy' ELSE 'branded' END FROM foods""")
    conn.execute("INSERT INTO foods_fts(foods_fts) VALUES('optimize')")
    conn.execute("INSERT INTO foods_fts(foods_fts) VALUES('integrity-check')")
    # Guard accidental writes made through a still-open staging writer after the index was built.
    for event in ('INSERT','UPDATE','DELETE'):
        conn.execute(f"""CREATE TRIGGER foods_sealed_{event} BEFORE {event} ON foods
            BEGIN SELECT RAISE(ABORT,'catalog is sealed'); END""")
    conn.execute("UPDATE catalog_meta SET value='ready' WHERE key='state'")


def open_readonly(path):
    uri = Path(path).resolve().as_uri() + '?mode=ro&immutable=1'
    conn = sqlite3.connect(uri, uri=True)
    try:
        conn.execute('PRAGMA query_only=ON')
        if conn.execute('PRAGMA user_version').fetchone()[0] != SCHEMA_VERSION:
            raise ValueError('unsupported USDA catalog version')
        row=conn.execute("SELECT value FROM catalog_meta WHERE key='state'").fetchone()
        if not row or row[0] != 'ready':
            raise ValueError('unfinished USDA catalog')
        return conn
    except BaseException:
        conn.close()
        raise


def _decode(row):
    if row is None:
        return None
    unpacker=zlib.decompressobj()
    raw=unpacker.decompress(row[2], _MAX_DETAIL+1)
    if len(raw)>_MAX_DETAIL or not unpacker.eof or unpacker.unused_data:
        raise ValueError('invalid local catalog record')
    obj=json.loads(raw)
    if obj.get('fdcId') != row[0]:
        raise ValueError('catalog identity mismatch')
    obj['_catalogRelease']=row[1]
    return obj


def get_food(conn, fdc_id):
    """Read from the exact selected generation, not a network lookup by name."""
    if type(fdc_id) is not int or not 0 < fdc_id < 2**63:
        return None
    return _decode(conn.execute('SELECT fdc_id,release,detail FROM foods WHERE fdc_id=?',(fdc_id,)).fetchone())


def search(conn, term, limit=60, *, data_types=None, accept_label=None, accept_record=None):
    if not isinstance(term, str) or len(term)>150 or type(limit) is not int or limit<1:
        return []
    tokens=re.findall(r'[^\W_]+',term,flags=re.UNICODE)
    if not tokens or len(tokens)>32:
        return []
    # Only ordinary text tokens enter MATCH; never execute operators/punctuation supplied by a user.
    expr='{description brand} : (' + ' AND '.join('"'+s+'"*' for s in tokens) + ')'
    if data_types is not None:
        kinds=[KINDS[x] for x in data_types]
        if not kinds:
            return []
        expr+=' AND kind : ('+' OR '.join(kinds)+')'
    if accept_label is None and accept_record is None:
        # Keep FTS rank/limit and immutable generation; fetch declarations in the same cursor.
        # LEFT JOIN preserves get_food's None for an orphaned FTS identity.
        cur=conn.execute("""SELECT f.fdc_id, f.release, f.detail FROM foods_fts LEFT JOIN foods AS f
            ON f.fdc_id=foods_fts.rowid WHERE foods_fts MATCH ? ORDER BY rank LIMIT ?""",
            (expr,min(100,limit)))
        try:
            return [_decode(row) if row[0] is not None else None for row in cur]
        finally:
            cur.close()
    # The limit is a result limit, not a limit on mostly unrelated text hits.
    # Stream ranked identities/labels; inflate a declaration only for a candidate
    # passing the subject check. Never load a full Branded result set into memory.
    cur=conn.execute("""SELECT f.fdc_id, f.description FROM foods_fts JOIN foods AS f
        ON foods_fts.rowid=f.fdc_id WHERE foods_fts MATCH ? ORDER BY rank""",(expr,))
    rows=[]
    try:
        for ident, label in cur:
            if accept_label is not None and not accept_label(label):
                continue
            record=get_food(conn,ident)
            if accept_record is None or accept_record(record):
                rows.append(record)
                if len(rows)>=min(100,limit):
                    break
    finally:
        cur.close()
    return rows
