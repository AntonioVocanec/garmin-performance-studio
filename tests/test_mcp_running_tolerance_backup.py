"""Real SQLite backup/manifest path, fourth independent namespace. Synthetic only."""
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

class ToleranceNamespaceRoundtrip(TestCase):
    def setUp(self):
        self.folder=Path(self.enterContext(TemporaryDirectory()))
        self.db=self.folder/'local.sqlite3'
        self.owner=sha256(b'synthetic account A').hexdigest()
        self.scope=(retention._ref(self.db),self.owner)
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.enterContext(patch.multiple(core,ARCHIVE_PATH=self.db,_archive_schema_ready=False,
                                        BACKUP_DIR=self.folder/'backups'))
        self.enterContext(patch.object(core,'_json_request',side_effect=AssertionError('No network during backup')))
        core.initialize_archive()

    def save(self,source,values):
        fetched=datetime.now(timezone.utc)-timedelta(seconds=1)
        return archive.save_day(self.folder,self.db,self.scope,day=DAY,source_date=DAY,source=source,
            producer='mcp',values=values,requested_at=(fetched-timedelta(seconds=1)).isoformat(),
            fetched_at=fetched.isoformat(),zone=core.LOCAL_TZ)

    def backup(self):
        with self.assertLogs('studio_analytics.run_queue',level='WARNING'):
            path=core.backup_archive()
        return path.with_suffix('.run-data.zip')

    def test_four_namespaces_independent_backup_restore_preserve_earlier_shards(self):
        self.save('dailySummaries',{'activeCalories':0,'totalCalories':800})
        original=archive._scope(self.folder,self.db,self.scope)/(DAY+'.json');old=original.read_bytes()
        self.save('weight',{'samples':[{'measuredAtMs':None,'grams':71333}],'rangeChecked':1})
        self.save('pulseOxDaily',{'average':96,'minimum':91})
        self.save('runningToleranceReportedKm',{'acuteToleranceKm':0,'acuteImpactLoadKm':0,'acuteDistanceKm':0})
        self.assertEqual(original.read_bytes(),old)
        before=self.backup()
        with ZipFile(before) as z:
            self.assertIsNone(z.testzip())
            for prefix in (archive.PREFIX,archive.WEIGHT_PREFIX,archive.SPECIAL_PREFIX,archive.TOLERANCE_PREFIX):
                manifest=json.loads(z.read(prefix+'manifest.json'))
                self.assertEqual(manifest['account'],self.owner)
                self.assertEqual(sha256(z.read(prefix+DAY+'.json')).hexdigest(),manifest['files'][DAY+'.json'])
        tol=archive._scope(self.folder,self.db,self.scope,source='runningToleranceReportedKm')/(DAY+'.json')
        tol.write_text('broken',encoding='utf8')
        after=self.backup()
        with ZipFile(after) as z:
            self.assertIsNone(z.testzip())
            for prefix in (archive.PREFIX,archive.WEIGHT_PREFIX,archive.SPECIAL_PREFIX):
                self.assertIn(prefix+'manifest.json',z.namelist())
            self.assertNotIn(archive.TOLERANCE_PREFIX+'manifest.json',z.namelist())
        dest=self.folder/'restored';dest.mkdir();db=dest/'new.sqlite3'
        scope=(retention._ref(db),self.owner);(dest/retention.BIND).write_bytes(retention._binding(db,self.owner))
        archives=((archive.restore_entries,{}),(archive.restore_entries,{'source':'weight'}),
                  (archive.restore_special_entries,{}),(archive.restore_tolerance_entries,{}))
        for call,kw in archives:self.assertEqual(call(before,dest,db,scope,zone=core.LOCAL_TZ,**kw),1)
        observed=archive.read_sources(dest,db,scope,first=DAY,last=DAY,zone=core.LOCAL_TZ,
                    sources=('dailySummaries','weight','pulseOxDaily','runningToleranceReportedKm'))
        self.assertEqual(observed['dailySummaries'][DAY]['mcp']['activeCalories']['value'],0)
        self.assertEqual(observed['weight'][DAY]['mcp']['samples']['value'][0]['grams'],71333)
        self.assertEqual(observed['pulseOxDaily'][DAY]['mcp']['average']['value'],96)
        self.assertEqual(observed['runningToleranceReportedKm'][DAY]['mcp']['acuteToleranceKm']['value'],0)
        self.assertEqual(tol.read_text(encoding='utf8'),'broken')
