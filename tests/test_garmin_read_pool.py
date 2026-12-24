import unittest
from threading import Barrier, Event
from concurrent.futures import Future, ThreadPoolExecutor
from unittest.mock import patch
from garmin_reads import GarminReadPool


class GarminReadTests(unittest.TestCase):
    def test_registry_protects_eight_live_batches_and_reclaims_finished(self):
        pool = GarminReadPool()
        self.addCleanup(pool.executor.shutdown)
        with patch('garmin_reads.monotonic', return_value=10):
            batches = [{} for _ in range(10)]
            tokens = [pool.retain(day, batch) for day, batch in enumerate(batches[:8])]
            self.assertIsNone(pool.retain(8, batches[8]))
            self.assertIsNone(pool.retain(9, batches[9]))
            self.assertEqual(len(pool.batches), 8)
            self.assertIs(pool.resume(0, tokens[0]), batches[0])
            self.assertIsNone(pool.resume(1, tokens[0]))
            for day, token in enumerate(tokens):
                pool.finish(day,token)
            self.assertIs(pool.resume(0,tokens[0]), batches[0])
            ninth = pool.retain(8,batches[8])
            self.assertIsNone(pool.resume(0,tokens[0]))
            self.assertIs(pool.resume(8,ninth), batches[8])
            self.assertEqual(len(pool.batches),8)

    def test_registry_ttl_boundary_restart_and_namespace(self):
        pool, fresh = GarminReadPool(), GarminReadPool()
        self.addCleanup(pool.executor.shutdown)
        self.addCleanup(fresh.executor.shutdown)
        batch = {}
        with patch('garmin_reads.monotonic', return_value=100):
            token = pool.retain(('energy','day'),batch)
        for now, expected in ((159.999,batch),(160,None),(160.001,None)):
            with patch('garmin_reads.monotonic', return_value=now):
                self.assertIs(pool.resume(('energy','day'),token),expected)
                self.assertIsNone(pool.resume('day',token))
                self.assertIsNone(fresh.resume(('energy','day'),token))
        self.assertEqual(len(pool.batches),0)

    def test_parallel_continuations_initialize_and_share_activity_details_once(self):
        pool = GarminReadPool()
        self.addCleanup(pool.executor.shutdown)
        calls = []
        batch = {'details':{}}
        token = pool.retain('day',batch)
        gate = Barrier(2)
        def read(token):
            resumed = pool.resume('day',token)
            gate.wait(timeout=2)
            specs = {part: (part, lambda part=part: calls.append(part) or {'ok':True,'data':part})
                     for part in ('details','workout')}
            return pool.collect(pool.detail_jobs(resumed,specs,retry=True),1)
        with ThreadPoolExecutor(max_workers=2) as concurrency:
            a,b = list(concurrency.map(read,[token,token]))
        self.assertEqual(a,b)
        self.assertCountEqual(calls,['details','workout'])

    def test_real_capacity_refusal_retries_only_rejected_reads(self):
        pool = GarminReadPool(workers=12,capacity=48)
        stop = Event()
        self.addCleanup(lambda: (stop.set(),pool.executor.shutdown()))
        accepted = [pool.submit(i,lambda: stop.wait(4) and {'ok':True}) for i in range(48)]
        self.assertEqual(len(pool.pending),48)
        calls = []
        def read():
            calls.append('new')
            return {'ok':True,'data':0}
        refused = pool.submit('next',read)
        jobs = {'existing':accepted[0],'new':refused}
        specs = {'new':('next',read)}
        self.assertEqual((refused.result()['status'],refused.result()['_pending']),(503,True))
        self.assertIs(pool.deferred_jobs(jobs,specs)['existing'],accepted[0])
        self.assertEqual(len(pool.pending),48)
        stop.set()
        for job in accepted:
            job.result(timeout=2)
        progressed = pool.deferred_jobs(jobs,specs)
        self.assertEqual(pool.collect(progressed,1)['new']['data'],0)
        self.assertIs(pool.deferred_jobs(jobs,specs)['new'],progressed['new'])
        self.assertEqual(calls,['new'])

    def test_transport_status_is_not_pool_saturation(self):
        pool = GarminReadPool()
        self.addCleanup(pool.executor.shutdown)
        futures = {code:pool.submit(code,lambda code=code:{'ok':False,'status':code})
                   for code in (429,503,504)}
        for code, result in pool.collect(futures,1).items():
            self.assertEqual(result['status'],code)
            self.assertFalse(result.get('_pending'))
        self.assertEqual(pool.deferred_jobs(futures,{}),futures)

    def test_selected_day_can_finish_while_a_majority_of_secondary_reads_are_pending(self):
        from concurrent.futures import Future
        from time import monotonic
        pool = GarminReadPool()
        try:
            jobs = {k: Future() for k in ('day', 'history', 'zones', 'profile', 'archive')}
            jobs['day'].set_result({'ok': True, 'data': 0})
            started = monotonic()
            result = pool.collect_dashboard(jobs, timeout=1.5, grace=0, critical={jobs['day']})
            self.assertLess(monotonic() - started, .5)
            self.assertEqual(result['day']['data'], 0)
            self.assertTrue(all(result[k]['status'] == 504 for k in jobs if k != 'day'))
            for job in list(jobs.values())[1:]:
                job.set_result({'ok': True})
            self.assertTrue(all(v['ok'] for v in pool.collect_dashboard(jobs, 1).values()))
        finally:
            pool.executor.shutdown()

    def test_failure_of_core_sources_keeps_the_existing_majority_window(self):
        from concurrent.futures import Future
        from threading import Timer
        pool = GarminReadPool()
        jobs = {k: Future() for k in ('day', 'history', 'zones')}
        jobs['day'].set_result({'ok': False, 'status': 503})
        ready = Timer(.04, jobs['history'].set_result, args=({'ok': True, 'data': 17},))
        ready.start()
        try:
            result = pool.collect_dashboard(jobs, timeout=1, grace=0, critical={jobs['day']})
            self.assertEqual(result['history']['data'], 17)
            self.assertEqual(result['zones']['status'], 504)
        finally:
            ready.join()
            pool.executor.shutdown()

    def test_fast_timeout_shared_saturation_and_recovery(self):
        pool = GarminReadPool(workers=2, capacity=2)
        release, started = Event(), Event()
        def slow():
            started.set()
            release.wait(5)
            return {'ok': True, 'data': 0}
        try:
            a = pool.submit('one-date', slow)
            self.assertTrue(started.wait(1))
            forced = lambda: self.fail('Force must share the source read already admitted for this key')
            self.assertIs(pool.submit('one-date', forced), a)
            fast = pool.submit('fast', lambda: {'ok': True, 'data': []})
            fast.result(timeout=1)
            result = pool.collect({'fast': fast, 'slow': a}, .01)
            self.assertEqual(result['fast'], {'ok': True, 'data': []})
            self.assertEqual(result['slow']['status'], 504)
            b = pool.submit('other-date', slow)
            for _ in range(20):
                self.assertEqual(pool.submit('full', slow).result()['status'], 503)
            release.set()
            self.assertEqual(pool.collect({'a': a, 'b': b}, 1)['a']['data'], 0)
            again = pool.submit('full', lambda: {'ok': True})
            self.assertTrue(again.result(timeout=1)['ok'])
        finally:
            release.set()
            pool.executor.shutdown(wait=True)


    def test_dashboard_returns_other_metrics_and_recovers_after_a_timeout(self):
        from contextlib import ExitStack
        from datetime import date
        from unittest.mock import patch
        import sqlite3
        import server
        day = date(2026, 12, 3)
        blocked = Event()
        started = Event()
        calls = []
        def source(path, params, force_refresh=False):
            calls.append(path)
            if 'dailyHeartRate' in path:
                started.set()
                blocked.wait(2)
            return {'ok': True, 'data': []}
        def no_archive():
            raise sqlite3.OperationalError('isolated test')
        pool = GarminReadPool()
        try:
            with ExitStack() as stack:
                for name, value in {
                    'API_KEY': 'fixture', 'dashboard_reads': pool, 'DASHBOARD_SOURCE_BUDGET': 3.0,
                    'initialize_archive': no_archive, 'safe_call': source,
                    'cached_runna_schedule': lambda *_: {'ok': True, 'configured': False},
                    'safe_garmin_training_call': lambda *_: {'ok': True, 'data': {}},
                    'fetch_activity_history': lambda *_: {'ok': True, 'data': []}
                }.items():
                    stack.enter_context(patch.object(server, name, value))
                from time import monotonic
                start = monotonic()
                partial = server.build_dashboard(day)
                self.assertLess(monotonic()-start, 1.8)
                self.assertTrue(started.is_set())
                self.assertEqual(partial['date'], str(day))
                self.assertEqual(partial['sources']['heartRate']['status'], 504)
                self.assertTrue(partial['sources']['dailySummaries']['ok'])
                self.assertEqual(partial['sources']['activities']['count'], 0)
                blocked.set()
                count = len(calls)
                healthy = server.build_dashboard(day, continuation=partial["continuation"])
                self.assertEqual(len(calls), count)
                self.assertIsNone(healthy["continuation"])
                with self.assertRaises(server.GarminError):
                    server.build_dashboard(date(2026, 12, 4), continuation=partial["continuation"])
                self.assertTrue(healthy['sources']['heartRate']['ok'])
        finally:
            blocked.set()
            pool.executor.shutdown(wait=True)

    def test_simultaneous_dashboard_and_energy_keep_date_and_source_contracts(self):
        from contextlib import ExitStack
        from datetime import date,timedelta
        from local_nutrition_evidence import LocalDays,SUMMARY
        from studio_analytics import mcp_passive_daily
        from unittest.mock import patch
        import server
        for energy_day in (date(2026,12,3),date(2026,12,4)):
            with self.subTest(energy_day=energy_day), ExitStack() as stack:
                day=date(2026,12,3)
                local=LocalDays(stack,day+timedelta(days=2),deny=False)
                local.save(day,2130,0);local.save(day+timedelta(days=1),2240,0)
                pool=GarminReadPool()
                stack.callback(pool.executor.shutdown)
                stack.enter_context(patch.multiple(server,API_KEY='fixture',dashboard_reads=pool,
                    cached_runna_schedule=lambda *_:{'ok':True,'configured':False},
                    safe_garmin_training_call=lambda *_:{'ok':True,'data':{}},
                    fetch_activity_history=lambda *_a,**_k:{'ok':False,'data':[]}))
                # Registered stage2 families exercise the real production
                # safe_call and local DTO. Unregistered legacy sources remain
                # deliberately absent in this synthetic dashboard fixture.
                real=server.safe_call
                reads=[]
                def source(path,params=None,force_refresh=False):
                    if mcp_passive_daily.registered(path,params):
                        reads.append((path,params))
                        return real(path,params,force_refresh)
                    return {'ok':False,'status':503,'_noSourceRead':True}
                stack.enter_context(patch.object(server,'safe_call',side_effect=source))
                direct=stack.enter_context(patch.object(server,'garmin_get',side_effect=AssertionError('Provider forbidden')))
                raw=stack.enter_context(patch.object(server.garmin_mcp_source,'read_compatible',side_effect=AssertionError('Provider forbidden')))
                started=Barrier(2)
                def dashboard():
                    started.wait(timeout=3)
                    return server.build_dashboard(day)
                def energy():
                    started.wait(timeout=3)
                    return local.energy(energy_day,force='true')
                with ThreadPoolExecutor(max_workers=2) as concurrent:
                    d,e=concurrent.submit(dashboard),concurrent.submit(energy)
                    d,e=d.result(timeout=5),e.result(timeout=5)
                self.assertEqual((d['date'],e['date']),(str(day),str(energy_day)))
                self.assertEqual(e['totalCalories'],2130 if energy_day==day else 2240)
                self.assertEqual(e['activeCalories'],0)
                self.assertTrue(d['sources']['dailySummaries']['ok'])
                self.assertEqual(d['normalized']['dailySummary']['totalCalories'],2130)
                # The dashboard's historical query reads exactly once from
                # disk and does not request the energy route's narrower range.
                self.assertEqual([params['endDate'] for path,params in reads if path==SUMMARY],[str(day)])
                direct.assert_not_called();raw.assert_not_called()

    def test_four_tabs_keep_tokens_and_fifth_remains_recoverable(self):
        pool=GarminReadPool()
        self.addCleanup(pool.executor.shutdown)
        sources = [Future() for _ in range(10)]
        requests=[]
        for index,future in enumerate(sources):
            day=index//2
            scope=('energy',day) if index%2 else day
            batch={'main':{scope:future},'force':False}
            requests.append((scope,batch,pool.retain(scope,batch,jobs=batch['main'])))
        self.assertEqual(len(pool.batches),8)
        self.assertTrue(all(token is None for _,_,token in requests[8:]))
        self.assertTrue(all(pool.resume(scope,token) is batch for scope,batch,token in requests[:8]))
        for source,(scope,_,token) in zip(sources,requests[:2]):
            source.set_result({'ok':True})
            pool.finish(scope,token)
        for scope,batch,_ in requests[8:]:
            self.assertIsNotNone(pool.retain(scope,batch,jobs=batch['main']))
        self.assertEqual(len(pool.batches),8)

    def test_dashboard_http_rejects_bad_date_and_energy_token_without_garmin_reads(self):
        import sqlite3
        from datetime import date
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        import app
        import server
        api = FastAPI()
        api.add_api_route('/api/dashboard',app.get_dashboard)
        pool = GarminReadPool()
        self.addCleanup(pool.executor.shutdown)
        day = date(2026,12,3)
        token = pool.retain(('energy',day),{})
        def no_archive():
            raise sqlite3.OperationalError('isolated test')
        with patch.object(server,'API_KEY','fixture'), patch.object(server,'dashboard_reads',pool), \
                patch.object(server,'initialize_archive',side_effect=no_archive), patch.object(server,'safe_call') as source:
            client=TestClient(api)
            path='/api/dashboard?date=2026-12-03'
            self.assertEqual(client.get(path+'&continuation='+token).status_code,410)
            self.assertEqual(client.get(path+'&continuation=bad').status_code,422)
            self.assertEqual(client.get('/api/dashboard?date=invalid').status_code,400)
            source.assert_not_called()

    def test_energy_continuation_is_local_and_never_resumes_provider_batch(self):
        from datetime import date,timedelta
        from contextlib import ExitStack
        from local_nutrition_evidence import LocalDays
        day=date(2026,12,3);token='a'*32
        with ExitStack() as stack:
            local=LocalDays(stack,day+timedelta(days=1))
            local.save(day,2333,0)
            first=local.energy(day)
            self.assertEqual(first['totalCalories'],2333)
            self.assertIsNone(first['continuation'])
            path='/energy?date=2026-12-03&daily=true'
            self.assertEqual(local.client.get(path+'&continuation=bad').status_code,422)
            # Old valid-shape token carries no retained provider request and
            # never assigns another day's measurement to the selected date.
            other=local.energy(day-timedelta(days=1),continuation=token)
            self.assertIsNone(other['totalCalories'])
            self.assertIsNone(other['continuation'])
            for _ in range(3):
                again=local.energy(day,continuation=token,force='true')
                self.assertEqual(again['totalCalories'],2333)
                self.assertIsNone(again['continuation'])
            # New evidence arrives only via a writer, not one of these GETs.
            local.activities(day,[])
            final=local.energy(day,continuation=token)
            self.assertIsNone(final['continuation'])
            self.assertEqual(final['workouts'],[])
            self.assertEqual(final['workoutStatus'],'available')
            local.verify_no_provider()

    def test_daily_route_preserves_known_zero_without_activity_coverage_and_recovers(self):
        from datetime import date,timedelta
        from contextlib import ExitStack
        from local_nutrition_evidence import LocalDays
        day=date(2026,12,3)
        with ExitStack() as stack:
            local=LocalDays(stack,day+timedelta(days=1))
            local.save(day,2125,0)
            result=local.energy(day)
            self.assertEqual((result['date'],result['activeCalories'],result['totalCalories']),(str(day),0,2125))
            self.assertEqual((result['workoutStatus'],result['availabilityReason']),('unavailable','unavailable'))
            local.activities(day,[])
            refreshed=local.energy(day,force='true')
            self.assertIsNone(refreshed['continuation'])
            self.assertEqual((refreshed['workoutStatus'],refreshed['workouts']),('available',[]))
            self.assertIsNone(refreshed['availabilityReason'])
            self.assertEqual(refreshed['activeCalories'],0)
            local.verify_no_provider()

    def test_missing_selected_day_keeps_old_history_but_never_labels_current_energy_partial(self):
        from datetime import date,timedelta
        from contextlib import ExitStack
        from local_nutrition_evidence import LocalDays
        day=date(2026,12,4);prior=day-timedelta(days=1)
        with ExitStack() as stack:
            local=LocalDays(stack,day+timedelta(days=1))
            local.save(prior,2125,0,2125)
            response=local.energy(day,daily='false',force='true')
            self.assertEqual(response['status'],'unavailable')
            self.assertEqual((response['totalCalories'],response['activeCalories'],response['restingCalories']),(None,None,None))
            self.assertEqual([(r['date'],r['totalCalories']) for r in response['history']],[(str(prior),2125)])
            local.save(day,0,0)
            known=local.energy(day,daily='false',force='true')
            self.assertEqual((known['totalCalories'],known['activeCalories'],known['status']),(0,0,'partial'))
            local.verify_no_provider()
