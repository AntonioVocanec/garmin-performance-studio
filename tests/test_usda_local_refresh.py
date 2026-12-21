"""Synthetic tests only. Never invoke network, production scheduler, production DB, app, or secrets."""
import contextlib, dataclasses, datetime as dt, hashlib, io, json, os, shutil, sqlite3
import subprocess, sys, tempfile, time, unittest, zipfile
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from nutrition.providers import usda_local_refresh as u

T=dt.datetime(2025,1,1,12,tzinfo=dt.timezone.utc)
POL=u.Policy(0,(1,1,1),.9)

def zipped(text):
    stream=io.BytesIO()
    with zipfile.ZipFile(stream,"w") as z: z.writestr(zipfile.ZipInfo("public.json",(2025,1,1,0,0,0)),text)
    return stream.getvalue()

def source(k, i=1):
    return "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_"+u.KINDS[k][0]+f"_2025-{i:02}-01.zip"

class Fake:
    def __init__(self):
        self.release={k:1 for k in u.KINDS};self.checks=0;self.gets=[];self.fail=False;self.partial=False
        self.bytes=lambda k:zipped(k+str(self.release[k]))
    def releases(self, saved):
        self.checks+=1
        if self.fail: raise TimeoutError("offline")
        return {k:u.Archive(source(k,v),f"2025-{v:02}-01",len(self.bytes(k)),f'"e{v}"',"") for k,v in self.release.items()},{}
    def download(self,spec,dest):
        self.gets.append(spec.url)
        k=next(k for k in self.release if spec.url==source(k,self.release[k]))
        b=self.bytes(k);dest.write_bytes(b[:5] if self.partial else b)

def db_make(path, files, release, counts=(2,2,2), ready=True, fts_ok=True):
    with contextlib.closing(sqlite3.connect(path)) as db:
        db.executescript("PRAGMA user_version=1; CREATE TABLE foods(data_type);CREATE TABLE foods_fts(x);CREATE TABLE catalog_meta(key,value);")
        db.execute("INSERT INTO catalog_meta VALUES('state',?)",("ready" if ready else "building",))
        for (_,label),n in zip(u.KINDS.values(),counts):
            db.executemany("INSERT INTO foods VALUES(?)",[(label,)]*n)
        db.executemany("INSERT INTO foods_fts VALUES(1)",[()]*(sum(counts) - int(not fts_ok)))
        db.commit()

class Round5(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name)/"catalog"
        self.p=Fake()
    def check(self, day=0, build=db_make, policy=POL):
        return u.refresh(self.root,publisher=self.p,build=build,now=T+dt.timedelta(days=day),policy=policy)
    def before(self):
        self.check();return u.read_active(self.root)
    def bump(self): self.p.release["branded"]+=1
    def test_unavailable_not_created_by_read(self):
        with self.assertRaises(u.CatalogUnavailable):u.read_active(self.root)
        self.assertFalse(self.root.exists())
    def test_atomic_initial_publish(self):
        resp=self.check();a=u.read_active(self.root)
        self.assertEqual(resp["version"],a.version);self.assertEqual(len(self.p.gets),3)
        info=u._sealed(self.root,a.version,POL)
        self.assertEqual(info["counts"],{"Foundation":2,"SR Legacy":2,"Branded":2})
        self.assertEqual(u.digest(a.db_path),info["db_sha256"])
    def test_once_per_day_even_when_clock_moves_back(self):
        self.check();self.assertEqual(self.check()["status"],"already_checked")
        self.assertEqual(self.check(-1)["status"],"already_checked");self.assertEqual(self.p.checks,1)
    def test_same_release_next_day_no_archive_get_and_no_swap(self):
        self.before();a=(self.root/"active.json").read_bytes()
        self.assertEqual(self.check(1)["status"],"unchanged");self.assertEqual(self.p.checks,2)
        self.assertEqual(len(self.p.gets),3);self.assertEqual(a,(self.root/"active.json").read_bytes())
    def test_new_release_reuses_unchanged_sources_and_keeps_old_db(self):
        old=self.before();self.bump();self.check(1);new=u.read_active(self.root)
        self.assertNotEqual(old.version,new.version);self.assertTrue(old.db_path.is_file())
        self.assertEqual(self.p.gets[-1],source("branded",2));self.assertEqual(len(self.p.gets),4)
    def test_rollback_blocks_republishing_same_bad_release(self):
        old=self.before();self.bump();self.check(1)
        self.assertEqual(u.rollback(self.root,POL)["version"],old.version)
        self.assertEqual(self.check(2)["status"],"held_after_rollback");self.assertEqual(len(self.p.gets),4)
        self.bump();self.assertEqual(self.check(3)["status"],"published")
    def test_failed_or_nonexistent_previous_never_replaces_pointer(self):
        self.before()
        with self.assertRaises(u.CatalogError):u.rollback(self.root,POL)
        self.bump();self.check(1)
        ptr=json.loads((self.root/"active.json").read_text())
        old=u._version_path(self.root,ptr["previous"])/"catalog.sqlite3";old.write_bytes(b"bad")
        with self.assertRaises(u.CatalogError):u.rollback(self.root,POL)
        self.assertEqual(u.read_active(self.root).version,ptr["current"])
    def test_offline_last_good_and_once_per_failure_day(self):
        a=self.before();self.p.fail=True
        with self.assertRaises(TimeoutError):self.check(1)
        self.assertEqual(self.check(1)["last"],"failed");self.assertEqual(self.p.checks,2)
        self.assertEqual(u.read_active(self.root),a)
        self.p.fail=False;self.assertEqual(self.check(2)["status"],"unchanged")
    def test_partial_download_keeps_previous(self):
        a=self.before();self.bump();self.p.partial=True
        with self.assertRaises(u.CatalogError):self.check(1)
        self.assertEqual(u.read_active(self.root),a)
        self.p.partial=False;self.assertEqual(self.check(2)["status"],"published")
    def test_corrupt_full_size_download_never_activates(self):
        a=self.before();self.bump();self.p.bytes=lambda k:b"x"*73
        with self.assertRaises(zipfile.BadZipFile):self.check(1)
        self.assertEqual(u.read_active(self.root),a)
    def test_low_disk_skips_all_archive_downloads(self):
        a=self.before();self.bump()
        with self.assertRaisesRegex(u.CatalogError,"free disk"):self.check(1,policy=u.Policy(10**18,(1,1,1)))
        self.assertEqual(u.read_active(self.root),a);self.assertEqual(len(self.p.gets),3)
    def test_disk_full_during_build_does_not_swap(self):
        a=self.before();self.bump()
        def build(*_):raise OSError(28,"Disk full")
        with self.assertRaises(OSError):self.check(1,build)
        self.assertEqual(u.read_active(self.root),a)
    def test_corrupt_db_rejected(self):
        a=self.before();self.bump()
        with self.assertRaises(sqlite3.DatabaseError):self.check(1,lambda db,*_:db.write_bytes(b"broken"))
        self.assertEqual(a,u.read_active(self.root))
    def test_unready_or_incomplete_index_or_count_loss(self):
        old=self.before()
        for i,opts in enumerate([{"ready":False},{"fts_ok":False},{"counts":(1,2,2)}],1):
            self.bump()
            with self.assertRaises(u.CatalogError):self.check(i,lambda *a:db_make(*a,**opts))
            self.assertEqual(u.read_active(self.root),old)
    def test_new_release_may_not_regress_dates(self):
        self.p.release["branded"]=4;old=self.before();self.p.release["branded"]=2
        with self.assertRaisesRegex(u.CatalogError,"backwards"):self.check(1)
        self.assertEqual(u.read_active(self.root),old)
    def test_candidate_rename_before_pointer_interruption(self):
        old=self.before();self.bump()
        with patch.object(u,"_promote",side_effect=OSError("interrupted pointer replace")):
            with self.assertRaises(OSError):self.check(1)
        self.assertEqual(u.read_active(self.root),old)
        self.assertEqual(self.check(2,lambda *_:self.fail("must reuse SEALED candidate"))["status"],"published")
    def test_concurrent_process_lock_released_on_exit(self):
        self.root.mkdir();script="import time,sys;from pathlib import Path;from nutrition.providers.usda_local_refresh import lock\nwith lock(Path(sys.argv[1])):\n print('locked',flush=True);time.sleep(30)"
        with subprocess.Popen([sys.executable,"-c",script,str(self.root)],stdout=subprocess.PIPE,text=True) as proc:
            try:
                self.assertEqual(proc.stdout.readline().strip(),"locked")
                with self.assertRaises(u.Busy):self.check()
                self.assertEqual(self.p.checks,0)
            finally:proc.kill();proc.wait()
        self.assertEqual(self.check()["status"],"published")
    def test_zagreb_midnight_and_dst(self):
        for tid,day in [("2026-01-19T23:00:00+00:00","2026-01-20"),("2026-07-14T22:00:00+00:00","2026-07-15"),
                        ("2026-03-29T22:30:00+00:00","2026-03-30"),("2026-10-25T22:30:00+00:00","2026-10-25")]:
            self.assertEqual(u.zagreb_day(dt.datetime.fromisoformat(tid)),day)
        with self.assertRaises(u.CatalogError):u.zagreb_day(dt.datetime.now())
    def test_traversal_in_active_pointer_rejected(self):
        self.root.mkdir();(self.root/"active.json").write_text('{"current":"../somewhere"}')
        with self.assertRaises(u.CatalogUnavailable):u.read_active(self.root)
    def test_change_only_mirror_validators_does_not_change_version(self):
        refs,_=self.p.releases({})
        rev={k:dataclasses.replace(v,etag='"cdn-b"',modified="Wed, 28 Oct 2026 18:48:18 GMT") for k,v in refs.items()}
        self.assertEqual(u._version(refs),u._version(rev))
    def test_pinned_release_refuses_substituted_source(self):
        refs,_=self.p.releases({});refs["branded"]=dataclasses.replace(refs["branded"],date="2026-10-29")
        with self.assertRaisesRegex(u.CatalogError,"branded"):u._verify_pins(refs,{"branded":"wrong"},{"Branded":434001})
    def test_corrupt_source_cache_fails_closed(self):
        old=self.before();self.bump()
        for f in (self.root/"sources").glob("*.zip"):f.write_bytes(b"bad")
        self.p.partial=True
        with self.assertRaisesRegex(u.CatalogError,"incomplete"):self.check(1)
        self.assertEqual(u.read_active(self.root),old)
    def test_bad_zip_expansion(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/"1.zip";path.write_bytes(zipped("xyz"))
            with patch.object(u,"MAX_EXPANDED",1),self.assertRaises(u.CatalogError):u.inspect_zip(path)
    def test_metadata_latest_section_and_official_domain_only(self):
        links="".join(f'<a href="{source(k)}">A</a>' for k in u.KINDS)
        self.assertEqual(set(u.parse_latest('<h2>Latest Downloads</h2>'+links+'<h2>History</h2>'+links)),set(u.KINDS))
        for html in [links,'<h2>Latest Downloads</h2>'+links+links,'<h2>Latest Downloads</h2>'+links.replace("fdc.nal.usda.gov","bogus.test")]:
            with self.assertRaises(u.CatalogError):u.parse_latest(html)
    def test_conditional_304_only_does_one_small_request(self):
        p=u.Publisher();sources,_=self.p.releases({})
        saved={"etag":'"old"', "refs":{k:[v.url,v.date] for k,v in sources.items()},"descriptors":{k:dataclasses.asdict(v) for k,v in sources.items()}}
        with patch.object(p,"_open",side_effect=HTTPError(u.URL,304,"not modified",{},None)) as op:
            refs,updated=p.releases(saved);self.assertEqual(refs,sources);self.assertEqual(op.call_count,1)
            self.assertEqual(op.call_args.kwargs["headers"]["If-None-Match"],'"old"')
    def test_download_interruption_despite_declared_length(self):
        from email.message import Message
        p=u.Publisher(); src=next(iter(self.p.releases({})[0].values()))
        file=io.BytesIO(b"short");file.headers=Message();file.headers.add_header("Content-Length",str(src.size));file.status=200
        dest=Path(self.tmp.name)/"short"
        with patch.object(p,"_open",return_value=file),self.assertRaisesRegex(u.CatalogError,"incomplete"):
            p.download(src,dest)
    def test_cli_status_read_only(self):
        result=subprocess.run([sys.executable,"-m","nutrition.providers.usda_local_refresh","--root",str(self.root),"status"],capture_output=True,check=True)
        self.assertEqual(json.loads(result.stdout),{"active":None,"check":None}); self.assertFalse(self.root.exists())
    def test_offline_prime_refuses_known_hash_mismatch(self):
        bad=Path(self.tmp.name)/"bad.zip";bad.write_bytes(zipped("bad"));db=Path(self.tmp.name)/"seed.sqlite";db_make(db,None,None)
        releases={k:p[0] for k,p in u.PINNED.items()}
        with self.assertRaisesRegex(u.CatalogError,"all three"):u.prime_existing(self.root,db,{},releases,expected_db_sha256="bad")
        with self.assertRaisesRegex(u.CatalogError,"fingerprint"):u.prime_existing(self.root,db,{k:bad for k in u.KINDS},releases,expected_db_sha256="bad")


if __name__=="__main__":unittest.main()
