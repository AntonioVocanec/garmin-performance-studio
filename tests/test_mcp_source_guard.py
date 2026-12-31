"""Durable MCP transport refusal, identity-fenced local persistence, no fallback on unknown."""
import asyncio,json,sqlite3
from contextlib import contextmanager,closing
from datetime import date,datetime,timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread,Event
from types import SimpleNamespace
import unittest
from unittest.mock import patch,AsyncMock,Mock
import garmin_mcp_source as mcp
import server
from garmin_reads import UNBOUNDED_HOLD
from studio_analytics import health
from studio_analytics.period_archive_retention import _ref

def reply(v,error=False):
    return SimpleNamespace(isError=error,content=[SimpleNamespace(text=v if isinstance(v,str) else json.dumps(v))])
DAY='2026-03-10'
PATH='wellness-service/wellness/dailyHeartRate'
PARAM={'date':DAY}

class GuardTests(unittest.TestCase):
    def setUp(self):
        self.temp=self.enterContext(TemporaryDirectory())
        self.root=Path(self.temp)
        self.guard_path=self.root/'guard.json'
    def test_pending_crash_restores_hold_without_network_or_clear(self):
        guard=mcp.ProviderGuard(self.guard_path)
        guard.begin(mcp.Reservation())
        before=self.guard_path.read_bytes()
        new=mcp.ProviderGuard(self.guard_path)
        with self.assertRaises(mcp.SourceBlocked):new.check()
        self.assertEqual(self.guard_path.read_bytes(),before)
        self.assertEqual(new.phase,'pending')
    def test_rate_auth_uncertain_and_clear_survive_restart(self):
        for phase in ('rate_limited','authentication','uncertain','clear'):
            # Separate path for each case ensures no previous hold is overwritten.
            path=self.root/(phase+'.json');g=mcp.ProviderGuard(path);r=mcp.Reservation()
            g.begin(r);g.finish(r,phase);again=mcp.ProviderGuard(path)
            if phase=='clear':again.check()
            else:
                with self.assertRaises(mcp.SourceBlocked):again.check()
            self.assertEqual(again.phase,phase)
    def test_failed_reservation_never_admits(self):
        g=mcp.ProviderGuard(self.guard_path)
        with patch.object(g,'_save',side_effect=OSError),self.assertRaises(mcp.SourceBlocked):g.begin(mcp.Reservation())
        self.assertEqual(g.phase,'fault')
    def test_failed_completion_keeps_pending_on_disk(self):
        g=mcp.ProviderGuard(self.guard_path);r=mcp.Reservation();g.begin(r)
        with patch.object(g,'_save',side_effect=OSError),self.assertRaises(mcp.SourceBlocked):g.finish(r,'clear')
        self.assertEqual(mcp.ProviderGuard(self.guard_path).phase,'pending')
    def test_temporary_windows_reader_retries_same_completion_only(self):
        g=mcp.ProviderGuard(self.guard_path);r=mcp.Reservation();g.begin(r)
        pending=self.guard_path.read_bytes()
        replace=mcp.os.replace
        with self.guard_path.open('rb') as reader:
            def rename(*args):
                if mcp.os.name!='nt' and not reader.closed:
                    error=PermissionError();error.winerror=32
                    raise error
                return replace(*args)
            def release(delay):
                self.assertEqual(self.guard_path.read_bytes(),pending)
                reader.close()
            with patch.object(mcp.os,'replace',side_effect=rename) as write,patch.object(mcp.time,'sleep',side_effect=release):
                if mcp.os.name=='nt':
                    g.finish(r,'clear')
                    self.assertEqual(write.call_count,2)
                    self.assertEqual(write.call_args_list[0],write.call_args_list[1])
                    self.assertEqual(mcp.ProviderGuard(self.guard_path).phase,'clear')
                else:
                    with self.assertRaises(mcp.SourceBlocked):g.finish(r,'clear')
                    self.assertEqual(write.call_count,1)
                    self.assertEqual(self.guard_path.read_bytes(),pending)
        self.assertEqual(g.reserved_attempts,1)
        self.assertFalse(list(self.root.glob('*.tmp')))
    def test_persistent_or_unrelated_guard_error_stays_blocked(self):
        for code in (5,32,33,112,None):
            with self.subTest(code=code):
                path=self.root/(str(code)+'.json')
                g=mcp.ProviderGuard(path);r=mcp.Reservation();g.begin(r)
                pending=path.read_bytes()
                error=OSError();error.winerror=code
                with patch.object(mcp.os,'replace',side_effect=error) as write,patch.object(mcp.time,'sleep') as delay:
                    with self.assertRaises(mcp.SourceBlocked):g.finish(r,'clear')
                    attempts=4 if mcp.os.name=='nt' and code in (5,32,33) else 1
                    self.assertEqual((write.call_count,delay.call_count),(attempts,attempts-1))
                self.assertEqual(path.read_bytes(),pending)
                self.assertEqual((g.phase,g.reserved_attempts),('uncertain',1))
                self.assertFalse(list(self.root.glob('*.tmp')))
    def test_wrong_waiter_cannot_abandon_other_reservation(self):
        g=mcp.ProviderGuard(self.guard_path);a,b=mcp.Reservation(),mcp.Reservation()
        g.begin(a);g.abandon(b);self.assertIs(g.active,a);g.finish(a,'clear')
        g.check()
    def test_cancel_before_dispatch_never_creates_pending(self):
        g=mcp.ProviderGuard(self.guard_path);r=mcp.Reservation();r.cancelled.set()
        with self.assertRaises(mcp.SourceBlocked):g.begin(r)
        self.assertFalse(self.guard_path.exists())
    def test_corrupt_guard_refuses_without_overwrite(self):
        self.guard_path.write_text('broken',encoding='utf8')
        g=mcp.ProviderGuard(self.guard_path)
        self.assertEqual(g.phase,'fault')
        with self.assertRaises(mcp.SourceBlocked):g.check()
        self.assertEqual(self.guard_path.read_text(),'broken')

class TransportTests(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(TemporaryDirectory()))
        self.path=self.root/'guard.json';self.db=self.root/'synthetic.sqlite3'
        self.scope=(_ref(self.db),sha256(b'301').hexdigest())
        self.expected=self.scope
        self.client=mcp.GarminMcp();self.client.configure(self.path,lambda:self.expected)
        self.loop=asyncio.new_event_loop()
        self.thread=Thread(target=self.loop.run_forever,daemon=True);self.thread.start()
        self.client.loop=self.loop;self.client.ratio_generation=1
        self.client.tools={'get_user_profile','get_heart_rates','get_stress_data','get_sleep_data','get_daily_steps'}
        self.call=AsyncMock()
        self.client.session=SimpleNamespace(call_tool=self.call)
        self.enterContext(patch.object(mcp,'client',self.client))
        self.enterContext(patch.object(server,'_data_cache',{}))
        self.enterContext(patch.object(server,'_source_limits',{}))
        self.enterContext(patch.object(server,'_source_requests',{}))
        self.enterContext(patch.object(server,'_quota_probes',set()))
        self.enterContext(patch.object(server,'ARCHIVE_PATH',self.db))
    def tearDown(self):
        self.loop.call_soon_threadsafe(self.loop.stop);self.thread.join(3);self.loop.close()
    def bind(self,*responses):
        self.call.side_effect=[reply({'profileId':301}),*responses]
    def test_logical_transport_telemetry_never_claims_physical_requests(self):
        data={'calendarDate':DAY,'heartRateValues':[[1,70]]}
        self.bind(reply(data),reply('429 Too Many Requests',True))
        self.client.read_bound('get_heart_rates',{'date':DAY},self.scope)
        with self.assertRaises(mcp.SourceLimited):
            self.client.read_bound('get_heart_rates',{'date':DAY},self.scope)
        stats=self.client.binding_status()
        self.assertIsNone(stats['externalHttpRequests'])
        self.assertEqual(stats['logicalToolStats']['get_user_profile']['calls'],1)
        heart=stats['logicalToolStats']['get_heart_rates']
        self.assertEqual((heart['calls'],heart['received'],heart['failed'],heart['byteSamples']),(2,1,1,2))
        self.assertGreater(heart['responseBytes'],0)
        self.assertNotIn(DAY,str(stats['logicalToolStats']))
        self.assertNotIn('heartRateValues',str(stats['logicalToolStats']))

    def _trend_reply(self,errors):
        self.client.tools.add('get_vo2max_trend')
        self.bind(reply({'start_date':DAY,'end_date':DAY,'sport':'running',
                         'trend':[{'date':DAY,'vo2_max':52.5}],'request_errors':errors}))
        args={'start_date':DAY,'end_date':DAY,'sport':'running'}
        return lambda:self.client.read_bound('get_vo2max_trend',args,self.scope)
    def _held_trend_error(self,errors,status,phase):
        call=self._trend_reply(errors)
        with self.assertRaises(mcp.SourceBlocked) as exc:call()
        self.assertEqual(exc.exception.status,status)
        self.assertEqual(mcp.ProviderGuard(self.path).phase,phase)
        before=self.call.await_count
        with patch.object(server,'_raw_request') as direct:
            self.assertFalse(server.safe_call(PATH,PARAM)['ok'])
            direct.assert_not_called()
        self.assertEqual(self.call.await_count,before)
    def test_trend_partial_403_is_authentication_hold_not_success(self):
        self._held_trend_error([{'source':'daily','error':'HTTP 403'}],403,'authentication')
    def test_trend_partial_429_takes_priority_over_other_error(self):
        self._held_trend_error([{'error':'HTTP 403'},{'statusCode':429,'error':'refused'}],429,'rate_limited')
    def test_trend_partial_unknown_is_uncertain_not_source_empty(self):
        self._held_trend_error([{'error':'partial response'}],502,'uncertain')
    def test_trend_explicit_empty_errors_can_clear_guard(self):
        call=self._trend_reply([])
        self.assertEqual(call()['trend'][0]['vo2_max'],52.5)
        self.assertEqual(mcp.ProviderGuard(self.path).phase,'clear')
    def test_scope_and_generation_confirmed_and_owner_rejection(self):
        self.bind(reply({'calendarDate':DAY,'restingHeartRate':40}))
        data=self.client.read('get_heart_rates',{'date':DAY})
        self.assertEqual(data['restingHeartRate'],40)
        self.assertEqual(self.call.await_count,2)
        marker=self.client.marker()
        self.assertTrue(self.client.marker_current(marker))
        self.client.ratio_generation+=1
        self.assertFalse(self.client.marker_current(marker))
        with self.assertRaises(mcp.SourceBlocked):
            with self.client.producer_lease(self.scope):pass
    def test_explicit_foreign_owner_never_reaches_fallback_or_cache(self):
        self.bind(reply({'calendarDate':DAY,'restingHeartRate':90,'ownerId':302}))
        with patch.object(server,'garmin_get') as direct:
            result=server.safe_call(PATH,PARAM)
            self.assertEqual(result['status'],403);direct.assert_not_called()
        self.assertEqual(mcp.ProviderGuard(self.path).phase,'authentication')
        self.assertFalse(server._data_cache)
    def test_wrong_numeric_profile_blocks_before_data(self):
        self.call.return_value=reply({'profileId':302})
        with patch.object(server,'garmin_get') as direct:
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],403);direct.assert_not_called()
        self.call.assert_awaited_once_with('get_user_profile',{})
    def test_profile_shape_missing_only_valid_pre_data_fallback(self):
        self.call.return_value=reply({'displayName':'synthetic'})
        with patch.object(server,'garmin_get',return_value={'fallback':True}) as direct:
            self.assertTrue(server.safe_call(PATH,PARAM)['ok'])
            direct.assert_called_once()
        self.call.assert_awaited_once_with('get_user_profile',{})
        self.assertEqual(mcp.ProviderGuard(self.path).phase,'clear')
    def test_rate_limit_text_durable_and_no_direct_even_other_source(self):
        self.bind(reply('Error: Garmin rate limit hit'))
        with patch.object(server,'garmin_get') as direct:
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],429)
            self.assertEqual(server.safe_call('unsupported-service/resource')['status'],429)
            direct.assert_not_called()
        self.assertEqual(self.call.await_count,2)
        self.assertEqual(mcp.ProviderGuard(self.path).phase,'rate_limited')
        self.assertGreaterEqual(server._cooldown(server._source_scope(server.source_cache_key(PATH,PARAM))),UNBOUNDED_HOLD-3)
    def test_plain_auth_failure_and_restart_durable_no_fallback(self):
        self.bind(reply('Error Garmin authentication failed'))
        with patch.object(server,'garmin_get') as direct:
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],401);direct.assert_not_called()
        new=mcp.GarminMcp();new.configure(self.path,lambda:self.scope)
        with self.assertRaises(mcp.SourceBlocked):new.check_provider()
        self.assertEqual(new.guard.phase,'authentication')
    def test_unknown_timeout_and_malformed_never_fallback(self):
        for result in (TimeoutError(),reply('Error Garmin request did not return and was abandoned.'),reply('{broken')):
            # Separate guard and generation for each independently fabricated failure.
            fresh=mcp.ProviderGuard(self.root/('case-'+str(self.call.await_count)+'.json'))
            self.client.guard=fresh;self.client._owner=None;self.client.ratio_generation+=1
            self.bind(result)
            server._data_cache.clear()
            with patch.object(server,'garmin_get') as direct:
                self.assertIn(server.safe_call(PATH,PARAM)['status'],(502,504));direct.assert_not_called()
            self.assertEqual(mcp.ProviderGuard(fresh.path).phase,'uncertain')
    def test_retired_session_response_cannot_write(self):
        self.call.side_effect=None
        async def late(name,args):
            if name=='get_user_profile':return reply({'profileId':301})
            self.client.ratio_generation+=1
            return reply({'calendarDate':DAY,'restingHeartRate':55})
        self.call.side_effect=late
        with patch.object(server,'garmin_get') as direct:
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],503);direct.assert_not_called()
        self.assertFalse(server._data_cache)
        self.assertEqual(mcp.ProviderGuard(self.path).phase,'uncertain')
    def test_unavailable_before_dispatch_can_fallback(self):
        self.client.session=None
        with patch.object(server,'garmin_get',return_value={'fallback':True}) as direct:
            self.assertTrue(server.safe_call(PATH,PARAM)['ok']);direct.assert_called_once()
        self.call.assert_not_awaited()
    def test_wrong_date_contract_fault_does_not_repeat_or_fallback(self):
        self.bind(reply({'calendarDate':'2026-03-11','restingHeartRate':60}))
        with patch.object(server,'garmin_get') as direct:
            for _ in range(3):self.assertEqual(server.safe_call(PATH,PARAM,force_refresh=True)['status'],422)
            direct.assert_not_called()
        self.assertEqual(self.call.await_count,2)
    def test_exact_local_write_close_reopen_and_no_prior_generation(self):
        @contextmanager
        def db():
            with closing(sqlite3.connect(self.db)) as conn:
                yield conn
                conn.commit()
        with db() as c:c.execute('CREATE TABLE health_observations(observation_date TEXT NOT NULL,metric TEXT NOT NULL,value REAL NOT NULL,source TEXT NOT NULL,fetched_at TEXT NOT NULL,PRIMARY KEY(observation_date,metric))')
        stamp=datetime.now(timezone.utc).isoformat()
        source={'calendarDate':DAY,'restingHeartRate':42}
        self.bind(reply(source))
        with patch.object(server,'archive_connection',db),patch.object(server,'iso_today',return_value=date(2026,3,11)):
            self.assertTrue(server.safe_call(PATH,PARAM)['archiveWriteOk'])
            marker=self.client.marker()
            self.assertTrue(health.store_mcp_day(server,'sleep-service/sleep/dailySleep',PARAM,
                   {'dailySleepDTO':{'calendarDate':DAY,'sleepTimeSeconds':0,'sleepScores':{'overall':{'value':0}}}},marker,stamp))
            self.client.ratio_generation+=1
            self.assertFalse(health.store_mcp_day(server,PATH,PARAM,{'calendarDate':DAY,'restingHeartRate':81},marker,stamp))
        with db() as c:
            rows=c.execute('SELECT metric,value,source FROM health_observations ORDER BY metric').fetchall()
        self.assertEqual(rows,[('restingHeartRate',42.0,'mcp:get_heart_rates'),('sleepScore',0.0,'mcp:get_sleep_data'),('sleepSeconds',0.0,'mcp:get_sleep_data')])


    def test_explicit_probe_is_one_logical_request_and_sanitized(self):
        self.call.return_value=reply({'profileId':301,'name':'private sentinel'})
        first=self.client.probe_binding();second=self.client.probe_binding()
        self.assertEqual(self.call.await_count,1)
        self.assertTrue(first['ownerMatch'])
        self.assertEqual(first,second)
        self.assertEqual(first['logicalProfileRequests'],1)
        self.assertEqual(first['reservedLogicalAttempts'],1)
        self.assertNotIn('301',json.dumps(first))
        self.assertNotIn('private sentinel',json.dumps(first))
        self.assertEqual(mcp.ProviderGuard(self.path).reserved_attempts,1)
    def test_unsupported_profile_probe_does_not_repeat_or_infer(self):
        self.call.return_value=reply({'displayName':'synthetic'})
        for _ in range(3):self.assertEqual(self.client.probe_binding()['state'],'profile_missing')
        self.assertEqual(self.call.await_count,1)
    def test_explicit_numeric_nested_settings_profile_can_bind(self):
        self.call.return_value=reply({'userData':{'profileId':301}})
        self.assertEqual(self.client.probe_binding()['state'],'verified')
        self.call.assert_awaited_once()
    def test_one_authenticated_dated_summary_binds_and_reuses_without_duplicate(self):
        self.client.tools.add('get_user_summary')
        data={'calendarDate':DAY,'userProfileId':301,'activeKilocalories':0,'totalKilocalories':2000}
        self.bind(reply(data))
        # Override the profile response to simulate the stock settings without numeric ID.
        self.call.side_effect=[reply({'userData':{}}),reply(data)]
        info=self.client.probe_binding(DAY)
        self.assertEqual(info['state'],'verified')
        self.assertEqual(info['logicalProfileRequests'],1)
        self.assertEqual(info['logicalSummaryBindingRequests'],1)
        self.assertEqual(self.client.read_bound('get_user_summary',{'date':DAY},self.scope),data)
        self.assertEqual(self.call.await_count,2)
    def test_summary_binding_wrong_date_or_owner_seals_auth_hold(self):
        for i,data in enumerate(({'calendarDate':'2026-03-11','userProfileId':301},{'calendarDate':DAY,'userProfileId':302})):
            self.client.guard=mcp.ProviderGuard(self.root/('bad-'+str(i)+'.json'))
            self.client.ratio_generation+=1;self.client._owner=None
            self.client.tools.add('get_user_summary')
            self.call.side_effect=[reply({'userData':{}}),reply(data)]
            self.assertNotEqual(self.client.probe_binding(DAY)['state'],'verified')
            self.assertEqual(self.client.guard.phase,'authentication')
            self.assertIsNone(self.client.current_producer())
    def test_cached_scope_generation_change_rejects_old_read(self):
        self.bind(reply({'calendarDate':DAY,'restingHeartRate':42}))
        with patch.object(health,'store_mcp_day',return_value=True):
            self.assertEqual(server.safe_call(PATH,PARAM)['data']['restingHeartRate'],42)
            self.client.ratio_generation+=1
            self.client.session=None
            with patch.object(server,'garmin_get',return_value={'fallbackNew':1}) as direct:
                self.assertEqual(server.safe_call(PATH,PARAM)['data'],{'fallbackNew':1})
                direct.assert_called_once()
    def test_structured_rate_refusal_cannot_be_treated_as_data(self):
        self.bind(reply({'ok':False,'statusCode':429,'error':'limited'}))
        with patch.object(server,'garmin_get') as direct:
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],429);direct.assert_not_called()
        self.assertEqual(mcp.ProviderGuard(self.path).phase,'rate_limited')

    def test_passive_local_only_never_opens_provider_even_force(self):
        self.client.local_only=True
        with patch.object(server,'garmin_get') as direct:
            for force in (False,True):
                self.assertEqual(server.safe_call(PATH,PARAM,force_refresh=force)['status'],503)
            direct.assert_not_called()
        self.call.assert_not_awaited()
    def test_admitted_refresh_fills_cache_and_passive_reads_never_dispatch(self):
        self.client.local_only=True
        self.bind(reply({'calendarDate':DAY,'restingHeartRate':42}))
        with patch.object(health,'store_mcp_day',return_value=True):
            with self.client.refresh_permission():
                self.assertEqual(server.safe_call(PATH,PARAM)['data']['restingHeartRate'],42)
            with patch.object(server,'garmin_get') as direct:
                self.assertEqual(server.safe_call(PATH,PARAM,force_refresh=True)['data']['restingHeartRate'],42)
                direct.assert_not_called()
        self.assertEqual(self.call.await_count,2)
    def test_direct_passive_api_rejected_before_bearer(self):
        self.client.local_only=True
        with patch.object(server,'obtain_bearer_token') as token,self.assertRaises(server.GarminError):
            server.garmin_get('synthetic')
        token.assert_not_called()

    def test_database_backed_local_loader_after_restart_without_session(self):
        @contextmanager
        def db():
            with closing(sqlite3.connect(self.db)) as conn:
                yield conn
                conn.commit()
        with db() as c:c.execute('CREATE TABLE health_observations(observation_date TEXT NOT NULL,metric TEXT NOT NULL,value REAL NOT NULL,source TEXT NOT NULL,fetched_at TEXT NOT NULL,PRIMARY KEY(observation_date,metric))')
        self.bind(reply({'calendarDate':DAY,'restingHeartRate':41}))
        with patch.object(server,'archive_connection',db),patch.object(server,'iso_today',return_value=date(2026,3,11)):
            self.assertTrue(server.safe_call(PATH,PARAM)['archiveWriteOk'])
            # New process/client: no provider session and no RAM cache. The existing
            # immutable expected DB pin permits previously verified local read.
            fresh=mcp.GarminMcp()
            fresh.configure(self.path,lambda:self.scope,local_only=True,
                            local_loader=lambda path,params,scope:health.read_local_mcp_day(server,path,params,scope))
            with patch.object(mcp,'client',fresh),patch.object(server,'garmin_get') as direct:
                server._data_cache.clear()
                local=server.safe_call(PATH,PARAM,force_refresh=True)
                self.assertEqual(local['data']['restingHeartRate'],41)
                self.assertTrue(local['partial']);self.assertTrue(local['_noSourceRead'])
                direct.assert_not_called()
    def test_capture_callback_receives_same_generation_lease_and_stamps(self):
        calls=[]
        def writer(path,params,data,producer,scope,requested,fetched):
            self.assertEqual(self.client.current_producer(),scope)
            self.assertEqual(producer,'mcp');self.assertLessEqual(requested,fetched)
            calls.append((path,scope))
            return True
        self.client._local_writer=writer
        self.bind(reply({'calendarDate':DAY,'restingHeartRate':42}))
        with patch.object(health,'store_mcp_day',return_value=True):
            self.assertTrue(server.safe_call(PATH,PARAM)['archiveWriteOk'])
        self.assertEqual(calls,[(PATH,self.scope)])

    def test_actual_passive_dashboard_and_forced_get_do_not_contact_garmin(self):
        from fastapi.testclient import TestClient
        from garmin_reads import GarminReadPool
        import app
        self.client.local_only=True
        pool=GarminReadPool();self.addCleanup(pool.executor.shutdown)
        with patch.multiple(server,API_KEY='synthetic-key',_archive_schema_ready=False,
                BACKUP_DIR=self.root/'backups',dashboard_reads=pool,
                iso_today=lambda:date(2026,3,11),
                cached_runna_schedule=lambda *_:dict(ok=True,configured=False)),patch.object(server,'_raw_request') as wire,patch.object(server,'obtain_bearer_token') as token:
            server.initialize_archive()
            from fastapi import FastAPI
            api=FastAPI();api.add_api_route('/api/dashboard',app.get_dashboard)
            c=TestClient(api)
            for force in ('false','true'):
                response=c.get('/api/dashboard',params={'date':DAY,'force':force})
                self.assertEqual(response.status_code,200)
            wire.assert_not_called();token.assert_not_called()
        self.call.assert_not_awaited()

    def test_selective_persisted_slot_never_dispatches_even_force(self):
        stamp=datetime.now(timezone.utc).isoformat()
        data={'calendarDate':DAY,'restingHeartRate':44}
        self.client._local_loader=lambda path,params,scope: {'ok':True,'data':data,'partial':True,'freshness':'stale','_fetchedAt':stamp} if path==PATH else None
        with patch.object(server,'garmin_get',return_value={'ordinary':True}) as direct:
            for force in (False,True):
                value=server.safe_call(PATH,PARAM,force_refresh=force)
                self.assertEqual(value['data'],data);self.assertTrue(value['_noSourceRead'])
            self.assertTrue(server.safe_call('uncovered-service/field')['data']['ordinary'])
            direct.assert_called_once_with('uncovered-service/field',None)
        self.call.assert_not_awaited()
    def test_selective_registered_missing_or_corrupt_slot_no_network(self):
        self.client._local_covered=lambda path,params:path==PATH
        self.client._local_loader=lambda *args:None
        with patch.object(server,'garmin_get') as direct:
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],503)
            self.client._local_loader=Mock(side_effect=ValueError('corrupt local source'))
            self.assertEqual(server.safe_call(PATH,PARAM,force_refresh=True)['status'],503)
            # Old unbound cache may exist but cannot authorize a covered slot.
            server._data_cache[server.source_cache_key(PATH,PARAM)]=(server.time.monotonic(),{'ok':True,'data':{'restingHeartRate':99},'_fetchedAt':datetime.now(timezone.utc).isoformat()},0)
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],503)
            direct.assert_not_called()
        self.call.assert_not_awaited()
    def test_selective_authorized_refresh_updates_verified_ram(self):
        self.client._local_covered=lambda path,params:path==PATH
        self.client._local_loader=lambda *args:{'ok':True,'data':{'restingHeartRate':40},'_fetchedAt':'2026-03-10T00:00:00+00:00','partial':True}
        self.bind(reply({'calendarDate':DAY,'restingHeartRate':42}))
        with patch.object(health,'store_mcp_day',return_value=True):
            with self.client.refresh_permission():
                self.assertEqual(server.safe_call(PATH,PARAM)['data']['restingHeartRate'],42)
            self.assertEqual(server.safe_call(PATH,PARAM,force_refresh=True)['data']['restingHeartRate'],42)
        self.assertEqual(self.call.await_count,2)
    def test_selective_owner_pin_lost_fails_closed_known_slot(self):
        self.client._local_covered=lambda path,params:path==PATH
        self.client._local_loader=Mock(return_value={'ok':True,'data':{'restingHeartRate':44}})
        self.expected=None
        with patch.object(server,'garmin_get') as direct:
            self.assertEqual(server.safe_call(PATH,PARAM)['status'],503)
            direct.assert_not_called()
        self.client._local_loader.assert_not_called()
        self.call.assert_not_awaited()
