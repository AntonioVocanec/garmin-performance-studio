from pathlib import Path
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from types import SimpleNamespace
from tempfile import TemporaryDirectory
from contextlib import closing
from unittest.mock import patch, Mock
from zipfile import ZipFile
from zoneinfo import ZoneInfo
import json, socket, sqlite3, sys, unittest, importlib.util

HERE=Path(__file__).resolve().parents[1]
BASE=HERE if (HERE/'garmin_mcp_source.py').is_file() else HERE.parents[1]/'gps-mcp-combined/src'
sys.path.insert(0,str(BASE))
import studio_analytics
studio_analytics.__path__.insert(0,str(HERE/'studio_analytics'))
from studio_analytics import daily_source_archive as archive, mcp_running_tolerance as tolerance, period_archive_retention as retention
from garmin_mcp_source import GarminMcp, SourceBlocked, SourceLimited

TODAY=date(2025,10,26); DAY=str(TODAY); BEFORE='2025-10-25'; START='2025-10-24'; TZ=ZoneInfo('Europe/Zagreb')
TOOL=tolerance.TOOL
POINT={'date':DAY,'tolerance_km':12.35,'acute_load_km':11.11,'distance_km':9.0,'load_ratio':1.23}
ZERO={'date':BEFORE,'tolerance_km':0.0,'acute_load_km':0.0,'distance_km':0.0}

def raw(rows=None,**kw):
    rows=[POINT,ZERO] if rows is None else rows
    return {'start_date':START,'end_date':DAY,'aggregation':'daily','data_points':len(rows),'trend':rows,**kw}

class ToleranceTests(unittest.TestCase):
 def setUp(self):
  self.tmp=TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.folder=Path(self.tmp.name)
  p=patch.object(retention,'root',return_value=self.folder);p.start();self.addCleanup(p.stop)
  self.db=self.folder/'synth.sqlite3'
  with closing(sqlite3.connect(self.db)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
  self.scope=(retention._ref(self.db),sha256(b'666').hexdigest());self.expected=self.scope
  (self.folder/retention.BIND).write_bytes(retention._binding(self.db,self.scope[1]))
  self.core=SimpleNamespace(ARCHIVE_PATH=self.db,LOCAL_TZ=TZ,iso_today=lambda:TODAY)
  self.mcp=GarminMcp();self.mcp.configure(self.folder/'guard.json',lambda:self.expected);self.mcp.session=object();self.mcp.ratio_generation=1
  self.mcp._owner=(self.mcp.session,1,self.scope);self.marker=(1,self.scope)
  self.when=datetime.now(timezone.utc)-timedelta(minutes=30)
  self.no_net=Mock(side_effect=AssertionError('Network prohibited'))
  for target in ('socket.socket.connect','socket.socket.connect_ex','socket.create_connection'):
   x=patch(target,self.no_net);x.start();self.addCleanup(x.stop)
  self.addCleanup(self.no_net.assert_not_called)
 def stamps(self,n=0):
  a=self.when+timedelta(seconds=n);return a.isoformat(),(a+timedelta(milliseconds=5)).isoformat()
 def cap(self,d=None,offset=0):
  return tolerance.capture_bound(self.core,self.mcp,raw() if d is None else d,START,DAY,self.scope,self.marker,self.stamps(offset),directory=self.folder)
 def local(self):
  return tolerance.read_reported(self.core,TODAY,self.scope,self.mcp.current_scope,directory=self.folder)
 def save_old(self,values):
  a,b=self.stamps();return archive.save_day(self.folder,self.db,self.scope,day=DAY,source_date=DAY,source='healthStatus',producer='mcp',values=values,requested_at=a,fetched_at=b,zone=TZ)
 def test_exact_daily_rows_preserve_zero_rounded_km_no_ratio(self):
  receipt=self.cap(raw([POINT,ZERO,{'date':None,'tolerance_km':99}]))
  self.assertEqual(receipt,{'observedDays':2,'savedFields':6})
  result=self.local();self.assertEqual(result['resolutionKm'],0.01);self.assertEqual(result['unit'],'km');self.assertTrue(result['partial']);self.assertTrue(result['_noSourceRead'])
  rows=result['rows'];self.assertEqual([x['date'] for x in rows],[BEFORE,DAY]);self.assertEqual(rows[0]['acuteToleranceKm'],0);self.assertEqual(rows[1]['acuteImpactLoadKm'],11.11)
  self.assertEqual(rows[1]['acuteDistanceKm'],9.0);self.assertEqual(rows[1]['acuteToleranceKm'],12.35)
  self.assertTrue(all('load_ratio' not in r and 'loadRatio' not in r and 'usedPercent' not in r and 'acuteTolerance' not in r for r in rows))
 def test_weekly_wrong_envelope_invalid_range_and_nonfinite_rejected(self):
  for bad in ({**raw(),'aggregation':'weekly'},{**raw(),'end_date':BEFORE},{**raw(),'data_points':2.0},{**raw(),'data_points':3},{**raw(),'request_errors':['429']},{**raw(),'request_errors':{}}):
   with self.assertRaises(ValueError):self.cap(bad)
  with self.assertRaises(ValueError):tolerance.verified_rows(raw(),'2025-10-23',DAY)
  self.assertEqual(self.cap(raw([{'date':DAY,'tolerance_km':float('nan')}]))['observedDays'],0)
  self.assertIsNone(self.local())
 def test_bad_date_duplicate_conflict_invalid_precision_not_relabelled(self):
  rows=[POINT,{**POINT,'tolerance_km':12.36},ZERO,{'date':'2025-10-20','tolerance_km':99},{'date':START,'tolerance_km':1.234}]
  self.assertEqual(self.cap(raw(rows))['observedDays'],1);self.assertEqual([x['date'] for x in self.local()['rows']],[BEFORE])
 def test_identical_duplicate_same_date_deduplicates(self):
  self.assertEqual(self.cap(raw([POINT,POINT]))['observedDays'],1);self.assertEqual(len(self.local()['rows']),1)
 def test_partial_same_day_later_does_not_erase_old_source_fields(self):
  self.cap();self.cap(raw([{'date':DAY,'tolerance_km':12.99}]),10)
  item=self.local()['rows'][-1];self.assertEqual(item['acuteToleranceKm'],12.99);self.assertEqual(item['acuteImpactLoadKm'],11.11);self.assertFalse(item['sameSnapshot'])
  self.cap(raw([{'date':DAY,'tolerance_km':10.00}]),5);self.assertEqual(self.local()['rows'][-1]['acuteToleranceKm'],12.99)
 def test_wrong_profile_contradictory_owner_retired_generation(self):
  with self.assertRaises(SourceBlocked):self.cap(raw([{**POINT,'ownerId':777}]))
  self.assertIsNone(self.local());self.cap();self.mcp.ratio_generation=2
  with self.assertRaises(ValueError):self.cap(raw([{**POINT,'tolerance_km':99}]),10)
  self.assertEqual(self.local()['rows'][-1]['acuteToleranceKm'],12.35)
  self.expected=(self.scope[0],sha256(b'other').hexdigest());self.assertIsNone(self.local())
 def test_optional_merge_preserves_richer_native_and_requires_same_scope(self):
  self.cap();existing=[{'date':DAY,'acuteToleranceKm':12.345678,'nativeFlag':True}]
  self.assertIs(tolerance.fill_missing_days(self.core,existing,None,TODAY,self.scope,self.mcp.current_scope,directory=self.folder),existing)
  merged=tolerance.fill_missing_days(self.core,existing,self.scope,TODAY,self.scope,self.mcp.current_scope,directory=self.folder)
  self.assertEqual(merged[0]['date'],BEFORE);self.assertEqual(merged[0]['source'],tolerance.SOURCE_LABEL)
  self.assertIs(merged[1],existing[0]);self.assertEqual(merged[1]['acuteToleranceKm'],12.345678);self.assertNotIn('acuteImpactLoadKm',merged[1])
 def test_namespace_rollback_old_day_unchanged(self):
  self.save_old({'nightHeartRate':52})
  legacy=archive._scope(self.folder,self.db,self.scope)/(DAY+'.json');old=legacy.read_bytes()
  self.cap();self.assertEqual(legacy.read_bytes(),old);self.assertNotIn(tolerance.SOURCE,archive.FIELDS)
  self.assertTrue((archive._scope(self.folder,self.db,self.scope,archive.TOLERANCE_FOLDER)/(DAY+'.json')).is_file())
  if BASE!=HERE:
   spec=importlib.util.spec_from_file_location('studio_analytics.prior_daily_source_archive',BASE/'studio_analytics/daily_source_archive.py')
   prior=importlib.util.module_from_spec(spec);spec.loader.exec_module(prior)
   self.assertEqual(prior.read_day(self.folder,self.db,self.scope,day=DAY,source='healthStatus',zone=TZ)['mcp']['nightHeartRate']['value'],52)
  else:
   self.assertEqual(archive.read_day(self.folder,self.db,self.scope,day=DAY,source='healthStatus',zone=TZ)['mcp']['nightHeartRate']['value'],52)
 def test_backup_manifest_and_restore_performance_scope(self):
  self.cap();self.save_old({'nightHeartRate':52});zpath=self.folder/'archive.zip'
  with ZipFile(zpath,'w') as z:
   for name,data in archive.iter_backup_entries(self.folder,self.db,self.scope,zone=TZ):z.writestr(name,data)
  with ZipFile(zpath) as z:self.assertIn(archive.TOLERANCE_PREFIX+'manifest.json',z.namelist());self.assertIn(archive.PREFIX+'manifest.json',z.namelist())
  dest=self.folder/'restored';dest.mkdir();db2=dest/'new.sqlite3'
  with closing(sqlite3.connect(db2)) as db:db.execute('CREATE TABLE fixture (value INT)');db.commit()
  scope2=(retention._ref(db2),self.scope[1]);(dest/retention.BIND).write_bytes(retention._binding(db2,scope2[1]))
  self.assertEqual(archive.restore_entries(zpath,dest,db2,scope2,zone=TZ),1)
  self.assertEqual(archive.restore_tolerance_entries(zpath,dest,db2,scope2,zone=TZ),2)
  copied=archive.read_day(dest,db2,scope2,day=DAY,source=tolerance.SOURCE,zone=TZ)
  self.assertEqual(copied['mcp']['acuteToleranceKm']['value'],12.35)
  with self.assertRaises(ValueError):archive.restore_tolerance_entries(zpath,dest,db2,scope2,zone=TZ)
 def test_reopen_passive_without_session(self):
  self.cap();self.mcp=GarminMcp();self.mcp.configure(self.folder/'guard.json',lambda:self.scope)
  self.assertEqual(self.local()['rows'][-1]['acuteToleranceKm'],12.35);self.assertIsNone(self.mcp.session)
 def test_exact_empty_preserves_history_refusal_never_fallback(self):
  self.cap();self.mcp.tools={TOOL};self.mcp._local.marker=self.marker;self.mcp._local.stamps=self.stamps(1)
  job=tolerance.make_job(self.core,self.mcp,self.mcp.current_scope)
  sentinel={'_studioConfirmedEmpty':True,'emptyTool':TOOL,'requestedStart':START,'requestedEnd':DAY}
  with patch.object(self.mcp,'read_bound',return_value=sentinel) as call:
   self.assertEqual(job.run().state,'empty');call.assert_called_once_with(TOOL,{'start_date':START,'end_date':DAY,'aggregation':'daily'},self.scope)
  self.assertEqual(self.local()['rows'][-1]['acuteToleranceKm'],12.35)
  with patch.object(self.mcp,'read_bound',return_value={**sentinel,'requestedEnd':BEFORE}):
   with self.assertRaises(ValueError):job.run()
  with patch.object(self.mcp,'read_bound',side_effect=SourceLimited()):
   with self.assertRaises(SourceLimited):job.run()
  with patch.object(self.mcp,'read_bound',return_value=raw([{'date':None,'tolerance_km':99}])):
   self.assertEqual(job.run().state,'deferred')
  self.expected=None
  with patch.object(self.mcp,'read_bound') as call:self.assertEqual(job.run().state,'blocked');call.assert_not_called()

if __name__=='__main__':unittest.main(verbosity=2)
