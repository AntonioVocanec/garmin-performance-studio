"""Synthetic ECG archive, no actual private records or provider traffic."""
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch, Mock
from contextlib import closing
from zoneinfo import ZoneInfo
from zipfile import ZipFile
import sqlite3
import server
from garmin_mcp_source import GarminMcp,SourceLimited
from studio_analytics import mcp_ecg as ecg, daily_source_archive as archive, period_archive_retention as retention

TODAY=date(2025,10,26);DAY=str(TODAY);TZ=ZoneInfo('Europe/Zagreb')

def summary(identity='A',stamp=DAY+'T02:50:00+02:00'):
    return {'detailId':identity,'startTimeLocal':stamp,'userProfilePK':666,
            'rhythmClassification':'SYNTHETIC','symptoms':['not persisted'],
            'deviceInfo':{'productName':'Synthetic Device','serialNumber':'not persisted'}}

def detail(row=None):
    return {'summary':row or summary(),'reading':{'samples':[42,None,0,-1],'sampleRate':100}}

class EcgArchiveTests(TestCase):
    def setUp(self):
        self.folder=Path(self.enterContext(TemporaryDirectory()));self.db=self.folder/'local.sqlite'
        with closing(sqlite3.connect(self.db)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
        self.owner=sha256(b'666').hexdigest();self.scope=(retention._ref(self.db),self.owner);self.expected=self.scope
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.core=SimpleNamespace(ARCHIVE_PATH=self.db,LOCAL_TZ=TZ,iso_today=lambda:TODAY,
                                  _normalize_ecg_waveform=server._normalize_ecg_waveform)
        self.mcp=GarminMcp();self.mcp.configure(self.folder/'guard.json',lambda:self.expected);self.mcp.session=object();self.mcp.ratio_generation=1
        self.mcp._owner=(self.mcp.session,1,self.scope);self.marker=(1,self.scope)
        self.when=datetime.now(timezone.utc)-timedelta(minutes=30)
        self.no_net=Mock(side_effect=AssertionError('Network prohibited'))
        for target in ('socket.socket.connect','socket.socket.connect_ex','socket.create_connection','server.garmin_get','server._get_garmin_connect_client'):
            self.enterContext(patch(target,self.no_net))
        self.addCleanup(self.no_net.assert_not_called)

    def stamps(self,offset=0):
        a=self.when+timedelta(seconds=offset);return a.isoformat(),(a+timedelta(milliseconds=5)).isoformat()
    def cap_list(self,rows,offset=0):
        return ecg.capture_list(self.core,self.mcp,{'content':rows},TODAY-timedelta(days=1),TODAY,self.scope,self.marker,self.stamps(offset))
    def cap_detail(self,raw,identity='A',offset=1):
        return ecg.capture_detail(self.core,self.mcp,raw,TODAY,identity,self.scope,self.marker,self.stamps(offset))
    def read(self):
        return archive.read_day(self.folder,self.db,self.scope,day=DAY,source=ecg.SOURCE,zone=TZ)
    def list(self):return ecg.local_list(self.core,TODAY,self.scope,self.mcp.current_scope)
    def one(self,id='A'):return ecg.local_detail(self.core,id,self.scope,self.mcp.current_scope)

    def test_exact_list_detail_owner_and_waveform_positions(self):
        self.cap_list([summary()]);self.assertIsNone(self.one())
        self.cap_detail(detail());value=self.one()['data'];self.assertEqual(value['reading']['id'],'A')
        self.assertEqual(value['waveform']['samples'],[42,None,0,-1]);self.assertEqual(value['waveform']['sampleCount'],3)
        self.assertEqual(value['reading']['symptomCount'],1);self.assertNotIn('symptoms',value['reading'])
        self.assertNotIn('serialNumber',str(self.read()));self.assertNotIn('not persisted',str(self.read()))
        self.expected=None;self.assertIsNone(self.list());self.assertIsNone(self.one())

    def test_wrong_date_identity_owner_no_write_and_detail_must_be_listed(self):
        with self.assertRaises(ValueError):self.cap_detail(detail())
        self.cap_list([summary()]);old=self.read()
        for raw in (detail(summary('B')),detail(summary(stamp='2025-10-25T02:00:00')),
                    {**detail(),'reading':{'detailId':'B','samples':[1]}}):
            with self.assertRaises(ValueError):self.cap_detail(raw)
        with self.assertRaises(Exception):self.cap_list([{**summary(),'userProfilePK':999}],offset=3)
        self.assertEqual(self.read(),old)

    def test_empty_or_partial_list_preserves_history_and_proven_fold_order(self):
        early=summary('A');late=summary('B',DAY+'T02:10:00+01:00')
        self.cap_list([early]);self.cap_list([late],offset=2);self.cap_list([],offset=3)
        self.assertEqual([x['id'] for x in self.list()['data']['readings']],['B','A'])
        self.cap_detail(detail(early),identity='A',offset=4)
        self.assertIsNone(self.list()['data']['waveform'])
        self.cap_detail(detail(late),identity='B',offset=5)
        self.assertEqual(self.list()['data']['waveform']['samples'],[42,None,0,-1])

    def test_conflicting_prior_calendar_day_does_not_poison_archive(self):
        self.cap_list([summary()]);before=self.read()
        with self.assertRaises(ValueError):
            self.cap_list([summary(stamp='2025-10-25T02:10:00')],offset=2)
        self.assertEqual(self.read(),before)
        self.assertEqual(self.list()['data']['latest']['id'],'A')

    def test_conflicting_immutable_record_and_dropped_sample_rejected(self):
        self.cap_list([summary()]);self.cap_detail(detail());old=self.read()
        with self.assertRaises(ValueError):self.cap_list([summary(stamp=DAY+'T03:00:00')],offset=2)
        with self.assertRaises(ValueError):self.cap_detail({**detail(),'reading':{'samples':[42,0,-1]}},offset=3)
        with self.assertRaises(ValueError):self.cap_detail({**detail(),'reading':{'samples':[float('nan')]}},offset=4)
        self.assertEqual(self.read(),old)

    def test_jobs_one_guarded_call_and_only_new_ids(self):
        self.mcp.tools={ecg.LIST_TOOL,ecg.DETAIL_TOOL};self.mcp._local.marker=self.marker;self.mcp._local.stamps=self.stamps(1)
        listing=ecg.make_job(self.core,self.mcp,self.mcp.current_scope,'ecg_listing',ecg.LIST_TOOL)
        details=ecg.make_job(self.core,self.mcp,self.mcp.current_scope,'ecg_detail',ecg.DETAIL_TOOL)
        with patch.object(self.mcp,'read_bound',return_value={'content':[summary()]}) as call:
            self.assertEqual(listing.run().state,'received');call.assert_called_once_with(ecg.LIST_TOOL,{'start_date':str(TODAY-timedelta(days=1)),'end_date':DAY},self.scope)
        self.mcp._local.stamps=self.stamps(2)
        with patch.object(self.mcp,'read_bound',return_value=detail()) as call:
            self.assertEqual(details.run().state,'received');call.assert_called_once_with(ecg.DETAIL_TOOL,{'ecg_id':'A','date':DAY},self.scope)
        with patch.object(self.mcp,'read_bound') as call:self.assertEqual(details.run().state,'empty');call.assert_not_called()
        with patch.object(self.mcp,'read_bound',side_effect=SourceLimited()) as call:
            with self.assertRaises(SourceLimited):listing.run()
            self.assertEqual(call.call_count,1)

    def test_backup_restore_separate_namespace_and_original_slots(self):
        self.cap_list([summary()]);self.cap_detail(detail());bundle=self.folder/'ecg.zip'
        with ZipFile(bundle,'w') as z:
            for name,data in archive.iter_backup_entries(self.folder,self.db,self.scope,zone=TZ):z.writestr(name,data)
        dest=self.folder/'restore';dest.mkdir();db2=dest/'new.sqlite3'
        with closing(sqlite3.connect(db2)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
        scope2=(retention._ref(db2),self.owner);(dest/retention.BIND).write_bytes(retention._binding(db2,scope2[1]))
        archive.restore_ecg_entries(bundle,dest,db2,scope2,zone=TZ)
        data=archive.read_day(dest,db2,scope2,day=DAY,source=ecg.SOURCE,zone=TZ)
        self.assertEqual(data['mcp']['details']['value'][0]['samples'],[42,None,0,-1])
