import json
import tempfile
import unittest
from pathlib import Path
from studio_analytics import period_archive_retention as r, vo2_dated_archive as v, vo2_reported as m

class Reported(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.root=Path(d.name); self.p=self.root/v.private_destination().name
        self.db=self.root/'test.sqlite';self.owner='b'*64
        (self.root/r.BIND).write_bytes(r._binding(self.db,self.owner))
        self.scope=r.checked_bound_scope(self.root,self.db,{'account':self.owner})
        self.identity=lambda:self.scope
        v.store(self.p,[v._row('2026-03-16',51,51,v.NATIVE)])
        self.payload=dict(start_date='2026-03-16',end_date='2026-03-19',sport='running',trend=[
          dict(date='2026-03-16',source='get_max_metrics',vo2_max=51),
          dict(date='2026-03-18',source='get_max_metrics',vo2_max=51,carried_forward=True,source_date='2026-03-16')])
    def capture(self): return r.retain_mcp_vo2(self.root,self.db,self.payload,start='2026-03-16',end='2026-03-19',producer_scope=self.scope,current_producer=self.identity,today='2026-03-19')
    def read(self,display=True):
        base=v.read_window(self.p,'2026-03-19',7,today='2026-03-19')
        return m.overlay(base,m.load(self.root/m.FILE,self.owner)) if display else base
    def test_persist_with_report_date_no_local_carry_restore_and_later_measurement(self):
        self.assertEqual(self.capture(),2)
        b=(self.root/m.FILE).read_bytes();self.assertEqual(self.capture(),0);self.assertEqual((self.root/m.FILE).read_bytes(),b)
        q=self.read();by={x['date']:x for x in q['history']}
        self.assertEqual(q['date'],'2026-03-18');self.assertTrue(by['2026-03-18']['carriedForward'])
        self.assertEqual(by['2026-03-18']['sourceDate'],'2026-03-16');self.assertIsNone(by['2026-03-19']['value'])
        self.assertIsNone(by['2026-03-17']['value']);self.assertEqual(self.read(False)['date'],'2026-03-16')
        self.assertNotIn('2026-03-18',v._load(self.p))
        v.store(self.p,[v._row('2026-03-12',49,49,v.NATIVE)])
        self.assertEqual(self.read()['date'],'2026-03-18')
        self.payload['trend'][-1].update(carried_forward=False,source_date='2026-03-18',vo2_max=52)
        self.assertEqual(self.capture(),1);self.assertEqual(self.read()['value'],52)
    def test_foreign_generation_or_archive_cannot_write(self):
        self.capture();old=(self.root/m.FILE).read_bytes();self.identity=lambda:('c'*64,'d'*64)
        with self.assertRaises(ValueError): self.capture()
        self.assertEqual(old,(self.root/m.FILE).read_bytes())
        self.identity=lambda:self.scope;(self.root/r.BIND).write_bytes(r._binding(self.db,'d'*64))
        with self.assertRaises(ValueError): self.capture()
        self.assertEqual(old,(self.root/m.FILE).read_bytes())
    def test_conflicts_partial_or_unknown_dates_are_not_made_into_data(self):
        self.capture();old=(self.root/m.FILE).read_bytes();self.payload['request_errors']=['unavailable']
        with self.assertRaises(ValueError): self.capture()
        self.assertEqual(old,(self.root/m.FILE).read_bytes());del self.payload['request_errors']
        self.payload['trend'].append(dict(self.payload['trend'][0],vo2_max=88))
        with self.assertRaises(ValueError): self.capture()
        self.assertEqual(old,(self.root/m.FILE).read_bytes())
    def test_empty_or_other_sport_preserve_history(self):
        self.capture();old=(self.root/m.FILE).read_bytes();self.payload['trend']=[dict(date='2026-03-19',source='get_max_metrics',vo2_max=55,sport='cycling')]
        self.assertEqual(self.capture(),0);self.assertEqual(old,(self.root/m.FILE).read_bytes())

    def test_backup_restore_bound_to_same_owner_but_relocatable_sqlite(self):
        from zipfile import ZipFile
        from studio_analytics import hill_dated_archive as hill
        from datetime import date,timedelta
        self.capture();day=date(2026,3,19);since=day-timedelta(days=89)
        identity=dict(account=self.owner,start=str(since),end=str(day),version=2,issues=[],days=[
            dict(date=str(since+timedelta(days=i)),score=40,strength=22,endurance=11,vo2=51) for i in range(90)])
        hill.store(self.root/hill.private_destination().name,hill.from_cached_hill(identity))
        pack=r.backup_entries(self.db,self.root);self.assertIn(m.BACKUP,pack)
        z=self.root/'safe.zip';fresh=self.root/'fresh'
        with ZipFile(z,'w') as zp:
            for name,buf in pack.items():zp.writestr(name,buf)
        self.assertEqual(r.restore_entries(z,fresh,self.root/'relocated.sqlite',identity),4)
        self.assertEqual(m.load(fresh/m.FILE,self.owner),m.load(self.root/m.FILE,self.owner))
        with self.assertRaises(ValueError):r.restore_entries(z,self.root/'foreign',self.db,dict(identity,account='c'*64))

    def test_switched_generation_at_final_gate_preserves_committed_bytes(self):
        self.capture();old=(self.root/m.FILE).read_bytes();seq=iter([self.scope,('x','y')])
        self.identity=lambda:next(seq);self.payload['trend'].append(dict(date='2026-03-19',source='get_max_metrics',vo2_max=52))
        with self.assertRaises(ValueError):self.capture()
        self.assertEqual((self.root/m.FILE).read_bytes(),old)

from tests.test_vo2_dated_read_only import LocalArchiveFixture

class ReportedHttp(LocalArchiveFixture,unittest.TestCase):
    def test_scoped_http_import_revision_then_read_without_connector(self):
        day='2026-03-29';record='2026-03-28';url='/api/analytics/vo2-history?day='+day
        before=self.client.get(url);self.assertEqual(before.status_code,200)
        hdr={'If-None-Match':before.headers['etag']}
        scope=r.checked_bound_scope(self.root,self.db,{'account':self.owner})
        of=dict(start_date=record,end_date=day,sport='running',trend=[
            dict(date=record,source='get_max_metrics',vo2_max=57.8,carried_forward=True,source_date='2026-03-26')])
        self.assertEqual(r.retain_mcp_vo2(self.root,self.db,of,start=record,end=day,producer_scope=scope,current_producer=lambda:scope,today=day),1)
        res=self.client.get(url,headers=hdr);self.assertEqual(res.status_code,200)
        self.assertNotEqual(res.headers['etag'],before.headers['etag']);doc=res.json()
        self.assertEqual(doc['date'],record);self.assertIsNone(doc['history'][-1]['value'])
        self.assertTrue(doc['history'][-2]['carriedForward']);self.assertTrue(doc['history'][-2]['reportedByMcp'])
        self.assertEqual(doc['history'][-2]['sourceDate'],'2026-03-26')
        self.assertNotIn(self.owner,res.text)
        self.assertEqual(self.client.get(url,headers={'If-None-Match':res.headers['etag']}).status_code,304)
        self.pin.unlink();self.assertEqual(self.client.get(url,headers=hdr).status_code,503)

    def test_bad_optional_display_keeps_verified_native_history(self):
        (self.root/m.FILE).write_bytes(b'{')
        res=self.client.get('/api/analytics/vo2-history?day=2026-03-29')
        self.assertEqual(res.status_code,200);self.assertEqual(res.json()['mcpReportedStatus'],'unavailable')
        self.assertEqual(res.json()['date'],self.rec['date']);self.assertEqual(res.json()['value'],self.rec['value'])
