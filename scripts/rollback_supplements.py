"""Restore v18 compatibility while preserving all additive supplement tables and rows.

Stop the owning dashboard process first. Keep a consistent backup of the current
database before changing its version. Migration 19 validates and reuses the tables.
"""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3


def downgrade(db):
    db.execute('BEGIN EXCLUSIVE')
    if db.execute('PRAGMA user_version').fetchone()[0] != 19:
        raise ValueError('Expected archive version 19')
    db.execute('PRAGMA user_version=18')
    if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or db.execute('PRAGMA foreign_key_check').fetchone():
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
