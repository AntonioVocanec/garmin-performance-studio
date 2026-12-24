"""Three private storage contracts, actual backup pipeline and rollback isolation.
All rows, profiles and paths are synthetic; no active source or account access.
"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile
import json

import server as core
from studio_analytics import period_archive_retention as retention, daily_source_archive as archive

DAY='2026-03-19'


class Stage2NamespaceRoundtrip(TestCase):
    def setUp(self):
        self.folder=Path(self.enterContext(TemporaryDirectory()))
        self.db=self.folder/'local.sqlite3'
        self.owner=sha256(b'synthetic account A').hexdigest()
        self.scope=(retention._ref(self.db),self.owner)
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.enterContext(patch.multiple(core,ARCHIVE_PATH=self.db,_archive_schema_ready=False,
                                        BACKUP_DIR=self.folder/'backups'))
        core.initialize_archive()

    def save(self,source,values):
        fetched=datetime.now(timezone.utc)-timedelta(seconds=1)
        return archive.save_day(self.folder,self.db,self.scope,day=DAY,source_date=DAY,source=source,
            producer='mcp',values=values,requested_at=(fetched-timedelta(seconds=1)).isoformat(),
            fetched_at=fetched.isoformat(),zone=core.LOCAL_TZ)

    def populate(self):
        self.save('dailySummaries',{'activeCalories':0,'totalCalories':800})
        legacy=archive._scope(self.folder,self.db,self.scope)/(DAY+'.json')
        old=legacy.read_bytes()
        self.save('weight',{'samples':[{'measuredAtMs':None,'grams':71333}],'rangeChecked':1})
        self.save('pulseOxDaily',{'average':96,'minimum':91})
        self.save('readinessScores',{'readings':[{'timestampLocal':DAY+'T07:00:00',
                                              'context':'AFTER_WAKEUP_RESET','score':82}]})
        self.assertEqual(legacy.read_bytes(),old)
        self.assertEqual(set(json.loads(old)['sources']),{'dailySummaries'})
        self.assertNotIn('weight',archive.FIELDS)
        self.assertNotIn('pulseOxDaily',archive.FIELDS)
        self.assertNotIn('readinessScores',archive.FIELDS)
        return legacy,old

    def make_backup(self):
        # Native chart history is deliberately missing; its optional failure
        # cannot suppress valid bound daily history, weight or health packs.
        with self.assertLogs('studio_analytics.run_queue',level='WARNING'):
            backup=core.backup_archive()
        self.assertTrue(backup.is_file())
        bundle=backup.with_suffix('.run-data.zip')
        self.assertTrue(bundle.is_file())
        return bundle

    def assert_pack(self,z,prefix):
        manifest=json.loads(z.read(prefix+'manifest.json'))
        self.assertEqual(manifest['account'],self.owner)
        self.assertEqual(manifest['archive'],self.scope[0])
        self.assertEqual(set(manifest['files']),{DAY+'.json'})
        self.assertEqual(sha256(z.read(prefix+DAY+'.json')).hexdigest(),manifest['files'][DAY+'.json'])
        return manifest

    def restore_to(self,name,owner=None):
        fresh=self.folder/name;fresh.mkdir();db=fresh/'other.sqlite3'
        owner=owner or self.owner
        scope=(retention._ref(db),owner)
        (fresh/retention.BIND).write_bytes(retention._binding(db,owner))
        return fresh,db,scope

    def test_real_backup_missing_chart_and_independent_restore_all_namespaces(self):
        _,old=self.populate()
        bundle=self.make_backup()
        with ZipFile(bundle) as z:
            self.assertIsNone(z.testzip())
            for prefix in (archive.PREFIX,archive.WEIGHT_PREFIX,archive.SPECIAL_PREFIX):
                self.assert_pack(z,prefix)
            self.assertEqual(z.read(archive.PREFIX+DAY+'.json'),old)
            self.assertFalse(any(name.startswith(retention.PREFIX) for name in z.namelist()))
        fresh,db,scope=self.restore_to('restored')
        self.assertEqual(archive.restore_entries(bundle,fresh,db,scope,zone=core.LOCAL_TZ),1)
        self.assertFalse((fresh/archive.WEIGHT_FOLDER).exists())
        self.assertFalse((fresh/archive.SPECIAL_FOLDER).exists())
        self.assertEqual(archive.restore_entries(bundle,fresh,db,scope,zone=core.LOCAL_TZ,source='weight'),1)
        self.assertFalse((fresh/archive.SPECIAL_FOLDER).exists())
        self.assertEqual(archive.restore_special_entries(bundle,fresh,db,scope,zone=core.LOCAL_TZ),1)
        combined=archive.read_sources(fresh,db,scope,first=DAY,last=DAY,zone=core.LOCAL_TZ,
                    sources=('dailySummaries','weight','pulseOxDaily','readinessScores'))
        self.assertEqual(combined['dailySummaries'][DAY]['mcp']['activeCalories']['value'],0)
        self.assertEqual(combined['weight'][DAY]['mcp']['samples']['value'][0]['grams'],71333)
        self.assertEqual(combined['pulseOxDaily'][DAY]['mcp']['average']['value'],96)
        self.assertEqual(combined['readinessScores'][DAY]['mcp']['readings']['value'][0]['score'],82)
        for call,kw in ((archive.restore_entries,{}),(archive.restore_entries,{'source':'weight'}),
                        (archive.restore_special_entries,{})):
            with self.assertRaises(ValueError):
                call(bundle,fresh,db,scope,zone=core.LOCAL_TZ,**kw)
        other,other_db,other_scope=self.restore_to('foreign','b'*64)
        for call,kw in ((archive.restore_entries,{}),(archive.restore_entries,{'source':'weight'}),
                        (archive.restore_special_entries,{})):
            with self.assertRaises(ValueError):
                call(bundle,other,other_db,other_scope,zone=core.LOCAL_TZ,**kw)
        self.assertFalse(any((other/name).exists() for name in archive.backup_namespaces()))

    def test_corrupt_weight_namespace_does_not_omit_healthy_daily_or_special_backup(self):
        self.populate();good=self.make_backup();before=sha256(good.read_bytes()).hexdigest()
        weight=archive._scope(self.folder,self.db,self.scope,source='weight')/(DAY+'.json')
        weight.write_text('broken',encoding='utf8')
        bad=self.make_backup()
        self.assertEqual(sha256(good.read_bytes()).hexdigest(),before)
        self.assertEqual(weight.read_text(encoding='utf8'),'broken')
        with ZipFile(bad) as z:
            self.assertIsNone(z.testzip())
            self.assert_pack(z,archive.PREFIX)
            self.assert_pack(z,archive.SPECIAL_PREFIX)
            self.assertNotIn(archive.WEIGHT_PREFIX+'manifest.json',z.namelist())
        fresh,db,scope=self.restore_to('other-restore')
        self.assertEqual(archive.restore_entries(bad,fresh,db,scope,zone=core.LOCAL_TZ),1)
        self.assertEqual(archive.restore_special_entries(bad,fresh,db,scope,zone=core.LOCAL_TZ),1)
        with self.assertRaises(ValueError):
            archive.restore_entries(bad,fresh,db,scope,zone=core.LOCAL_TZ,source='weight')
        self.assertFalse((fresh/archive.WEIGHT_FOLDER).exists())
