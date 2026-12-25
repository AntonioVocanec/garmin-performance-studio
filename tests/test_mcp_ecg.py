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
import json
import server
from garmin_mcp_source import GarminMcp,SourceLimited,SourceBlocked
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

    def jobs(self):
        self.mcp.tools={ecg.LIST_TOOL,ecg.DETAIL_TOOL}
        self.mcp._local.marker=self.marker
        self.mcp._local.stamps=self.stamps(1)
        return (ecg.make_job(self.core,self.mcp,self.mcp.current_scope,'ecg_listing',ecg.LIST_TOOL),
                ecg.make_job(self.core,self.mcp,self.mcp.current_scope,'ecg_waveform',ecg.DETAIL_TOOL),
                ecg.make_history_job(self.core,self.mcp,self.mcp.current_scope))

    def test_same_day_more_than_twenty_across_restart_and_exact_cursor(self):
        listing,_,_=self.jobs()
        rows=[summary(f'row{i}',DAY+f'T03:{i:02}:00+01:00') for i in range(25)]
        with patch.object(self.mcp,'read_bound',return_value={'content':rows[:20],'nextPageToken':'abc=','totalElements':25,'totalPages':2}) as call:
            self.assertEqual(listing.run().state,'received')
            call.assert_called_once_with(ecg.LIST_TOOL,{'start_date':str(TODAY-timedelta(days=1)),'end_date':DAY},self.scope)
        receipt=ecg._read_coverage(self.core,self.scope)
        self.assertNotIn(str(TODAY-timedelta(days=1)),receipt['covered'])
        self.assertEqual(len(self.list()['data']['readings']),20)
        listing,_,_=self.jobs() # a new closure reads the durable continuation
        self.mcp._local.stamps=self.stamps(2)
        with patch.object(self.mcp,'read_bound',return_value={'content':rows[20:],'totalElements':25,'totalPages':2}) as call:
            self.assertEqual(listing.run().state,'received')
            call.assert_called_once_with(ecg.LIST_TOOL,{'start_date':str(TODAY-timedelta(days=1)),'end_date':DAY,'page':'abc='},self.scope)
        receipt=ecg._read_coverage(self.core,self.scope)
        self.assertIsNone(receipt['recent'])
        self.assertIn(str(TODAY-timedelta(days=1)),receipt['covered'])
        actual=self.list()['data']['readings']
        self.assertEqual(len(actual),25)
        self.assertEqual({row['id'] for row in actual},{row['detailId'] for row in rows})
        self.assertEqual(actual[0]['id'],'row24')

    def test_repeated_continuation_does_not_confirm_or_discard_valid_distinct_rows(self):
        listing,_,_=self.jobs()
        with patch.object(self.mcp,'read_bound',return_value={'content':[summary('A')],'nextPageToken':'duplicate'}):
            listing.run()
        self.mcp._local.stamps=self.stamps(2)
        with patch.object(self.mcp,'read_bound',return_value={'content':[summary('B')],'nextPageToken':'duplicate'}) as call:
            self.assertEqual(listing.run().state,'received')
            call.assert_called_once()
        state=ecg._read_coverage(self.core,self.scope)
        self.assertEqual(state['blocked'][DAY],'repeated')
        self.assertNotIn(str(TODAY-timedelta(days=1)),state['covered'])
        self.assertEqual({x['id'] for x in self.list()['data']['readings']},{'A','B'})
        with patch.object(self.mcp,'read_bound') as call:
            self.assertEqual(listing.run().state,'deferred');call.assert_not_called()

    def test_no_cursor_saturated_day_is_never_complete(self):
        listing,_,_=self.jobs()
        past=str(TODAY-timedelta(days=1))
        rows=[summary(f'row{i}',DAY+f'T03:{i:02}:00+01:00') for i in range(20)]
        with patch.object(self.mcp,'read_bound',return_value={'content':rows}):listing.run()
        receipt=ecg._read_coverage(self.core,self.scope)
        self.assertEqual(set(receipt['narrow']),{past,DAY});self.assertFalse(receipt['covered'])
        self.mcp._local.stamps=self.stamps(2)
        with patch.object(self.mcp,'read_bound',return_value={'content':rows}) as call:
            listing.run();self.assertEqual(call.call_args.args[1],{'start_date':DAY,'end_date':DAY})
        receipt=ecg._read_coverage(self.core,self.scope)
        self.assertEqual(receipt['blocked'][DAY],'ambiguous');self.assertFalse(receipt['covered'])
        self.mcp._local.stamps=self.stamps(3)
        with patch.object(self.mcp,'read_bound',return_value={'content':[]}) as call:
            self.assertEqual(listing.run().state,'empty')
            self.assertEqual(call.call_args.args[1],{'start_date':past,'end_date':past})
        self.assertIn(past,ecg._read_coverage(self.core,self.scope)['covered'])
        self.assertEqual(len(self.list()['data']['readings']),20)

    def test_full_365_calendar_scan_in_bounded_windows_and_no_redundant_tail(self):
        listing,_,tail=self.jobs()
        plan=ecg.history_plan_snapshot(self.core,self.scope)
        self.assertEqual(len(plan['ranges']),12)
        planned=set()
        for row in plan['ranges']:
            first,last=map(date.fromisoformat,(row['first'],row['last']))
            self.assertLessEqual((last-first).days,30)
            days={first+timedelta(days=i) for i in range((last-first).days+1)}
            self.assertFalse(planned&days);planned|=days
        self.assertEqual(len(planned),363)
        for i in range(12):
            self.assertTrue(ecg.history_ready(self.core,self.mcp,self.mcp.current_scope))
            self.mcp._local.stamps=self.stamps(2+i)
            with patch.object(self.mcp,'read_bound',return_value={'content':[]}) as call:
                self.assertEqual(tail.run().state,'empty');call.assert_called_once()
        self.assertFalse(ecg.history_ready(self.core,self.mcp,self.mcp.current_scope))
        with patch.object(self.mcp,'read_bound',return_value={'content':[]}) as call:
            self.assertEqual(listing.run().state,'empty');call.assert_called_once()
        result=self.list()['data']
        self.assertEqual(result['coverage']['checkedDays'],364)
        self.assertEqual(result['coverage']['state'],'complete')
        self.assertEqual(result['readings'],[])
        self.assertFalse(ecg.history_plan_snapshot(self.core,self.scope)['ranges'])

    def test_timeout_unknown_never_reissues_same_page_but_known_429_can_retry(self):
        listing,_,_=self.jobs()
        with patch.object(self.mcp,'read_bound',side_effect=SourceLimited()):
            with self.assertRaises(SourceLimited):listing.run()
        self.assertFalse(ecg._read_coverage(self.core,self.scope)['recent']['admitted'])
        with patch.object(self.mcp,'read_bound',side_effect=SourceBlocked(504,'uncertain')):
            with self.assertRaises(SourceBlocked):listing.run()
        self.assertTrue(ecg._read_coverage(self.core,self.scope)['recent']['admitted'])
        listing,_,_=self.jobs()
        with patch.object(self.mcp,'read_bound') as call:
            self.assertEqual(listing.run().state,'deferred');call.assert_not_called()
        receipt=ecg._read_coverage(self.core,self.scope)
        self.assertEqual(receipt['blocked'][DAY],'uncertain')
        self.assertFalse(receipt['covered'])

    def test_historical_detail_selection_known_id_and_all_source_slots(self):
        _,details,tail=self.jobs()
        past=TODAY-timedelta(days=15);d=str(past)
        rows=[summary('older',d+'T05:10:00+02:00'),summary('younger',d+'T05:20:00+02:00')]
        ecg.capture_list(self.core,self.mcp,{'content':rows},past,past,self.scope,self.marker,self.stamps())
        with patch.object(self.mcp,'read_bound') as call:
            self.assertIsNone(ecg.local_detail(self.core,'unknown',self.scope,self.mcp.current_scope,interest=True))
            self.assertIsNone(ecg.local_detail(self.core,'older',self.scope,self.mcp.current_scope,interest=True))
            call.assert_not_called()
        samples=[0,-12.125,None,42]*25_000
        self.mcp._local.stamps=self.stamps(4)
        raw={'summary':rows[0],'reading':{'samples':samples,'sampleRate':1000}}
        with patch.object(self.mcp,'read_bound',return_value=raw) as call:
            self.assertEqual(details.run().state,'received')
            call.assert_called_once_with(ecg.DETAIL_TOOL,{'ecg_id':'older','date':d},self.scope)
        waveform=self.one('older')['data']['waveform']
        self.assertEqual(waveform['samples'],samples);self.assertEqual(waveform['sampleStride'],1)
        self.assertEqual(waveform['sampleCount'],75000)
        with patch.object(self.mcp,'read_bound') as call:
            self.assertEqual(details.run().state,'empty');call.assert_not_called()
        # Keep the existing daily shard and safety cap, but store the second
        # same-day trace in a separate equally bounded source-identity shard.
        folder=archive._scope(self.folder,self.db,self.scope,archive.ECG_FOLDER)
        old_file=folder/(d+'.json');old=old_file.read_bytes()
        self.mcp._local.stamps=self.stamps(5)
        with patch.object(self.mcp,'read_bound',return_value=detail(rows[1])) as call:
            self.assertEqual(tail.run().state,'received')
            call.assert_called_once_with(ecg.DETAIL_TOOL,{'ecg_id':'younger','date':d},self.scope)
        self.assertEqual(old_file.read_bytes(),old)
        self.assertEqual(self.one('older')['data']['waveform']['samples'],samples)
        self.assertEqual(self.one('younger')['data']['waveform']['samples'],[42,None,0,-1])
        self.assertEqual(self.list()['data']['waveform']['samples'],[42,None,0,-1])
        self.assertEqual(len(list(folder.glob(d+'.*.json'))),1)
        # Both recordings survive an independent owner-checked backup/restore.
        bundle=self.folder/'overflow.zip'
        with ZipFile(bundle,'w') as z:
            for name,data in archive.iter_backup_entries(self.folder,self.db,self.scope,zone=TZ):z.writestr(name,data)
        with ZipFile(bundle) as z:
            inline_manifest=json.loads(z.read(archive.ECG_PREFIX+'manifest.json'))
            extra_manifest=json.loads(z.read(archive.ECG_SIGNAL_PREFIX+'manifest.json'))
            self.assertEqual(set(inline_manifest['files']),{d+'.json'})
            self.assertEqual(len(extra_manifest['files']),1)
            # Original ECG prefix keeps its old day-only backup shape.
            self.assertEqual({n for n in z.namelist() if n.startswith(archive.ECG_PREFIX)},
                             {archive.ECG_PREFIX+d+'.json',archive.ECG_PREFIX+'manifest.json'})
            records={n:z.read(n) for n in z.namelist()}
        dest=self.folder/'overflow-restore';dest.mkdir();db2=dest/'new.sqlite3'
        with closing(sqlite3.connect(db2)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
        scope2=(retention._ref(db2),self.owner);(dest/retention.BIND).write_bytes(retention._binding(db2,scope2[1]))
        self.assertEqual(archive.restore_ecg_entries(bundle,dest,db2,scope2,zone=TZ),2)
        core=SimpleNamespace(ARCHIVE_PATH=db2,LOCAL_TZ=TZ,iso_today=lambda:TODAY,_normalize_ecg_waveform=server._normalize_ecg_waveform)
        for identity,expected in [('older',samples),('younger',[42,None,0,-1])]:
            self.assertEqual(ecg.local_detail(core,identity,scope2,lambda:scope2,directory=dest)['data']['waveform']['samples'],expected)
        # Recomputed external hashes cannot authorize renaming the true ECG ID.
        extra_name=next(iter(extra_manifest['files']));bad_name=d+'.'+'f'*64+'.json'
        records[archive.ECG_SIGNAL_PREFIX+bad_name]=records.pop(archive.ECG_SIGNAL_PREFIX+extra_name)
        extra_manifest['files'][bad_name]=extra_manifest['files'].pop(extra_name)
        records[archive.ECG_SIGNAL_PREFIX+'manifest.json']=json.dumps(extra_manifest).encode()
        corrupt=self.folder/'bad-overflow.zip'
        with ZipFile(corrupt,'w') as z:
            for n,data in records.items():z.writestr(n,data)
        dest2=self.folder/'bad-restore';dest2.mkdir();db3=dest2/'db.sqlite'
        with closing(sqlite3.connect(db3)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
        scope3=(retention._ref(db3),self.owner);(dest2/retention.BIND).write_bytes(retention._binding(db3,scope3[1]))
        with self.assertRaises(ValueError):archive.restore_ecg_entries(corrupt,dest2,db3,scope3,zone=TZ)
        self.assertFalse(archive._scope(dest2,db3,scope3,archive.ECG_FOLDER).exists())

    def test_incomplete_timing_is_retained_and_refined_once(self):
        _,details,_=self.jobs();self.cap_list([summary()])
        raw={'summary':summary(),'reading':{'samples':[42,None,0,-1]}}
        with patch.object(self.mcp,'read_bound',return_value=raw):
            self.assertEqual(details.run().state,'deferred')
        self.assertEqual(self.one()['data']['waveform']['samples'],raw['reading']['samples'])
        self.assertIsNone(self.one()['data']['waveform']['sampleRate'])
        self.assertEqual(self.list()['data']['coverage']['missingSignals'],1)
        self.mcp._local.stamps=self.stamps(4)
        with patch.object(self.mcp,'read_bound',return_value=detail()) as call:
            self.assertEqual(details.run().state,'received');call.assert_called_once()
        self.assertEqual(self.one()['data']['waveform']['sampleRate'],100)
        self.assertEqual(self.list()['data']['coverage']['missingSignals'],0)
        with patch.object(self.mcp,'read_bound') as call:
            self.assertEqual(details.run().state,'empty');call.assert_not_called()

    def test_many_same_day_signals_preserved_with_existing_individual_bounds(self):
        listing,details,_=self.jobs()
        rows=[summary(f'row{i}',DAY+f'T06:{i:02}:00+01:00') for i in range(21)]
        with patch.object(self.mcp,'read_bound',return_value={'content':rows[:20],'nextPageToken':'p2','totalElements':21}):listing.run()
        self.mcp._local.stamps=self.stamps(2)
        with patch.object(self.mcp,'read_bound',return_value={'content':rows[20:],'totalElements':21}):listing.run()
        for i in range(21):
            self.mcp._local.stamps=self.stamps(3+i)
            expected=rows[20-i]
            raw={'summary':expected,'reading':{'samples':[i,-i,None,1]*1500,'sampleRate':100}}
            with patch.object(self.mcp,'read_bound',return_value=raw) as call:
                self.assertEqual(details.run().state,'received')
                call.assert_called_once_with(ecg.DETAIL_TOOL,{'ecg_id':expected['detailId'],'date':DAY},self.scope)
        with patch.object(self.mcp,'read_bound') as call:
            self.assertEqual(details.run().state,'empty');call.assert_not_called()
        records=self.list()['data']
        self.assertEqual(len(records['readings']),21)
        self.assertEqual(records['coverage']['missingSignals'],0)
        for i in range(21):
            self.assertEqual(self.one(rows[20-i]['detailId'])['data']['waveform']['samples'],[i,-i,None,1]*1500)
        folder=archive._scope(self.folder,self.db,self.scope,archive.ECG_FOLDER)
        self.assertGreater(len(list(folder.glob(DAY+'.*.json'))),0)
        for file in folder.glob(DAY+'*.json'):
            self.assertLessEqual(file.stat().st_size,archive.MAX_BYTES)
        # No direct duplicate overflow or overlarge signal is allowed.
        with self.assertRaises(ValueError):
            archive.save_ecg_signal(self.folder,self.db,self.scope,day=DAY,detail={'summary':{'id':'row20','localTime':rows[20]['startTimeLocal']},'samples':[1]*100001,'sampleRate':100},requested_at=self.stamps(30)[0],fetched_at=self.stamps(30)[1],zone=TZ)
