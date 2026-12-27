"""Actual nutrition router against a synthetic DB and bound local archive.

No provider calls, even with force=true, date changes, goal sync, or restart.
"""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from hashlib import sha256
from contextlib import ExitStack, contextmanager
import tempfile
import unittest
from unittest.mock import patch, MagicMock
from zoneinfo import ZoneInfo
from fastapi import FastAPI
from fastapi.testclient import TestClient

import server as core
from nutrition import local_garmin as local
from nutrition.routes import create_router
from nutrition.models import Profile
from nutrition.service import NutritionService
from studio_analytics import daily_source_archive as archive, period_archive_retention as retention, health
from studio_analytics.local_mcp_refresh import ServerRefresh

ZONE=ZoneInfo('Europe/Zagreb')
TODAY=date(2025,11,14)
YESTERDAY=TODAY-timedelta(days=1)


class FakeMcp:
    def __init__(self,scope):
        self.scope=scope
        self.tools={'get_weigh_ins'}
        self.generation=1
        self.allowed=False
        self.calls=[]
        self.payload=None
        self.times=None
    def current_scope(self):return self.scope
    def current_producer(self):return self.scope
    @contextmanager
    def producer_lease(self,scope):
        if scope!=self.scope:raise ValueError('scope changed')
        yield
    @contextmanager
    def refresh_permission(self):
        old=self.allowed
        self.allowed=True
        try:yield
        finally:self.allowed=old
    def marker(self):return (self.generation,self.scope)
    def marker_current(self,marker):return marker==self.marker()
    def stamps(self):return self.times
    def read_bound(self,tool,args,scope):
        if not self.allowed or scope!=self.scope:raise AssertionError('Ungated provider read')
        self.calls.append((tool,args))
        return self.payload


class LocalNutritionTests(unittest.TestCase):
    def setUp(self):
        self.stack=ExitStack()
        self.addCleanup(self.stack.close)
        self.directory=Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        self.db=self.directory/'synthetic.sqlite3'
        self.owner=sha256(b'synthetic account A').hexdigest()
        self.scope=(retention._ref(self.db),self.owner)
        (self.directory/retention.BIND).write_bytes(retention._binding(self.db,self.owner))
        self.mcp=FakeMcp(self.scope)
        self.stack.enter_context(patch.multiple(core,ARCHIVE_PATH=self.db,BACKUP_DIR=self.directory/'backup',
                                              LOCAL_TZ=ZONE,_archive_schema_ready=False,iso_today=lambda:TODAY))
        self.stack.enter_context(patch.object(retention,'root',return_value=self.directory))
        self.stack.enter_context(patch.object(core.garmin_mcp_source,'client',self.mcp))
        self.denials=[]
        for name in ('safe_call','fetch_activity_history','cached_activity_history','garmin_weight_history',
                     'garmin_latest_weight','build_dashboard','_get_garmin_connect_client','_json_request',
                     'garmin_get','cached_runna_schedule','fetch_runna_schedule'):
            self.denials.append(self.stack.enter_context(patch.object(core,name,side_effect=AssertionError('Provider forbidden: '+name))))
        core.initialize_archive()
        self.app=FastAPI()
        self.app.include_router(create_router(core))
        self.client=self.stack.enter_context(TestClient(self.app))
        self.addCleanup(self.verify_no_provider)

    def verify_no_provider(self):
        for guard in self.denials:guard.assert_not_called()

    def stamp(self, day, hour=12,seconds=0):
        return datetime(day.year,day.month,day.day,hour,0,seconds,tzinfo=ZONE).isoformat()

    def save(self,day,values,when,producer='mcp',source='dailySummaries'):
        return archive.save_day(self.directory,self.db,self.scope,day=str(day),source_date=str(day),source=source,
                                producer=producer,values=values,requested_at=when,
                                fetched_at=when,zone=ZONE)
    def get(self,path,**query):
        response=self.client.get('/api/nutrition'+path,params=query)
        self.assertEqual(response.status_code,200,response.text[:300])
        return response.json()['data']

    def test_force_get_and_actual_diary_target_use_same_local_evidence(self):
        self.save(YESTERDAY,{'restingCalories':1300},self.stamp(YESTERDAY,22))
        self.save(TODAY,{'activeCalories':0,'restingCalories':100,'totalCalories':100},self.stamp(TODAY))
        incomplete=self.get('/profile/calorie-goal',date=str(TODAY),force=True)
        self.assertEqual(incomplete['status'],'missingBase')
        self.assertEqual(incomplete['activeCalories'],0)
        self.assertIsNone(incomplete['targetCalories'])
        self.assertIsNone(self.get('/energy',date=str(TODAY),daily=True,force=True)['localEstimate'])
        self.save(YESTERDAY,{'restingCalories':1800},self.stamp(TODAY,1))
        expected=self.get('/profile/calorie-goal',date=str(TODAY),force=True)
        self.assertEqual(expected['targetCalories'],1800)
        self.assertEqual(expected['daysUsed'],1)
        self.assertTrue(expected['provisional'])
        both=self.get('/energy',date=str(TODAY),force=True,daily=False,continuation='a'*32)
        self.assertEqual(both['localEstimate'],1800)
        self.assertEqual(both['activeCalories'],0)
        self.assertIsNone(both['continuation'])
        service=NutritionService(core.archive_connection,core.iso_today)
        service.save_profile(Profile(effectiveDate=TODAY,calories=2200,calorieGoalMode='garmin').model_dump())
        diary=self.get('/diary',date=str(TODAY),force=True)
        self.assertEqual(diary['targets']['calories'],'1800')
        self.assertEqual(self.mcp.calls,[])

    def test_legacy_completed_totals_remain_source_labelled_not_target_components(self):
        old=YESTERDAY-timedelta(days=2)
        with core.archive_connection() as db:
            db.execute('INSERT INTO health_observations VALUES (?,?,?,?,?)',
                       (str(old),'burnedTotal',2031,'dailySummaries',self.stamp(old+timedelta(days=1))))
        result=self.get('/trends/expenditure',start=str(old),end=str(old),force=True)
        self.assertEqual(result['history'][0]['totalCalories'],2031)
        self.assertEqual(result['history'][0]['source'],'legacy:dailySummaries')
        self.assertEqual(result['status'],'partial')
        self.assertIsNone(self.get('/profile/calorie-goal',date=str(old))['targetCalories'])
        self.save(old,{'totalCalories':2200},self.stamp(TODAY))
        newer=self.get('/trends/expenditure',start=str(old),end=str(old))
        self.assertEqual(newer['history'][0]['totalCalories'],2200)
        self.assertEqual(newer['history'][0]['source'],'mcp')

    def test_midnight_preserves_provisional_target_but_never_freezes_it(self):
        prev=YESTERDAY-timedelta(days=1)
        self.save(prev,{'restingCalories':1800},self.stamp(YESTERDAY,1))
        self.save(YESTERDAY,{'activeCalories':400,'totalCalories':1400},self.stamp(YESTERDAY,20))
        service=NutritionService(core.archive_connection,core.iso_today)
        service.save_profile(Profile(effectiveDate=YESTERDAY,calories=2200,calorieGoalMode='garmin').model_dump())
        with patch.object(core,'iso_today',return_value=YESTERDAY):
            before=self.get('/profile/calorie-goal',date=str(YESTERDAY))
        after=self.get('/profile/calorie-goal',date=str(YESTERDAY))
        self.assertEqual(before['targetCalories'],2200)
        self.assertEqual(after['targetCalories'],before['targetCalories'])
        self.assertTrue(after['provisional'])
        self.assertEqual(self.get('/energy',date=str(YESTERDAY))['totalCalories'],1400)
        r=self.client.put('/api/nutrition/diary/days/'+str(YESTERDAY),json={'complete':True})
        self.assertEqual(r.status_code,200,r.text[:300])
        self.assertTrue(r.json()['data']['calorieGoalProvisional'])
        diary=self.get('/diary',date=str(YESTERDAY),force=True)
        self.assertTrue(diary['calorieGoalProvisional'])
        self.assertEqual(diary['targets']['calories'],'2200')
        with core.archive_connection() as db:
            self.assertIsNone(db.execute('SELECT calories FROM nutrition_final_garmin_targets WHERE entry_date=?',(str(YESTERDAY),)).fetchone())
        self.save(YESTERDAY,{'activeCalories':500},self.stamp(TODAY,1))
        final=self.get('/diary',date=str(YESTERDAY))
        self.assertEqual(final['targets']['calories'],'2300')
        self.assertFalse(final['calorieGoalProvisional'])
        with core.archive_connection() as db:
            self.assertEqual(db.execute('SELECT calories FROM nutrition_final_garmin_targets WHERE entry_date=?',(str(YESTERDAY),)).fetchone()[0],'2300')
        self.save(YESTERDAY,{'activeCalories':600},self.stamp(TODAY,2))
        self.assertEqual(self.get('/diary',date=str(YESTERDAY))['targets']['calories'],'2300')
        self.assertEqual(self.mcp.calls,[])

    def test_partial_rest_after_midnight_is_not_a_goal_in_diary_profile_or_trends(self):
        for i in range(1, 4):
            d=YESTERDAY-timedelta(days=i)
            self.save(d,{'restingCalories':1800,'activeCalories':200,'totalCalories':2000},
                      self.stamp(d+timedelta(days=1),8))
        self.save(YESTERDAY,{'restingCalories':450,'activeCalories':75,'totalCalories':525},self.stamp(TODAY,0))
        self.save(TODAY,{'activeCalories':210,'restingCalories':100,'totalCalories':310},self.stamp(TODAY))
        service=NutritionService(core.archive_connection,core.iso_today)
        service.save_profile(Profile(effectiveDate=YESTERDAY,calories=2200,calorieGoalMode='garmin').model_dump())

        def verify(expected):
            day=str(TODAY)
            amount=str(expected) if expected is not None else None
            self.assertEqual(self.get('/profile/calorie-goal',date=day)['targetCalories'],expected)
            self.assertEqual(self.get('/profile/summary',date=day)['targets']['calories'],amount)
            self.assertEqual(self.get('/diary',date=day)['targets']['calories'],amount)
            self.assertEqual(self.get('/energy',date=day,daily=True)['localEstimate'],expected)
            energy=self.get('/energy',date=day)
            self.assertEqual(energy['localEstimate'],expected)
            self.assertEqual(energy['history'][-2]['provisional'],expected is None)
            self.assertEqual(energy['totalCalories'],310)  # Today's observed total stays distinct.
            trend=self.get('/trends/expenditure',start=str(YESTERDAY),end=day,sumComponents=True)
            self.assertEqual(trend['history'][0]['provisional'],expected is None)
            days=self.get('/analytics',start=str(YESTERDAY),end=day,summary=True,trendDetails=True)
            self.assertEqual(days[-1]['targets']['calories'],amount)
            self.assertFalse(days[0]['complete'])
            self.assertEqual(self.get('/profile/summary',date=str(YESTERDAY))['provisional'],expected is None)

        verify(None)
        self.save(YESTERDAY,{'restingCalories':1850,'activeCalories':300,'totalCalories':2150},self.stamp(TODAY,6))
        verify(2060)
        self.assertEqual(self.mcp.calls,[])

    def test_mixed_or_contradictory_summary_cannot_supply_a_base(self):
        self.save(YESTERDAY,{'restingCalories':1900,'activeCalories':120,'totalCalories':600},self.stamp(TODAY,1))
        self.save(TODAY,{'activeCalories':0},self.stamp(TODAY))
        self.assertIsNone(self.get('/profile/calorie-goal',date=str(TODAY))['targetCalories'])
        self.save(YESTERDAY,{'totalCalories':2020},self.stamp(TODAY,2))
        self.assertIsNone(self.get('/profile/calorie-goal',date=str(TODAY))['targetCalories'])
        self.save(YESTERDAY,{'restingCalories':1900,'activeCalories':120,'totalCalories':2020},self.stamp(TODAY,3))
        self.assertEqual(self.get('/profile/calorie-goal',date=str(TODAY))['targetCalories'],1900)

    def test_missing_base_or_activity_is_not_invented_for_old_day(self):
        prior=YESTERDAY-timedelta(days=1)
        self.save(prior,{'restingCalories':1900},self.stamp(prior,20))
        self.save(YESTERDAY,{'activeCalories':0},self.stamp(YESTERDAY,21))
        self.assertIsNone(self.get('/profile/calorie-goal',date=str(YESTERDAY))['targetCalories'])
        self.save(prior,{'restingCalories':1900},self.stamp(YESTERDAY,1))
        self.assertEqual(self.get('/profile/calorie-goal',date=str(YESTERDAY))['targetCalories'],1900)
        self.assertTrue(self.get('/profile/calorie-goal',date=str(YESTERDAY))['provisional'])

    def test_same_day_source_precedence_and_no_mixed_energy_group(self):
        self.save(TODAY,{'activeCalories':8,'restingCalories':9,'totalCalories':17},
                  self.stamp(TODAY,13),producer='personal')
        self.save(TODAY,{'activeCalories':0},self.stamp(TODAY,12))
        row=self.get('/energy',date=str(TODAY),daily=True)
        self.assertEqual(row['activeCalories'],0)
        self.assertIsNone(row['restingCalories'])
        self.assertIsNone(row['totalCalories'])
        self.assertEqual(row['fieldSources'],{'activeCalories':'mcp'})
        self.save(YESTERDAY,{'steps':100},self.stamp(TODAY,12),source='dailySummaries')
        self.save(YESTERDAY,{'restingCalories':1800},self.stamp(TODAY,11),producer='personal')
        target=self.get('/profile/calorie-goal',date=str(TODAY))
        self.assertEqual(target['targetCalories'],1800)

    def test_local_workouts_coverage_and_no_removed_rows_or_future_history(self):
        old=YESTERDAY
        items=[{'id':'100','date':str(old)+'T12:00:00','name':'Synthetic run','type':'running',
                'isRun':True,'activeCalories':0,'calories':200}]
        health.store_activities(core,items,{'ok':True,'_fetchedAt':self.stamp(TODAY,10)},old,old,persist_base=True)
        result=self.get('/energy',date=str(old),daily=True,force=True)
        self.assertEqual(result['workoutStatus'],'available')
        self.assertEqual(result['workouts'][0]['activeCalories'],0)
        health.store_activities(core,[],{'ok':True,'_fetchedAt':self.stamp(TODAY,11)},old,old,persist_base=True)
        after=self.get('/energy',date=str(old),daily=False)
        self.assertEqual(after['workoutStatus'],'available')
        self.assertEqual(after['workouts'],[])
        future=self.get('/energy',date=str(TODAY+timedelta(days=1)),daily=True,force=True)
        self.assertEqual(future['workouts'],[])
        self.assertEqual(self.mcp.calls,[])

    def weight_payload(self,first,last,measurements):
        return {'date_range':{'start':str(first),'end':str(last)},
                'measurement_count':len(measurements),'days_with_data':len({r['date'] for r in measurements}),
                'measurements':measurements}

    def test_weight_registered_job_only_one_bound_call_and_local_reads_when_disconnected(self):
        first=TODAY-timedelta(days=13)
        t0=int(datetime(YESTERDAY.year,YESTERDAY.month,YESTERDAY.day,8,tzinfo=ZONE).timestamp()*1000)
        measurements=[
            {'date':str(YESTERDAY),'weight_grams':71333,'weight_kg':71.33,'timestamp_gmt':t0},
            {'date':str(YESTERDAY),'weight_grams':71257,'weight_kg':71.26,'timestamp_gmt':t0+1000},
            {'date':str(YESTERDAY),'weight_grams':71333,'timestamp_gmt':t0},
            {'date':str(first),'weight_grams':72010},
        ]
        self.mcp.payload=self.weight_payload(first,TODAY,measurements)
        self.mcp.times=(self.stamp(TODAY,12),self.stamp(TODAY,12,1))
        job=local.weight_job(core,self.mcp,self.mcp.current_scope)
        # Passive reads and browser force parameters never call the job.
        self.assertEqual(self.get('/trends/weight',start=str(first),end=str(TODAY),force=True)['history'],[])
        self.assertEqual(self.mcp.calls,[])
        result=job.run()
        self.assertEqual(result.state,'received')
        self.assertEqual(self.mcp.calls,[('get_weigh_ins',{'start_date':str(first),'end_date':str(TODAY)})])
        # The local file evidence survives a session generation change/reopen.
        self.mcp.generation+=1
        rows=self.get('/trends/weight',start=str(first),end=str(TODAY),force=True)['history']
        self.assertEqual([r['weightKg'] for r in rows],[72.01,71.333,71.257])
        self.assertEqual([r['measuredAtMs'] for r in rows],[None,t0,t0+1000])
        self.assertEqual(len(self.mcp.calls),1)
        # Previous local observations not covered by new 14d request stay.
        older=first-timedelta(days=2)
        self.save(older,{'samples':[{'measuredAtMs':None,'grams':73001}]},self.stamp(TODAY),source='weight')
        self.assertEqual(self.get('/trends/weight',start=str(older),end=str(older))['history'][0]['weightKg'],73.001)

    def test_weight_same_date_without_times_ambiguous_and_empty_preserves(self):
        first=TODAY-timedelta(days=13)
        good=self.weight_payload(first,TODAY,[{'date':str(YESTERDAY),'weight_grams':71000}])
        local.capture_weight(core,self.scope,first,TODAY,good,self.stamp(TODAY,10),self.stamp(TODAY,10,1))
        bad=self.weight_payload(first,TODAY,[{'date':str(YESTERDAY),'weight_grams':70000},
                                              {'date':str(YESTERDAY),'weight_grams':69000}])
        with self.assertRaises(ValueError):
            local.capture_weight(core,self.scope,first,TODAY,bad,self.stamp(TODAY,11),self.stamp(TODAY,11,1))
        empty=self.weight_payload(first,TODAY,[])
        local.capture_weight(core,self.scope,first,TODAY,empty,self.stamp(TODAY,12),self.stamp(TODAY,12,1))
        self.assertEqual(self.get('/trends/weight',start=str(first),end=str(TODAY))['history'][0]['weightKg'],71)

    def test_legacy_weight_goal_snapshot_is_source_labelled_without_fake_time(self):
        old=YESTERDAY-timedelta(days=30)
        with core.archive_connection() as db:
            db.execute('''INSERT INTO nutrition_weight_goals
                (id,started_on,started_at_ms,start_measurement_on,start_weight,target_weight)
                VALUES (?,?,?,?,?,?)''',('synthetic-goal',str(old+timedelta(days=1)),10,str(old),'74.250','70'))
        history=self.get('/trends/weight',start=str(old),end=str(old))['history']
        self.assertEqual(history,[{'date':str(old),'weightKg':74.25,'measuredAtMs':None,
                                   'source':'legacy:weight_goal_measurement'}])
        # Passive goal check without coverage cannot invent completion.
        response=self.client.post('/api/nutrition/trends/weight-goals/sync',json={})
        self.assertEqual(response.status_code,200)
        self.assertIsNone(response.json()['data'][0]['completedOn'])
        self.assertEqual(self.mcp.calls,[])

    def test_bound_scope_loss_no_private_daily_or_legacy_provider_call(self):
        self.save(TODAY,{'activeCalories':50},self.stamp(TODAY))
        self.mcp.scope=None
        result=self.get('/energy',date=str(TODAY),force=True)
        self.assertIsNone(result['activeCalories'])
        self.assertEqual(result['status'],'unavailable')
        self.assertEqual(self.mcp.calls,[])


    def test_existing_manual_post_requests_the_same_weight_cycle_and_get_never_admits(self):
        import asyncio
        from app import source_refresh_status, request_source_refresh
        first=TODAY-timedelta(days=13)
        self.mcp.payload=self.weight_payload(first,TODAY,[{'date':str(YESTERDAY),'weight_grams':70001}])
        self.mcp.times=(self.stamp(TODAY,12),self.stamp(TODAY,12,1))
        job=local.weight_job(core,self.mcp,self.mcp.current_scope)
        refresh=ServerRefresh(self.directory/'test-refresh.json',(job,),enabled=True,
                              available=lambda:True,initial_delay=600)
        self.app.state.mcp_refresh=refresh
        self.app.add_api_route('/api/source-refresh',source_refresh_status,methods=['GET'])
        self.app.add_api_route('/api/source-refresh',request_source_refresh,methods=['POST'])
        for _ in range(3):
            self.assertFalse(self.client.get('/api/source-refresh').json()['pending'])
            self.get('/trends/weight',start=str(first),end=str(TODAY),force=True)
        self.assertEqual(self.mcp.calls,[])
        self.assertFalse((self.directory/'test-refresh.json').exists())
        self.assertTrue(self.client.post('/api/source-refresh',json={},headers={'sec-fetch-site':'same-origin'}).json()['accepted'])
        self.assertFalse(self.client.post('/api/source-refresh',json={},headers={'sec-fetch-site':'same-origin'}).json()['accepted'])
        self.assertEqual(asyncio.run(refresh.cycle()),1)
        self.assertEqual(len(self.mcp.calls),1)
        self.assertEqual(self.get('/trends/weight',start=str(first),end=str(TODAY),force=True)['history'][0]['weightKg'],70.001)
        self.assertEqual(asyncio.run(refresh.cycle()),0)
        self.assertEqual(len(self.mcp.calls),1)

    def test_fresh_process_reopens_nutrition_energy_and_weight_without_provider(self):
        import subprocess
        import sys
        self.save(TODAY,{'activeCalories':0,'restingCalories':700,'totalCalories':700},self.stamp(TODAY))
        self.save(YESTERDAY,{'samples':[{'measuredAtMs':None,'grams':71123}]},self.stamp(TODAY),source='weight')
        program="""
import sys
from pathlib import Path
from datetime import date
from types import SimpleNamespace
from zoneinfo import ZoneInfo
import server as core
from nutrition import local_garmin as local
from studio_analytics import period_archive_retention as retention
core.ARCHIVE_PATH=Path(sys.argv[1])
core.LOCAL_TZ=ZoneInfo('Europe/Zagreb')
scope=(sys.argv[2],sys.argv[3])
retention.root=lambda:Path(sys.argv[4])
core.iso_today=lambda:date.fromisoformat(sys.argv[5])
core.garmin_mcp_source.client=SimpleNamespace(current_scope=lambda:scope,session=None)
def no_provider(*a, **k): raise AssertionError('Network forbidden')
core.safe_call=core.garmin_get=core._get_garmin_connect_client=core.garmin_weight_history=no_provider
assert not core._data_cache
day=core.iso_today()
assert local.daily_summaries(core,day,day)['data'][0]['calories']['burnedActive']==0
assert local.weight_history(core,date(2025,11,13),day)['data'][0]['weightKg']==71.123
"""
        result=subprocess.run([sys.executable,'-c',program,str(self.db),*self.scope,str(self.directory),str(TODAY)],
                              capture_output=True,timeout=25)
        self.assertEqual(result.returncode,0,result.stderr.decode('utf8','replace'))



    def test_exact_confirmed_weight_empty_preserves_history_and_no_new_coverage(self):
        first=TODAY-timedelta(days=13)
        row=self.weight_payload(first,TODAY,[{'date':str(YESTERDAY),'weight_grams':71000}])
        local.capture_weight(core,self.scope,first,TODAY,row,self.stamp(TODAY,10),self.stamp(TODAY,10,1))
        before=archive.read_day(self.directory,self.db,self.scope,day=str(YESTERDAY),source='weight',zone=ZONE)
        self.mcp.payload={'_studioConfirmedEmpty':True,'emptyTool':'get_weigh_ins',
                          'requestedStart':str(first),'requestedEnd':str(TODAY)}
        self.mcp.times=(self.stamp(TODAY,12),self.stamp(TODAY,12,1))
        job=local.weight_job(core,self.mcp,self.mcp.current_scope)
        self.assertEqual(job.run().state,'empty')
        self.assertEqual(archive.read_day(self.directory,self.db,self.scope,day=str(YESTERDAY),source='weight',zone=ZONE),before)
        self.mcp.payload={**self.mcp.payload,'requestedStart':str(first-timedelta(days=1))}
        self.assertEqual(job.run().state,'deferred')
        self.assertEqual(archive.read_day(self.directory,self.db,self.scope,day=str(YESTERDAY),source='weight',zone=ZONE),before)

    def test_weight_namespace_preserves_prior_daily_shard_and_independent_backup_restore(self):
        from zipfile import ZipFile
        self.save(TODAY,{'activeCalories':0,'totalCalories':800},self.stamp(TODAY))
        daily=archive._scope(self.directory,self.db,self.scope)/(str(TODAY)+'.json')
        original=daily.read_bytes()
        self.save(TODAY,{'samples':[{'measuredAtMs':None,'grams':71333}],'rangeChecked':1},
                  self.stamp(TODAY),source='weight')
        self.assertEqual(daily.read_bytes(),original)
        weight=archive._scope(self.directory,self.db,self.scope,source='weight')/(str(TODAY)+'.json')
        self.assertNotEqual(daily,weight)
        # Simulate the legacy strict FIELDS whitelist; it never sees the new
        # source because the pre-existing date shard was not modified.
        base={k:v for k,v in archive.FIELDS.items() if k!='weight'}
        with patch.object(archive,'FIELDS',base):
            self.assertEqual(archive.read_day(self.directory,self.db,self.scope,day=str(TODAY),
                                             source='dailySummaries',zone=ZONE)['mcp']['totalCalories']['value'],800)
        entries=list(archive.iter_backup_entries(self.directory,self.db,self.scope,zone=ZONE))
        self.assertEqual(len(entries),4)
        self.assertEqual({name for name,_ in entries},{
            archive.PREFIX+str(TODAY)+'.json',archive.PREFIX+'manifest.json',
            archive.WEIGHT_PREFIX+str(TODAY)+'.json',archive.WEIGHT_PREFIX+'manifest.json'})
        zpath=self.directory/'test.zip'
        with ZipFile(zpath,'w') as z:
            for name,raw in entries:z.writestr(name,raw)
        dest=self.directory/'restored';dest.mkdir();db=dest/'synthetic.sqlite3'
        owner=(retention._ref(db),self.owner)
        (dest/retention.BIND).write_bytes(retention._binding(db,self.owner))
        archive.restore_entries(zpath,dest,db,owner,zone=ZONE)
        self.assertFalse((dest/archive.WEIGHT_FOLDER).exists())
        archive.restore_entries(zpath,dest,db,owner,zone=ZONE,source='weight')
        self.assertEqual(archive.read_day(dest,db,owner,day=str(TODAY),source='weight',
                                         zone=ZONE)['mcp']['samples']['value'],[{'measuredAtMs':None,'grams':71333}])
