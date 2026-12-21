import contextlib, datetime as dt, io, json, sqlite3, tempfile, threading, unittest
from concurrent.futures import ThreadPoolExecutor
from email.message import Message
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from nutrition.providers import usda_local_refresh as r, usda_local_store as s
from test_usda_local_refresh import Fake, db_make, POL, T, source

class Review(unittest.TestCase):
 def setUp(self):
    self.tmp=tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup); self.root=Path(self.tmp.name)/'catalog'
    self.p=Fake(); self.ban=patch('socket.create_connection',side_effect=AssertionError('live network not permitted'))
    self.ban.start();self.addCleanup(self.ban.stop)
 def run_day(self,n,build=db_make):
    return r.refresh(self.root,publisher=self.p,build=build,now=T+dt.timedelta(days=n),policy=POL)
 def test_healthy_previous_is_not_displaced_by_known_corrupt_active(self):
    self.run_day(0); first=r.read_active(self.root)
    self.p.release['branded']=2; self.run_day(1); broken=r.read_active(self.root)
    broken.db_path.write_bytes(b'simulated-disk-error')
    with self.assertRaises(r.CatalogError):self.run_day(2)
    self.p.release['branded']=3
    self.assertEqual(self.run_day(3)['status'],'published')
    self.assertNotEqual(r.read_active(self.root),broken)
    self.assertEqual(r.rollback(self.root,POL)['version'],first.version)
    self.assertEqual(r.read_active(self.root),first)
 def test_no_automatic_switch_when_both_existing_copies_damaged(self):
    self.run_day(0);first=r.read_active(self.root);self.p.release['branded']=2;self.run_day(1)
    broken=r.read_active(self.root);expected=(self.root/'active.json').read_bytes()
    broken.db_path.write_bytes(b'bad-current');first.db_path.write_bytes(b'bad-previous')
    self.p.release['branded']=3
    with self.assertRaises(r.CatalogError):self.run_day(2)
    self.assertEqual((self.root/'active.json').read_bytes(),expected);self.assertEqual(len(self.p.gets),4)
 def test_failed_closing_day_doesnt_remove_healthy_pointer(self):
    self.run_day(0); x=r.read_active(self.root);self.p.release['foundation']=2
    self.p.fail=True
    with self.assertRaises(TimeoutError):self.run_day(1)
    self.p.fail=False; self.assertEqual(self.run_day(1)['last'],'failed')
    self.assertEqual(r.read_active(self.root),x)
    self.assertEqual(self.run_day(2)['status'],'published')
    self.assertEqual(r.rollback(self.root,POL)['version'],x.version)
 def test_offline_preview_before_during_and_after_atomic_promotion(self):
    def make(path,files,refs):
        with contextlib.closing(sqlite3.connect(path)) as d:
            s.initialize(d)
            for i,(k,(_,kind)) in enumerate(r.KINDS.items(),1):
                s.put_food(d,dict(fdcId=i,dataType=kind,description='Sample '+k+' '+refs[k].date, foodNutrients=[]),refs[k].date)
            s.finish(d); d.commit()
    self.run_day(0,make);before=r.read_active(self.root)
    def inspect(a):
        with contextlib.closing(s.open_readonly(a.db_path)) as d:
            return [(v['fdcId'],v['_catalogRelease']) for v in s.search(d,'Sample branded')]
    self.assertEqual(inspect(before), [(3,'2025-01-01')]); start=threading.Event(); release=threading.Event()
    real=r._promote
    def pause(*args,**kwargs):
        start.set()
        if not release.wait(5):raise RuntimeError('test barrier not released')
        return real(*args,**kwargs)
    self.p.release['branded']=2
    with patch.object(r,'_promote',side_effect=pause), ThreadPoolExecutor(max_workers=1) as pool:
        future=pool.submit(self.run_day,1,make)
        try:
            self.assertTrue(start.wait(5))
            with self.assertRaises(r.Busy):r.rollback(self.root,POL)
            with self.assertRaises(r.Busy):self.run_day(1)
            self.assertEqual(inspect(r.read_active(self.root)),[(3,'2025-01-01')])
        finally:release.set()
        self.assertEqual(future.result()['status'],'published')
    self.assertEqual(inspect(before),[(3,'2025-01-01')]); self.assertEqual(inspect(r.read_active(self.root)),[(3,'2025-02-01')])
    self.assertEqual(self.p.checks,2);self.assertEqual(len(self.p.gets),4)
 def test_unknown_new_remote_method_or_missing_size_not_published(self):
    self.run_day(0); first=r.read_active(self.root)
    publisher=r.Publisher()
    urls={k:source(k,2 if k=='branded' else 1) for k in r.KINDS}
    def open_(url,*args,**kwargs):
        body='<h2><span>Latest Downloads</span></h2>'+''.join('<a href="'+url+'"></a>' for url in urls.values())
        response=io.BytesIO(body.encode() if url==r.URL else b'');response.headers=Message(); response.status=200
        if url !=urls['branded']:response.headers['Content-Length']='10';response.headers['ETag']='"v"'
        return response
    with patch.object(publisher,'_open',side_effect=open_),self.assertRaises(r.CatalogError):
        r.refresh(self.root,publisher=publisher,build=db_make,now=T+dt.timedelta(days=1),policy=POL)
    self.assertEqual(r.read_active(self.root),first)
 def test_no_digest_from_publisher_mirror_changes_only(self):
    p=r.Publisher()
    urls={k:source(k) for k in r.KINDS}
    calls=[]
    def op(url,*args,**kwargs):
        calls.append(url)
        body='<h2>Latest Downloads</h2>'+''.join('<a href="'+url+'">x</a>' for url in urls.values())+'<h2>Historical</h2>'+''.join('<a href="'+source(k,3)+'">x</a>' for k in r.KINDS)
        res=io.BytesIO(body.encode() if url==r.URL else b'');res.status=200;res.headers={'ETag':'"mirror-X"','Content-Length':'121'}
        return res
    with patch.object(p,'_open',side_effect=op):
        a,page=p.releases({});b,new_page=p.releases(page)
    self.assertEqual(len(calls),5)
    self.assertEqual(r._version(a),r._version(b))
    self.assertTrue(all(v.date=='2025-01-01' for v in b.values()))
 def test_backwards_and_newer_mixed_index_never_half_applied(self):
    self.p.release['branded']=3; self.run_day(0); first=r.read_active(self.root);self.p.release.update(branded=2,foundation=2)
    with self.assertRaisesRegex(r.CatalogError,'backwards'):self.run_day(1)
    self.assertEqual(r.read_active(self.root),first);self.assertEqual(len(self.p.gets),3)
    self.p.release['branded']=3; self.assertEqual(self.run_day(2)['status'],'published')
    self.assertEqual(self.p.gets[-1],source('foundation',2))
if __name__=='__main__':unittest.main()

