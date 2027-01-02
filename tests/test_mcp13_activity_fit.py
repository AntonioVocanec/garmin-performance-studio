"""MCP-13 app boundaries; synthetic wire and isolated SQLite only."""
from copy import deepcopy
from datetime import datetime,timezone
import json
from unittest import TestCase
from unittest.mock import patch
from types import SimpleNamespace
import server as core
import test_mcp_activity_refresh as baseline
from mcp13_fit_fixture import START
from studio_analytics import mcp_activity_fit_companion_contract as contract
from studio_analytics.mcp_activity_details import (
    collect_fit_pages,fit_trace_rich,fit_chart,FIT_CHART_PARAMS,RICH_FIT_TOOL)
from studio_analytics.mcp_activity_refresh import (
    activity_job,_missing,_preferred_ids,read_record,read_exact,activity_completeness,NAME,SPACING,LIMIT,read_state)

TOKEN='Ab'*16
PROFILE='123'
BASE=dict(contract=contract.CONTRACT,source=contract.SOURCE,requestedActivityId='321',profileId=PROFILE)

def stamp(t):
    return datetime.fromtimestamp(START+t,timezone.utc).isoformat()

def wire(seconds=900,distance=3000,sport='running',times=None):
    if times is None:times=range(seconds+1)
    records=[[i,stamp(t),distance*t/seconds,130,3.2,3.1,150.5,150,0,82,.25,None,None,None,None] for i,t in enumerate(times)]
    sessions=[[len(records),stamp(0),stamp(seconds),sport,'generic',seconds,seconds,distance]]
    opened=dict(BASE,state='opened',token=TOKEN,offset=0,fitSizeBytes=50000,
                recordFields=[list(f) for f in contract.RECORD_FIELDS],sessionFields=[list(f) for f in contract.SESSION_FIELDS])
    pages=[]; offset=0
    for start in range(0,len(records),contract.PAGE_RECORDS):
        selected=records[start:start+contract.PAGE_RECORDS]
        last=start+len(selected)==len(records)
        stop=selected[-1][0]+1+(1 if last else 0)
        pages.append(dict(BASE,state='complete' if last else 'partial',token=TOKEN,offset=offset,
                          nextOffset=stop,fitSizeBytes=50000,records=selected,sessions=sessions if last else [],
                          recordCount=start+len(selected),sessionCount=1 if last else 0))
        offset=stop
        if last and len(selected)==contract.PAGE_RECORDS:
            # One page cannot exceed combined row cap; use a final session
            # page if the last record page exactly fills the bound.
            last_page=pages[-1]
            last_page.update(state='partial',nextOffset=stop-1,sessions=[],sessionCount=0)
            pages.append(dict(BASE,state='complete',token=TOKEN,offset=stop-1,nextOffset=stop,
                              fitSizeBytes=50000,records=[],sessions=sessions,recordCount=len(records),sessionCount=1))
    return opened,pages

def collected(opened,pages):
    pending=iter([opened,*pages]);seen=[]
    def invoke(args):
        seen.append(args);return next(pending)
    return collect_fit_pages(invoke,'321'),seen

def validation(raw,seconds=900,distance=3000,sport='running'):
    row={'id':'321','type':sport,'isRun':sport=='running','durationSeconds':seconds,'distanceMeters':distance}
    summary={'startTimeGMT':stamp(0),'elapsedDuration':seconds}
    return fit_trace_rich(row,summary,raw)


class FitWire(TestCase):
    def indoor(self):
        raw,_=collected(*wire(sport='cycling'))
        raw['sessions'][0][2]=stamp(0)
        raw['sessions'][0][4]='indoor_cycling'
        raw['sessions'][0][5:7]=[900.212,900.212]
        row=dict(id='321',type='indoor_cycling',isRun=False,durationSeconds=900.21201,distanceMeters=3000.0001)
        summary=dict(startTimeGMT=stamp(0),elapsedDuration=900.212,duration=900.212,distance=3000)
        return row,summary,raw

    def test_indoor_bike_repeated_start_uses_independent_session_time_and_exact_samples(self):
        row,summary,raw=self.indoor()
        trace=fit_trace_rich(row,summary,raw)
        self.assertEqual(trace['sessionTimestampGmt'],START)
        self.assertAlmostEqual(trace['endGmt'],START+900.212)
        self.assertEqual(trace['sessions'][0]['endGmt'],trace['endGmt'])
        self.assertEqual([s[0] for s in trace['samples']],[START+i for i in range(901)])
        self.assertEqual(trace['samples'][-1][1],3000)
        self.assertTrue(fit_chart(trace,'321',FIT_CHART_PARAMS,validate_only=True))

    def test_indoor_bike_clock_exception_rejects_mismatches_and_any_other_sport(self):
        for edit in (
            lambda a,b,r:a.update(type='cycling'),
            lambda a,b,r:a.update(type='road_biking'),
            lambda a,b,r:a.update(distanceMeters=2999.9),
            lambda a,b,r:a.update(durationSeconds=900.1),
            lambda a,b,r:b.update(startTimeGMT=stamp(1)),
            lambda a,b,r:b.update(duration=900.1),
            lambda a,b,r:b.update(elapsedDuration=900.1),
            lambda a,b,r:b.update(distance=3000.2),
            lambda a,b,r:r['records'][150].__setitem__(1,stamp(149)),
            lambda a,b,r:r['records'][-1].__setitem__(2,2999.9),
            lambda a,b,r:r['sessions'][0].__setitem__(2,stamp(1)),
            lambda a,b,r:r['sessions'][0].__setitem__(3,'running'),
            lambda a,b,r:r['sessions'][0].__setitem__(4,'generic'),
            lambda a,b,r:r['sessions'][0].__setitem__(6,890),
            lambda a,b,r:r['sessions'][0].__setitem__(7,None),
        ):
            row,summary,raw=self.indoor()
            edit(row,summary,raw)
            with self.assertRaises(ValueError):fit_trace_rich(row,summary,raw)
        row,summary,raw=self.indoor()
        raw['records']=raw['records'][:-2]
        raw['recordCount']=len(raw['records'])
        raw['records'][-1][2]=3000
        with self.assertRaises(ValueError):fit_trace_rich(row,summary,raw)

    def test_exact_unpaused_run_with_short_unsampled_tail(self):
        from studio_analytics.run_insights_fit import pulse_zones, projection
        raw,_=collected(*wire())
        raw['sessions'][0][2]=stamp(0)
        raw['sessions'][0][5:7]=[901.057,901.057]
        row=dict(id='321',date=stamp(0)[:10],type='running',isRun=True,durationSeconds=901.05701,distanceMeters=3000.0001)
        summary=dict(startTimeGMT=stamp(0),startTimeLocal=stamp(0),elapsedDuration=901.057,duration=901.057,distance=3000)
        trace=fit_trace_rich(row,summary,raw)
        self.assertEqual(trace['sessionTimestampGmt'],START)
        self.assertAlmostEqual(trace['endGmt'],START+901.057)
        self.assertEqual(trace['sessions'][0]['endGmt'],trace['endGmt'])
        self.assertEqual([s[0] for s in trace['samples']],[START+i for i in range(901)])
        self.assertTrue(fit_chart(trace,'321',FIT_CHART_PARAMS,validate_only=True))
        source=dict(fitTrace=trace,summaryDTO=summary,attempts={k:dict(state='verified') for k in ('summary','fit')})
        self.assertEqual(sum(pulse_zones(row,source,[95,110,125,140,165])),900)
        bins,km,_,_=projection(row,source,need_bins=True,need_km=True,need_hill=False)
        self.assertTrue(bins)
        self.assertEqual(len(km),3)

    def test_unsampled_tail_needs_exact_clock_distance_and_continuity(self):
        raw,_=collected(*wire())
        raw['sessions'][0][2]=stamp(0)
        raw['sessions'][0][5:7]=[901.057,901.057]
        row=dict(id='321',date=stamp(0)[:10],type='running',isRun=True,durationSeconds=901.057,distanceMeters=3000)
        summary=dict(startTimeGMT=stamp(0),elapsedDuration=901.057,duration=901.057,distance=3000)
        for edit in (
            lambda r,s,a:r['records'][0].__setitem__(1,stamp(-1)),
            lambda r,s,a:r['records'][300].__setitem__(1,stamp(299)),
            lambda r,s,a:r['records'][-1].__setitem__(2,2999.9),
            lambda r,s,a:r['records'][-1].__setitem__(2,None),
            lambda r,s,a:r['sessions'][0].__setitem__(6,901),
            lambda r,s,a:s.update(startTimeGMT=stamp(1)),
            lambda r,s,a:s.update(elapsedDuration=901),
            lambda r,s,a:s.update(duration=901),
            lambda r,s,a:s.pop('distance'),
            lambda r,s,a:s.update(distance=2999.9),
            lambda r,s,a:a.update(durationSeconds=901),
            lambda r,s,a:a.update(distanceMeters=2999.9),
        ):
            altered=deepcopy(raw);dto=dict(summary);run=dict(row)
            edit(altered,dto,run)
            with self.assertRaises(ValueError):fit_trace_rich(run,dto,altered)
        for seconds,accepted in ((901.001,True),(901.999,True),(902,False),(902.01,False),(898.943,False)):
            raw['sessions'][0][5:7]=[seconds,seconds]
            row['durationSeconds']=summary['elapsedDuration']=summary['duration']=seconds
            if accepted:
                self.assertAlmostEqual(fit_trace_rich(row,summary,raw)['endGmt'],START+seconds)
            else:
                with self.assertRaises(ValueError):fit_trace_rich(row,summary,raw)

    def test_repeated_start_stamp_requires_independent_running_bounds(self):
        raw,_=collected(*wire())
        raw['sessions'][0][2]=stamp(0)
        raw['sessions'][0][5]=900.55
        trace=validation(raw)
        self.assertEqual(trace['sessionTimestampGmt'],START)
        self.assertEqual(trace['endGmt'],START+900)
        self.assertEqual(trace['sessions'][0]['elapsedSeconds'],900.55)
        self.assertTrue(fit_chart(trace,'321',FIT_CHART_PARAMS,validate_only=True))
        for edit in (
            lambda r:r['records'][0].__setitem__(1,stamp(3)),
            lambda r:r['records'][-1].__setitem__(2,None),
            lambda r:r['records'][-1].__setitem__(1,stamp(897)),
            lambda r:r['records'][-1].__setitem__(2,2800),
            lambda r:r['sessions'][0].__setitem__(1,stamp(2)),
            lambda r:r['sessions'][0].__setitem__(2,stamp(3)),
            lambda r:r['sessions'][0].__setitem__(6,850),
            lambda r:r['sessions'][0].__setitem__(7,2800),
        ):
            altered=deepcopy(raw);edit(altered)
            with self.assertRaises(ValueError):validation(altered)
        raw['sessions'][0][3]='cycling'
        with self.assertRaises(ValueError):validation(raw,sport='cycling')

    def test_all_received_points_exact_units_and_clock(self):
        for minutes in (30,60,80,90,120,240,360,720):
            with self.subTest(minutes=minutes):
                seconds=minutes*60
                original,pages=wire(seconds,seconds*3)
                raw,calls=collected(original,pages)
                self.assertEqual(raw['recordCount'],seconds+1)
                self.assertEqual(calls[0],{'activity_id':'321'})
                self.assertTrue(all(c['token']==TOKEN and c['offset']==p['offset'] for c,p in zip(calls[1:],pages)))
                trace=validation(raw,seconds,seconds*3)
                self.assertEqual(len(trace['samples']),seconds+1)
                self.assertEqual(trace['samples'][-1][0],START+seconds)
                self.assertEqual(trace['samples'][0][trace['fields'].index('power')+1],0)
                self.assertEqual(trace['samples'][0][trace['fields'].index('enhancedSpeed')+1],3.2)
                self.assertEqual(trace['samples'][0][trace['fields'].index('speed')+1],3.1)
                chart=fit_chart(trace,'321',FIT_CHART_PARAMS)
                self.assertEqual(chart['selectedRecordCount'],seconds+1)
                self.assertEqual(len(chart['activityDetailMetrics']),seconds+1)
                self.assertEqual(chart['activityDetailMetrics'][-1]['metrics'][0],START+seconds)
                speed_index=next(d['metricsIndex'] for d in chart['metricDescriptors'] if d['key']=='speed')
                self.assertEqual(chart['activityDetailMetrics'][0]['metrics'][speed_index],3.2)

    def test_repeated_or_malformed_page_wrong_owner_or_count_rejected(self):
        original,pages=wire(3600,10800)
        cases=[
            ('offset',lambda a,b:b[1].update(offset=0)),
            ('token',lambda a,b:b[1].update(token='Z'*32)),
            ('owner',lambda a,b:b[1].update(profileId='321')),
            ('activity',lambda a,b:b[1].update(requestedActivityId='322')),
            ('size',lambda a,b:b[1].update(fitSizeBytes=50001)),
            ('count',lambda a,b:b[1].update(recordCount=0)),
            ('duplicate',lambda a,b:b[1]['records'][1].__setitem__(0,b[1]['records'][0][0])),
            ('units',lambda a,b:a['recordFields'][1].__setitem__(1,'km')),
            ('partial_empty',lambda a,b:b[1].update(state='empty')),
        ]
        for name,edit in cases:
            with self.subTest(case=name):
                a,b=deepcopy(original),deepcopy(pages);edit(a,b)
                with self.assertRaises(ValueError):collected(a,b)
        # Proven interruption prior to next local cursor request never
        # constructs a full measurement or another opening request.
        calls=[]
        data=iter([original,pages[0],None])
        result=collect_fit_pages(lambda args:(calls.append(args),next(data))[1],'321')
        self.assertIsNone(result);self.assertEqual(sum('token' not in args for args in calls),1)

    def test_source_duplicates_distinct_indices_preserved_pause_and_corruption(self):
        original,pages=wire(9,27,times=(0,1,1,3,7,9))
        raw,_=collected(original,pages)
        trace=validation(raw,9,27)
        self.assertEqual([x[0]-START for x in trace['samples']],[0,1,1,3,7,9])
        self.assertEqual(len(fit_chart(trace,'321',FIT_CHART_PARAMS)['activityDetailMetrics']),6)
        for edit in (
            lambda r:r['records'][2].__setitem__(1,stamp(-5)),
            lambda r:r['records'][2].__setitem__(2,50000),
            lambda r:r['records'][2].__setitem__(3,float('nan')),
            lambda r:r['sessions'][0].__setitem__(5,10000),
            lambda r:r['sessions'][0].__setitem__(3,'cycling'),
            lambda r:r.update(sessionCount=2),
        ):
            corrupt=deepcopy(raw);edit(corrupt)
            with self.assertRaises(ValueError):validation(corrupt,9,27)
        bad=deepcopy(trace);bad['sessions'][0]['messageIndex']=bad['messageIndices'][0]
        self.assertIsNone(fit_chart(bad,'321',FIT_CHART_PARAMS))
        self.assertIsNone(fit_chart(bad,'321',FIT_CHART_PARAMS,validate_only=True))

    def test_legacy_trace_no_resampling(self):
        trace=dict(version=1,source=contract.SOURCE,startGmt=START,endGmt=START+1499,
                   fields=['heartRate'],samples=[[START+i,140] for i in range(1500)])
        chart=fit_chart(trace,'321',FIT_CHART_PARAMS)
        self.assertEqual(len(chart['activityDetailMetrics']),1500)
        self.assertTrue(fit_chart(trace,'321',FIT_CHART_PARAMS,validate_only=True))


class FitWorker(TestCase):
    setUp=baseline.Activity.setUp
    job=baseline.Activity.job
    run_slot=baseline.Activity.run_slot
    row=baseline.Activity.row

    def test_indoor_ride_with_repeated_start_completes_and_reopens_without_provider(self):
        self.mcp.raw['get_activities']['activities'][0].update(type='indoor_cycling',duration_seconds=900.212)
        self.mcp.raw['get_activity'].update(type='indoor_cycling',duration_seconds=900.212,elapsed_duration_seconds=900.212)
        opened,pages=wire(sport='cycling')
        session=pages[-1]['sessions'][0]
        session[2]=stamp(0)
        session[4:7]=['indoor_cycling',900.212,900.212]
        self.enable(opened,pages)
        for _ in range(6):self.run_slot()
        row=self.row()
        calls=list(self.mcp.calls)
        self.assertNotIn('get_activity_typed_splits',calls)
        entry=read_record(core,'321',self.scope)
        self.assertEqual(entry['attempts']['fit']['state'],'verified')
        self.assertEqual(len(entry['splits']),3)
        chart=read_exact(core,'activity-service/activity/321/details',FIT_CHART_PARAMS,self.scope)
        self.assertEqual(len(chart['data']['activityDetailMetrics']),901)
        self.assertEqual(self.mcp.calls,calls)
        self.clock.advance(7*3600)
        self.assertNotIn('fit',_missing(row,self.store.read(row),self.scope,self.clock.wall,self.mcp.tools))
        self.assertEqual(sum('token' not in args for args in self.rich_calls),1)

    def test_new_run_progresses_from_laps_to_dynamics_without_extra_download(self):
        from studio_analytics import run_insights_api, run_insights_catalog
        opened,pages=wire()
        for page in pages:
            for record in page['records']:
                record[-4:]=[1120.,262.,70.,6.25]
        self.enable(opened,pages)
        def view():
            row=run_insights_catalog._rows(core)[0]
            return run_insights_api.one(row,self.store,self.scope,{'account':self.scope[1]})
        for _ in range(3):self.run_slot()
        before=view()
        self.assertEqual(len(before['laps']),3)
        self.assertFalse(before['bins'])
        for _ in range(5):self.run_slot()
        calls=list(self.mcp.calls)
        result=view()
        self.assertEqual(len(result['bins']),60)
        self.assertEqual(result['cadenceUnit'],'rpm')
        self.assertEqual(result['bins'][1][2:5],[130,3.2,0])
        self.assertEqual(len(result['km']),3)
        self.assertEqual([result['km'][0][k] for k in ('cadenceSpm','strideLength','groundContactTime',
                                                     'verticalOscillation','verticalRatio')],
                         [164.5,1.12,262,7,6.25])
        self.assertEqual(result['laps'],before['laps'])
        self.assertEqual(calls,self.mcp.calls)
        self.assertEqual(sum('token' not in c for c in self.rich_calls),1)
        self.assertNotIn('fit',list(_missing(self.row(),self.store.read(self.row()),self.scope,self.clock.wall,self.mcp.tools)))

    def enable(self,opened,pages):
        self.mcp.tools.add(RICH_FIT_TOOL)
        old=self.mcp.read_bound
        items=iter([opened,*pages]);calls=self.rich_calls=[]
        def read(tool,args,scope):
            if tool!=RICH_FIT_TOOL:return old(tool,args,scope)
            self.assertTrue(self.mcp.permitted);self.assertEqual(scope,self.scope)
            self.mcp.calls.append(tool);calls.append(deepcopy(args))
            return deepcopy(next(items))
        self.mcp.read_bound=read

    def long_activity(self,seconds=5400,distance=16200):
        self.mcp.raw['get_activities']['activities'][0].update(distance_meters=distance,duration_seconds=seconds)
        self.mcp.raw['get_activity'].update(distance_meters=distance,duration_seconds=seconds,elapsed_duration_seconds=seconds,has_splits=False,lap_count=0)
        self.enable(*wire(seconds,distance))

    def test_long_fit_worker_one_cadence_reservation_persist_and_passive_read(self):
        self.long_activity()
        self.assertEqual(self.run_slot().state,'received')  # catalogue, visible now
        self.assertEqual(self.run_slot().state,'received')  # verified summary
        row=self.row()
        before=activity_completeness(row,self.store.read(row),self.scope,self.mcp.tools)
        self.assertFalse(before['complete']);self.assertEqual(before['stages']['fit'],'missing')
        self.assertIn('fit',list(_missing(row,self.store.read(row),self.scope,self.clock.wall,self.mcp.tools)))
        self.assertEqual(self.run_slot().state,'received')  # one source admission for full original
        ledger=read_state(self.store.folder,NAME)
        self.assertEqual(ledger['used'],3);self.assertEqual(ledger['notBefore']-self.clock.wall+600,SPACING)
        self.assertEqual(sum('token' not in c for c in self.rich_calls),1)
        self.assertGreater(len(self.rich_calls),2)
        entry=read_record(core,'321',self.scope);trace=entry['fitTrace']
        self.assertEqual(len(trace['samples']),5401)
        self.assertEqual(entry['attempts']['fit']['state'],'verified')
        self.assertEqual(entry['attempts']['fit']['contract'],contract.CONTRACT)
        path='activity-service/activity/321/details'
        calls=len(self.mcp.calls);original=self.store.path(row,'metrics').read_bytes()
        reply=read_exact(core,path,FIT_CHART_PARAMS,self.scope)
        self.assertEqual(len(reply['data']['activityDetailMetrics']),5401)
        self.assertIsNone(read_exact(core,path,FIT_CHART_PARAMS,(self.scope[0],'a'*64)))
        self.assertEqual(len(self.mcp.calls),calls)
        self.assertEqual(original,self.store.path(row,'metrics').read_bytes())
        completeness=activity_completeness(row,self.store.read(row),self.scope,self.mcp.tools)
        self.assertEqual(completeness['measuredRecords'],5401);self.assertEqual(completeness['stages']['fit'],'verified')
        self.assertEqual(completeness['metrics']['cadence'],'verified_series')
        self.assertEqual(completeness['stages']['splits'],'not_applicable')
        for _ in range(3):self.run_slot()
        self.assertEqual(sum('token' not in c for c in self.rich_calls),1)

    def test_confirmed_empty_fit_terminal_and_invalid_page_does_not_store(self):
        self.mcp.raw['get_activity'].update(has_splits=False,lap_count=0)
        empty=dict(BASE,state='empty')
        self.enable(empty,[])
        self.run_slot();self.run_slot();self.assertEqual(self.run_slot().state,'empty')
        entry=read_record(core,'321',self.scope)
        self.assertEqual(entry['attempts']['fit']['state'],'confirmed-absent');self.assertNotIn('fitTrace',entry)
        self.assertNotIn('fit',list(_missing(self.row(),self.store.read(self.row()),self.scope,self.clock.wall+7*3600,self.mcp.tools)))

    def test_invalid_page_marks_bounded_without_trace_preserving_other_data(self):
        self.mcp.raw['get_activity'].update(has_splits=False,lap_count=0)
        opened,pages=wire();pages[0]['token']='Z'*32
        self.enable(opened,pages)
        self.run_slot();self.run_slot()
        before=deepcopy(read_record(core,'321',self.scope)['summaryDTO'])
        self.assertEqual(self.run_slot().state,'deferred')
        entry=read_record(core,'321',self.scope)
        self.assertNotIn('fitTrace',entry);self.assertEqual(entry['summaryDTO'],before)
        self.assertEqual(entry['attempts']['fit']['state'],'bounded')
        self.assertEqual(entry['attempts']['fit']['reason'],'invalid_page_contract')
        self.assertNotIn('fit',list(_missing(self.row(),self.store.read(self.row()),self.scope,self.clock.wall+7*3600,self.mcp.tools)))

    def test_legacy_km_not_complete_original_and_hint_list_bounded(self):
        self.mcp.raw['get_activity'].update(has_splits=False,lap_count=0)
        self.enable(*wire());self.run_slot();self.run_slot()
        self.store.update(self.row(),km=[{'km':1,'pulse':128}])
        self.assertIn('fit',list(_missing(self.row(),self.store.read(self.row()),self.scope,self.clock.wall,self.mcp.tools)))
        self.run_slot()
        self.assertEqual(self.store.read(self.row())['km'],[{'km':1,'pulse':128}])
        self.assertEqual(len(read_record(core,'321',self.scope)['fitTrace']['samples']),901)
        self.assertEqual(_preferred_ids(lambda:['99','99','0','x',True,'321']),('99','321'))
        self.assertEqual(_preferred_ids(lambda:'321'),('321',))
        self.assertEqual(_preferred_ids(lambda:123),('123',))
        self.assertEqual(len(_preferred_ids(lambda:[str(i) for i in range(1,100)])),20)

    def test_long_fit_normal_activity_api_keeps_all_points_no_provider(self):
        import app
        from fastapi.testclient import TestClient
        from garmin_mcp_source import GarminMcp
        from studio_analytics.mcp_activity_refresh import covered_exact
        self.long_activity()
        self.run_slot();self.run_slot();self.run_slot()
        actual=GarminMcp();owner=[self.scope]
        actual.configure(self.folder/'guard-local.json',lambda:owner[0],
                         local_loader=lambda p,a,s:read_exact(core,p,a,s),
                         local_covered=lambda p,a:covered_exact(core,p,a))
        calls=len(self.mcp.calls);prior=core.safe_call
        def passive(p,args=None,force=False):
            if p.endswith('/workouts'):return {'ok':False,'status':503}
            return prior(p,args,force)
        with patch.object(core.garmin_mcp_source,'client',actual),patch.object(core,'_cached_snapshot',return_value=None), \
                patch.object(core,'_get_garmin_connect_client',side_effect=AssertionError('Native not allowed')), \
                patch.object(core,'safe_call',side_effect=passive),patch.object(core,'safe_garmin_activity_gear_call',return_value={'ok':False}):
            response=TestClient(app.app).get('/api/activities/321')
            self.assertEqual(response.status_code,200)
            detail=response.json()['detail'];self.assertEqual(len(detail['trace']),5401)
            self.assertEqual(detail['trace'][-1]['elapsedSeconds'],5400)
            self.assertEqual(detail['trace'][0]['powerWatts'],0)
        self.assertEqual(len(self.mcp.calls),calls)

    def test_multiple_summaries_before_details_and_visible_hint_only_local(self):
        raw=self.mcp.raw['get_activities']
        raw['activities'].append(dict(raw['activities'][0],id=322))
        raw['count']=2
        self.mcp.raw['get_activity'].update(has_splits=False,lap_count=0)
        calls=[]
        def read(tool,args,scope):
            self.assertTrue(self.mcp.permitted);self.assertEqual(scope,self.scope)
            calls.append((tool,args.copy()))
            if tool=='get_activities':return deepcopy(raw)
            response=deepcopy(self.mcp.raw[tool])
            if tool=='get_activity':response['id']=int(args['activity_id'])
            return response
        self.mcp.read_bound=read
        def tick(hint):
            out=activity_job(core,self.mcp,self.mcp.current_scope,self.history,clock=lambda:self.clock.wall,
                             monotonic=lambda:self.clock.elapsed,interest=lambda:hint).run()
            self.clock.advance(600);return out
        tick(['999','321']);tick(['999','321']);tick(['999','321'])
        self.assertEqual(calls[:3],[('get_activities',{'start':0,'limit':20}),
                                    ('get_activity',{'activity_id':'321'}),
                                    ('get_activity',{'activity_id':'322'})])
        tick(['999','321']);tick(['999','321'])
        self.assertEqual(calls[3],('get_activities',{'start':0,'limit':20}))
        self.assertEqual(calls[4],('get_activity_gear',{'activity_id':'321'}))
        self.assertNotIn('999',[args.get('activity_id') for _,args in calls])

    def test_original_download_time_and_local_completion_time_separate(self):
        from studio_analytics.health import instant
        self.mcp.raw['get_activity'].update(has_splits=False,lap_count=0)
        self.enable(*wire())
        old=self.mcp.read_bound
        def read(tool,args,scope):
            result=old(tool,args,scope)
            if tool==RICH_FIT_TOOL and 'token' in args:self.clock.advance(2)
            return result
        self.mcp.read_bound=read
        self.run_slot();self.run_slot();self.run_slot()
        stage=read_record(core,'321',self.scope)['attempts']['fit']
        self.assertLess(instant(stage['fetchedAt']),instant(stage['completedAt']))
        self.assertEqual((instant(stage['completedAt'])-instant(stage['fetchedAt'])).total_seconds(),2)

    def test_uncertain_continuation_does_not_save_or_retry_immediately(self):
        from garmin_mcp_source import SourceBlocked
        self.mcp.raw['get_activity'].update(has_splits=False,lap_count=0)
        self.enable(*wire())
        old=self.mcp.read_bound
        def read(tool,args,scope):
            if tool==RICH_FIT_TOOL and 'token' in args:raise SourceBlocked(504,'uncertain')
            return old(tool,args,scope)
        self.mcp.read_bound=read
        self.run_slot();self.run_slot()
        with self.assertRaises(SourceBlocked):self.job().run()
        entry=read_record(core,'321',self.scope)
        self.assertNotIn('fitTrace',entry);self.assertNotIn('fit',entry['attempts'])
        self.assertEqual(self.job().run().state,'deferred')
        self.assertEqual(sum('token' not in args for args in self.rich_calls),1)
