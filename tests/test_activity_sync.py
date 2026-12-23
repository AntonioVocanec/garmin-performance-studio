import sqlite3
import unittest
from contextlib import contextmanager, closing
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import Mock

import server
from studio_analytics.activity_sync import ActivitySync, LIMIT, SPACING, NativeHold, laps, sources
from studio_analytics.run_archive import LocalRuns
from studio_analytics.full_run_archive import FullRunArchive
from test_run_sections import example


class SyncTests(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path=Path(temp.name)/'synthetic.sqlite3'
        self.now=1797897600
        self.reader=Mock()
        self.store=LocalRuns(self.path)
        self.core=SimpleNamespace(archive_connection=self.db,iso_today=lambda:date(2026,12,22),
            persist_activities=server.persist_activities,normalize_activity_item=server.normalize_activity_item,_limit=Mock())
        self.history=SimpleNamespace(core=self.core,store=self.store,cooldown=lambda:0,wake=None,
            full_archive=FullRunArchive(self.core,self.store,None,self.reader),foreground=0,resume_at=0)
        with self.db() as db:
            db.executescript("""CREATE TABLE activities(activity_id TEXT PRIMARY KEY,activity_date TEXT,name TEXT,sport TEXT,
                is_run INTEGER,distance_meters REAL,duration_seconds REAL,pace_seconds_per_km REAL,
                average_heart_rate REAL,training_load REAL,elevation_gain REAL);
                CREATE TABLE activity_reviews(activity_id TEXT PRIMARY KEY,watch_rpe INTEGER,watch_feel INTEGER,checked_at INTEGER,manual_rpe INTEGER,manual_feel INTEGER);
                CREATE TABLE analytics_activity_snapshots(activity_id TEXT PRIMARY KEY,data_json TEXT,fetched_at TEXT);""")
        self.page=[dict(activityId=151,ownerId=301,startTimeLocal='2026-03-10 10:00:00',
                        activityType=dict(typeKey='running'),activityName='Test',distance=6000,duration=1500)]
        self.start()

    @contextmanager
    def db(self):
        with closing(sqlite3.connect(self.path)) as conn:
            yield conn
            conn.commit()

    def start(self):
        self.sync=ActivitySync(self.history,lambda:True,lambda:self.now)
        self.now+=91

    def send(self,value):
        self.now+=SPACING
        self.reader.read.side_effect=value if isinstance(value,Exception) else None
        self.reader.read.return_value=value
        self.sync.tick()

    def test_legacy_gear_only(self):
        with self.db() as db:
            db.execute("INSERT INTO activities(activity_id,activity_date,sport,is_run) VALUES('151','2026-03-10','cycling',0)")
        self.sync.scan()
        key,row=next(iter(self.sync.rows.items()))
        self.store.update(row,multisport={'gear':['Bike']})
        self.sync.state['items'][key]={'legacy':True}
        self.sync.save()
        self.start()
        self.assertEqual([self.sync.status()[k] for k in ('done','measured','partial')],[0,0,1])
        self.sync.control('check')
        self.sync.bound=True
        self.sync.state['page']=self.now+1000
        self.send({})
        self.assertEqual(self.reader.read.call_args.args[0],'summary')
        self.assertEqual(self.store.read(row)['multisport']['gear'],['Bike'])

    def test_watch_ratings_only_adopt_valid_decoded_values_including_zero(self):
        from studio_analytics.activity_sync import legacy_sections, exact_summary
        with self.db() as db:
            db.execute("INSERT INTO activities(activity_id,activity_date,sport,is_run) VALUES('151','2026-03-10','cycling',0)")
        self.sync.scan()
        key,row=next(iter(self.sync.rows.items()))
        for summary in ({}, {'watchFeel':10}, {'watchFeel':True}, {'watchRpe':-1},
                        {'watchRpe':False}, {'watchRpe':10.1}, {'watchRpe':11}, {'watchRpe':'0'},
                        {'watchFeel':None}, {'manualRpe':6}, {'watchRpe':2.5}):
            self.assertEqual(legacy_sections(row,{'multisport':{'summary':summary}})['summary'],'unchecked')
        for rating in ({'directWorkoutFeel':0}, {'directWorkoutRpe':0}, {'directWorkoutFeel':75},
                       {'directWorkoutRpe':100}, {'directWorkoutRpe':60,'directWorkoutFeel':50}):
            summary=exact_summary(row,dict(activityId=151,activityTypeKey='cycling',
                summaryDTO=dict(startTimeLocal='2026-03-10T00:01:00',**rating)))
            self.store.update(row,multisport={'summary':summary})
            self.sync.state={}
            self.sync.scan()
            self.assertEqual(self.sync.state['items'][key]['summary'],'saved')
            self.assertEqual([self.sync.status()[k] for k in ('done','measured','partial')],[0,1,1])
        self.sync.state.pop('watchRatingsAdopted')
        self.sync.state['items'][key].update(summary='unchecked',gear='saved')
        self.sync.save()
        self.start()
        self.assertEqual(self.sync.state['items'][key]['summary'],'saved')
        self.assertEqual(self.sync.state['items'][key]['gear'],'saved')
        self.assertEqual(self.sync.state['items'][key]['track'],'unchecked')
        self.sync.control('check')
        self.assertEqual(self.sync.state['items'][key]['summary'],'saved')
        self.reader.read.assert_not_called()

    def test_initial_partial_and_complete_legacy(self):
        with self.db() as db:
            db.execute("INSERT INTO activities(activity_id,activity_date,sport,is_run) VALUES('152','2026-03-10','cycling',0)")
        self.sync.scan()
        key,row=next(iter(self.sync.rows.items()))
        fields={'summary':{'avgHeartRate':140},'gear':['Bike']}
        for complete in (False,True):
            if complete:
                fields.update(track=dict(source='native-activity-details',bins=[dict(metrics={'hr':{'n':1,'v':140}})]),
                              splits=[dict(lap=1,distanceMeters=300)])
            self.store.update(row,multisport=fields)
            self.sync.state={}
            self.sync.scan()
            status=self.sync.status()
            self.assertEqual((status['measured'],status['partial'],status['done']),(1,int(not complete),int(complete)))
            self.sync.control('check')
            self.assertEqual(self.sync.state['items'][key]['summary'],'saved')
            if complete:self.assertTrue(all(self.sync.state['items'][key].get(s) for s in sources(row)))

    def test_idle_without_ui_then_run(self):
        row,raw=example(151,10,6000)
        self.page[0]['duration']=raw['summary']['summaryDTO']['duration']
        self.send(self.page)
        raw['summary']['activityTypeDTO']={'typeKey':'running'}
        raw['summary']['summaryDTO'].update(directWorkoutRpe=40,directWorkoutFeel=75)
        with self.db() as db:db.execute("INSERT INTO activity_reviews VALUES('151',NULL,NULL,NULL,8,50)")
        self.send(raw['summary'])
        self.send(raw['chart'])
        self.send(dict(activityId=151,splits=[]))
        self.send(dict(activityId=151,lapDTOs=[dict(distance=1000,duration=301)]))
        self.send([dict(displayName='Test gear')])
        self.assertEqual(self.sync.status()['done'],1)
        with self.db() as db:
            self.assertEqual(db.execute('SELECT watch_rpe,manual_rpe FROM activity_reviews').fetchone(),(4,8))
        data=self.store.read(next(iter(self.sync.rows.values())))
        self.assertEqual(len(data['km']),6)
        self.assertEqual(data['multisport']['gear'],['Test gear'])
        self.assertEqual(data['multisport']['splits'][0]['durationSeconds'],301)
        self.start()
        self.send(self.page)
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,7)

    def test_spacing_pause_restart_budget(self):
        self.send(self.page)
        self.sync.tick()
        self.sync.control('pause')
        self.start()
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,1)
        self.assertEqual(self.sync.status()['used'],1)
        self.sync.control('resume')
        self.sync.state['used']=LIMIT-1
        self.send(self.page)
        self.sync.control('check')
        self.start()
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,2)
        self.assertEqual(self.sync.status()['used'],LIMIT)
        self.now+=86400
        self.sync.tick()
        self.assertEqual(self.sync.status()['used'],1)

    def test_previous_cap_preserves_consumption_and_reopens_only_remaining_budget(self):
        self.send(self.page)
        self.sync.state.update(used=96,reason='budget')
        self.sync.save()
        self.start()
        self.assertEqual(self.sync.status()['used'],96)
        self.send(self.page)
        self.assertEqual(self.sync.status()['used'],97)
        self.assertEqual(self.sync.status()['limit'],256)
        self.assertIsNone(self.sync.status()['reason'])

    def test_full_day_of_activity_slots_no_catchup_or_midnight_burst(self):
        self.assertEqual(SPACING,337.5)
        self.now=1797897600+86400
        start=self.now
        self.reader.read.return_value=self.page
        for n in range(256):
            self.sync.control('check')
            self.sync.tick()
            self.assertEqual(self.reader.read.call_count,n+1)
            self.now+=SPACING-.125
            self.sync.tick()
            self.assertEqual(self.reader.read.call_count,n+1)
            self.now+=.125
        self.assertEqual(self.now-start,86400)
        self.sync.control('check')
        self.sync.tick()
        self.assertEqual(self.sync.status()['used'],1)
        self.start()
        self.sync.control('check')
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,257)
        self.now+=3600
        self.sync.tick()
        self.sync.control('check')
        self.now+=30
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,258)
        self.assertEqual(self.sync.state['nextActivity'],self.now-30+SPACING)

    def test_clock_rollback_preserves_utc_budget(self):
        # The worker is already old enough to run when the wall clock crosses midnight twice.
        self.now += 2*86400
        self.send(self.page)
        self.sync.state['used']=97
        self.sync.save()
        recorded=self.sync.state['day']
        self.now-=86400
        self.sync.tick()
        self.assertEqual((self.sync.state['day'],self.sync.state['used']),(recorded,97))
        self.assertEqual(self.sync.status()['used'],97)
        self.now+=86400
        self.sync.tick()
        self.assertEqual(self.sync.status()['used'],97)
        self.assertEqual(self.reader.read.call_count,1)

    def test_wall_clock_jump_does_not_spend_early(self):
        # Different clocks: wall time is corrected but less than one real second elapsed.
        elapsed=[self.now]
        self.sync.elapsed=lambda:elapsed[0]
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,1)
        self.sync.control('check')
        self.now+=7200
        elapsed[0]+=.001
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,1)
        self.now+=SPACING
        elapsed[0]+=SPACING
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,2)

    def test_restart_after_forward_wall_adjustment_preserves_elapsed_spacing(self):
        from unittest.mock import patch
        elapsed=[50000.]
        with patch('studio_analytics.activity_sync.monotonic',side_effect=lambda:elapsed[0]), patch(
                'studio_analytics.activity_sync.time',side_effect=lambda:self.now):
            self.sync=ActivitySync(self.history,lambda:True)
            elapsed[0]+=91
            self.now+=91
            self.sync.tick()
            self.assertEqual(self.reader.read.call_count,1)
            self.now+=7200
            elapsed[0]+=1
            self.sync=ActivitySync(self.history,lambda:True)
            self.sync.control('check')
            elapsed[0]+=91
            self.now+=91
            self.sync.tick()
            self.assertEqual(self.reader.read.call_count,1)
            elapsed[0]+=SPACING-92
            self.now+=SPACING-92
            self.sync.tick()
            self.assertEqual(self.reader.read.call_count,2)

    def test_rate_limit_outlives_restart_and_manual_check(self):
        limited=NativeHold(429,'http')
        limited.retry_after=7200
        self.send(limited)
        deadline=self.now+7200
        self.start()
        self.sync.control('check')
        self.reader.read.side_effect=None
        self.reader.read.return_value=self.page
        self.now=deadline-0.01
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,1)
        self.now=deadline
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,2)

    def test_restart_reinstates_shared_cooldown_from_either_existing_ledger(self):
        for owner in ('all','running'):
            with self.subTest(owner=owner):
                deadline=self.now+7200.25
                self.sync.state.update(reason='limited' if owner=='all' else None,
                                       until=deadline if owner=='all' else 0)
                self.sync.save()
                other=self.history.full_archive._read()
                other.update(reason='rate_limit' if owner=='running' else None,
                             state='held' if owner=='running' else 'idle',
                             notBefore=deadline if owner=='running' else 0)
                self.history.full_archive._save(other)
                self.core._limit.reset_mock()
                self.start()
                self.core._limit.assert_called_once_with('garmin:activity-service',7201)
                self.reader.read.assert_not_called()

    def test_interrupted_request_counted(self):
        with self.assertRaises(KeyboardInterrupt):
            self.reader.read.side_effect=KeyboardInterrupt
            self.sync.tick()
        self.start()
        self.assertEqual(self.sync.status()['used'],1)

    def test_account_and_identity(self):
        self.send(self.page)
        self.sync.control('check')
        self.send([dict(self.page[0],ownerId=999,activityId=212)])
        self.assertEqual(self.sync.status()['reason'],'account')
        with self.db() as db:self.assertEqual(db.execute('SELECT count(*) FROM activities').fetchone()[0],1)

    def test_changed_activity(self):
        self.send(self.page)
        self.now+=SPACING
        self.sync.scan()
        with self.db() as db:db.execute("UPDATE activities SET sport='walking'")
        # Identity changes between the last catalogue scan and the reply.
        self.reader.read.return_value=dict(activityId=151)
        self.sync.tick()
        self.assertEqual(self.sync.status()['partial'],1)
        self.assertFalse(list(self.store.folder.glob('*.metrics.json')))

    def test_backoff(self):
        self.send(NativeHold(429,'source_cooldown'))
        self.core._limit.assert_called_once()
        self.now+=900
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,1)
        self.assertEqual(self.sync.status()['reason'],'limited')

    def test_busy_and_failed_network(self):
        self.history.foreground=1
        self.sync.tick()
        self.reader.read.assert_not_called()
        self.history.foreground=0
        self.send(NativeHold(503,'offline'))
        self.start()
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,1)
        self.assertEqual(self.sync.status()['reason'],'offline')

    def test_all_sports_and_pool(self):
        for kind in ('sauna','bike','walk','strength','run','meditation','yoga','other','breathwork','pilates'):
            self.assertTrue({'summary','track'}<=set(sources(dict(category=kind))))
        self.assertEqual(laps(dict(lapDTOs=[dict(lengthDTOs=[dict(averageSwolf=32,totalNumberOfStrokes=14)])])),
                         [dict(lap=1,length=1,swolf=32,strokes=14)])
        self.assertEqual(LIMIT,256)

    def test_existing_readings_unchanged(self):
        self.send(self.page)
        self.sync.scan()
        row=next(iter(self.sync.rows.values()))
        self.store.update(row,multisport={'summary':dict(calories=450)})
        self.send(dict(activityId=151,activityTypeDTO=dict(typeKey='running'),
             summaryDTO=dict(startTimeLocal='2026-03-10T10:00:00',duration=1500,distance=6000,calories=999,averageHR=140)))
        self.assertEqual(self.store.read(row)['multisport']['summary'],dict(calories=450,durationSeconds=1500,distanceMeters=6000,avgHeartRate=140))

    def test_training_sets_and_early_pause(self):
        self.page[0]['activityType']['typeKey']='strength_training'
        self.send(self.page)
        self.send(dict(activityId=151,activityTypeDTO=dict(typeKey='strength_training'),
            summaryDTO=dict(startTimeLocal='2026-03-10T10:00:00',duration=1500,averageHR=140)))
        self.send(dict(activityId=151,detailsAvailable=False))
        self.send(dict(activityId=151,exerciseSets=[dict(setType='ACTIVE',repetitionCount=8,weightInKilograms=10)]))
        row=next(iter(self.sync.rows.values()))
        self.assertEqual(self.store.read(row)['multisport']['sets']['recordedSets'][0]['repetitions'],8)

    def test_no_second_source_on_rate_limit(self):
        from threading import BoundedSemaphore
        import garmin_mcp_source as mcp
        self.core._external_reads=BoundedSemaphore(1)
        self.core.garmin_mcp_source=SimpleNamespace(client=SimpleNamespace(session=True,read=Mock(side_effect=mcp.SourceLimited)),SourceLimited=mcp.SourceLimited)
        self.page[0]['activityType']['typeKey']='strength_training'
        self.send(self.page)
        self.send(dict(activityId=151,activityTypeDTO=dict(typeKey='strength_training'),summaryDTO=dict(startTimeLocal='2026-03-10T10:00:00',duration=1500)))
        self.send(dict(activityId=151,detailsAvailable=False))
        self.send({})
        self.assertEqual(self.reader.read.call_count,3)
        self.assertEqual(self.sync.status()['reason'],'limited')

    def test_missing_and_retry(self):
        self.send(self.page)
        self.send(NativeHold(404,'http'))
        self.assertEqual(self.sync.status()['done'],0)
        self.now+=360
        self.send(NativeHold(404,'http'))
        self.send(dict(activityId=151,detailsAvailable=False))
        self.assertEqual(self.reader.read.call_args.args[0],'track')

    def test_edit_summary_preserves_omitted_values_and_review(self):
        import json
        self.send([dict(self.page[0],averageHR=143,trainingLoad=18)])
        with self.db() as db:
            db.execute("INSERT INTO activity_reviews VALUES('151',NULL,NULL,NULL,8,50)")
        self.sync.control('check')
        self.send([dict(self.page[0],activityName='Edited',distance=6200,trainingLoad=0)])
        with self.db() as db:
            self.assertEqual(db.execute('SELECT name,distance_meters,average_heart_rate,training_load FROM activities').fetchall(),
                             [('Edited',6200,143,0)])
            snapshot=json.loads(db.execute('SELECT data_json FROM analytics_activity_snapshots').fetchone()[0])
            self.assertAlmostEqual(snapshot['paceSecondsPerKm'],1500000/6200)
            self.assertEqual(snapshot['distanceMeters'],6200)
            self.assertEqual(snapshot['avgHeartRate'],143)
            self.assertEqual(db.execute('SELECT manual_rpe FROM activity_reviews').fetchone(),(8,))

    def test_edit_keeps_local_identity_and_does_not_cross_sports(self):
        self.send(self.page)
        self.sync.scan()
        row=next(iter(self.sync.rows.values()))
        self.store.update(row,km=[dict(km=1,duration=234)])
        for kind,name in [('running','New'),('cycling','Incorrect')]:
            self.sync.control('check')
            self.send([dict(self.page[0],activityName=name,distance=7200,
                            activityType=dict(typeKey=kind))])
        with self.db() as db:
            self.assertEqual(db.execute('SELECT name,sport,distance_meters FROM activities').fetchall(),
                             [('New','running',6000)])
        self.assertEqual(self.store.read(row)['km'][0]['duration'],234)

    def test_full_mixed_page_resumes_then_stops_on_known_page(self):
        self.send(self.page)
        self.sync.control('check')
        page=self.page+[dict(self.page[0],activityId=i) for i in range(200,299)]
        self.send(page)
        self.start()
        self.send([dict(self.page[0],activityId=152)])
        self.assertEqual(self.reader.read.call_args.args,('page','101'))
        self.sync.control('check')
        self.send(page)
        self.assertEqual(self.sync.state['offset'],0)
        with self.db() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM activities').fetchone(),(101,))

    def test_run_title_does_not_remove_load_day_or_distance(self):
        from studio_analytics.training import daily_loads, training_response, read_activities
        from studio_analytics.overview_week import _read_activities
        from studio_analytics.overview_sweat import day_sweat
        day=date(2026,3,10)
        self.core.training_sport_group=server.training_sport_group
        with self.db() as db:
            db.executescript("""CREATE TABLE analytics_activity_coverage(activity_date TEXT,complete INTEGER,fetched_at TEXT);
                CREATE TABLE activity_rpe(activity_id TEXT,activity_date TEXT,rpe INTEGER,updated_at TEXT);
                CREATE TABLE daily_journal(entry_date TEXT,fatigue INTEGER,updated_at TEXT);
                INSERT INTO analytics_activity_coverage VALUES ('2026-03-10',1,'ok');""")
        for name,run in [('Trail Run',True),('Sauna Trail Run',True),('Trail Run sauna',True),(' Sauna ',False)]:
            with self.subTest(name=name):
                raw=dict(self.page[0],activityName=name,distance=5120,activityTrainingLoad=21,
                         waterEstimated=350,hrTimeInZone2=91)
                row=server.normalize_activity_item(raw)
                with self.db() as db:
                    server.persist_activities([row],connection=db)
                    db.execute("INSERT OR REPLACE INTO analytics_activity_snapshots VALUES ('151',?,'ok')",
                               (__import__('json').dumps(dict(row,isSauna='sauna' in name.lower())),))
                    week={str(day):{'activities':[]}}
                    _read_activities(db,week,{},str(day))
                    item=week[str(day)]['activities'][0]
                    self.assertEqual((item['isRun'],item['distanceMeters']),(run,5120 if run else None))
                    self.assertEqual(read_activities(db,day,day)[0]['isSauna'],not run)
                    self.assertEqual(daily_loads(db,day,day)[str(day)]['load'],21 if run else 0)
                self.assertEqual(training_response(self.core,day,day)['total'],int(run))
                self.assertEqual(server.overview_running_zones([raw],day)['runs'],int(run))
                self.assertEqual(day_sweat(str(day),[raw])['entries'][0]['sauna'],not run)

    def test_background_run_title_and_actual_sauna(self):
        self.send([dict(self.page[0],activityName='Run to Sauna Road'),
                   dict(self.page[0],activityId=152,activityName=' Sauna '),
                   dict(self.page[0],activityId=153,activityName='Recovery',activityType=dict(typeKey='sauna'))])
        self.sync.scan()
        rows={r['id']:r for r in self.sync.rows.values()}
        self.assertEqual({key:r['category'] for key,r in rows.items()},
                         {'151':'run','152':'sauna','153':'sauna'})
        self.assertIn('typed',sources(rows['151']))
        self.assertNotIn('typed',sources(rows['152']))
        self.assertNotIn('typed',sources(rows['153']))
