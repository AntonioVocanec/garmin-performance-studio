import contextlib, datetime as dt, json, sqlite3, os, sys, tempfile, threading, unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch
from test_usda_local_refresh import Fake, db_make, POL, T
from nutrition.providers import usda_local_refresh as u

class Independent(unittest.TestCase):
 def setUp(self):
    self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name)/'catalog';self.f=Fake()
 def day(self,d,check=db_make):
    return u.refresh(self.root,publisher=self.f,build=check,now=T+dt.timedelta(days=d),policy=POL)
 def read(self):return u.read_active(self.root)
 def advance(self,n):self.f.release['branded']=n
 def day01(self):
    self.day(0);first=self.read();self.advance(2);self.day(1);return first,self.read()
 def healthy(self, gen):
    return u._sealed(self.root,gen.version,POL)['version']==gen.version
 def test_daily_stable_three_consecutive_days_and_no_external_archives(self):
    self.day(0);old=self.read()
    for i in [1,2,3]:
        self.assertEqual(self.day(i)['status'],'unchanged')
        self.assertEqual(self.day(i)['status'],'already_checked')
    self.assertEqual(self.f.checks,4);self.assertEqual(len(self.f.gets),3);self.assertEqual(self.read(),old)
 def test_open_reader_during_raising_build_then_retry_reuses_valid_sources(self):
    self.day(0);old=self.read();self.advance(2)
    start,go=threading.Event(),threading.Event()
    def fail(*a):
        start.set()
        if not go.wait(5):raise AssertionError('timeout waiting for reader')
        raise OSError(28,'out of staging space')
    with ThreadPoolExecutor(max_workers=1) as pool:
        future=pool.submit(self.day,1,fail)
        try:
            self.assertTrue(start.wait(5));self.assertEqual(self.read(),old)
            with contextlib.closing(sqlite3.connect(old.db_path.resolve().as_uri()+'?mode=ro',uri=True)) as d:
                self.assertEqual(d.execute('select count(*) from foods').fetchone()[0],6)
                with self.assertRaises(u.Busy):self.day(1)
        finally:go.set()
        with self.assertRaises(OSError):future.result()
    self.assertEqual(self.read(),old);self.assertTrue(self.healthy(old));self.assertEqual(self.day(1)['last'],'failed')
    self.assertEqual(self.day(2)['status'],'published');self.assertEqual(u.rollback(self.root,POL)['version'],old.version)
 def test_corrupt_db_failed_publish_retry_and_semantic_rollback(self):
    first,bad=self.day01();bad.db_path.write_bytes(b'broken');self.advance(3)
    with patch.object(u,'_promote',side_effect=PermissionError('temporary file sharing denial')),self.assertRaises(PermissionError):self.day(2)
    self.assertTrue(self.healthy(first)); self.assertEqual(self.read(),bad)
    self.assertEqual(self.day(3,lambda *a: self.fail('previously sealed candidate should be reusable'))['status'],'published')
    self.assertEqual(u.rollback(self.root,POL)['version'],first.version);self.assertTrue(self.healthy(self.read()))
    self.assertEqual(self.day(4)['status'],'held_after_rollback');self.advance(4);self.assertEqual(self.day(5)['status'],'published')
 def test_rollback_target_must_be_semantically_verified_not_just_db_bytes(self):
    first,second=self.day01();self.assertTrue(self.healthy(first));self.assertTrue(self.healthy(second))
    # One bit in the stored text (ASCII 2 -> 0), DB bytes untouched and DB itself healthy.
    path=second.db_path.parent/'seal.json';old=path.read_bytes();self.assertIn(b'"Branded":2',old)
    path.write_bytes(old.replace(b'"Branded":2',b'"Branded":0',1))
    with self.assertRaisesRegex(u.CatalogError,'mismatched sealed counts'):self.healthy(second)
    self.advance(3)
    try: result=self.day(2)
    except u.CatalogError:
        # Failing closed without repointing the healthy fallback is also safe.
        self.assertEqual(self.read(),second)
    else:self.assertEqual(result['status'],'published')
    self.assertEqual(u.rollback(self.root,POL)['version'],first.version)
    self.assertTrue(self.healthy(self.read()))
 def test_matching_db_with_open_journal_is_not_a_rollback_point(self):
    first,bad=self.day01();Path(str(bad.db_path)+'-journal').write_bytes(b'test-only interrupted write')
    self.advance(3);self.assertEqual(self.day(2)['status'],'published')
    self.assertEqual(u.rollback(self.root,POL)['version'],first.version);self.assertTrue(self.healthy(self.read()))
 def test_bad_current_metadata_and_no_healthy_fallback_fails_without_new_download(self):
    first,second=self.day01();first.db_path.write_bytes(b'broken');before=(self.root/'active.json').read_bytes()
    receipt=second.db_path.parent/'seal.json'
    receipt.write_bytes(receipt.read_bytes().replace(b'"Branded":2',b'"Branded":0',1))
    self.advance(3);gets=len(self.f.gets)
    with self.assertRaises(u.CatalogError):self.day(2)
    self.assertEqual(len(self.f.gets),gets);self.assertEqual((self.root/'active.json').read_bytes(),before)
 def test_healthy_fallback_count_is_not_weakened_by_current_metadata_damage(self):
    first,second=self.day01();before=(self.root/'active.json').read_bytes()
    receipt=second.db_path.parent/'seal.json'
    receipt.write_bytes(receipt.read_bytes().replace(b'"Branded":2',b'"Branded":0',1))
    self.advance(3)
    with self.assertRaisesRegex(u.CatalogError,'incomplete catalogue for branded'):
        self.day(2,lambda *a:db_make(*a,counts=(2,2,1)))
    self.assertEqual((self.root/'active.json').read_bytes(),before)
    self.assertEqual(u.rollback(self.root,POL)['version'],first.version)
 def test_malformed_current_release_identity_not_trusted_to_allow_regression(self):
    self.day(0);first=self.read();self.advance(3);self.day(1);second=self.read()
    receipt=second.db_path.parent/'seal.json';info=json.loads(receipt.read_bytes())
    # Corrupted acquisition date in otherwise well-formed storage, not a publisher change.
    info['sources']['branded']['date']='2025-01-01';u.atomic_json(receipt,info)
    before=(self.root/'active.json').read_bytes();self.advance(2);gets=len(self.f.gets)
    with self.assertRaises(u.CatalogError):self.day(2)
    self.assertEqual(len(self.f.gets),gets);self.assertEqual((self.root/'active.json').read_bytes(),before)
    self.assertEqual(u.rollback(self.root,POL)['version'],first.version)
if __name__=='__main__':unittest.main(verbosity=2)
