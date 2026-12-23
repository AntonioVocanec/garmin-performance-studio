"""Real isolated recovery points with a source edit after the SQLite snapshot."""
from datetime import date,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from contextlib import closing
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile
import hashlib,json,os,shutil,sqlite3,warnings

import server
import studio_diagnostics as diag
from studio_history import HourlyHistory,review
from studio_analytics.health import store_activities
from studio_analytics.training import read_activities
from studio_analytics.run_archive import LocalRuns
from studio_analytics import period_archive_retention as retention
from studio_analytics import hill_dated_archive as hill,vo2_dated_archive as vo2


class RestorePoints(TestCase):
    def setUp(self):
        temporary=self.enterContext(TemporaryDirectory())
        self.root=Path(temporary);self.db=self.root/'synthetic.sqlite3'
        self.backups=self.root/'backups';self.charts=self.root/'private-charts';self.charts.mkdir()
        self.day=date(2026,12,22)
        self.enterContext(patch.multiple(server,ARCHIVE_PATH=self.db,BACKUP_DIR=self.backups,_archive_schema_ready=False))
        self.enterContext(patch.object(retention,'root',return_value=self.charts))
        self.diag=HourlyHistory();self.enterContext(patch.object(diag,'history',self.diag))
        server.initialize_archive()
        self.local=LocalRuns(self.db)
        self.snapshot=dict(version=2,start=str(self.day-timedelta(days=89)),end=str(self.day),issues=[],
                           account='a'*64,datedSourceVerified={'hill':True,'vo2':True},
                           days=[dict(date=str(self.day-timedelta(days=89-i)),score=34,strength=24,endurance=14,vo2=51) for i in range(90)])
        hill.store(self.charts/hill.private_destination().name,hill.from_cached_hill(self.snapshot))
        vo2.store(self.charts/vo2.private_destination().name,vo2.from_cached_hill(self.snapshot))
        retention.stage_binding(self.charts,self.db,self.snapshot)
        self.first=self.store(151,6000,1800,8)
        self.steady=self.store(152,5000,1500,8)
        self.local.update(self.first,km=[dict(km=1,pulse=144,pace=300)],elapsed=1800)
        self.local.update(self.steady,km=[dict(km=1,pulse=139,pace=300)],elapsed=1500)
        self.local.replace_events(self.steady,0,[dict(minute=10,kind='gel',carbs=20,ml=0)])

    def store(self,identifier,distance,duration,hour):
        item=server.normalize_activity_item(dict(activityId=identifier,
            startTimeLocal=str(self.day)+'T07:00:00',activityType=dict(typeKey='running'),
            activityName='synthetic',distance=distance,duration=duration,averageHR=150))
        store_activities(server,[item],dict(ok=True,_fetchedAt=f'{self.day}T{hour:02}:00:00Z'),
                         self.day,self.day,persist_base=True)
        return item

    def files_hash(self,backup):
        return tuple(hashlib.sha256(p.read_bytes()).hexdigest() for p in (backup,backup.with_suffix('.run-data.zip')))

    def restore(self,backup,label,charts=True):
        folder=self.root/label;folder.mkdir()
        path=folder/'restored.sqlite3';shutil.copyfile(backup,path)
        with closing(sqlite3.connect(path.as_uri()+'?mode=ro',uri=True)) as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchall(),[('ok',)])
            self.assertFalse(db.execute('PRAGMA foreign_key_check').fetchall())
            self.assertGreater(db.execute('PRAGMA user_version').fetchone()[0],0)
            rows={int(r['id']):r for r in read_activities(db,self.day,self.day)}
            stamps={int(r[0]):json.loads(r[1]) for r in db.execute('SELECT activity_id,data_json FROM analytics_activity_snapshots')}
        for ident,row in rows.items():
            self.assertEqual(row['distanceMeters'],stamps[ident]['distanceMeters'])
            self.assertEqual(row['durationSeconds'],stamps[ident]['durationSeconds'])
        local=LocalRuns(path);local.folder.mkdir()
        zp=backup.with_suffix('.run-data.zip')
        with ZipFile(zp) as z:
            self.assertIsNone(z.testzip())
            for row in rows.values():
                for kind in ('metrics','fuel'):
                    p=local.path(row,kind)
                    if p.name in z.namelist():p.write_bytes(z.read(p.name))
            chart_count=sum(n.startswith(retention.PREFIX) for n in z.namelist())
        self.assertEqual(chart_count,3 if charts else 0)
        if charts:
            target=folder/'charts'
            self.assertEqual(retention.restore_entries(zp,target,path,self.snapshot),3)
            self.assertTrue(retention.account_ok(target,path,self.snapshot))
            self.assertFalse(retention.account_ok(target,self.db,self.snapshot))
            self.assertEqual(len(hill._load(target/hill.private_destination().name)),90)
            self.assertEqual(len(vo2._load(target/vo2.private_destination().name)),90)
        return rows,local

    def test_edit_between_db_snapshot_and_run_pack_needs_matching_measurements_or_warning(self):
        with warnings.catch_warnings(record=True) as good:
            warnings.simplefilter('always')
            first=server.backup_archive()
        self.assertFalse(any('mjerenja trcanja' in str(w.message) for w in good))
        original=self.files_hash(first)
        reached=Event();release=Event();rename=os.replace
        selects=[];connect=sqlite3.connect
        def traced(path,*args,**kw):
            db=connect(path,*args,**kw)
            if isinstance(path,str) and path.startswith(self.backups.as_uri()+'/') and path.endswith('.sqlite3?mode=ro'):
                db.set_trace_callback(selects.append)
            return db
        def gated(src,dst):
            if Path(src).suffixes[-2:]==['.sqlite3','.tmp'] and Path(dst).suffix=='.sqlite3':
                reached.set()
                if not release.wait(8):raise AssertionError('no concurrent edit')
            return rename(src,dst)
        with warnings.catch_warnings(record=True) as captured, patch.object(server.os,'replace',side_effect=gated), \
                patch.object(sqlite3,'connect',side_effect=traced):
            warnings.simplefilter('always')
            with ThreadPoolExecutor(max_workers=1) as pool:
                future=pool.submit(server.backup_archive)
                try:
                    self.assertTrue(reached.wait(8))
                    new=self.store(151,7000,2100,9)
                    self.local.update(new,km=[dict(km=1,pulse=155,pace=300)],elapsed=2100)
                finally:release.set()
                second=future.result(timeout=12)
        self.assertNotEqual(first,second)
        self.assertEqual(self.files_hash(first),original)
        self.assertEqual(len([s for s in selects if 'FROM activities' in s]),1)
        with ZipFile(second.with_suffix('.run-data.zip')) as z:
            p=self.local.path(new,'metrics')
            # Preserve the now-incompatible bytes for possible manual recovery.
            self.assertEqual(z.read(p.name),p.read_bytes())
        before,old_local=self.restore(first,'before')
        rows,restored=self.restore(second,'concurrent')
        self.assertEqual(before[151]['distanceMeters'],6000)
        self.assertEqual(rows[151]['distanceMeters'],6000)
        self.assertEqual(old_local.read(before[151])['km'][0]['pulse'],144)
        self.assertEqual(self.local.read(new)['km'][0]['pulse'],155)
        self.assertEqual(restored.read(rows[152])['km'][0]['pulse'],139)
        self.assertEqual(restored.read(rows[152],'fuel')['events'][0]['carbs'],20)
        result=restored.read(rows[151])
        notices=[str(w.message) for w in captured]
        print('concurrent backup:',json.dumps(dict(capturedDistance=rows[151]['distanceMeters'],
                          currentDistance=new['distanceMeters'],restoredMetrics=bool(result),
                          knownOldMeasurementRestored=bool(result and result['km'][0]['pulse']==144),
                          unchangedActivityAndFuelRestored=True,previousBackupPreserved=True,
                          warnings=notices)))
        # A recoverable, formerly confirmed split must not silently disappear in
        # an apparently successful complete set. Never substitute newer identity.
        self.assertTrue((result and result['km'][0]['pulse']==144) or
                        any('mjerenja trcanja' in w for w in notices),
                        'SQLite and ZIP both valid, but prior confirmed split absent without companion warning')
        self.assertEqual([w for w in notices if '1 neusklađenih, 0 neprovjerenih' in w],[notices[-1]])
        # The existing bounded local telemetry records the warning even when
        # there is no console, without measurements or identities.
        directory=self.root/'diagnostics';self.diag.flush(directory,{})
        persisted=review(directory,24)
        metric=persisted['metrics']['database backup companions']
        self.assertEqual((metric['count'],metric['errors']),(1,1))
        self.assertTrue(any(row[1]=='database backup companions' and row[-1] is True for row in persisted['recentSlow']))
        self.assertFalse(any('synthetic.sqlite3' in p.read_text(encoding='utf8') for p in directory.glob('*.json')))
        print('diagnostic:',json.dumps(dict(backupIdentitySelects=1,partialCompanionErrors=1,rawCompanionPreserved=True)))

    def test_corrupt_optional_chart_pack_keeps_db_and_run_data_with_existing_warning(self):
        first=server.backup_archive();original=self.files_hash(first)
        (self.charts/vo2.private_destination().name).write_bytes(b'broken')
        with self.assertLogs('studio_analytics.run_queue',level='WARNING') as logs:
            other=server.backup_archive()
        rows,local=self.restore(other,'no-charts',charts=False)
        self.assertTrue(any('Optional dated chart history omitted' in s for s in logs.output))
        self.assertEqual(self.files_hash(first),original)
        self.assertEqual(local.read(rows[151])['km'][0]['pulse'],144)
        self.assertEqual(local.read(rows[152],'fuel')['events'][0]['carbs'],20)
        print('optional chart corruption:',json.dumps(dict(dbIntegrity=True,originalRunMetricsRestored=True,
                          fuelRestored=True,priorBackupPreserved=True,expectedOmissionWarning=True)))


    def test_unavailable_identity_schema_keeps_existing_run_bytes_explicitly_unverified(self):
        # A pre-migration DB not yet containing activities can still be backed up.
        with closing(sqlite3.connect(self.db)) as db:
            db.execute('DROP TABLE activities');db.commit()
        original=self.local.path(self.first,'metrics').read_bytes()
        with warnings.catch_warnings(record=True) as captured:
            warnings.simplefilter('always')
            backup=server.backup_archive()
        with closing(sqlite3.connect(backup.as_uri()+'?mode=ro',uri=True)) as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchall(),[('ok',)])
            self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='activities'").fetchone())
        with ZipFile(backup.with_suffix('.run-data.zip')) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.read(self.local.path(self.first,'metrics').name),original)
            self.assertEqual(sum(n.startswith(retention.PREFIX) for n in z.namelist()),3)
        self.assertTrue(any('0 neusklađenih, 3 neprovjerenih' in str(w.message) for w in captured))
        directory=self.root/'diagnostics';self.diag.flush(directory,{})
        self.assertEqual(review(directory,24)['metrics']['database backup companions']['errors'],1)
