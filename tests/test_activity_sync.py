import sqlite3
import unittest
from contextlib import contextmanager, closing
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import Mock

import server
from studio_analytics.activity_sync import ActivitySync, LIMIT, NativeHold, laps, sources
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
        self.now+=23
        self.reader.read.side_effect=value if isinstance(value,Exception) else None
        self.reader.read.return_value=value
        self.sync.tick()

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
        self.sync.state['used']=95
        self.send(self.page)
        self.sync.control('check')
        self.start()
        self.sync.tick()
        self.assertEqual(self.reader.read.call_count,2)
        self.assertEqual(self.sync.status()['used'],96)
        self.now+=86400
        self.sync.tick()
        self.assertEqual(self.sync.status()['used'],1)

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
        self.sync.scan()
        with self.db() as db:db.execute("UPDATE activities SET sport='walking'")
        self.send(dict(activityId=151))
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
        self.assertEqual(LIMIT,96)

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
