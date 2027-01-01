"""Exercise the browser boundary and lock with synthetic service and filesystem."""
from contextlib import nullcontext
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from starlette.testclient import TestClient

from scripts.studio_recovery import controller as c

HOST='example.private.ts.net'
REMOTE='https://'+HOST
LOGIN='person@example.test'


class ControllerTests(unittest.TestCase):
    def setUp(self):
        self.base=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.home=self.base/'controller'
        self.home.mkdir()
        c.write(self.home/'settings.json',{'host':HOST,'ownerHash':c.digest(LOGIN),'root':str(self.base)})
        c.write(self.home/'mode.json',dict(state='ready',nextStart=0))
        c.write(self.home/'paired.json',{})
        self.ctrl=c.Control(self.home)
        self.app=c.create(self.ctrl)
        self.gate=self.enterContext(patch.object(c,'publish_lock',side_effect=lambda _:nullcontext()))
        self.live=self.enterContext(patch.object(c,'live_state',return_value='absent'))
        self.safe=self.enterContext(patch.object(c,'safe_to_start',return_value=True))
        self.task=self.enterContext(patch.object(c,'task',side_effect=lambda cfg,action:'starting' if action=='start' else 'stopped'))
        self.pc=self.browser(c.LOCAL)
        self.mobile=self.browser(REMOTE,**{'tailscale-user-login':LOGIN})

    def browser(self,origin,**headers):
        client=self.enterContext(TestClient(self.app,base_url=origin,client=('127.0.0.1',1111)))
        client.headers.update({'Origin':origin,'X-Studio-Confirm':'1',**headers})
        return client

    def send(self,browser,name,data=None,status=200,headers=None):
        response=browser.post(c.PREFIX+name,json=data if data is not None else {},headers=headers)
        self.assertEqual(response.status_code,status)
        return response

    def test_only_declared_origins_with_live_tailnet_identity(self):
        for origin,headers in [('http://unknown.test',{}),(REMOTE,{}),(REMOTE,{'tailscale-user-login':'other'}),
                               (c.LOCAL,{'Tailscale-User-Login':LOGIN}),(c.LOCAL,{'X-Forwarded-For':'127.0.0.1'})]:
            self.assertEqual(self.browser(origin,**headers).get(c.PREFIX+'status').status_code,403)
        self.assertEqual(self.mobile.get('/status').json()['state'],'stopped')
        self.assertEqual(self.pc.get('/status').status_code,404)
        for browser in (self.pc,self.mobile):
            panel=browser.get(c.PREFIX)
            self.assertEqual(panel.status_code,200)
            self.assertNotIn('__NONCE__',panel.text)
            self.assertIn('Pristup aplikaciji OTKOR',panel.text)
            self.assertIn('Pokreni OTKOR',panel.text)
            self.assertIn('Otvori OTKOR',panel.text)
            self.assertIn("frame-ancestors 'none'",panel.headers['content-security-policy'])
            self.assertIn('no-store',panel.headers['cache-control'])
            self.assertEqual(browser.get(c.PREFIX+'start').status_code,403)
        response=self.pc.get(c.PREFIX+'status',headers={'Origin':c.UI})
        self.assertEqual(response.headers['access-control-allow-origin'],c.UI)
        self.assertEqual(set(response.json()),{'state','service'})
        self.assertEqual(self.pc.get(c.PREFIX+'status',headers={'Origin':'https://wrong.test'}).status_code,403)

    def test_only_paired_same_origin_explicit_post_with_short_one_time_challenge(self):
        self.send(self.pc,'prepare',status=403)
        self.send(self.pc,'pair',headers={'Origin':'https://wrong.test'},status=403)
        self.send(self.pc,'pair',headers={'Sec-Fetch-Site':'cross-site'},status=403)
        self.send(self.pc,'pair',headers={'X-Studio-Confirm':'0'},status=403)
        self.send(self.pc,'pair')
        self.send(self.pc,'prepare',headers={'Origin':'null'},status=403)
        code=self.send(self.pc,'invite').json()['code']
        self.assertEqual(len(code),8)
        self.send(self.mobile,'pair',{'code':'invalid'},403)
        r=self.send(self.mobile,'pair',{'code':code})
        self.assertIn('Secure',r.headers['set-cookie'])
        self.assertIn('HttpOnly',r.headers['set-cookie'])
        self.assertNotIn(code,self.ctrl.devices.read_text())
        self.send(self.mobile,'invite',status=403)
        self.assertTrue(self.mobile.get(c.PREFIX+'session').json()['paired'])
        self.send(self.browser(REMOTE,**{'tailscale-user-login':LOGIN}),'pair',{'code':code},403)
        challenge=self.send(self.mobile,'prepare').json()
        self.send(self.mobile,'start',challenge,403)
        self.send(self.mobile,'start',{**challenge,'confirm':True},403)
        challenge=self.send(self.mobile,'prepare').json()
        self.send(self.pc,'start',{**challenge,'confirm':True},403)
        self.send(self.mobile,'start',{**challenge,'confirm':True},202)
        self.send(self.mobile,'start',{**challenge,'confirm':True},403)
        self.send(self.pc,'prepare',status=409)
        self.assertEqual([x.args[1] for x in self.task.call_args_list].count('start'),1)
        self.send(self.pc,'revoke')
        self.assertFalse(self.mobile.get(c.PREFIX+'session').json()['paired'])

    def test_locks_and_recheck_after_confirmation(self):
        self.send(self.pc,'pair')
        for state in ('maintenance','busy','running','unknown'):
            self.live.return_value='absent'
            receipt=self.send(self.pc,'prepare').json()
            self.live.return_value=state
            self.send(self.pc,'start',{**receipt,'confirm':True},409)
        self.live.return_value='running'
        self.ctrl.maintenance(True)
        self.live.return_value='absent'
        self.assertEqual(self.ctrl.inspect(),'maintenance')
        self.send(self.pc,'prepare',status=409)
        with self.assertRaises(RuntimeError):self.ctrl.maintenance(False)
        self.live.return_value='running'
        self.ctrl.maintenance(False)
        self.gate.side_effect=c.Publishing()
        self.assertEqual(self.ctrl.inspect(),'maintenance')
        self.assertNotIn('start',[x.args[1] for x in self.task.call_args_list])

    def test_expired_code_attempt_limit_and_expired_confirmation(self):
        self.send(self.pc,'pair')
        code=self.send(self.pc,'invite').json()['code']
        for _ in range(5):self.send(self.mobile,'pair',{'code':'bad'},403)
        self.send(self.mobile,'pair',{'code':code},403)
        next_code=self.send(self.pc,'invite').json()['code']
        receipt=self.send(self.pc,'prepare').json()
        with patch.object(c.time,'monotonic',return_value=c.time.monotonic()+181):
            self.send(self.mobile,'pair',{'code':next_code},403)
            self.send(self.pc,'start',{**receipt,'confirm':True},403)
        self.safe.return_value=False
        self.assertEqual(self.ctrl.inspect(),'unknown')
        self.ctrl.mode.unlink()
        self.assertEqual(self.ctrl.inspect(),'unknown')
        self.assertNotIn('start',[x.args[1] for x in self.task.call_args_list])

    def test_guard_ledger_and_release_all_required(self):
        self.safe.side_effect=None
        root=self.base
        html=b'<meta name="gps-production-release-id" content="GPS-fixture">'
        (root/'dist').mkdir()
        (root/'dist/index.html').write_bytes(html)
        (root/'GPS-fixture').mkdir()
        c.write(root/'GPS-fixture/release-manifest.json',dict(release='GPS-fixture',inheritedRuntimeDelta={},
                 frontendFilesSha256={'index.html':c.digest(html)}))
        ledger=root/'garmin-dashboard.sqlite3-mcp-refresh.json'
        guard=root/'garmin-dashboard.sqlite3-run-data/garmin-mcp-source-guard.json'
        guard.parent.mkdir()
        c.write(guard,dict(phase='clear',reservedLogicalAttempts=22))
        method=self.check_guard
        for state,ok in (('received',True),('admitted',False),('unknown',False),('deferred',True)):
            c.write(ledger,dict(schema=1,jobs={'daily_summary':dict(state=state)}))
            self.assertEqual(method(root,self.ctrl.cfg),ok)
        c.write(guard,dict(phase='pending',reservedLogicalAttempts=23))
        self.assertFalse(method(root,self.ctrl.cfg))
        c.write(guard,dict(phase='clear',reservedLogicalAttempts=23))
        (root/'dist/index.html').write_bytes(html+b'changed')
        self.assertFalse(method(root,self.ctrl.cfg))

    check_guard=staticmethod(c.safe_to_start)
