"""Retention, interruption and candidate-state checks additional to main daily updater tests."""
import contextlib, dataclasses, io, json, os, shutil, tempfile, time, unittest
from pathlib import Path
from unittest.mock import patch
from test_usda_local_refresh import Fake, db_make, POL, T
from nutrition.providers import usda_local_refresh as u

class Edges(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)/"catalog";self.p=Fake()
    def check(self,n=0):
        return u.refresh(self.root,publisher=self.p,build=db_make,now=T+u.dt.timedelta(days=n),policy=POL)
    def test_only_dedicated_folder_allowed(self):
        self.root.mkdir(); keep=self.root/"my-notes";keep.write_text("unchanged")
        with self.assertRaisesRegex(u.CatalogError,"dedicated"):self.check()
        self.assertEqual(self.p.checks,0);self.assertEqual(keep.read_text(),"unchanged")
    def test_incomplete_metadata_preserves_previous(self):
        self.check();before=u.read_active(self.root)
        with patch.object(self.p,"releases",return_value=({},{})),self.assertRaisesRegex(u.CatalogError,"incomplete"):
            self.check(1)
        self.assertEqual(before,u.read_active(self.root))
    def test_cached_corruption_is_repaired_only_if_complete_redownload(self):
        self.check();reader=u.read_active(self.root)
        for z in (self.root/"sources").glob("*.zip"):z.write_bytes(b"corrupt")
        self.p.release["branded"]+=1
        self.assertEqual(self.check(1)["status"],"published")
        self.assertEqual(len(self.p.gets),6);self.assertTrue(reader.db_path.is_file())
    def test_damaged_active_is_detected_by_lightweight_daily_local_hash(self):
        self.check();before=u.read_active(self.root)
        with before.db_path.open("ab") as f:f.write(b"altered")
        with self.assertRaisesRegex(u.CatalogError,"integrity"):self.check(1)
        self.assertEqual(len(self.p.gets),3);self.assertEqual(self.check(1)["last"],"failed")
    def test_retention_preserves_current_previous_and_unowned_sibling(self):
        self.check();first=u.read_active(self.root).db_path.parent
        self.p.release["branded"]=2;self.check(1);second=u.read_active(self.root).db_path.parent
        self.p.release["branded"]=3;self.check(2);third=u.read_active(self.root).db_path.parent
        unknown=self.root/"stage-not-ours";unknown.mkdir()
        (unknown/"note.txt").write_text("do not remove")
        old=time.time()-8*86400
        for p in (first,second,third,unknown):os.utime(p,(old,old))
        for p in (self.root/"sources").iterdir():os.utime(p,(old,old))
        self.check(3)
        self.assertFalse(first.exists());self.assertTrue(second.is_dir());self.assertTrue(third.is_dir())
        self.assertTrue((unknown/"note.txt").exists());self.assertEqual(len(list((self.root/"sources").glob("*.zip"))),4)
    def test_final_state_writes_fail_after_commit_do_not_claim_rollback(self):
        self.check();old=u.read_active(self.root);self.p.release["branded"]=2
        real=u.atomic_json
        def disk(path,value):
            if path.name=="check.json" and value.get("result")=="published":raise OSError("no space")
            real(path,value)
        with patch.object(u,"atomic_json",side_effect=disk):res=self.check(1)
        self.assertEqual(res["status"],"published");self.assertFalse(res["check_state_persisted"])
        self.assertNotEqual(u.read_active(self.root).version,old.version)
    def test_today_failure_does_not_replace_old_marker_and_no_manual_repeated_net(self):
        self.check();p=self.root/"active.json";old=p.read_bytes()
        def bad(*a):raise OSError("network")
        with patch.object(self.p,"releases",bad),self.assertRaises(OSError):self.check(1)
        self.assertEqual(old,p.read_bytes());self.assertEqual(self.check(1)["status"],"already_checked")
    def test_offline_prime_rejects_modified_pinned_input_even_with_valid_zip(self):
        db=Path(self.temp.name)/"seed.sqlite";db_make(db,None,None)
        files={}
        for k in u.KINDS:
            files[k]=Path(self.temp.name)/(k+".zip");files[k].write_bytes(self.p.bytes(k))
        with self.assertRaisesRegex(u.CatalogError,"differs"):
            u.prime_existing(self.root,db,files,{k:v[0] for k,v in u.PINNED.items()},expected_db_sha256=u.digest(db))
        self.assertFalse((self.root/"active.json").exists())
