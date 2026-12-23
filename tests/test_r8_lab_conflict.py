from pathlib import Path
from uuid import uuid4
import os,json,unittest,sqlite3
from contextlib import closing
from fastapi.testclient import TestClient
import app as application
import server as core

class ConcurrentLabArchive(unittest.TestCase):
    def setUp(self):
        self.assertEqual(Path(core.ARCHIVE_PATH).resolve(),Path(os.environ['GARMIN_DASHBOARD_DB_PATH']).resolve())
        core.initialize_archive()
        self.a=TestClient(application.app)
        self.b=TestClient(application.app)
        self.addCleanup(self.a.close);self.addCleanup(self.b.close)
        self.day='2025-03-19'
        self.opA,self.opB=uuid4().hex,uuid4().hex
        self.payloadA=self.payload('QA lab A','3',3,'mU/L','1–4')
        self.payloadB=self.payload('QA lab B','0',0,'MU/L','0–8')
        for op,p in [(self.opA,self.payloadA),(self.opB,self.payloadB)]:
            reply=self.a.post('/api/lab-reports',json=p,headers={'X-Studio-Save-Operation':op})
            self.assertEqual(reply.status_code,200)
            self.assertEqual(reply.json()['report']['id'],op)
            self.addCleanup(self._cleanup_one,op)
        self.oldA=self.get(self.a,self.opA)
        self.oldB=self.get(self.b,self.opA)
        self.before_other=self.get(self.a,self.opB)
        self.assertEqual(self.oldA,self.oldB)
    def _cleanup_one(self,op):
        # Only synthetic database, never external backup or real report.
        with closing(sqlite3.connect(core.ARCHIVE_PATH)) as c, c:
            c.execute('DELETE FROM blood_lab_reports WHERE report_id=?',(op,))
    def payload(self,lab,text,n,unit,ref):
        return dict(reportDate=self.day,laboratory=lab,
          documents=[dict(documentNumber=1,reportDate=self.day,laboratory=lab)],overview='Synthetic test only',
          results=[dict(testName='QA synthetic borderline analyte',category='QA',valueText=text,numericValue=n,
                          unit=unit,referenceRange=ref,sourceDocument=1,interpretation='synthetic',confidence='high',needsReview=True)],
          questionsForClinician=[],limitations='Synthetic only',explicitAlerts=[])
    def get(self,client,op):
        resp=client.get('/api/lab-reports')
        self.assertEqual(resp.status_code,200)
        return next((r for r in resp.json()['reports'] if r['id']==op),None)
    def row(self,report):return report['analysis']['results'][0]
    def first_correction(self):
        path='/api/lab-reports/'+self.opA+'/results/0'
        reply=self.a.put(path,json={'valueText':'<3','numericValue':None,'expectedRevision':self.row(self.oldA).get('rowRevision',0)})
        self.assertEqual(reply.status_code,200)
        r=self.row(reply.json()['report'])
        self.assertEqual((r['valueText'],r['numericValue'],r['rowRevision'],r['unit'],r['referenceRange']),('<3',None,1,'mU/L','1–4'))
        self.assertEqual(reply.json()['report']['analysis']['documents'][0]['laboratory'],'QA lab A')
        return reply.json()['report']
    def test_two_clients_stale_put_and_duplicate_save_are_safe(self):
        expected=self.first_correction()
        path='/api/lab-reports/'+self.opA+'/results/0'
        for request in [{'valueText':'5','numericValue':5,'expectedRevision':self.row(self.oldB).get('rowRevision',0)},
                        {'confirmAgainstOriginal':True},
                        {'valueText':'5','numericValue':5}]:
            reply=self.b.put(path,json=request)
            self.assertEqual(reply.status_code,409)
            self.assertEqual(self.get(self.a,self.opA),expected)
            self.assertEqual(self.get(self.b,self.opB),self.before_other)
        duplicate=self.b.post('/api/lab-reports',json=self.payloadA,headers={'X-Studio-Save-Operation':self.opA})
        self.assertEqual(duplicate.status_code,200)
        self.assertEqual(duplicate.json()['report'],expected)
        altered=dict(self.payloadA,overview='Different synthetic draft')
        conflict=self.b.post('/api/lab-reports',json=altered,headers={'X-Studio-Save-Operation':self.opA})
        self.assertEqual(conflict.status_code,409)
        self.assertEqual(self.get(self.a,self.opA),expected)
        self.assertEqual(self.get(self.a,self.opB),self.before_other)
        with closing(sqlite3.connect(core.ARCHIVE_PATH)) as c, c:
            self.assertEqual(c.execute('SELECT COUNT(*) FROM blood_lab_reports WHERE report_id IN (?,?)',(self.opA,self.opB)).fetchone()[0],2)
            self.assertEqual(c.execute('PRAGMA quick_check').fetchone()[0],'ok')
    def test_stale_delete_from_old_report_is_not_allowed_to_erase_new_correction(self):
        expected=self.first_correction()
        # This is the current user's actual DELETE contract: just the report ID.
        reply=self.b.delete('/api/lab-reports/'+self.opA)
        # Capture consequence without showing a result payload; all data is synthetic anyway.
        remaining=self.get(self.a,self.opA)
        self.assertEqual(self.get(self.a,self.opB),self.before_other)
        self.assertEqual(reply.status_code,409,
                         'Old-view DELETE returned '+str(reply.status_code)+'; corrected report present: '+str(remaining is not None))
        self.assertEqual(remaining,expected)
    def test_fresh_unmodified_delete_still_removes_only_that_report(self):
        reply=self.b.delete('/api/lab-reports/'+self.opA)
        self.assertEqual(reply.status_code,200)
        self.assertIsNone(self.get(self.a,self.opA))
        self.assertEqual(self.get(self.a,self.opB),self.before_other)

    def backup_copy(self):
        target=Path(core.BACKUP_DIR)/('garmin-dashboard-'+uuid4().hex+'.sqlite3')
        target.parent.mkdir(parents=True,exist_ok=True)
        with closing(sqlite3.connect(core.ARCHIVE_PATH)) as src, closing(sqlite3.connect(target)) as dst:
            src.backup(dst)
        self.addCleanup(target.unlink,missing_ok=True)
        return target

    def snapshot_ids(self,db):
        with closing(sqlite3.connect(db)) as c:
            self.assertEqual(c.execute('PRAGMA quick_check').fetchone()[0],'ok')
            return {r[0] for r in c.execute('SELECT report_id FROM blood_lab_reports')}

    def revision(self,report):
        rev=report.get('revision')
        self.assertIsInstance(rev,str)
        self.assertRegex(rev,r'^[a-f0-9]{64}$')
        return rev

    def test_explicit_stale_revision_and_legacy_delete_before_backup_erasure(self):
        old=self.revision(self.oldB)
        self.assertTrue(self.revision(self.get(self.a,self.opA))==old)
        latest=self.first_correction()
        token=self.revision(latest)
        self.assertTrue(token!=old)
        backup=self.backup_copy()
        initial=backup.read_bytes()
        from hashlib import sha256
        initial_digest=sha256(initial).digest()
        for header in ({'X-Studio-Report-Revision':old},{}):
            rejected=self.b.delete('/api/lab-reports/'+self.opA,headers=header)
            self.assertEqual(rejected.status_code,409)
            self.assertEqual(rejected.headers.get('Cache-Control'),'private, no-store')
            self.assertEqual(self.get(self.a,self.opA),latest)
            self.assertEqual(self.get(self.a,self.opB),self.before_other)
            self.assertTrue(sha256(backup.read_bytes()).digest()==initial_digest)

        # A fresh explicit deletion of the edited report remains possible.
        current=self.b.get('/api/lab-reports')
        self.assertEqual(current.headers.get('Cache-Control'),'private, no-store')
        fresh=next(r for r in current.json()['reports'] if r['id']==self.opA)
        self.assertTrue(self.revision(fresh)==token)
        deleted=self.b.delete('/api/lab-reports/'+self.opA,headers={'X-Studio-Report-Revision':token})
        self.assertEqual(deleted.status_code,200)
        self.assertIsNone(self.get(self.a,self.opA))
        self.assertEqual(self.get(self.a,self.opB),self.before_other)
        self.assertNotIn(self.opA,self.snapshot_ids(backup))
        self.assertIn(self.opB,self.snapshot_ids(backup))

    def test_simultaneous_correction_and_delete_with_same_initial_revision_cannot_both_win(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        token=self.revision(self.oldB)
        # A genuine local race: two independent ASGI transports and both requests
        # start from precisely the same original snapshot.
        gate=Barrier(2)
        def edit():
            gate.wait(timeout=5)
            return self.a.put('/api/lab-reports/'+self.opA+'/results/0',
                              json={'valueText':'<3','numericValue':None,'expectedRevision':0})
        def delete():
            gate.wait(timeout=5)
            return self.b.delete('/api/lab-reports/'+self.opA,headers={'X-Studio-Report-Revision':token})
        with ThreadPoolExecutor(max_workers=2) as pool:
            one,two=pool.submit(edit),pool.submit(delete)
            put,delete=one.result(timeout=10),two.result(timeout=10)
        pair=(put.status_code,delete.status_code)
        self.assertIn(pair,[(200,409),(404,200)])
        if pair==(200,409):
            self.assertEqual(self.get(self.a,self.opA),put.json()['report'])
        else:self.assertIsNone(self.get(self.a,self.opA))
        self.assertEqual(self.get(self.a,self.opB),self.before_other)

    def test_snapshot_identity_covers_legacy_same_revision_different_content(self):
        token=self.revision(self.oldB)
        # A disposable DB restore can change a visible snapshot without increasing
        # rowRevision. The token must depend on content, not a rowRevision sum.
        with closing(sqlite3.connect(core.ARCHIVE_PATH)) as c,c:
            raw=c.execute('SELECT analysis_json FROM blood_lab_reports WHERE report_id=?',(self.opA,)).fetchone()[0]
            saved=json.loads(raw)
            saved['results'][0]['unit']='qa-unit-restore'
            saved['results'][0]['referenceRange']='qa-ref-restore'
            c.execute('UPDATE blood_lab_reports SET analysis_json=? WHERE report_id=?',(json.dumps(saved),self.opA))
        restored=self.get(self.a,self.opA)
        self.assertEqual(self.row(restored).get('rowRevision',0),self.row(self.oldB).get('rowRevision',0))
        self.assertTrue(self.revision(restored)!=token)
        reply=self.b.delete('/api/lab-reports/'+self.opA,headers={'X-Studio-Report-Revision':token})
        self.assertEqual(reply.status_code,409)
        self.assertEqual(self.get(self.a,self.opA),restored)
        self.assertEqual(self.get(self.a,self.opB),self.before_other)
