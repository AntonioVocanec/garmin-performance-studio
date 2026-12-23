"""Public V2 controls: synthetic archive, fake provider and clock; no tokens/network."""
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient
from unittest import TestCase
from unittest.mock import Mock, patch
from threading import Event, Thread
import copy
import test_activity_sync as fixtures
from studio_analytics.run_queue import register_history
from studio_analytics.activity_sync import ActivitySync, NativeHold


class OperatorTests(TestCase):
    def setUp(self):
        f=self.f=fixtures.SyncTests('test_spacing_pause_restart_budget');f.setUp()
        self.addCleanup(f.doCleanups)
        f.reader.saved_session_revision.return_value=3
        f.history.sync=f.sync
        f.history.status=Mock(return_value={'ok':True})
        api=FastAPI();router=APIRouter(prefix='/api/analytics')
        def check(response,today,request):
            if request.headers.get('x-synthetic-origin')!='allowed':
                raise HTTPException(403)
        register_history(router,f.history,check);api.include_router(router)
        self.client=TestClient(api);self.addCleanup(self.client.close)

    def send(self,action='restart'):
        return self.client.post('/api/analytics/activity-sync',json={'action':action},headers={'x-synthetic-origin':'allowed'}).json()['activitySync']

    def status(self):
        r=self.client.get('/api/analytics/activity-sync/status')
        self.assertEqual(r.status_code,200);self.assertIs(r.json().get('ok'),True);self.assertIn('no-store',r.headers['cache-control'])
        return r.json()['activitySync']

    def test_status_is_passive_allowlisted_and_has_no_row_iteration(self):
        f=self.f
        f.sync.state['reason']='secret-private-value'
        with patch.object(f.sync,'status',side_effect=AssertionError):
            for _ in range(10):s=self.status()
        self.assertEqual(set(s),{'enabled','running','wait','reason','session','restartPending','workerState'})
        self.assertEqual(s['session'],{'state':'unknown','checkedAt':None});self.assertIsNone(s['reason'])
        f.reader.read.assert_not_called();f.reader.saved_session_revision.assert_not_called();f.history.status.assert_not_called()
        self.assertEqual(self.client.post('/api/analytics/activity-sync',json={'action':'restart'}).status_code,403)
        self.assertFalse(self.status()['restartPending'])

    def test_pause_restart_does_not_resume_or_touch_durable_state(self):
        f=self.f;f.send(f.page);self.send('pause')
        s=copy.deepcopy(f.sync.state);calls=f.reader.read.call_count;f.history.wake=Mock()
        self.assertTrue(self.send()['restartPending']);self.assertTrue(self.send()['restartPending'])
        f.history.wake.assert_not_called()
        f.sync.tick()
        self.assertFalse(self.status()['restartPending']);self.assertFalse(self.status()['enabled'])
        self.assertEqual(f.sync.state,s);self.assertEqual(f.reader.read.call_count,calls)

    def test_concurrent_restart_waits_for_active_operation_and_preserves_97(self):
        f=self.f;f.sync.state.update(day=f.sync.day(),used=96)
        entered=Event();release=Event();errors=[]
        def slow(*_):
            entered.set()
            if not release.wait(5):raise AssertionError('timeout')
            return f.page
        def once():
            try:f.sync.tick()
            except BaseException as e:errors.append(str(e))
        f.reader.read.side_effect=slow
        t=Thread(target=once);t.start()
        self.assertTrue(entered.wait(2))
        try:
            self.assertTrue(self.status()['running']);self.assertTrue(self.send()['restartPending'])
            f.sync.tick();self.assertTrue(self.status()['restartPending']);self.assertEqual(f.reader.read.call_count,1)
        finally:release.set();t.join(4)
        self.assertFalse(errors);self.assertFalse(t.is_alive())
        snapshot=copy.deepcopy(f.sync.state);self.assertEqual(snapshot['used'],97)
        f.sync.tick()
        self.assertEqual(snapshot,f.sync.state);self.assertFalse(self.status()['restartPending'])
        f.sync.tick();self.assertEqual(f.reader.read.call_count,1)

    def test_denial_waits_for_changed_local_grant_and_real_owner_confirmation(self):
        for code,reason,kind in ((401,'http','sign_in_required'),(403,'http','denied'),(401,'session_due','due'),(403,'owner','wrong_profile')):
            with self.subTest(kind=kind):
                f=self.f;f.reader.reset_mock();f.reader.saved_session_revision.return_value=3
                f.send(NativeHold(code,reason));self.assertEqual(self.status()['session']['state'],kind)
                calls=f.reader.read.call_count;s=copy.deepcopy(f.sync.state)
                self.send();f.sync.tick()
                self.assertEqual(s,f.sync.state)
                f.now+=3601;f.sync.tick();self.assertEqual(f.reader.read.call_count,calls)
                f.history.sync=f.sync=ActivitySync(f.history,lambda:True,lambda:f.now)
                f.now+=91;f.sync.tick();self.assertEqual(f.reader.read.call_count,calls)
                # Reauthorization outside V2; change alone cannot report success or fetch immediately.
                f.reader.saved_session_revision.return_value=4
                self.assertEqual(self.status()['session']['state'],kind)
                f.reader.read.side_effect=None;f.reader.read.return_value=f.page;f.sync.tick()
                self.assertEqual(f.reader.read.call_count,calls+1)
                self.assertEqual(self.status()['session']['state'],'verified')
                f.sync.control('check')

    def test_restart_never_releases_later_source_deadline(self):
        f=self.f;f.send(NativeHold(429,'http',7200));deadline=f.sync.state['until']
        self.assertEqual(self.status()['session']['state'],'limited')
        f.reader.saved_session_revision.return_value=900
        self.send();f.sync.tick();f.now+=6000;f.sync.tick()
        self.assertEqual(f.sync.state['until'],deadline);self.assertEqual(f.reader.read.call_count,1)
