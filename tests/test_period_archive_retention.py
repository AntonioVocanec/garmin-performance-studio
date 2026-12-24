from datetime import date,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
import json,unittest,warnings
from unittest.mock import patch
from zipfile import ZipFile
from studio_analytics import period_archive_retention as r, hill_dated_archive as h, vo2_dated_archive as v

class PassiveRetention(unittest.TestCase):
    def setUp(self):
        self.temp=TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.dir=Path(self.temp.name);self.store=self.dir/'private';self.store.mkdir();self.db=self.dir/'studio.sqlite3'
        self.day=date(2026,12,19);self.old=self.sample(self.day-timedelta(days=1));self.new=self.sample(self.day)
        self.hp=self.store/h.private_destination().name;self.vp=self.store/v.private_destination().name
        h.store(self.hp,h.from_cached_hill(self.old));v.store(self.vp,v.from_cached_hill(self.old))
        r.stage_binding(self.store,self.db,self.old)
    def sample(self,end):
        return dict(version=2,start=str(end-timedelta(days=89)),end=str(end),issues=[],account='a'*64,datedSourceVerified={'hill':True,'vo2':True},
            days=[dict(date=str(end-timedelta(days=89-i)),score=34,strength=24,endurance=14,vo2=51) for i in range(90)])
    def go(self,s=None,prior=None):
        return r.observe(self.store,self.db,s or self.new,prior or self.old,today=self.day)
    def test_append_genuine_preserve_existing_disagreement(self):
        self.new['days'][20].update(score=40,vo2=53)
        result=self.go()
        self.assertEqual([(result[k]['added'],result[k]['conflicts']) for k in ('hill','vo2')],[(1,1),(1,1)])
        self.assertEqual(len(h._load(self.hp)),91);self.assertEqual(len(v._load(self.vp)),91)
        self.assertEqual(h._load(self.hp)[self.new['days'][20]['date']]['score'],34)
        self.assertEqual(v._load(self.vp)[self.new['days'][20]['date']]['value'],51)
        before=self.hp.read_bytes(),self.vp.read_bytes();self.go();self.assertEqual(before,(self.hp.read_bytes(),self.vp.read_bytes()))
    def test_different_owners_or_dates_or_missing_sources(self):
        before=self.hp.read_bytes(),self.vp.read_bytes()
        for bad in [dict(self.new,account='b'*64),dict(self.new,end='2026-12-20')]:
            self.assertEqual(self.go(bad)['state'],'unbound')
        self.assertEqual(self.go(prior=dict(self.old,account='b'*64))['state'],'unbound')
        self.assertFalse(r.account_ok(self.store,self.dir/'other.sqlite3',self.old))
        for bad in [dict(self.new,datedSourceVerified={'hill':False}),dict(self.new,datedSourceVerified={})]:
            self.assertEqual(self.go(bad)['hill']['state'],'unverified_source')
        self.assertEqual(before,(self.hp.read_bytes(),self.vp.read_bytes()))
        self.assertEqual(self.go(dict(self.new,issues=['VO2 max']))['vo2']['state'],'deferred')
        self.assertEqual(self.vp.read_bytes(),before[1]);self.assertEqual(len(h._load(self.hp)),91)
    def test_partial_or_corrupt_not_replaced(self):
        self.new['days'][-1].update(score=None,strength=None,endurance=None,vo2=None)
        before=self.hp.read_bytes(),self.vp.read_bytes();self.go();self.assertEqual(before,(self.hp.read_bytes(),self.vp.read_bytes()))
        self.hp.write_bytes(b'bad');result=self.go()
        self.assertEqual(result['hill']['state'],'deferred');self.assertEqual(self.hp.read_bytes(),b'bad')
    def test_parallel_replay_keeps_one_dated_row(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            result=list(pool.map(lambda _:self.go(),range(2)))
        self.assertEqual(sum(x['hill']['added'] for x in result),1)
        self.assertEqual(len(h._load(self.hp)),91);self.assertEqual(len(v._load(self.vp)),91)
    def test_backup_integrates_existing_zip_restore_private_only_no_overwrite(self):
        from studio_analytics.run_queue import backup_runs
        from studio_analytics.run_archive import LocalRuns
        folder=LocalRuns(self.db).folder;folder.mkdir();(folder/'expectations.json').write_bytes(b'{}')
        dst=self.dir/'backup.sqlite3'
        with patch.object(r,'root',return_value=self.store):backup_runs(self.db,dst)
        zpath=dst.with_suffix('.run-data.zip')
        with ZipFile(zpath) as z:
            self.assertEqual(set(z.namelist()),{'expectations.json',*[r.PREFIX+n for n in r._names()]})
        fresh=self.dir/'restore';db2=self.dir/'different.sqlite3'
        self.assertEqual(r.restore_entries(zpath,fresh,db2,self.new),3)
        self.assertTrue(r.account_ok(fresh,db2,self.new));self.assertFalse(r.account_ok(fresh,self.db,self.new))
        self.assertEqual(h._load(fresh/self.hp.name),h._load(self.hp));self.assertEqual(v._load(fresh/self.vp.name),v._load(self.vp))
        with self.assertRaises(ValueError):r.restore_entries(zpath,fresh,db2,self.new)
        with self.assertRaises(ValueError):r.restore_entries(zpath,self.dir/'wrong',db2,dict(self.new,account='b'*64))
        self.assertFalse((self.dir/'wrong'/r.BIND).exists())
        self.assertEqual(r.backup_entries(db2,self.store),{})
    def test_damaged_and_unbound_optional_pack_does_not_break_normal_backup(self):
        from studio_analytics.run_queue import backup_runs
        from studio_analytics.run_archive import LocalRuns
        folder=LocalRuns(self.db).folder;folder.mkdir();(folder/'expectations.json').write_bytes(b'{}')
        self.vp.write_bytes(b'broken');dest=self.dir/'no-charts.sqlite3'
        with self.assertLogs('studio_analytics.run_queue',level='WARNING'),patch.object(r,'root',return_value=self.store):
            backup_runs(self.db,dest)
        with ZipFile(dest.with_suffix('.run-data.zip')) as z:self.assertEqual(z.namelist(),['expectations.json'])
    def test_unsafe_duplicate_or_incomplete_restore_rejected(self):
        entries=r.backup_entries(self.db,self.store)
        for i,k in enumerate(['chart-history/../outside','duplicate','missing']):
            zp=self.dir/('invalid'+str(i)+'.zip')
            with ZipFile(zp,'w') as z,warnings.catch_warnings():
                warnings.simplefilter('ignore')
                for name,raw in entries.items():
                    if k!='missing' or name!=r.PREFIX+r.BIND:z.writestr(name,raw)
                if k=='duplicate':z.writestr(r.PREFIX+r.BIND,entries[r.PREFIX+r.BIND])
                elif k!='missing':z.writestr(k,b'{}')
            target=self.dir/('failed'+str(i))
            with self.assertRaises(ValueError):r.restore_entries(zp,target,self.db,self.new)
            self.assertFalse((target/r.BIND).exists())
    def test_source_hook_uses_existing_background_result_not_new_fetch(self):
        from studio_analytics.hill_sync import HillSync
        core=SimpleNamespace(LOCAL_TZ=__import__('datetime').timezone.utc,ARCHIVE_PATH=self.db,iso_today=lambda:self.day)
        # Construct the real service so its lifecycle/publication locks and
        # stopping state match production. This fixture uses no source recovery.
        with patch.dict('os.environ',{'GARMIN_ACTIVITY_COVERAGE_RECOVERY':'0'}):
            s=HillSync(core)
        s.path=self.dir/'native-hill.json';s.data=self.old
        with patch('studio_analytics.hill_sync.fetch_snapshot',return_value=self.new) as fetch,patch.object(r,'root',return_value=self.store):
            s._run()
        self.assertEqual(fetch.call_count,1);self.assertIsNone(s.error);self.assertFalse(s.running)
        self.assertEqual(len(h._load(self.hp)),91);self.assertEqual(len(v._load(self.vp)),91)
        with patch('studio_analytics.hill_sync.fetch_snapshot',return_value=self.new),patch.object(r,'root',return_value=self.store),patch.object(r,'observe',side_effect=OSError()),self.assertLogs('studio_analytics.hill_sync',level='WARNING'):
            s._run()
        self.assertIsNone(s.error)

