from contextlib import contextmanager,closing
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import sqlite3
import unittest
from unittest.mock import patch

from studio_analytics.full_run_archive import FullRunArchive,NativeHold,metric_result,verified_summary,token,register_full_run_archive,NAME
from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_history_indoor import indoor_kilometers
from test_run_sections import example


class FullArchiveTests(unittest.TestCase):
    def setUp(self):
        t=TemporaryDirectory();self.addCleanup(t.cleanup)
        self.path=Path(t.name)/'synthetic.sqlite3'
        self.r,self.raw=example(151,10,6000)
        self.r.update(isRun=True,isSauna=False,durationSeconds=self.raw['summary']['summaryDTO']['duration'],plan={'intent':'easy'})
        self.raw['summary']['activityTypeDTO']={'typeKey':'running'}
        self.raw['summary']['summaryDTO'].update(directWorkoutRpe=40,directWorkoutFeel=75)
        self.runs=[self.r]
        @contextmanager
        def db():
            with closing(sqlite3.connect(self.path)) as conn:yield conn
        self.core=SimpleNamespace(ARCHIVE_PATH=self.path,archive_connection=db,iso_today=lambda:date(2026,12,19))
        with db() as c:
            c.executescript('''CREATE TABLE activities(activity_id TEXT PRIMARY KEY,activity_date TEXT,sport TEXT,is_run INTEGER,distance_meters REAL,duration_seconds REAL);
             CREATE TABLE activity_reviews(activity_id TEXT PRIMARY KEY,watch_rpe INTEGER,watch_feel INTEGER,checked_at INTEGER,manual_rpe INTEGER,manual_feel INTEGER);
             CREATE TABLE activity_rpe(activity_id TEXT PRIMARY KEY,rpe INTEGER);
             INSERT INTO activity_reviews VALUES('151',NULL,NULL,NULL,8,50);''')
            c.execute("INSERT INTO activities VALUES('151','2026-03-10','running',1,?,?)",
                      (self.r['distanceMeters'],self.r['durationSeconds']))
            c.commit()
        self.store=LocalRuns(self.path)
        self.now=1797714000.
        self.calls=[]
        self.reader=SimpleNamespace(read=self.fetch)
        self.batch=self.restart()
    def restart(self):
        return FullRunArchive(self.core,self.store,lambda db,start,end:self.runs,self.reader,lambda:self.now)
    def fetch(self,step,id):
        self.calls.append(step)
        self.assertEqual(id,self.r['id'])
        return self.raw['summary' if step=='summary' else 'chart']
    def clock(self):
        self.now+=21
    def api_client(self,origin):
        from fastapi import APIRouter, FastAPI, HTTPException
        from fastapi.testclient import TestClient
        app=FastAPI()
        router=APIRouter()
        def application_json(response,day,request):
            if (request.headers.get('sec-fetch-site','same-origin')!='same-origin'
                    or request.headers.get('content-type','').partition(';')[0].strip().lower()!='application/json'):
                raise HTTPException(403,'Otvori iz ove aplikacije.')
            response.headers["Cache-Control"]="private, no-store"
        register_full_run_archive(router,self.batch,application_json)
        app.include_router(router)
        return TestClient(app,base_url=origin)

    def test_http_status_is_private_and_never_arms_queue_or_reads_provider(self):
        client=self.api_client('http://127.0.0.1:8787')
        for headers in ({},{'origin':'http://127.0.0.1:8787','sec-fetch-site':'same-origin'}):
            reply=client.get('/run-history-full',headers=headers)
            self.assertEqual(reply.status_code,200)
            self.assertEqual(reply.headers['cache-control'],'private, no-store')
            self.assertNotIn('access-control-allow-origin',reply.headers)
            self.assertEqual(reply.json()['state'],'idle')
            self.assertEqual(reply.json()['budget'],48)
        rejected=client.get('/run-history-full',headers={'origin':'https://external.invalid','sec-fetch-site':'same-origin'})
        self.assertEqual(rejected.status_code,403)
        self.assertEqual(rejected.headers['cache-control'],'private, no-store')
        self.assertFalse(self.batch._path().exists())
        self.assertFalse(self.batch.tick())
        self.assertEqual(self.calls,[])

    def test_wrong_origin_missing_origin_and_invalid_body_never_mutate(self):
        own='http://127.0.0.1:8787'
        client=self.api_client(own)
        unauthorized=(
            {},
            {'sec-fetch-site':'same-origin'},
            {'origin':'https://external.invalid'},
            {'origin':'https://external.invalid','sec-fetch-site':'same-origin'},
            {'origin':own,'sec-fetch-site':'cross-site'},
            {'origin':'null','sec-fetch-site':'same-origin'},
            {'origin':own+'/somepath','sec-fetch-site':'same-origin'},
        )
        for h in unauthorized:
            with self.subTest(headers=h):
                res=client.post('/run-history-full',headers=h,json={'action':'start'})
                self.assertEqual(res.status_code,403)
                self.assertEqual(res.headers['cache-control'],'private, no-store')
        authorized={'origin':own,'sec-fetch-site':'same-origin'}
        for value in [{'action':'start','maxCalls':9999},{'action':'refresh'},{},['start']]:
            self.assertEqual(client.post('/run-history-full',headers=authorized,json=value).status_code,422)
        self.assertEqual(client.post('/run-history-full',headers={**authorized,'content-type':'text/plain'},
                         content='{"action":"start"}').status_code,422)
        self.assertFalse(self.batch._path().exists())
        self.assertEqual(self.batch.status()['state'],'idle')
        self.assertEqual(self.calls,[])

    def test_legitimate_same_origin_json_http_and_https_arm_without_provider_call(self):
        for origin,sec in [('http://127.0.0.1:8787',{'sec-fetch-site':'same-origin'}),('https://studio.example.test',{})]:
            with self.subTest(origin=origin):
                self.batch._path().unlink(missing_ok=True)
                client=self.api_client(origin)
                reply=client.post('/run-history-full',headers={'origin':origin,**sec},json={'action':'start'})
                self.assertEqual(reply.status_code,200)
                self.assertEqual(reply.headers['cache-control'],'private, no-store')
                self.assertEqual(reply.json()['state'],'running')
                self.assertEqual(reply.json()['total'],1)
                self.assertTrue(self.batch._path().is_file())
                self.assertEqual(self.calls,[])

    def test_run_data_zip_includes_only_ledger_and_measured_files_and_restores_same_state(self):
        from zipfile import ZipFile
        from studio_analytics.run_queue import backup_runs
        self.batch.control('start')
        self.batch.tick()
        self.clock()
        self.batch.tick()
        self.batch.control('pause')
        before=self.batch.status()
        (self.store.folder/'do-not-export.auth.json').write_text('synthetic unrelated')
        backup=self.path.with_name('offline-backup.sqlite3')
        with patch.dict('os.environ',{'LOCALAPPDATA':str(self.path.parent/'disposable')},clear=False):
            backup_runs(self.path,backup)
        bundle=backup.with_suffix('.run-data.zip')
        target=LocalRuns(self.path.parent/'offline-restored.sqlite3')
        target.folder.mkdir()
        with ZipFile(bundle) as z:
            self.assertIsNone(z.testzip())
            self.assertIn(NAME,z.namelist())
            self.assertNotIn('do-not-export.auth.json',z.namelist())
            self.assertEqual(len([n for n in z.namelist() if n.endswith('.metrics.json')]),1)
            for name in z.namelist():
                self.assertEqual(name,Path(name).name)
                (target.folder/name).write_bytes(z.read(name))
        restored=FullRunArchive(self.core,target,lambda *a:[],self.reader,lambda:self.now)
        self.assertEqual(restored.status(),before)
        self.assertEqual(metric_result(self.r,target.read(self.r))[1]['pulse'],6)
        self.assertFalse(restored.tick())
        self.assertEqual(self.calls,['summary','track'])

    def test_idle_to_resume_across_restart_and_exact_outdoor_samples(self):
        self.assertFalse(self.batch.tick())
        self.assertEqual(self.batch.control('start')['total'],1)
        self.assertTrue(self.batch.tick())
        self.assertEqual(self.calls,['summary'])
        self.assertFalse(self.batch.tick()) # durable spacing
        self.assertEqual(self.batch.control('pause')['state'],'paused')
        self.clock()
        self.batch=self.restart()
        self.assertFalse(self.batch.tick()) 
        self.batch.control('resume');self.assertTrue(self.batch.tick())
        self.assertEqual(self.calls,['summary','track'])
        saved=self.store.read(self.r)
        self.assertEqual([r['km'] for r in saved['km']],[1,2,3,4,5,6])
        self.assertEqual(metric_result(self.r,saved)[1]['pulse'],6)
        self.assertNotIn('Latitude',str(saved))
        self.assertEqual(self.batch.status()['ratingCoverage'],{'rpe':1,'feel':1})
        with self.core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT watch_rpe,watch_feel,manual_rpe,manual_feel FROM activity_reviews').fetchone(),(4,75,8,50))
        self.clock();self.batch.tick()
        self.assertEqual(self.batch.status()['state'],'complete')
        self.assertEqual(self.batch.control('start')['state'],'complete')
        self.assertFalse(self.batch.tick())
        self.assertEqual(len(self.calls),2)
    def test_absence_does_not_retry_or_create_false_km(self):
        self.batch.control('start');self.batch.tick();self.clock()
        self.raw['chart']['detailsAvailable']=False
        self.batch.tick();self.clock();self.batch.tick()
        self.assertEqual(self.batch.status()['sourceStatus']['track'],{'confirmed-absent':1})
        self.assertEqual(self.store.read(self.r),{})
        self.assertEqual(self.calls,['summary','track'])
    def test_auth_and_rate_stop_no_retry_on_restart(self):
        for code in (401,429):
            with self.subTest(code=code):
                self.batch._path().unlink(missing_ok=True)
                self.batch.control('start')
                with patch.object(self.reader,'read',side_effect=NativeHold(code,'fixture')) as to:
                    self.batch.tick();self.clock()
                    self.batch=self.restart()
                    self.assertFalse(self.batch.tick())
                    self.assertEqual(self.batch.status()['state'],'held')
                    self.assertEqual(self.batch.control('resume')['state'],'held')
                    self.assertEqual(to.call_count,1)
    def test_manual_resume_respects_full_provider_hold(self):
        self.batch.control('start')
        exc=NativeHold(429,'http')
        exc.retry_after=7200
        with patch.object(self.reader,'read',side_effect=exc) as read:
            self.batch.tick()
            self.now+=7199
            self.batch=self.restart()
            self.assertEqual(self.batch.control('resume')['state'],'held')
            self.assertFalse(self.batch.tick())
            self.assertEqual(read.call_count,1)
            self.now+=1
            self.assertEqual(self.batch.control('resume')['state'],'running')

    def test_known_track_and_ratings_are_not_downloaded_again(self):
        # Existing revision explicitly confirms all needed fields; this goal never refreshes known absence.
        self.store.update(self.r,historicalMetrics=dict(contract='historical-exact-track-v1',status='partial'))
        with self.core.archive_connection() as db:
            db.execute("UPDATE activity_reviews SET watch_rpe=4,watch_feel=75")
            db.commit()
        self.batch.control('start')
        self.assertFalse(self.batch.tick())
        self.assertEqual(self.batch.status()['sourceStatus']['track'],{'existing':1})
        self.assertEqual(self.batch.status()['state'],'complete')
        self.assertEqual(self.calls,[])
    def test_summary_rejects_mismatched_date_type_distance(self):
        self.assertIsNotNone(verified_summary(self.r,self.raw['summary']))
        self.assertIsNone(verified_summary(dict(self.r,date='2026-03-11'),self.raw['summary']))
        self.assertIsNone(verified_summary(dict(self.r,type='treadmill_running'),self.raw['summary']))
        self.assertIsNone(verified_summary(dict(self.r,distanceMeters=7000),self.raw['summary']))
    def test_daily_budget_survives_restart(self):
        self.batch.control('start')
        with patch('studio_analytics.full_run_archive.DAILY_GET_BUDGET',1):
            self.batch.tick();self.clock();self.batch=self.restart()
            self.assertFalse(self.batch.tick())
            self.assertEqual(self.calls,['summary'])
            self.assertEqual(self.batch.status()['requestsToday'],1)
            self.now+=86400
            self.assertTrue(self.batch.tick())
            self.assertEqual(self.calls,['summary','track'])
    def test_scope_snapshot_does_not_pick_up_new_rows(self):
        initial=self.batch.control('start')
        self.runs.append(dict(self.r,id='152'))
        self.assertEqual(initial['total'],1)
        self.batch.tick();self.clock();self.batch.tick()
        self.assertEqual(self.calls,['summary','track'])
    def test_treadmill_never_invents_geometry_or_unobserved_second_km(self):
        r=dict(self.r,type='treadmill_running')
        k=indoor_kilometers(r,self.raw['summary'],self.raw['chart'])
        self.assertEqual(len(k),6)
        self.assertTrue(all(x['pace'] and x['pulse'] for x in k))
        self.assertTrue(all(x['ascent'] is None and x['head'] is None for x in k))
        self.raw['chart']['activityDetailMetrics'][51:70]=[]
        k=indoor_kilometers(r,self.raw['summary'],self.raw['chart'])
        self.assertNotIn(2,[x['km'] for x in k])


    def test_adopt_pilot_no_native_get_and_preserve_existing(self):
        from studio_analytics.run_history_adopt import adopt_measured_pilot
        from studio_analytics.run_archive import measure
        from studio_analytics.run_sections import prepare_source
        stage=LocalRuns(self.path.parent/'private-staged-fixture.sqlite3')
        records=measure(self.r,prepare_source(self.r,self.raw['summary'],self.raw['chart']),self.raw['chart'],())
        expected,seen=metric_result(self.r,dict(km=records))
        stage.update(self.r,km=records,historicalMetrics=dict(contract='historical-exact-track-v1',
          source='garmin-sampled-distance',status='saved',expected=expected,observed=seen,
          watchReview=dict(summaryVerified=True,rpe=2,feel=75)))
        self.store.update(self.r,km=[dict(km=1,pace=299,pulse=131,coverage=1,pulseCoverage=1)])
        report=adopt_measured_pilot(self.core,self.r,stage,self.store)
        self.assertEqual(report['km'],6)
        self.assertEqual(self.store.read(self.r)['km'][0]['pace'],299)
        self.assertEqual(self.calls,[])
        with self.assertRaises(ValueError):
            adopt_measured_pilot(self.core,dict(self.r,date='2026-03-11'),stage,self.store)

    def test_existing_worker_default_idle_no_calls_and_foreground_preempts(self):
        from studio_analytics.run_queue import History
        loop=History(self.core,self.store,lambda *a:[],lambda *a:None)
        loop.full_archive=self.batch
        self.assertEqual(loop.tick(),120)
        self.assertEqual(self.calls,[])
        self.batch.control('start')
        loop.foreground=1
        self.assertEqual(loop.tick(),10)
        self.assertEqual(self.calls,[])
        loop.foreground=0
        self.assertEqual(loop.tick(),20)
        self.assertEqual(self.calls,['summary'])
        self.assertFalse(self.batch.tick())
    def test_changed_identity_during_provider_fetch_is_not_persisted(self):
        self.batch.control('start');self.batch.tick();self.clock()
        def changed(step,key):
            with self.core.archive_connection() as db:
                db.execute("UPDATE activities SET distance_meters=6100 WHERE activity_id='151'")
                db.commit()
            return self.raw['chart']
        with patch.object(self.reader,'read',side_effect=changed):
            self.batch.tick()
        self.assertEqual(self.store.read(self.r),{})
        self.assertEqual(self.batch.status()['sourceStatus']['track'],{'unverified':1})
