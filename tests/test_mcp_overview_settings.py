"""Synthetic local HR settings, exact stock tool semantics with mocked transport."""
import asyncio,json
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch,AsyncMock
from zipfile import ZipFile

import server as core
import garmin_mcp_source as transport
from studio_analytics import period_archive_retention as retention,mcp_overview_settings as zones
from studio_analytics.run_queue import backup_runs

CFG={'sport':'RUNNING','trainingMethod':'LACTATE_THRESHOLD','maxHeartRateUsed':185,
     'restingHeartRateUsed':40,'lactateThresholdHeartRateUsed':169,
     'zone1Floor':100,'zone2Floor':120,'zone3Floor':140,'zone4Floor':160,'zone5Floor':175}

def reply(value,error=False):
    return SimpleNamespace(isError=error,content=[SimpleNamespace(text=value if isinstance(value,str) else json.dumps(value))])

class Settings(TestCase):
    def setUp(self):
        self.folder=Path(self.enterContext(TemporaryDirectory()))
        self.db=self.folder/'local.sqlite'
        self.owner=sha256(b'301').hexdigest()
        self.scope=(retention._ref(self.db),self.owner)
        self.expected=self.scope
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.enterContext(patch.multiple(core,ARCHIVE_PATH=self.db,_data_cache={},_source_requests={},_source_limits={}))
        self.client=transport.GarminMcp()
        self.client.configure(self.folder/'transport.json',lambda:self.expected,
            local_loader=lambda path,params,scope:zones.read_exact(core,path,params,scope),
            local_covered=zones.covered_exact)
        self.loop=asyncio.new_event_loop()
        self.thread=Thread(target=self.loop.run_forever,daemon=True);self.thread.start()
        self.addCleanup(self.close_loop)
        self.client.loop=self.loop;self.client.ratio_generation=1
        self.client.tools={'get_user_profile',zones.TOOL}
        self.call=AsyncMock()
        self.client.session=SimpleNamespace(call_tool=self.call)
        self.enterContext(patch.object(transport,'client',self.client))
        self.enterContext(patch.object(core,'garmin_get',side_effect=AssertionError('No real provider')))
        self.enterContext(patch.object(core,'_raw_request',side_effect=AssertionError('No real provider')))

    def close_loop(self):
        self.loop.call_soon_threadsafe(self.loop.stop);self.thread.join(3);self.loop.close()

    def seed(self):
        self.call.side_effect=[reply({'profileId':301}),reply({**CFG,'privateSentinel':'never retained'})]
        self.assertEqual(zones.make_job(core,self.client,self.client.current_scope).run().state,'received')
        self.assertEqual(self.call.await_count,2)
        self.assertEqual(self.call.call_args.args,(zones.TOOL,zones.ARGS))
        return zones._scope(self.folder,self.db,self.scope)/zones.FILE

    def test_exact_owner_snapshot_survives_session_loss_and_force_local_only(self):
        # Before the first refresh, missing source is not an alternate GET.
        self.assertFalse(core.safe_call(zones.PATH,None,True)['ok'])
        self.call.assert_not_awaited()
        leaf=self.seed();self.assertNotIn('privateSentinel',leaf.read_text('utf-8'))
        record=json.loads(leaf.read_bytes())
        self.assertNotIn('date',record)
        self.assertEqual(record['configuration'],CFG)
        self.client.session=None
        local=core.safe_call(zones.PATH,None,True)
        self.assertTrue(local['_noSourceRead']);self.assertTrue(local['currentSettingsOnly'])
        self.assertEqual(local['data'],[CFG]);self.assertEqual(local['_fetchedAt'],record['observedAt'])
        self.expected=None
        self.assertFalse(core.safe_call(zones.PATH,None,True)['ok'])
        self.expected=(self.scope[0],sha256(b'302').hexdigest())
        self.assertFalse(core.safe_call(zones.PATH,None,True)['ok'])
        core.garmin_get.assert_not_called();core._raw_request.assert_not_called()
        self.assertEqual(self.call.await_count,2)

    def test_verified_absence_does_not_invent_default_and_no_fallback(self):
        self.seed()
        self.call.side_effect=None
        self.call.return_value=reply('No configured heart-rate zones found for sport RUNNING.')
        self.assertEqual(zones.make_job(core,self.client,self.client.current_scope).run().state,'empty')
        self.assertEqual(self.client.guard.phase,'clear')
        local=core.safe_call(zones.PATH,None,True)
        self.assertTrue(local['ok']);self.assertEqual(local['data'],[])
        self.assertEqual(self.call.await_count,3)
        core.garmin_get.assert_not_called()

    def test_bad_config_wrong_owner_stale_and_future_never_replace(self):
        leaf=self.seed();old=leaf.read_bytes();marker=self.client.marker()
        current=self.client.stamps()
        now=datetime.now(timezone.utc);stamps=((now-timedelta(seconds=.1)).isoformat(),now.isoformat())
        for data in ({**CFG,'sport':'DEFAULT'},{**CFG,'zone5Floor':160},
                     {**CFG,'zone3Floor':True},{**CFG,'userProfileId':302}):
            with self.assertRaises((ValueError,transport.SourceBlocked)):
                zones.capture(core,self.client,data,self.scope,marker,stamps)
            self.assertEqual(leaf.read_bytes(),old)
        future=(datetime.now(timezone.utc)+timedelta(days=1)).isoformat()
        with self.assertRaises(ValueError):
            zones.capture(core,self.client,CFG,self.scope,marker,(future,future))
        self.assertFalse(zones.capture(core,self.client,CFG,self.scope,marker,current))
        self.assertEqual(leaf.read_bytes(),old)

    def test_rate_refusal_preserved_config_no_other_read(self):
        leaf=self.seed();old=leaf.read_bytes()
        self.call.side_effect=None
        self.call.return_value=reply('Error retrieving heart-rate zones: HTTP 429 Retry-After 900')
        with self.assertRaises(transport.SourceBlocked) as exc:zones.make_job(core,self.client,self.client.current_scope).run()
        self.assertEqual(exc.exception.status,429)
        self.assertEqual(transport.ProviderGuard(self.folder/'transport.json').phase,'rate_limited')
        self.assertEqual(leaf.read_bytes(),old)
        self.assertEqual(core.safe_call(zones.PATH,None,True)['data'],[CFG])
        core.garmin_get.assert_not_called()

    def test_corrupt_config_is_unavailable_without_provider_or_rewrite(self):
        leaf=self.seed();data=leaf.read_text('utf-8')
        corrupted=data.replace('"sport":"RUNNING"','"sport":"DEFAULT","sport":"RUNNING"').encode()
        leaf.write_bytes(corrupted)
        self.assertFalse(core.safe_call(zones.PATH,None,True)['ok'])
        core.garmin_get.assert_not_called();core._raw_request.assert_not_called()
        self.assertEqual(leaf.read_bytes(),corrupted)
        self.assertEqual(self.call.await_count,2)

    def test_confirmed_empty_exact_bound_form_only(self):
        msg='No configured heart-rate zones found for sport RUNNING.'
        fn=transport._confirmed_empty
        self.assertEqual(fn(zones.TOOL,zones.ARGS,msg,bound=True,is_error=False)['requestedSport'],'RUNNING')
        for args,body,bound,err in (({},msg,True,False),(zones.ARGS,msg+' extra',True,False),
                                  (zones.ARGS,msg,False,False),(zones.ARGS,msg,True,True)):
            self.assertIsNone(fn(zones.TOOL,args,body,bound=bound,is_error=err))

    def test_actual_backup_namespace_and_restore_same_owner_only(self):
        self.seed()
        destination=self.folder/'fixture-copy.sqlite'
        backup_runs(self.db,destination,daily_zone=core.LOCAL_TZ)
        path=destination.with_suffix('.run-data.zip')
        with ZipFile(path) as z:
            self.assertIsNone(z.testzip())
            self.assertIn(zones.PREFIX+zones.FILE,z.namelist())
            self.assertFalse(any(name.startswith('daily-source-history/') for name in z.namelist()))
        other=self.folder/'restored';other.mkdir();newdb=other/'new.sqlite'
        target=(retention._ref(newdb),self.owner)
        (other/retention.BIND).write_bytes(retention._binding(newdb,self.owner))
        zones.restore(path,other,newdb,target)
        self.assertEqual(zones._load(other,newdb,target)['configuration'],CFG)
        with self.assertRaises(ValueError):zones.restore(path,other,newdb,target)
        foreign=self.folder/'foreign';foreign.mkdir();foreign_db=foreign/'new.sqlite'
        wrong=sha256(b'302').hexdigest()
        (foreign/retention.BIND).write_bytes(retention._binding(foreign_db,wrong))
        with self.assertRaises(ValueError):zones.restore(path,foreign,foreign_db,(retention._ref(foreign_db),wrong))
        self.assertFalse((foreign/zones.FOLDER).exists())
        core.garmin_get.assert_not_called()
