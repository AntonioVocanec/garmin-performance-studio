import os,hashlib,sqlite3,tempfile,unittest
from pathlib import Path
from contextlib import closing
from unittest.mock import patch
import server as core

class InterruptedBackupTests(unittest.TestCase):
 def test_target_open_failure_closes_source_and_preserves_prior_restore_point(self):
  with tempfile.TemporaryDirectory() as work:
   d=Path(work);db=d/'source.sqlite3';out=d/'out'
   with patch.multiple(core,ARCHIVE_PATH=db,BACKUP_DIR=out,_archive_schema_ready=False):
    core.initialize_archive()
    verified=core.backup_archive();original=verified.read_bytes()
    connect=sqlite3.connect;source=[];staging=[]
    def limited(path,*args,**kwargs):
     if Path(path).suffixes[-2:]==['.sqlite3','.tmp']:
      staging.append(Path(path));Path(path).write_bytes(b'incomplete synthetic target')
      raise sqlite3.OperationalError('synthetic disk unavailable')
     result=connect(path,*args,**kwargs)
     if Path(path)==db:source.append(result)
     return result
    try:
     with patch.object(sqlite3,'connect',side_effect=limited):
      with self.assertRaisesRegex(sqlite3.OperationalError,'synthetic disk unavailable'):core.backup_archive()
     self.assertEqual(len(source),1)
     with self.assertRaises(sqlite3.ProgrammingError):source[0].execute('SELECT 1')
     self.assertEqual(len(staging),1)
     self.assertFalse(staging[0].exists())
     self.assertEqual(verified.read_bytes(),original)
     with closing(connect(core.backup_archive())) as restored:
      self.assertEqual(restored.execute('pragma quick_check').fetchall(),[('ok',)])
    finally:
     for c in source:c.close()

 def test_publication_sharing_violation_does_not_leave_an_extra_full_backup(self):
  with tempfile.TemporaryDirectory() as work:
   d=Path(work);db=d/'source.sqlite3';out=d/'out'
   with patch.multiple(core,ARCHIVE_PATH=db,BACKUP_DIR=out,_archive_schema_ready=False):
    core.initialize_archive()
    with closing(sqlite3.connect(db)) as c:
     c.execute("INSERT INTO activity_reviews (activity_id, manual_rpe) VALUES ('TEST-SNAPSHOT',4)");c.commit()
    first=core.backup_archive();original=hashlib.sha256(first.read_bytes()).digest()
    with closing(sqlite3.connect(db)) as c:
     c.execute("UPDATE activity_reviews SET manual_rpe=8 WHERE activity_id='TEST-SNAPSHOT'");c.commit()
    other=out/'garmin-dashboard-unrelated.sqlite3.tmp';other.write_bytes(b'leave this unrelated file alone')
    rename=os.replace;seen=[]
    def transient(source,dest):
     if Path(source).suffixes[-2:]==['.sqlite3','.tmp'] and Path(dest).suffix=='.sqlite3':
      seen.append((Path(source),Path(dest)))
      if os.name=='nt':
       # Real Windows read handle denies a rename until it closes. It is
       # closed before the caller can clean up or retry.
       with open(source,'rb') as hold: return rename(source,dest)
      raise PermissionError('synthetic transient file use')
     return rename(source,dest)
    with patch.object(core.os,'replace',side_effect=transient):
     with self.assertRaises(PermissionError):core.backup_archive()
    self.assertEqual(len(seen),1)
    staging,dest=seen[0];self.assertFalse(dest.exists())
    self.assertEqual(hashlib.sha256(first.read_bytes()).digest(),original)
    self.assertEqual(other.read_bytes(),b'leave this unrelated file alone')
    retry=core.backup_archive()
    with closing(sqlite3.connect(retry.as_uri()+'?mode=ro',uri=True)) as c:
     self.assertEqual(c.execute("select manual_rpe from activity_reviews where activity_id='TEST-SNAPSHOT'").fetchone(),(8,))
     self.assertEqual(c.execute("pragma integrity_check").fetchall(),[('ok',)])
    self.assertFalse(staging.exists(),'failed backup left a full unmanaged temporary recovery file: '+str(staging.stat().st_size if staging.exists() else 0))


 def test_persistent_windows_lock_does_not_hide_the_original_rename_failure(self):
  if os.name!='nt': self.skipTest('requires Windows sharing semantics')
  with tempfile.TemporaryDirectory() as work:
   d=Path(work);db=d/'source.sqlite3';out=d/'out'
   with patch.multiple(core,ARCHIVE_PATH=db,BACKUP_DIR=out,_archive_schema_ready=False):
    core.initialize_archive();first=core.backup_archive()
    digest=hashlib.sha256(first.read_bytes()).digest();real=os.replace;seen=[];held=[];cause=[]
    def stubborn(source,destination):
     if Path(source).suffixes[-2:]==['.sqlite3','.tmp'] and Path(destination).suffix=='.sqlite3':
      seen.append((Path(source),Path(destination)));held.append(open(source,'rb'))
      try:return real(source,destination)
      except OSError as e:cause.append(e);raise
     return real(source,destination)
    try:
     with patch.object(core.os,'replace',side_effect=stubborn):
      with self.assertRaises(PermissionError) as raised:core.backup_archive()
     self.assertIs(raised.exception,cause[0]);self.assertEqual(len(seen),1)
     self.assertEqual(len(getattr(raised.exception,'__notes__',[])),1)
     self.assertIn('nije uklonjena',raised.exception.__notes__[0])
     self.assertNotIn(str(d),raised.exception.__notes__[0])
     self.assertTrue(seen[0][0].is_file());self.assertFalse(seen[0][1].exists())
     self.assertEqual(hashlib.sha256(first.read_bytes()).digest(),digest)
    finally:
     for handle in held:handle.close()
    self.assertTrue(core.backup_archive().is_file())

 def test_one_interrupted_backup_does_not_remove_another_concurrent_recovery_point(self):
  from threading import Thread,Event,current_thread
  with tempfile.TemporaryDirectory() as work:
   d=Path(work);db=d/'source.sqlite3';out=d/'out'
   with patch.multiple(core,ARCHIVE_PATH=db,BACKUP_DIR=out,_archive_schema_ready=False):
    core.initialize_archive()
    def commit(n):
     with closing(sqlite3.connect(db)) as c:c.execute("insert or replace into activity_reviews(activity_id,manual_rpe) values('SYNTHETIC-CONCURRENT',?)",(n,));c.commit()
    def stored(p):
     with closing(sqlite3.connect(p.as_uri()+'?mode=ro',uri=True)) as c:
      self.assertEqual(c.execute('pragma integrity_check').fetchall(),[('ok',)])
      self.assertFalse(c.execute('pragma foreign_key_check').fetchall())
      return c.execute("select manual_rpe from activity_reviews where activity_id='SYNTHETIC-CONCURRENT'").fetchone()[0]
    commit(3);initial=core.backup_archive();commit(4);rename=os.replace
    reached=Event();peer_started=Event();completed={};err={};paths={}
    def challenged(source,destination):
     if Path(source).suffixes[-2:]==['.sqlite3','.tmp'] and Path(destination).suffix=='.sqlite3':
      label=current_thread().name;paths[label]=(Path(source),Path(destination))
      if label=='synthetic-rejected':
       reached.set()
       if not peer_started.wait(8):raise AssertionError('other attempt did not start')
       if os.name=='nt':
        with open(source,'rb') as hold:return rename(source,destination)
       raise PermissionError('synthetic transient file use')
     return rename(source,destination)
    def run(label):
     if label=='synthetic-success':
      commit(8);peer_started.set()
     try:completed[label]=core.backup_archive()
     except Exception as e:err[label]=e
    a=Thread(target=run,name='synthetic-rejected',args=('synthetic-rejected',))
    b=Thread(target=run,name='synthetic-success',args=('synthetic-success',))
    with patch.object(core.os,'replace',side_effect=challenged):
     a.start()
     try:
      self.assertTrue(reached.wait(8));b.start()
      a.join(12);b.join(12);self.assertFalse(a.is_alive() or b.is_alive())
     finally:
      peer_started.set();a.join(12)
      if b.ident is not None:b.join(12)
    self.assertEqual(set(err),{'synthetic-rejected'});self.assertIsInstance(err['synthetic-rejected'],PermissionError)
    if os.name=='nt':self.assertEqual(err['synthetic-rejected'].winerror,32)
    bad,bd=paths['synthetic-rejected'];good,gd=paths['synthetic-success']
    self.assertNotEqual(bad,good);self.assertEqual(completed,{'synthetic-success':gd});self.assertFalse(bd.exists())
    self.assertEqual((stored(initial),stored(gd),stored(db)),(3,8,8))
    self.assertFalse(bad.exists());self.assertFalse(good.exists());self.assertEqual(set(out.glob('*.sqlite3')),{initial,gd})
