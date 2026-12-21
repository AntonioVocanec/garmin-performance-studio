
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest

from production_identity import (IdentityError, WikiPending, Release, atomic_write, current_note, finalize, HISTORY,
   read_html_id, read_index, stamp_html, verify_served, sha, PTR, POINTER)

BASE = b"<!doctype html><html><head><title>Studio</title></head><body><main><p>Studio</p></main><script src='/assets/index-a.js'></script></body></html>"
LEGACY="GPS-20261220-legacy-01"
ONE="GPS-20261220-protocol-static-01"
TWO="GPS-20261220-protocol-backend-02"
THREE="GPS-20261220-protocol-retry-03"
TIME=["2026-12-20T21:40:00+01:00","2026-12-20T21:41:00+01:00","2026-12-20T21:42:00+01:00","2026-12-20T21:43:00+01:00"]
ORIGINS=("http://127.0.0.1:8787","https://studio-test.example.ts.net")
APP_CHANGE={"kind":"removed","area":"app","summary":"Uklonjen je suvišan opis potvrđene reference u VO₂ kartici."}
ROLLBACK_CHANGE={"kind":"rollback","area":"app","summary":"Vraćen je prethodno provjereni raspored VO₂ kartice."}
EXACT=os.environ.get("GPS_IDENTITY_HTML_FIXTURE")


class ReleaseIdentity(unittest.TestCase):
    def setUp(self):
        exp=tempfile.TemporaryDirectory(prefix="studio-id-test-")
        self.addCleanup(exp.cleanup)
        self.root=Path(exp.name)
        self.wiki=self.root/"wiki"; self.wiki.mkdir()
        self.journal=self.root/"journal"; self.journal.mkdir()
        self.idx=self.wiki/"index.md"
        self.idx.write_bytes(b"# Existing private Wiki title\n\nNotes untouched.\n\n<!-- wiki:catalog -->\n## Tasks\n")
        self.raw=Path(EXACT).read_bytes() if EXACT else BASE
        self.one=stamp_html(self.raw, ONE)
        self.two=stamp_html(self.one,TWO,ONE)
        self.three=stamp_html(self.two,THREE,TWO)
        self.fixture={ONE:self.one,TWO:self.two,THREE:self.three}
        self.served={o:self.one for o in ORIGINS}
    def rel(self,key,at=TIME[0]):
        return Release.from_manifest({"release":key,"at":at,"frontendFilesSha256":{"index.html":sha(self.fixture[key])}})
    def current(self):
        return current_note(self.wiki/PTR)
    def switch(self,key,prev,at=TIME[0],operation="activate",bootstrap=False,passed=True,**kw):
        return finalize(self.rel(key),prev,at,operation,ORIGINS,self.wiki,self.journal,
          checks_passed=passed,changes=kw.pop("changes",[APP_CHANGE if operation=="activate" else ROLLBACK_CHANGE]),
          bootstrap=bootstrap,fetch=kw.pop("fetch",self.served.__getitem__),**kw)
    def serve(self,key):
        self.served={o:self.fixture[key] for o in ORIGINS}
    def bootstrap(self):
        return self.switch(ONE,LEGACY,bootstrap=True)
    def events(self):
        return [json.loads(p.read_bytes()) for p in self.journal.glob('*.json')]
    def test_empty_or_mislabeled_diff_cannot_write_history(self):
        for changes in ([],[ROLLBACK_CHANGE],[{"kind":"changed","area":"app","summary":"private https://wonder.ts.net/path"}]):
            with self.assertRaises(IdentityError): self.switch(ONE,LEGACY,bootstrap=True,changes=changes)
        self.assertFalse((self.wiki/HISTORY).exists())
        self.assertEqual(self.events(),[])
    def test_exact_package_stamp_and_backend_only_relabel(self):
        self.assertEqual(read_html_id(self.one),ONE)
        self.assertEqual(read_html_id(self.two),TWO)
        self.assertEqual(stamp_html(self.two,TWO,ONE),self.two)
        self.assertEqual(self.one.replace(ONE.encode(),TWO.encode()),self.two)
        for ref in (b'/assets/', b'</main>'):
            self.assertEqual(self.raw.count(ref),self.two.count(ref))
        with self.assertRaises(IdentityError): stamp_html(self.two,THREE,ONE)
        with self.assertRaises(IdentityError): stamp_html(self.raw,'bad"><script>')
        with self.assertRaises(IdentityError): stamp_html(self.raw,'GPS-20260230-test-01')
    def test_stamped_but_disagreeing_visible_footer_fails(self):
        a,b=self.one.split(b'<footer id="gps-production-version"',1)
        broken=a+b'<footer id="gps-production-version"'+b.replace(ONE.encode(),TWO.encode(),1)
        wrong=Release(ONE,sha(broken),TIME[0])
        with self.assertRaises(IdentityError): verify_served(wrong,ORIGINS,lambda _:broken)
    def test_reject_duplicate_release_marker(self):
        with self.assertRaises(IdentityError): read_html_id(self.one.replace(b'</head>', b'<meta name="gps-production-release-id" content="'+ONE.encode()+b'"></head>'))
    def test_normal_activation_bootstrap_and_idempotent(self):
        first=self.bootstrap()
        self.assertEqual(first["wiki"],"verified"); self.assertEqual(first["originsChecked"],2)
        self.assertEqual(self.current()["release"],ONE); self.assertIn(POINTER,self.idx.read_bytes())
        self.assertIn(b"Notes untouched.",self.idx.read_bytes())
        note=self.wiki/PTR
        before=note.stat().st_mtime_ns
        def forbidden(*args): self.fail("idempotent repeat rewrote Wiki")
        self.assertEqual(self.switch(ONE,LEGACY,bootstrap=True,wiki_write=forbidden),first)
        self.assertEqual(note.stat().st_mtime_ns,before); self.assertEqual(len(self.events()),1)
        self.assertIn(APP_CHANGE["summary"],note.read_text(encoding="utf-8"))
        history=(self.wiki/HISTORY).read_text(encoding="utf-8")
        self.assertEqual(history.count(APP_CHANGE["summary"]),1)
        self.assertIn(LEGACY,history)
    def test_unverified_or_two_origins_differ_does_not_change_wiki(self):
        self.bootstrap(); self.serve(TWO)
        original=(self.wiki/PTR).read_bytes()
        with self.assertRaises(IdentityError): self.switch(TWO,ONE,TIME[1],passed=False)
        self.served[ORIGINS[1]]=self.one
        with self.assertRaises(IdentityError): self.switch(TWO,ONE,TIME[1])
        self.assertEqual((self.wiki/PTR).read_bytes(),original); self.assertEqual(len(self.events()),1)
        self.assertNotIn(TWO,(self.wiki/HISTORY).read_text(encoding="utf-8"))
    def test_already_live_but_note_write_fails_and_exact_retry_recovers(self):
        self.bootstrap(); self.serve(TWO)
        def fail(p,b): raise OSError("test pointer unavailable")
        with self.assertRaises(WikiPending): self.switch(TWO,ONE,TIME[1],wiki_write=fail)
        self.assertEqual(self.current()["release"],ONE)
        self.assertEqual(sorted(e['wiki'] for e in self.events()),['pending','verified'])
        self.assertEqual(self.switch(TWO,ONE,TIME[1])["wiki"],"verified")
        self.assertEqual(self.current()["release"],TWO); self.assertEqual(len(self.events()),2)
    def test_initial_index_write_failure_reuses_exact_pending_receipt(self):
        def partial(p,b):
            if p==self.idx: raise OSError("test index unavailable")
            atomic_write(p,b)
        with self.assertRaises(WikiPending): self.switch(ONE,LEGACY,bootstrap=True,wiki_write=partial)
        self.assertEqual(self.current()["release"],ONE)
        self.assertNotIn(POINTER,self.idx.read_bytes())
        self.assertEqual(self.bootstrap()["wiki"],"verified")
        self.assertEqual(self.idx.read_bytes().count(POINTER),1); self.assertEqual(len(self.events()),1)
    def test_rollback_only_records_exact_restored_entry(self):
        self.bootstrap(); self.serve(TWO); self.switch(TWO,ONE,TIME[1])
        with self.assertRaises(IdentityError): self.switch(ONE,TWO,TIME[2],"rollback")
        self.assertEqual(self.current()["release"],TWO)
        self.serve(ONE); event=self.switch(ONE,TWO,TIME[2],"rollback")
        self.assertEqual(event["event"]["previousRelease"],TWO)
        self.assertEqual(self.current()["operation"],"rollback")
        self.assertEqual(self.current()["release"],ONE); self.assertEqual(len(self.events()),3)
        history=(self.wiki/HISTORY).read_text(encoding="utf-8")
        self.assertIn("Provjeren povrat izdanja.",history)
        self.assertEqual(history.count(ROLLBACK_CHANGE["summary"]),1)
        self.assertEqual(history.count("<!-- gps-production-event:"),3)
    def test_obsolete_pending_retry_cannot_overwrite_newer_wiki(self):
        self.bootstrap(); self.serve(TWO)
        def fail(p,b): raise OSError
        with self.assertRaises(WikiPending): self.switch(TWO,ONE,TIME[1],wiki_write=fail)
        self.serve(THREE); self.switch(THREE,ONE,TIME[2])
        self.serve(TWO)
        with self.assertRaises(WikiPending): self.switch(TWO,ONE,TIME[1])
        self.assertEqual(self.current()["release"],THREE)
    def test_recheck_prevents_drift_between_wiki_stage_and_commit(self):
        self.bootstrap(); self.serve(TWO)
        calls=0
        def drift(origin):
            nonlocal calls
            calls+=1
            return self.two if calls<3 else self.one
        with self.assertRaises(WikiPending): self.switch(TWO,ONE,TIME[1],fetch=drift)
        self.assertEqual(self.current()["release"],ONE); self.assertIn("pending",[e["wiki"] for e in self.events()])
    def test_stale_completed_event_cannot_republish_old_pointer_and_no_downgrade(self):
        self.bootstrap(); self.serve(TWO); self.switch(TWO,ONE,TIME[1])
        self.serve(ONE)
        with self.assertRaises(WikiPending): self.bootstrap()
        self.assertEqual(self.current()["release"],TWO)
        self.assertEqual([x["wiki"] for x in self.events()],["verified","verified"])
    def test_two_disposable_http_servers_serve_exact_candidate_with_native_reader(self):
        def create(body):
            class Handler(BaseHTTPRequestHandler):
                def do_GET(self):
                    self.send_response(200);self.send_header("Content-Type","text/html");self.end_headers();self.wfile.write(body)
                def log_message(self,*a): pass
            s=ThreadingHTTPServer(("127.0.0.1",0),Handler)
            t=threading.Thread(target=s.serve_forever,daemon=True);t.start()
            self.addCleanup(s.server_close);self.addCleanup(s.shutdown)
            return "http://127.0.0.1:"+str(s.server_port)
        servers={o:create(self.one) for o in ORIGINS}
        e=self.switch(ONE,LEGACY,bootstrap=True,fetch=lambda o:read_index(servers[o]))
        self.assertEqual(e["wiki"],"verified")
        # No private origins or file paths are included in the notebook.
        self.assertNotIn(b"studio-test", (self.wiki/PTR).read_bytes())
        self.assertNotIn(str(self.root).encode(), (self.wiki/PTR).read_bytes())


if __name__=="__main__":
    unittest.main()
