import datetime as dt
import json
import sqlite3
import shutil
import zipfile
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import server as core


class BackupIdentityTests(unittest.TestCase):
    def assert_distinct_recovery_points(self, instants):
        # Europe/Zagreb 02:15 occurs twice at the end of DST. Windows can
        # also report an identical clock tick to simultaneous backup launches.
        real_datetime = dt.datetime
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            db = folder / 'synthetic.sqlite3'
            snapshots = folder / 'backups'
            purpose = db.with_name(db.name + '-run-purpose.json')
            with patch.object(core, 'ARCHIVE_PATH', db), patch.object(core, 'BACKUP_DIR', snapshots), patch.object(core, '_archive_schema_ready', False):
                core.initialize_archive()
                def save(instant, effort, choice):
                    with closing(sqlite3.connect(db)) as conn:
                        conn.execute('insert or replace into activity_reviews(activity_id,manual_rpe) values (?,?)', ('R52-only', effort))
                        conn.commit()
                    purpose.write_text(json.dumps({'version':1,'choices':{'2026-10-25/520001':choice}}), encoding='utf-8')
                    archive = db.with_name(db.name+'-run-data');archive.mkdir(exist_ok=True)
                    (archive/'expectations.json').write_text(json.dumps({'syntheticEffort':effort}),encoding='utf-8')
                    class Clock(real_datetime):
                        @classmethod
                        def now(cls, tz=None):
                            actual=real_datetime.fromisoformat(instant)
                            return actual.astimezone(tz) if tz else actual.replace(tzinfo=None)
                    with patch.object(core,'datetime',Clock):
                        return core.backup_archive()
                first = save(instants[0], 3, 'easy')
                second = save(instants[1], 7, 'tempo')
                self.assertNotEqual(first, second, 'a successful backup reused the path of a previous recovery point')
                self.assertEqual(len(list(snapshots.glob('garmin-dashboard-*.sqlite3'))), 2)
                for out,expected,choice in ((first,3,'easy'),(second,7,'tempo')):
                    restore=folder/('restore-'+str(expected));restore.mkdir();restored=restore/'garmin-dashboard.sqlite3';shutil.copyfile(out,restored)
                    with zipfile.ZipFile(out.with_suffix('.run-data.zip'),'r') as runpack:
                        self.assertIsNone(runpack.testzip());self.assertEqual(runpack.namelist(),['expectations.json'])
                        history=restore/(restored.name+'-run-data');history.mkdir()
                        (history/'expectations.json').write_bytes(runpack.read('expectations.json'))
                        self.assertEqual(json.loads((history/'expectations.json').read_bytes())['syntheticEffort'],expected)
                    with closing(sqlite3.connect(restored.as_uri()+'?mode=ro', uri=True)) as conn:
                        self.assertEqual(conn.execute('pragma integrity_check').fetchall(), [('ok',)])
                        self.assertEqual(conn.execute('select manual_rpe from activity_reviews where activity_id=?', ('R52-only',)).fetchone(),(expected,))
                    self.assertEqual(json.loads(out.with_suffix('.run-settings.json').read_bytes())['choices']['2026-10-25/520001'],choice)
                self.assertFalse(list(snapshots.glob('*.tmp')))

    def test_equal_or_repeated_wall_time_are_separate_recovery_points(self):
        for label,instants in [('same-tick',['2026-07-26T01:15:00.123456+00:00']*2),
                               ('two-real-UTC-instants-one-local-clock',['2026-10-25T00:15:00.123456+00:00','2026-10-25T01:15:00.123456+00:00'])]:
            with self.subTest(case=label):
                self.assert_distinct_recovery_points(instants)
    def test_normal_different_wall_time_and_companions(self):
        self.assert_distinct_recovery_points(['2026-10-10T00:15:00.123456+00:00','2026-10-10T00:16:00.123456+00:00'])
