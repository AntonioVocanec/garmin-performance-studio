"""MCP-13 profile extensions: synthetic SDK + isolated bind/archive only."""
import asyncio
from contextlib import contextmanager, nullcontext
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch, Mock
from zipfile import ZipFile

from garmin_mcp_source import GarminMcp, SourceBlocked
from studio_analytics import mcp_profile_companion_contract as contract
from studio_analytics import mcp_profile_extra as local
from studio_analytics import period_archive_retention as retention

TODAY=date.today()
DAY=TODAY.isoformat()
PRIOR=(TODAY-timedelta(days=1)).isoformat()
OWNER='12345'


def gear(n=1,**kwargs):
    return dict(uuid=f'{n:032x}',name=f'Synthetic {n}',status='ACTIVE',gearType='SHOES',
                distanceUsedMeters=125001.25,maxUsageDistanceMeters=800001.5,durationUsedSeconds=0,**kwargs)


def pr(n=1,**changes):
    item=dict(id=n,typeId=3,status='ACCEPTED',activityId=123456,
              activityType='running',activityName='Synthetic test',
              value=1234.125,prStartTimeLocalFormatted=DAY+'T23:45:00.0',
              prStartTimeGmtFormatted=(TODAY+timedelta(days=1)).isoformat()+'T01:45:00.0')
    item.update(changes)
    return item


def fitness(d=DAY, **changes):
    return dict(calendarDate=d,fitnessAge=26.375,**changes)


def status_row(d=DAY, *, partial=False, value=13.125):
    variants=[('HR',48,45,56),('HRV',83.125,79,99),('RESPIRATION',value,11,15),
              ('SKIN_TEMP_C',-.125,-.35,.35),('SPO2',96.875,94,100)]
    metrics=[dict(type=t,status='IN_RANGE',value=v,baselineLowerLimit=l,baselineUpperLimit=h)
             for t,v,l,h in variants]
    return dict(calendarDate=d,outliersCount=0,metrics=metrics[:1] if partial else metrics)


class Registrar:
    def __init__(self):self.fns={}
    def tool(self):
        def decorator(fn):self.fns[fn.__name__]=fn;return fn
        return decorator


class SDK:
    def __init__(self):
        self.profile_id=OWNER;self.calls=[];self.fail=None
        self.gear=[gear(associatedActivityTypes=[dict(activityTypeKey='running',defaultGear=True)])]
        self.records=[pr()]
        self.fitness=fitness(components={'restingHeartRate':dict(value=41.125,targetValue=43.0,stale=False)})
        self.history=[fitness()]
        self.health=[status_row()]
    def _read(self,key,*args,**kwargs):
        self.calls.append((key,args,kwargs))
        if self.fail:raise self.fail
        return deepcopy(getattr(self,key))
    def get_gear_list(self,**kwargs):return self._read('gear',**kwargs)
    def get_personal_record(self,**kwargs):return self._read('records',**kwargs)
    def get_fitness_age_details(self,d):return self._read('fitness',d)
    def get_fitness_age_daily(self,a,b):return self._read('history',a,b)
    def get_health_status_range(self,a,b):return self._read('health',a,b)


def invoke(app,key,**args):
    return json.loads(asyncio.run(app.fns[contract.TOOLS[key][0]](**args)))


class CompanionContract(unittest.TestCase):
    def setUp(self):
        self.sdk=SDK();self.app=Registrar()
        self.assertEqual(contract.register_tools(self.app,self.sdk,capability_type=SDK),
                         tuple(v[0] for v in contract.TOOLS.values()))
        self.assertEqual(self.sdk.calls,[])
    def test_registration_never_authenticates(self):
        class Lazy:
            def __getattribute__(self,key):raise AssertionError('Do not inspect authenticated proxy at startup')
        app=Registrar()
        self.assertEqual(contract.register_tools(app,Lazy(),capability_type=object),())
        self.assertEqual(contract.register_tools(app,Lazy(),capability_type=SDK),tuple(v[0] for v in contract.TOOLS.values()))
    def test_one_sdk_read_per_tool_and_unrounded_source(self):
        gear_data=invoke(self.app,'profile_gear')
        records=invoke(self.app,'profile_records')
        current=invoke(self.app,'fitness_age',date=DAY)
        daily=invoke(self.app,'fitness_age_history',start_date=DAY,end_date=DAY)
        health=invoke(self.app,'health_status',start_date=DAY,end_date=DAY)
        self.assertEqual(self.sdk.calls,[
            ('gear',(),dict(start=0,limit=100,gear_statuses=['ACTIVE','RETIRED'])),
            ('records',(),dict(include_history=False)),('fitness',(DAY,),{}),
            ('history',(DAY,DAY),{}),('health',(DAY,DAY),{})])
        self.assertEqual(gear_data['profileId'],OWNER)
        self.assertEqual(gear_data['items'][0]['distanceUsedMeters'],125001.25)
        self.assertEqual(records['items'][0]['date'],DAY)
        self.assertEqual(records['items'][0]['value'],1234.125)
        self.assertEqual(current['items'][0]['components']['restingHeartRate']['value'],41.125)
        self.assertEqual(daily['items'][0]['fitnessAge'],26.375)
        self.assertEqual(health['items'][0]['metrics'][1]['value'],83.125)
    def test_rejected_provider_never_returns_empty_or_continues(self):
        for status in (429,401,403):
            self.sdk.fail=RuntimeError(f'{status} synthetic provider refusal')
            with self.assertRaisesRegex(RuntimeError,str(status)):invoke(self.app,'profile_gear')
        self.assertEqual(len(self.sdk.calls),3)
    def test_malformed_vs_confirmed_empty(self):
        self.sdk.gear={'items':[]}
        self.assertEqual(invoke(self.app,'profile_gear')['coverage'],'unknown')
        self.sdk.gear=[]
        self.assertEqual(invoke(self.app,'profile_gear')['coverage'],'confirmed_empty')
        self.sdk.fitness={'fitnessAge':25.25}
        self.assertEqual(invoke(self.app,'fitness_age',date=DAY)['coverage'],'unknown')
        self.sdk.health=[]
        self.assertEqual(invoke(self.app,'health_status',start_date=DAY,end_date=DAY)['coverage'],'confirmed_empty')
        self.sdk.health={}
        self.assertEqual(invoke(self.app,'health_status',start_date=DAY,end_date=DAY)['coverage'],'unknown')
    def test_wrong_owner_and_conflicting_gear_page(self):
        self.sdk.gear=[gear(userProfilePk=999)]
        with self.assertRaisesRegex(RuntimeError,'403'):invoke(self.app,'profile_gear')
        self.sdk.gear=[gear(),gear()]
        self.assertEqual(invoke(self.app,'profile_gear')['coverage'],'unknown')
        self.sdk.gear=[gear()];self.sdk.gear[0]['status']='other'
        self.assertEqual(invoke(self.app,'profile_gear')['coverage'],'unknown')
    def test_records_only_confirmed_and_explicit_discipline_date(self):
        self.sdk.records=[pr(1),pr(2,status='PENDING'),pr(3,activityType='cycling'),pr(4,typeId=999),
                          pr(5,prStartTimeLocalFormatted=None)]
        result=invoke(self.app,'profile_records')
        self.assertEqual(result['coverage'],'partial')
        self.assertEqual([x['id'] for x in result['items']],[1])
        self.assertEqual(result['items'][0]['unit'],'seconds')
        self.assertEqual(result['items'][0]['prStartTimeGmtFormatted'],pr()['prStartTimeGmtFormatted'])
    def test_sparse_and_conflicting_dates_are_not_fabricated(self):
        result=invoke(self.app,'fitness_age_history',start_date=PRIOR,end_date=DAY)
        self.assertEqual(result['coverage'],'partial')
        self.assertEqual([r['calendarDate'] for r in result['items']],[DAY])
        self.sdk.history=[fitness(),dict(fitness(),fitnessAge=29.25)]
        result=invoke(self.app,'fitness_age_history',start_date=PRIOR,end_date=DAY)
        self.assertEqual(result['coverage'],'partial');self.assertEqual(result['items'],[])
    def test_formal_baseline_conflict_never_materializes(self):
        self.sdk.health=[status_row()]
        self.sdk.health[0]['metrics'][0]['status']='ABOVE'
        self.assertEqual(invoke(self.app,'health_status',start_date=DAY,end_date=DAY)['coverage'],'partial')
        self.assertEqual(invoke(self.app,'health_status',start_date=DAY,end_date=DAY)['items'],[])
    def test_bounds_checked_before_sdk_admission(self):
        with self.assertRaises(ValueError):invoke(self.app,'profile_gear',start=3)
        with self.assertRaises(ValueError):invoke(self.app,'health_status',start_date=str(TODAY-timedelta(days=56)),end_date=DAY)
        with self.assertRaises(ValueError):invoke(self.app,'fitness_age',date=str(TODAY+timedelta(days=1)))
        self.assertEqual(self.sdk.calls,[])


class FakeMcp:
    def __init__(self,owner):
        self.owner=owner;self.producer=owner;self.calls=[]
        self._marker=('g',owner);self.response=None;self.error=None
        self.tools={pair[0] for pair in contract.TOOLS.values()}
    def current_scope(self):return self.owner
    def current_producer(self):return self.producer
    def marker(self):return self._marker
    def marker_current(self,marker):return self.owner==self.producer and marker==self._marker
    def producer_lease(self,owner):
        assert self.owner==self.producer==owner
        return nullcontext()
    def refresh_permission(self):return nullcontext()
    def _validate_explicit_owner(self,value,owner):GarminMcp._validate_explicit_owner(value,owner)
    def read_bound(self,tool,args,owner):
        assert owner==self.owner
        self.calls.append((tool,args))
        if self.error:raise self.error
        return self.response
    def stamps(self):
        instant=datetime.now(timezone.utc)-timedelta(seconds=30)
        return (instant.isoformat(),(instant+timedelta(seconds=1)).isoformat())


class Archive(unittest.TestCase):
    def setUp(self):
        tmp=self.enterContext(TemporaryDirectory())
        self.dir=Path(tmp);self.db=self.dir/'isolated.sqlite3'
        self.owner=(retention._ref(self.db),sha256(OWNER.encode()).hexdigest())
        (self.dir/retention.BIND).write_bytes(retention._binding(self.db,self.owner[1]))
        self.sdk=SDK();self.app=Registrar();contract.register_tools(self.app,self.sdk,capability_type=SDK)
        self.mcp=FakeMcp(self.owner)
        self.now=datetime.now(timezone.utc)-timedelta(minutes=30)
        self.core=SimpleNamespace(ARCHIVE_PATH=self.db,iso_today=lambda:TODAY,
                                  garmin_mcp_source=SimpleNamespace(client=self.mcp),
                                  normalize_garmin_gear_inventory=lambda items:dict(items=[dict(uuid=x['uuid']) for x in items],
                                                                             available=True,count=len(items)))
        self.enterContext(patch.object(retention,'root',return_value=self.dir))
    def response(self,key,args):
        return invoke(self.app,key,**args)
    def save(self,key,args,raw=None,*,advance=True):
        if advance:self.now+=timedelta(seconds=1)
        stamps=(self.now.isoformat(),(self.now+timedelta(milliseconds=500)).isoformat())
        raw=self.response(key,args) if raw is None else raw
        return local.capture(self.core,self.mcp,key,raw,self.owner,self.mcp.marker(),stamps,args,directory=self.dir)
    def read_snapshot(self,key,day=None):return local._read(self.core,self.owner,key,day,self.dir)

    def test_age_job_separates_successful_prior_read_from_today_observation(self):
        args={'date':DAY}
        job=local.make_job(self.core,self.mcp,self.mcp.current_scope,'fitness_age')
        row=fitness(PRIOR,lastUpdated=PRIOR+'T21:45:00.0')
        self.sdk.fitness=row
        self.save('fitness_age',{'date':PRIOR})
        before=self.read_snapshot('fitness_age',PRIOR)
        self.mcp.response=self.response('fitness_age',args)
        self.assertEqual(self.mcp.response['coverage'],'stale')
        self.assertEqual(self.mcp.response['items'],[row])
        self.assertEqual(self.mcp.response['date'],DAY)
        result=job.run()
        self.assertEqual((result.state,result.evidence.coverage,result.evidence.source_day),('received','stale',PRIOR))
        self.assertEqual((result.evidence.changed,result.evidence.records),(False,0))
        self.assertIsNotNone(result.evidence.fetched_at)
        self.assertEqual(self.read_snapshot('fitness_age',PRIOR),before)
        self.assertIsNone(self.read_snapshot('fitness_age',DAY))
        self.assertEqual(len(self.mcp.calls),1)
        self.sdk.fitness=fitness(DAY,lastUpdated=DAY+'T09:05:00.0')
        self.mcp.response=self.response('fitness_age',args)
        current=job.run()
        self.assertEqual((current.state,current.evidence.coverage,current.evidence.source_day),('received','current',DAY))
        self.assertEqual((current.evidence.changed,current.evidence.records),(True,1))
        self.assertEqual(self.read_snapshot('fitness_age',DAY)['data']['calendarDate'],DAY)
        self.assertEqual(len(self.mcp.calls),2)

    def test_age_job_rejects_unconfirmed_stale_results(self):
        args={'date':DAY}
        job=local.make_job(self.core,self.mcp,self.mcp.current_scope,'fitness_age')
        previous=fitness(PRIOR,lastUpdated=PRIOR+'T09:20:00')
        prior=dict(self.response('fitness_age',args),coverage='stale',items=[previous])
        older=str(TODAY-timedelta(days=2))
        for data in (dict(prior,items=[]),dict(prior,items=[previous,previous]),dict(prior,date=PRIOR),
                     dict(prior,items=[fitness(PRIOR)]),dict(prior,items=[dict(previous,calendarDate=DAY)]),
                     dict(prior,items=[fitness(older,lastUpdated=older+'T09:20:00')]),
                     dict(prior,items=[fitness(DAY,lastUpdated=DAY+'T09:20:00')]),
                     dict(prior,coverage='current'),dict(prior,coverage='unknown',items=[])):
            self.mcp.response=data
            self.assertEqual(job.run().state,'deferred')
        self.assertIsNone(self.read_snapshot('fitness_age',DAY))
        self.assertIsNone(self.read_snapshot('fitness_age',PRIOR))

    def test_age_companion_never_explains_unknown_or_wrong_dates_as_yesterday(self):
        older=str(TODAY-timedelta(days=2))
        for raw in (fitness(PRIOR),fitness(older,lastUpdated=older+'T10:00:00'),
                    fitness(DAY,lastUpdated=PRIOR+'T10:00:00'),{'lastUpdated':PRIOR+'T10:00:00'},
                    {'fitnessAge':'invalid','lastUpdated':PRIOR+'T09:00:00'}):
            self.sdk.fitness=raw
            result=self.response('fitness_age',{'date':DAY})
            self.assertEqual((result['coverage'],result['items']),('unknown',[]))
        self.sdk.fitness={'lastUpdated':PRIOR+'T10:00:00','fitnessAge':26.375}
        result=self.response('fitness_age',{'date':DAY})
        self.assertEqual(result['coverage'],'stale')
        self.assertEqual(result['items'],[dict(self.sdk.fitness,calendarDate=PRIOR)])
        self.assertEqual(len(self.sdk.calls),6)

    def test_gear_multi_page_restart_and_previous_snapshot(self):
        self.assertEqual(self.save('profile_gear',dict(start=0,limit=100)).state,'received')
        first=local.gear_inventory(self.core,self.owner)
        self.assertEqual(first['count'],1);self.assertEqual(first['items'][0]['defaultSports'],['running'])
        self.sdk.gear=[gear(i+1) for i in range(100)]
        self.assertEqual(self.save('profile_gear',dict(start=0,limit=100)).coverage,'partial')
        # Cold local reader obtains last complete snapshot until a short final
        # page is confirmed. Builder persists under same owner.
        self.assertEqual(local.gear_inventory(self.core,self.owner)['count'],1)
        self.assertEqual(local._args(self.core,self.owner,'profile_gear')['start'],100)
        self.sdk.gear=[gear(101),gear(102)]
        result=self.save('profile_gear',dict(start=100,limit=100))
        self.assertEqual((result.state,result.records),('received',102))
        self.assertEqual(local.gear_inventory(self.core,self.owner)['count'],102)
        self.assertIsNone(self.read_snapshot('profile_gear')['builder'])
    def test_duplicate_page_preserves_inventory_and_resets_builder(self):
        self.save('profile_gear',dict(start=0,limit=100))
        self.sdk.gear=[gear(i+1) for i in range(100)]
        self.save('profile_gear',dict(start=0,limit=100))
        self.sdk.gear=[gear(1)]
        self.assertEqual(self.save('profile_gear',dict(start=100,limit=100)).state,'deferred')
        self.assertIsNone(self.read_snapshot('profile_gear')['builder'])
        self.assertEqual(local.gear_inventory(self.core,self.owner)['count'],1)
    def test_full_safety_cap_never_publishes_false_complete_inventory(self):
        self.save('profile_gear',dict(start=0,limit=100))
        for page in range(10):
            self.sdk.gear=[gear(page*100+i+1) for i in range(100)]
            result=self.save('profile_gear',dict(start=page*100,limit=100))
        self.assertEqual(result.coverage,'unsupported')
        self.assertEqual(local.gear_inventory(self.core,self.owner)['count'],1)
        self.assertIsNone(local._args(self.core,self.owner,'profile_gear'))
    def test_confirmed_empty_keeps_previous_gear_and_unknown_is_not_empty(self):
        self.save('profile_gear',dict(start=0,limit=100))
        self.sdk.gear={'invalid':True};self.assertEqual(self.save('profile_gear',dict(start=0,limit=100)).state,'deferred')
        self.assertEqual(local.gear_inventory(self.core,self.owner)['count'],1)
        self.sdk.gear=[];self.assertEqual(self.save('profile_gear',dict(start=0,limit=100)).state,'empty')
        self.assertEqual(local.gear_inventory(self.core,self.owner)['count'],0)
        self.assertEqual(len(self.read_snapshot('profile_gear')['previousItems']),1)
    def test_records_preserve_earlier_accepted_and_no_synthetic_pr(self):
        self.save('profile_records',{})
        self.sdk.records=[pr(2,typeId=4),pr(3,status='PENDING')]
        self.save('profile_records',{})
        result=local.personal_records(self.core,self.owner,TODAY)
        self.assertEqual([r['recordId'] for r in result['items']],[2])
        self.assertEqual(result['items'][0]['timeSeconds'],1234.125)
        self.assertEqual({r['id'] for r in self.read_snapshot('profile_records')['history']},{1,2})
        self.sdk.records=[pr(5,typeId=999)]
        self.save('profile_records',{})
        self.assertEqual(local.personal_records(self.core,self.owner,TODAY)['items'][0]['recordId'],2)
    def test_records_verified_partial_refreshes_even_without_a_new_record(self):
        key='profile_records'
        job=local.make_job(self.core,self.mcp,self.mcp.current_scope,key)
        prior=None
        for rid,changed in ((1,True),(1,False),(2,True)):
            self.sdk.records=[pr(rid),pr(9,typeId=999)]
            self.mcp.response=self.response(key,{})
            self.now+=timedelta(seconds=2)
            stamps=(self.now.isoformat(),(self.now+timedelta(seconds=1)).isoformat())
            with patch.object(self.mcp,'stamps',return_value=stamps):
                result=job.run()
            self.assertEqual(result.state,'received')
            self.assertEqual((result.evidence.coverage,result.evidence.records,result.evidence.changed,
                              result.evidence.fetched_at),('partial',1,changed,stamps[1]))
            current=local.personal_records(self.core,self.owner,TODAY)
            self.assertTrue(current['partial'])
            self.assertEqual(current['items'][0]['recordId'],rid)
            if prior:self.assertGreater(current['fetchedAt'],prior)
            prior=current['fetchedAt']
        self.assertEqual({r['id'] for r in self.read_snapshot(key)['history']},{1,2})
    def test_records_partial_cannot_erase_or_drop_a_discipline(self):
        key='profile_records'
        invalid=pr(9,typeId=999)
        self.sdk.records=[invalid]
        self.assertEqual(self.save(key,{}).state,'deferred')
        self.assertIsNone(local.personal_records(self.core,self.owner,TODAY))
        self.sdk.records=[pr(1),pr(2,typeId=4),invalid]
        self.assertEqual(self.save(key,{}).state,'received')
        before=self.read_snapshot(key)['snapshot']
        for rows in ([],[pr(3)],[pr(3),pr(4,typeId=5)]):
            self.sdk.records=rows+[invalid]
            self.assertEqual(self.save(key,{}).state,'deferred')
            self.assertEqual(self.read_snapshot(key)['snapshot'],before)
        self.assertEqual({r['id'] for r in self.read_snapshot(key)['history']},{1,2,3,4})
        self.sdk.records=[pr(5)]
        self.assertEqual(self.save(key,{}).coverage,'current')
        before=self.read_snapshot(key)['snapshot']
        self.sdk.records=[pr(6),pr(7,typeId=4),invalid]
        self.assertEqual(self.save(key,{}).state,'deferred')
        self.assertEqual(self.read_snapshot(key)['snapshot'],before)
        self.sdk.records=[]
        self.assertEqual(self.save(key,{}).state,'empty')
        self.assertEqual(local.personal_records(self.core,self.owner,TODAY)['items'],[])
        self.assertEqual({r['id'] for r in self.read_snapshot(key)['history']},set(range(1,8)))
    def test_exact_fitness_and_old_detail_not_erased_by_partial(self):
        self.save('fitness_age',dict(date=DAY))
        path='fitnessage-service/fitnessage/v2/'+DAY
        result=local.read_exact(self.core,path,None,self.owner)
        self.assertEqual(result['data']['fitnessAge'],26.375)
        self.assertEqual(result['data']['components']['restingHeartRate']['value'],41.125)
        self.sdk.fitness=fitness()
        self.assertEqual(self.save('fitness_age',dict(date=DAY)).state,'deferred')
        self.assertEqual(local.read_exact(self.core,path,None,self.owner)['data'],result['data'])
        self.assertIsNone(local.read_exact(self.core,path[:-10]+PRIOR,None,self.owner))
    def test_365_day_fitness_range_sparse_and_exact_local_date(self):
        first=str(TODAY-timedelta(days=364));self.sdk.history=[fitness(first),fitness(PRIOR)]
        result=self.save('fitness_age_history',dict(start_date=first,end_date=DAY))
        self.assertEqual(result.coverage,'partial')
        self.assertEqual(set(local.recorded_dates(self.core,self.owner,'fitness_age_history',first,DAY)),{first,PRIOR})
        self.assertEqual(local.read_exact(self.core,'fitnessage-service/fitnessage/v2/'+PRIOR,None,self.owner)['data']['fitnessAge'],26.375)
        self.assertEqual([r['calendarDate'] for r in local.fitness_history(self.core,self.owner,first,DAY)],[first,PRIOR])
    def test_latest_fitness_profile_and_trends_share_real_as_of_reader(self):
        from studio_analytics import user_profile as profile
        from studio_analytics import mcp_rich_passive as rich
        self.sdk.history=[dict(fitness(PRIOR), fitnessAge=22.916152801104626)]
        self.save('fitness_age_history',dict(start_date=PRIOR,end_date=DAY))
        with patch.object(rich,'enabled',return_value=True):
            self.assertIsNone(local.read_exact(self.core,'fitnessage-service/fitnessage/v2/'+DAY,None,self.owner))
            observed=profile.latest_fitness_observation(self.core,TODAY)
            self.assertEqual(observed['data']['calendarDate'],PRIOR)
            self.assertEqual(observed['data']['fitnessAge'],22.916152801104626)
            self.assertNotIn('components',observed['data'])
            self.assertEqual(profile.latest_fitness_age(self.core,TODAY)['years'],observed['data']['fitnessAge'])
            self.assertIsNone(profile.latest_fitness_observation(self.core,TODAY-timedelta(days=2)))
            self.assertIsNone(profile.latest_fitness_observation(self.core,TODAY+timedelta(days=1)))
            self.save('fitness_age',dict(date=DAY))
            exact=profile.latest_fitness_observation(self.core,TODAY)
            self.assertEqual(exact['data']['calendarDate'],DAY)
            self.assertIn('components',exact['data'])
            self.assertEqual(profile.latest_fitness_observation(self.core,TODAY-timedelta(days=1))['data']['calendarDate'],PRIOR)
            self.mcp.owner=None
            self.assertIsNone(profile.latest_fitness_observation(self.core,TODAY))

    def test_verified_health_formal_exact_baseline_and_sparse_date(self):
        self.save('health_status',dict(start_date=PRIOR,end_date=DAY))
        output=local.health_status(self.core,TODAY,self.owner)
        self.assertEqual(len(output['days']),56)
        self.assertEqual(output['latestFetchedAt'],output['fetchedAt'])
        self.assertEqual(output['days'][-2]['sourceCoverage'],'unknown')
        self.assertEqual(output['days'][-1]['readings']['respiration']['value'],13.125)
        self.assertEqual(output['days'][-1]['readings']['respiration']['low'],11)
        self.assertFalse(output['measuredOnly'])
        self.sdk.health=[status_row(partial=True)]
        self.assertEqual(self.save('health_status',dict(start_date=PRIOR,end_date=DAY)).state,'deferred')
        self.assertEqual(local.health_status(self.core,TODAY,self.owner)['days'][-1]['readings']['respiration']['value'],13.125)
        self.sdk.health=[]
        self.assertEqual(self.save('health_status',dict(start_date=PRIOR,end_date=DAY)).coverage,'confirmed_empty')
        self.assertEqual(local.recorded_dates(self.core,self.owner,'health_status',PRIOR,DAY),{DAY:'current'})
    def test_exact_backfill_preserves_two_recent_and_partial_row(self):
        days=[str(TODAY-timedelta(days=i)) for i in range(56)]
        self.sdk.health=[status_row(days[0],value=13.25),status_row(days[1],value=14.5)]
        self.save('health_status',dict(start_date=days[1],end_date=days[0]))
        paths=[local._path(self.core,self.owner,'health_status',d,self.dir) for d in days[:2]]
        before=[p.read_bytes() for p in paths]
        self.sdk.health=[status_row(d) for d in days[2:]]
        self.sdk.health[0]['metrics'].pop()
        self.save('health_status',dict(start_date=days[-1],end_date=days[2]))
        self.assertEqual([p.read_bytes() for p in paths],before)
        rows=local.health_status(self.core,TODAY,self.owner)['days']
        self.assertEqual(len(rows),56)
        partial={r['date']:r for r in rows}[days[2]]
        self.assertEqual(sum(v['value'] is not None for v in partial['readings'].values()),4)
        self.assertEqual(partial['sourceCoverage'],'partial')
        self.assertEqual(sum(any(v['value'] is not None for v in r['readings'].values()) for r in rows),56)
        self.assertEqual(len(self.sdk.calls),2)

    def test_formal_health_range_expands_only_on_real_older_samples(self):
        self.save('health_status',dict(start_date=PRIOR,end_date=DAY))
        older=str(TODAY-timedelta(days=60))
        self.sdk.health=[dict(calendarDate=older,outliersCount=None,metrics=[])]
        self.save('health_status',dict(start_date=older,end_date=older))
        self.assertEqual(len(local.health_status(self.core,TODAY,self.owner)['days']),56)
        self.sdk.health=[status_row(older,value=12.375)]
        self.save('health_status',dict(start_date=older,end_date=older))
        rows=local.health_status(self.core,TODAY,self.owner)['days']
        self.assertEqual(len(rows),90)
        self.assertEqual(rows[-61]['readings']['respiration']['value'],12.375)
        self.assertEqual(rows[-62]['sourceCoverage'],'unknown')
        self.assertEqual(rows[-1]['readings']['respiration']['value'],13.125)
        oldest=str(TODAY-timedelta(days=364))
        self.sdk.health=[status_row(oldest,value=12.625)]
        self.save('health_status',dict(start_date=oldest,end_date=oldest))
        rows=local.health_status(self.core,TODAY,self.owner)['days']
        self.assertEqual(len(rows),365)
        self.assertEqual(rows[0]['date'],oldest)
        self.assertEqual(rows[0]['readings']['respiration']['value'],12.625)
        self.assertEqual(rows[-61]['readings']['respiration']['value'],12.375)
        self.assertEqual(rows[-1]['readings']['respiration']['value'],13.125)
    def test_explicit_dated_empty_keeps_unknown_date_separate(self):
        self.sdk.health=[dict(calendarDate=DAY,outliersCount=None,metrics=[])]
        self.save('health_status',dict(start_date=PRIOR,end_date=DAY))
        self.assertEqual(local.recorded_dates(self.core,self.owner,'health_status',PRIOR,DAY),{DAY:'confirmed_empty'})
        self.assertIsNone(local.health_status(self.core,TODAY,self.owner))
    def test_delayed_foreign_corrupt_owner_no_overwrite(self):
        self.save('fitness_age',dict(date=DAY))
        path=local._path(self.core,self.owner,'fitness_age',DAY,self.dir)
        before=path.read_bytes()
        self.sdk.fitness=dict(fitness(),fitnessAge=22)
        result=self.save('fitness_age',dict(date=DAY),advance=False)
        self.assertEqual(result.state,'deferred');self.assertEqual(path.read_bytes(),before)
        raw=self.response('fitness_age',dict(date=DAY))
        raw['profileId']='999'
        with self.assertRaises(SourceBlocked):self.save('fitness_age',dict(date=DAY),raw=raw)
        self.assertEqual(path.read_bytes(),before)
        self.mcp.owner=('a'*64,'b'*64)
        self.assertIsNone(local.read_exact(self.core,'fitnessage-service/fitnessage/v2/'+DAY,None,self.owner))
        self.mcp.owner=self.owner
        path.write_text('broken',encoding='utf-8')
        with self.assertRaises(ValueError):self.save('fitness_age',dict(date=DAY))
        self.assertEqual(path.read_text(encoding='utf-8'),'broken')
    def test_backup_manifest_and_restore_same_owner_without_overwrite(self):
        self.save('profile_gear',dict(start=0,limit=100))
        self.save('profile_records',{})
        self.save('fitness_age',dict(date=DAY))
        self.save('health_status',dict(start_date=PRIOR,end_date=DAY))
        entries=local.backup_entries(self.dir,self.db,self.owner)
        self.assertIn(local.MANIFEST,entries)
        manifest=json.loads(entries[local.MANIFEST])
        self.assertEqual(len(manifest['files']),4)
        self.assertTrue(all(name.startswith(local.PREFIX) for name in entries))
        zipfile=self.dir/'profile.zip'
        with ZipFile(zipfile,'w') as stream:
            for name,raw in entries.items():stream.writestr(name,raw)
        target=self.dir/'restored';target.mkdir();db=target/'new.sqlite3'
        owner=(retention._ref(db),self.owner[1]);(target/retention.BIND).write_bytes(retention._binding(db,owner[1]))
        self.assertEqual(local.restore_entries(zipfile,target,db,owner),4)
        other=SimpleNamespace(ARCHIVE_PATH=db,iso_today=lambda:TODAY)
        row=local._read(other,owner,'fitness_age',DAY,target)
        self.assertEqual(row['archive'],owner[0]);self.assertEqual(row['data']['fitnessAge'],26.375)
        with self.assertRaisesRegex(ValueError,'overwrite'):local.restore_entries(zipfile,target,db,owner)
        self.assertEqual(local._read(other,owner,'fitness_age',DAY,target),row)
        foreign=self.dir/'foreign';foreign.mkdir();foreign_db=foreign/'new.sqlite3'
        foreign_owner=(retention._ref(foreign_db),'f'*64);(foreign/retention.BIND).write_bytes(retention._binding(foreign_db,foreign_owner[1]))
        with self.assertRaisesRegex(ValueError,'account'):local.restore_entries(zipfile,foreign,foreign_db,foreign_owner)
    def test_tampered_backup_never_creates_any_record(self):
        self.save('fitness_age',dict(date=DAY))
        entries=local.backup_entries(self.dir,self.db,self.owner)
        shard=next(key for key in entries if key!=local.MANIFEST)
        entries[shard]=entries[shard]+b' '
        zipfile=self.dir/'tampered.zip'
        with ZipFile(zipfile,'w') as stream:
            for name,raw in entries.items():stream.writestr(name,raw)
        target=self.dir/'target';target.mkdir();db=target/'new.sqlite3'
        owner=(retention._ref(db),self.owner[1]);(target/retention.BIND).write_bytes(retention._binding(db,owner[1]))
        with self.assertRaisesRegex(ValueError,'bytes differ'):local.restore_entries(zipfile,target,db,owner)
        core=SimpleNamespace(ARCHIVE_PATH=db,iso_today=lambda:TODAY)
        self.assertFalse(local._path(core,owner,'fitness_age',DAY,target).exists())
    def test_body_initial_year_then_recent_window_preserves_originals(self):
        from studio_analytics import mcp_profile_refresh as body
        job=next(j for j in body.jobs(self.core,self.mcp,self.mcp.current_scope) if j.key=='profile_body')
        self.mcp.tools.add('get_body_composition')
        old_day=str(TODAY-timedelta(days=364))
        self.mcp.response={'dateWeightList':[dict(calendarDate=old_day,weight=71000.25),
                                             dict(calendarDate=PRIOR,weight=70000.5,bodyFat=11.125)]}
        self.assertEqual(job.run().state,'received')
        self.assertEqual(self.mcp.calls[-1][1],dict(start_date=old_day,end_date=DAY))
        self.mcp.response={'dateWeightList':[dict(calendarDate=DAY,weight=69999.125)]}
        self.assertEqual(job.run().state,'received')
        self.assertEqual(self.mcp.calls[-1][1],dict(start_date=str(TODAY-timedelta(days=13)),end_date=DAY))
        active=body.read(self.core,self.owner,'profile_body')
        self.assertEqual({row['calendarDate'] for row in active},{old_day,PRIOR,DAY})
        self.assertEqual(active[-1]['weight'],69999.125)
        # New complete correction retains superseded original reading; no
        # inference of missing components from a different partial reading.
        self.mcp.response={'dateWeightList':[dict(calendarDate=PRIOR,weight=70001.0,bodyFat=11.5)]}
        self.assertEqual(job.run().state,'received')
        self.mcp.response={'dateWeightList':[dict(calendarDate=PRIOR,weight=70002.0)]}
        self.assertEqual(job.run().state,'received')
        retained=local._read(self.core,self.owner,local.BODY_HISTORY,directory=self.dir)['observations']
        self.assertEqual({r['weight'] for r in retained if r['calendarDate']==PRIOR},{70000.5,70001.0,70002.0})
        actual=next(r for r in body.read(self.core,self.owner,'profile_body') if r['calendarDate']==PRIOR)
        self.assertEqual(actual,dict(calendarDate=PRIOR,weight=70001.0,bodyFat=11.5))
        # Confirmed empty recent window must not erase known historical rows.
        start=str(TODAY-timedelta(days=13))
        self.mcp.response={'_studioConfirmedEmpty':True,'emptyTool':'get_body_composition',
                           'requestedStart':start,'requestedEnd':DAY}
        previous=body.read(self.core,self.owner,'profile_body')
        self.assertEqual(job.run().state,'empty')
        self.assertEqual(body.read(self.core,self.owner,'profile_body'),previous)
        self.assertIn(local.PREFIX+local.BODY_HISTORY+'.json',local.backup_entries(self.dir,self.db,self.owner))
    def test_body_empty_initial_range_and_outside_response(self):
        from studio_analytics import mcp_profile_refresh as body
        job=next(j for j in body.jobs(self.core,self.mcp,self.mcp.current_scope) if j.key=='profile_body')
        self.mcp.tools.add('get_body_composition')
        self.mcp.response={'dateWeightList':[]}
        self.assertEqual(job.run().state,'empty')
        self.assertEqual(body.read(self.core,self.owner,'profile_body'),[])
        self.mcp.response={'dateWeightList':[dict(calendarDate=str(TODAY-timedelta(days=20)),weight=70000.5)]}
        self.assertEqual(job.run().state,'deferred')
        self.assertEqual(self.mcp.calls[-1][1],dict(start_date=str(TODAY-timedelta(days=13)),end_date=DAY))
        self.assertEqual(body.read(self.core,self.owner,'profile_body'),[])
    def test_body_after_downtime_window_extends_and_retains_aged_rows(self):
        from studio_analytics import mcp_profile_refresh as body
        old_day=TODAY-timedelta(days=20)
        args=body._body_args(TODAY,{'day':str(old_day)})
        self.assertEqual(args['start_date'],str(old_day-timedelta(days=1)))
        aged=dict(calendarDate=str(TODAY-timedelta(days=365)),weight=71000.125)
        current=dict(calendarDate=DAY,weight=70000.75)
        data,retained,partial=body._body_merge({'data':[aged]},[current],TODAY)
        self.assertEqual(data,[current]);self.assertEqual(retained,[aged]);self.assertFalse(partial)
    def test_worker_single_admission_and_no_fallback(self):
        job=local.make_job(self.core,self.mcp,self.mcp.current_scope,'profile_gear')
        self.mcp.response=self.response('profile_gear',dict(start=0,limit=100))
        self.assertEqual(job.run().state,'received')
        self.assertEqual(self.mcp.calls,[(contract.TOOLS['profile_gear'][0],dict(start=0,limit=100))])
        self.mcp.error=SourceBlocked(429,'limited')
        with self.assertRaises(SourceBlocked):job.run()
        self.assertEqual(len(self.mcp.calls),2)
        self.mcp.tools=set()
        self.assertEqual(job.run().state,'deferred')
        self.assertEqual(len(self.mcp.calls),2)


if __name__=='__main__':unittest.main()
