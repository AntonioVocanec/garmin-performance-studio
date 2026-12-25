"""Race Predictor source-date history: synthetic SDK and isolated owner only."""
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile
import asyncio,json
from tests import test_mcp_profile_extra as fixtures
from studio_analytics import mcp_profile_companion_contract as contract,mcp_profile_extra as local,mcp_profile_refresh as profile

TODAY=fixtures.TODAY; DAY=fixtures.DAY; PRIOR=fixtures.PRIOR
START=str(TODAY-timedelta(days=89)); OWNER=fixtures.OWNER


def prediction(day=DAY, **changes):
    row=dict(calendarDate=day,time5K=1200.125,time10K=2500.25,timeHalfMarathon=5600.5,timeMarathon=12000.75)
    row.update(changes);return row


class SDK(fixtures.SDK):
    def __init__(self):super().__init__();self.races=[prediction(PRIOR),prediction()]
    def get_race_predictions(self,**kwargs):return self._read('races',**kwargs)


class RaceContract(TestCase):
    def setUp(self):
        self.sdk=SDK();self.app=fixtures.Registrar();contract.register_tools(self.app,self.sdk,capability_type=SDK)
    def get(self,start=START,end=DAY):
        return json.loads(asyncio.run(self.app.fns[contract.RACE_HISTORY_TOOL](start,end)))
    def test_one_sdk_call_and_sparse_dates(self):
        result=self.get();self.assertEqual(self.sdk.calls,[('races',(),dict(startdate=START,enddate=DAY,_type='daily'))])
        self.assertEqual(result['coverage'],'partial');self.assertEqual(result['items'],self.sdk.races)
        self.assertEqual(result['profileId'],OWNER)
    def test_invalid_bounds_before_provider_and_refusal_propagates(self):
        with self.assertRaises(ValueError):self.get(str(TODAY-timedelta(days=90)))
        self.assertFalse(self.sdk.calls)
        self.sdk.fail=RuntimeError('429 synthetic refusal')
        with self.assertRaisesRegex(RuntimeError,'429'):self.get()
        self.assertEqual(len(self.sdk.calls),1)
    def test_conflicts_missing_values_and_no_requested_date_fabrication(self):
        self.sdk.races=[prediction(PRIOR),prediction(PRIOR,time5K=1211),prediction(),
                        {'time5K':1000},prediction(str(TODAY+timedelta(days=1)))]
        result=self.get();self.assertEqual(result['coverage'],'partial');self.assertEqual(result['items'],[prediction()])
        self.sdk.races={'unknown-private-wrapper':{'private-id':'secret'}}
        result=self.get();self.assertEqual(result['coverage'],'unknown');self.assertEqual(result['items'],[])
        self.assertNotIn('secret',json.dumps(result));self.assertNotIn('private-id',json.dumps(result))
    def test_empty_vs_partial_and_exact_numeric_zero_not_time(self):
        self.sdk.races=[];self.assertEqual(self.get()['coverage'],'confirmed_empty')
        self.sdk.races=[prediction(time5K=0)];self.assertEqual(self.get()['coverage'],'partial');self.assertEqual(self.get()['items'],[])
        self.sdk.races=[dict(calendarDate=DAY,time5K=1200.125)];self.assertEqual(self.get()['items'],self.sdk.races)
    def test_wrong_owner_never_projects(self):
        self.sdk.races=[prediction(userProfileId=999)]
        with self.assertRaisesRegex(RuntimeError,'403'):self.get()


class RaceArchive(TestCase):
    setUp=fixtures.Archive.setUp
    def write(self,rows,*,advance=True):
        if advance:self.now+=timedelta(seconds=1)
        stamps=(self.now.isoformat(),(self.now+timedelta(milliseconds=500)).isoformat())
        args=dict(start_date=START,end_date=DAY)
        envelope=dict(contract=contract.RACE_HISTORY_CONTRACT,profileId=OWNER,**contract.project_race_daily(rows,**args))
        return local.capture_race_range(self.core,self.mcp,envelope,self.owner,self.mcp.marker(),stamps,args,directory=self.dir)
    def test_actual_dates_only_and_read_is_passive(self):
        rows=[prediction(START),prediction(PRIOR),prediction()]
        got=self.write(rows);self.assertEqual((got.state,got.records,got.coverage),('received',3,'partial'))
        data=local.race_history(self.core,self.owner,TODAY)
        self.assertEqual((data['from'],data['through']),(START,DAY));self.assertEqual([r['date'] for r in data['rows']],[START,PRIOR,DAY])
        self.assertEqual(data['rows'][-1]['time5K'],1200.125);self.assertTrue(data['partial']);self.assertFalse(self.mcp.calls)
        data=local.race_history(self.core,self.owner,TODAY-timedelta(days=1));self.assertEqual([r['date'] for r in data['rows']],[START,PRIOR]);self.assertFalse(self.mcp.calls)
    def test_same_day_partial_never_overwrites_or_merges(self):
        self.write([prediction()]);self.write([dict(calendarDate=DAY,time5K=999.25)])
        self.assertEqual(local.race_history(self.core,self.owner,TODAY)['rows'][0]['time5K'],1200.125)
        row=local._read(self.core,self.owner,local.RACE_HISTORY,DAY,self.dir)
        self.assertEqual(len(row['observations']),2)
        self.assertFalse(self.write([dict(calendarDate=DAY,time5K=999.25)]).changed)
        self.write([prediction(time5K=1100.125)])
        self.assertEqual(local.race_history(self.core,self.owner,TODAY)['rows'][0]['time5K'],1100.125)
    def test_wrong_owner_and_rollback_snapshot_cannot_erase_history(self):
        self.write([prediction(PRIOR),prediction()]);self.mcp.owner=None
        self.assertIsNone(local.race_history(self.core,self.owner,TODAY));self.mcp.owner=self.owner
        self.assertEqual(len(local.race_history(self.core,self.owner,TODAY)['rows']),2)
        # Simulate rollback old writer replacing only its current snapshot;
        # retained historical daily shards remain untouched.
        self.assertEqual(len(local.recorded_dates(self.core,self.owner,local.RACE_HISTORY,START,DAY)),2)
    def test_existing_hourly_job_retains_prior_then_current_without_new_calls(self):
        job=next(j for j in profile.jobs(self.core,self.mcp,self.mcp.current_scope) if j.key=='profile_race')
        self.assertEqual((job.interval,job.manual_interval),(3600,3600))
        self.mcp.tools.add('get_race_predictions')
        def envelope(day,seconds):
            return dict(prediction_date=day,predictions={distance:dict(time_seconds=seconds+i*1000) for i,distance in enumerate(profile.RACES)})
        self.mcp.response=envelope(PRIOR,1200.125);self.assertEqual(job.run().state,'received')
        self.mcp.response=envelope(DAY,1180.5);self.assertEqual(job.run().state,'received')
        self.assertEqual(self.mcp.calls,[('get_race_predictions',{}),('get_race_predictions',{})])
        current=profile.read(self.core,self.owner,'profile_race');self.assertEqual((current['calendarDate'],current['time5K']),(DAY,1180.5))
        self.assertEqual([r['date'] for r in local.race_history(self.core,self.owner,TODAY)['rows']],[PRIOR,DAY])

    def test_backup_restore_preserves_dates_observations(self):
        from studio_analytics import period_archive_retention as retention
        self.write([prediction(PRIOR),prediction()]);self.write([prediction(time5K=1100.125)])
        entries=local.backup_entries(self.dir,self.db,self.owner);self.assertIn(local.PREFIX+local.RACE_HISTORY+'-'+DAY+'.json',entries)
        pack=self.dir/'race-test.zip'
        with ZipFile(pack,'w') as stream:
            for k,v in entries.items():stream.writestr(k,v)
        dest=self.dir/'restored';dest.mkdir();db=dest/'local.sqlite';owner=(retention._ref(db),self.owner[1]);(dest/retention.BIND).write_bytes(retention._binding(db,owner[1]))
        self.assertEqual(local.restore_entries(pack,dest,db,owner),2)
        target=SimpleNamespace(ARCHIVE_PATH=db,iso_today=lambda:TODAY,garmin_mcp_source=SimpleNamespace(client=fixtures.FakeMcp(owner)))
        row=local._read(target,owner,local.RACE_HISTORY,DAY,dest);self.assertEqual(len(row['observations']),2)
        self.assertEqual(row['data']['time5K'],1100.125)
        with self.assertRaises(ValueError):local.restore_entries(pack,dest,db,owner)


if __name__=='__main__':import unittest;unittest.main()
