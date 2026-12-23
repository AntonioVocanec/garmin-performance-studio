import sqlite3
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from contextlib import closing, ExitStack
from pathlib import Path
from unittest.mock import patch

import server as core


class SeparateWorkers:
    """Two independent process-local RLocks, using the same real SQLite files."""
    def __init__(self):
        self.local = threading.local()

    def __enter__(self):
        if not hasattr(self.local, "lock"):
            self.local.lock = threading.RLock()
        return self.local.lock.__enter__()

    def __exit__(self, *exc):
        return self.local.lock.__exit__(*exc)


class RollingLabBackupTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        self.db = root / "synthetic.sqlite3"
        self.backups = root / "backups"
        stack.enter_context(patch.object(core, "ARCHIVE_PATH", self.db))
        stack.enter_context(patch.object(core, "BACKUP_DIR", self.backups))
        stack.enter_context(patch.object(core, "_archive_schema_ready", False))
        stack.enter_context(patch.object(core, "_archive_lock", SeparateWorkers()))
        core.initialize_archive()
        with closing(sqlite3.connect(self.db)) as db:
            db.executemany("INSERT INTO blood_lab_reports(report_id,analysis_json,created_at) VALUES (?, '{}', '2026-12-01')", [("r53-target",), ("r53-keep",)])
            db.commit()
        self.prior = core.backup_archive()

    def ids(self, path):
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
            self.assertEqual(db.execute("PRAGMA quick_check").fetchall(), [("ok",)])
            return {r[0] for r in db.execute("SELECT report_id FROM blood_lab_reports")}

    def test_read_during_backup_does_not_wait_for_publication(self):
        staged,release=threading.Event(),threading.Event()
        rename=core.os.replace
        def hold(a,b):
            if str(b).endswith('.sqlite3'):
                staged.set()
                if not release.wait(5):
                    raise TimeoutError
            return rename(a,b)
        def read():
            with core.archive_connection() as db:
                return db.execute('SELECT 1').fetchone()
        with patch.object(core,'_archive_lock',threading.RLock()), patch.object(core.os,'replace',hold), ThreadPoolExecutor(2) as pool:
            backup=pool.submit(core.backup_archive)
            try:
                self.assertTrue(staged.wait(3))
                self.assertEqual(pool.submit(read).result(timeout=2),(1,))
            finally:
                release.set()
            self.assertEqual(self.ids(backup.result()),self.ids(self.prior))

    def test_backup_copied_before_delete_cannot_publish_deleted_report_afterward(self):
        staged, allow, trying = threading.Event(), threading.Event(), threading.Event()
        rename = core.os.replace

        def hold_publication(a, b, *args, **kw):
            if Path(b).parent == self.backups and Path(b).suffix == ".sqlite3":
                staged.set()
                if not allow.wait(8):
                    raise AssertionError("timed out waiting for fixture")
            return rename(a, b, *args, **kw)

        def remove():
            trying.set()
            return core.delete_blood_lab_report("r53-target")

        with patch.object(core.os, "replace", hold_publication), ThreadPoolExecutor(max_workers=2) as pool:
            backup = pool.submit(core.backup_archive)
            try:
                self.assertTrue(staged.wait(5))
                delete = pool.submit(remove)
                self.assertTrue(trying.wait(2))
                # Both orderings are valid; legacy erasure returned before the
                # pending snapshot became visible to its rolling-backup scan.
                try:
                    delete.result(timeout=0.4)
                except FutureTimeout:
                    pass
            finally:
                allow.set()
            self.assertTrue(delete.result(timeout=6))
            latest = backup.result(timeout=6)
        for db in (self.db, self.prior, latest):
            self.assertEqual(self.ids(db), {"r53-keep"})

    def test_busy_or_unavailable_guard_preserves_every_copy_and_is_retryable(self):
        marker = self.backups / ".gps-rolling-backups.lock"
        with closing(sqlite3.connect(marker)) as owner, patch.object(core, "_ROLLING_BACKUP_LOCK_SECONDS", 0.1, create=True):
            owner.execute("BEGIN IMMEDIATE")
            start = time.monotonic()
            for op in (core.backup_archive, lambda: core.delete_blood_lab_report("r53-target")):
                with self.assertRaises(sqlite3.Error):
                    op()
            self.assertLess(time.monotonic() - start, 3)
            # The mutex must not block unrelated application writers.
            with closing(sqlite3.connect(self.db, timeout=0.2)) as db:
                db.execute("INSERT INTO activity_reviews(activity_id,manual_rpe) VALUES ('r53-other',3)")
                db.commit()
            self.assertEqual(self.ids(self.db), {"r53-target", "r53-keep"})
            self.assertEqual(list(self.backups.glob("garmin-dashboard-*.sqlite3")), [self.prior])
            self.assertEqual(self.ids(self.prior), self.ids(self.db))

        # In a disposable directory only, simulate an unusable/non-file marker.
        marker.unlink(); marker.mkdir()
        with self.assertRaises(sqlite3.Error):
            core.delete_blood_lab_report("r53-target")
        self.assertEqual(self.ids(self.db), self.ids(self.prior))
        marker.rmdir()
        self.assertTrue(core.delete_blood_lab_report("r53-target"))
        latest = core.backup_archive()
        self.assertEqual(self.ids(latest), self.ids(self.prior))
        self.assertEqual(self.ids(latest), {"r53-keep"})

    def test_exception_releases_guard_and_preserves_existing_retry_contract(self):
        with closing(sqlite3.connect(self.prior)) as db:
            db.execute("CREATE TRIGGER refuse BEFORE DELETE ON blood_lab_reports BEGIN SELECT RAISE(ABORT,'fixture refusal'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            core.delete_blood_lab_report("r53-target")
        self.assertEqual(self.ids(self.prior), self.ids(self.db))
        latest = core.backup_archive()
        with closing(sqlite3.connect(self.prior)) as db:
            db.execute("DROP TRIGGER refuse")
        self.assertTrue(core.delete_blood_lab_report("r53-target"))
        self.assertEqual(self.ids(self.db), {"r53-keep"})
        self.assertEqual(self.ids(latest), self.ids(self.prior))
