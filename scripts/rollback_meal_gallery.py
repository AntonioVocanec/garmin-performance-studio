"""Convert a stopped schema-18 database to 17, retaining all newer diary data.

Run after copying the current database with sqlite backup and stopping the service.
The old app can operate on the first photograph. Migration 18 restores the others.
"""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3


def downgrade(db):
    db.execute('BEGIN EXCLUSIVE')
    if db.execute('PRAGMA user_version').fetchone()[0] != 18:
        raise ValueError('Expected archive version 18')
    db.execute('ALTER TABLE nutrition_meal_photos RENAME TO meal_photos_rollback_v18')
    db.execute("""CREATE TABLE nutrition_meal_photos (
        entry_date TEXT NOT NULL, meal TEXT NOT NULL, photo_id TEXT NOT NULL UNIQUE,
        jpeg BLOB NOT NULL, PRIMARY KEY(entry_date,meal))""")
    db.execute("""INSERT INTO nutrition_meal_photos
        SELECT entry_date,meal,photo_id,jpeg FROM meal_photos_rollback_v18 AS p
        WHERE position=(SELECT min(position) FROM meal_photos_rollback_v18
                        WHERE entry_date=p.entry_date AND meal=p.meal)""")
    db.execute('''CREATE TABLE meal_photo_first_metadata_v18 AS SELECT photo_id,position,created_at
        FROM meal_photos_rollback_v18 WHERE photo_id IN (SELECT photo_id FROM nutrition_meal_photos)''')
    db.execute('DELETE FROM meal_photos_rollback_v18 WHERE photo_id IN (SELECT photo_id FROM nutrition_meal_photos)')
    db.execute('PRAGMA user_version=17')
    if db.execute('PRAGMA integrity_check').fetchall()!=[('ok',)] or db.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('Database integrity check failed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    parser.add_argument('backup', type=Path)
    args = parser.parse_args()
    with closing(sqlite3.connect(args.database.resolve().as_uri()+'?mode=rw',uri=True)) as db:
        with args.backup.open('xb'):
            pass
        with closing(sqlite3.connect(args.backup)) as copy:
            db.backup(copy)
        with db:
            downgrade(db)
