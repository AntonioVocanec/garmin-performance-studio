
import json
from pathlib import Path
import tempfile
import unittest

import production_identity as I
from production_publish import Hooks, verified_plan, publish, RecoveryNeeded, require_permit, apply_entry, restore_entry


RAW=b"<html><head></head><body><main>Studio</main></body></html>"
OLD="GPS-20261220-legacy-01"
ONE="GPS-20261220-activation-test-01"
TWO="GPS-20261220-activation-test-02"
ORIGINS=("http://127.0.0.1:8787","https://studio-test.example.ts.net")


class GuardedPublish(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory(prefix="studio-publish-gate-test-"); self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.active=self.root/"active.html";self.active.write_bytes(RAW)
        self.wiki=self.root/"wiki";self.wiki.mkdir();(self.wiki/"index.md").write_text("# Test Wiki\n",encoding="utf-8")
        self.journal=self.root/"journal";self.journal.mkdir()
        self.lock=self.root/"lock";self.lock.mkdir()
        self.adapter=self.root/"recipe.py";self.adapter.write_bytes(b"# only fixture; callbacks injected below\n")
        self.history=[]
    def plan(self,mode="static",operation="activate",prev=OLD,target=ONE,bootstrap=True,rollback=True,approval=True,restart=False):
        before=self.active.read_bytes()
        new=(I.stamp_html(before,target,None if bootstrap else prev) if operation=="activate" else self.stamped_one)
        entry=self.root/(target+"-candidate.html");entry.write_bytes(new)
        data={"schemaVersion":1,"operation":operation,"mode":mode,"bootstrapWiki":bootstrap,
              "automaticRollbackAuthorized":rollback,"previousRelease":prev,"release":target,
              "previousHTMLSHA256":I.sha(before),"targetHTMLSHA256":I.sha(new),"recipeSHA256":I.sha(self.adapter.read_bytes()),
              "changes":[{"kind":"rollback" if operation=="rollback" else "removed","area":"app",
                          "summary":"Vraćen je ranije provjereni prikaz." if operation=="rollback" else "Uklonjena je suvišna oznaka unutar VO₂ kartice."}]}
        p=self.root/(target+"-plan.json");p.write_bytes(I.compact_json(data))
        manifest=self.root/(target+"-"+operation+".json")
        ctx,_=verified_plan(p,I.sha(p.read_bytes()) if approval else "a"*64,entry,self.adapter,manifest,
                            self.wiki,self.journal,self.lock,ORIGINS,restart)
        return ctx,before
    def perform(self,ctx,before,result=True,*,clock='2026-12-20T21:40:00+01:00',writer=I.atomic_write):
        def preflight(c):self.history.append("preflight")
        def switch(c,p):
            if c.plan["mode"]=="restart":require_permit(c,p,"switch");self.history.append("simulated_restart")
            apply_entry(c,p,self.active);self.history.append("switched")
        def checks(c):
            self.history.append("checked")
            return {"verified":result,"manifest":{"frontendFilesSha256":{"index.html":I.sha(c.entry_bytes)},"restart":c.plan["mode"]=="restart"}}
        def recover(c,p):
            self.history.append("restored")
            restore_entry(c,p,self.active,before)
        return publish(ctx,Hooks(preflight,switch,checks,recover),fetch=lambda _:self.active.read_bytes(),wiki_write=writer,clock=lambda:clock)
    def test_static_recipe_automatically_publishes_manifest_and_wiki(self):
        ctx,before=self.plan();record=self.perform(ctx,before)
        self.assertEqual(I.read_html_id(self.active.read_bytes()),ONE)
        self.assertEqual(record["wiki"],"verified")
        manifest=json.loads(ctx.manifest_path.read_bytes())
        self.assertEqual(manifest["release"],ONE)
        self.assertEqual(manifest["previousRelease"],OLD)
        self.assertEqual(manifest["changes"],ctx.plan["changes"])
        self.assertEqual(I.current_note(self.wiki/I.PTR)["release"],ONE)
        self.assertEqual(self.history,["preflight","switched","checked"])
    def test_cannot_switch_without_matching_plan_and_in_process_permit(self):
        with self.assertRaises(I.IdentityError): self.plan(approval=False)
        ctx,_=self.plan()
        with self.assertRaises(I.IdentityError):apply_entry(ctx,object(),self.active)
        self.assertEqual(self.active.read_bytes(),RAW)
    def test_failed_runtime_checks_restore_prior_and_dont_advance_wiki(self):
        ctx,before=self.plan()
        with self.assertRaisesRegex(I.IdentityError,"prior entry verified"): self.perform(ctx,before,False)
        self.assertEqual(self.active.read_bytes(),RAW)
        self.assertFalse(ctx.manifest_path.exists());self.assertFalse((self.wiki/I.PTR).exists())
        self.assertEqual(self.history[-1],"restored")
    def test_restart_requires_separate_approval_and_never_implicitly_restores(self):
        with self.assertRaisesRegex(I.IdentityError,"separate Studio restart"): self.plan(mode="restart",restart=False)
        ctx,before=self.plan(mode="restart",restart=True,rollback=False)
        with self.assertRaises(RecoveryNeeded):self.perform(ctx,before,False)
        self.assertIn("simulated_restart",self.history)
        self.assertNotIn("restored",self.history);self.assertFalse((self.wiki/I.PTR).exists())
    def test_restart_approved_path_still_records_wiki(self):
        ctx,before=self.plan(mode="restart",restart=True,rollback=False)
        self.assertEqual(self.perform(ctx,before)["wiki"],"verified")
        self.assertTrue(json.loads(ctx.manifest_path.read_bytes())["restart"])
    def test_rollback_uses_same_gate_and_updates_only_verified_target(self):
        c,b=self.plan();self.perform(c,b);self.stamped_one=self.active.read_bytes()
        c,b=self.plan(prev=ONE,target=TWO,bootstrap=False);self.perform(c,b,clock="2026-12-20T21:41:00+01:00")
        c,b=self.plan(operation="rollback",prev=TWO,target=ONE,bootstrap=False)
        self.assertEqual(self.perform(c,b,clock="2026-12-20T21:42:00+01:00")["wiki"],"verified")
        self.assertEqual(I.current_note(self.wiki/I.PTR)["operation"],"rollback")
        self.assertEqual(I.current_note(self.wiki/I.PTR)["release"],ONE)
    def test_wiki_only_failure_keeps_verified_live_and_exact_receipt(self):
        c,b=self.plan()
        def fail(*args):raise OSError("fixture no wiki access")
        with self.assertRaises(I.WikiPending):self.perform(c,b,writer=fail)
        self.assertEqual(I.read_html_id(self.active.read_bytes()),ONE);self.assertNotIn("restored",self.history)
        self.assertTrue(c.manifest_path.exists())
        self.assertEqual(json.loads(next(self.journal.glob('*.json')).read_bytes())["wiki"],"pending")


if __name__=="__main__":
    unittest.main()
