import unittest
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from threading import Event
from unittest.mock import Mock
from studio_analytics.run_review import watch, execution
from studio_analytics.run_repeats import instructions, resolve, series, comparison, fuel, recovery
from studio_analytics.run_section_sources import SectionReader


def steps(unit='DISTANCE',n=400,rest=60):
    return [dict(steps=[
        dict(durationType=unit,durationValue=n,intensity='ACTIVE',notes='4:00/km'),
        dict(durationType='TIME',durationValue=rest,intensity='REST'),
        dict(durationType='REPEAT_UNTIL_STEPS_CMPLT',durationValue=0,targetValue=3)])]


def laps(n=400):
    result=[]
    for i in range(3):
        result.extend([dict(kind='active',seconds=96,pace=239+i,pulse=148+i*2,startMeters=i*n,endMeters=(i+1)*n),
                       dict(kind='recovery',seconds=60,pace=None,pulse=None,startMeters=(i+1)*n,endMeters=(i+1)*n)])
    return result


class Repeats(unittest.TestCase):
    def test_history_repair_binds_date_and_only_reads_missing_source(self):
        from studio_analytics.run_review import prior_source
        from studio_analytics.run_repeats import read_series
        run=dict(id='1',date='2026-01-02',type='running',intent='intervals')
        anchor=dict(run,id='2',date='2026-01-05')
        report=dict(anchor=anchor,candidates=[run])
        reader=SectionReader(Mock(return_value=dict(ok=False,status=429,retryAfter=5)),
                             lambda key:dict(workouts=('plan',None),chart=('pulse',{})))
        rows=laps()
        self.assertTrue(resolve(rows,instructions(steps(),'2')))
        current=series(rows)
        old=read_series(reader,run,laps(),reference=current,with_recovery=True,remember=True)
        token=old['snapshot']
        self.assertEqual(old['chartState'],'skipped')
        reader.read.reset_mock()
        for which,part in [('1','pulse'),('2','plan'),('3','plan')]:
            self.assertIsNone(prior_source(reader,report,current,which,token,part))
        reader.read.assert_not_called()
        failed=prior_source(reader,report,current,'1',token,'plan')
        self.assertEqual((failed['state'],failed['retryAfter']),('limited',5))
        reader.read.reset_mock()
        reader.read.return_value=dict(ok=True,data=steps())
        restored=prior_source(reader,report,current,'1',token,'plan')['row']
        reader.read.assert_called_once_with('plan',None,True)
        self.assertEqual((restored['match'],restored['chartState']),('same','skipped'))
        reader.read.reset_mock()
        reader.read.return_value=dict(ok=False,status=504)
        self.assertEqual(prior_source(reader,report,current,'1',restored['snapshot'],'pulse')['state'],'timeout')
        reader.read.assert_called_once_with('pulse',{},True)
        self.assertIsNone(prior_source(reader,dict(report,anchor=run),current,'1',token,'plan'))

    def test_second_diary_identity_and_zero_are_kept(self):
        a=dict(date='2026-01-04',complete=True,entries=1,carbs=0)
        b=dict(a,date='2026-01-03',complete=False)
        food=fuel(dict(food=[a,b]))
        self.assertEqual((food['secondDay'],food['secondGrams'],food['grams'],food['two']),('2026-01-03',None,0,None))

    def test_timed_repeats_keep_actual_distances(self):
        work=laps()
        work[0]['endMeters']=320
        self.assertTrue(resolve(work,instructions(steps('TIME',96),'1')))
        s=series(work)
        self.assertEqual(s['work'][0]['meters'],320)
        self.assertEqual(s['trends'][0]['pulse'],4)
        self.assertEqual(s['trends'][0]['pace'],2)
        self.assertEqual(comparison(s,s),'same')

    def test_distance_series_and_noninterchangeable_rests(self):
        for distance in (200,400,600,800):
            work=laps(distance)
            self.assertTrue(resolve(work,instructions(steps(n=distance),'1')))
            s=series(work)
            self.assertTrue(s['trends'][0]['similarPulse'])
            self.assertEqual(s['work'][1]['target'],240)
            for x in work:
                if x['kind']=='recovery':x['seconds']=90
            self.assertFalse(resolve(laps(distance),instructions(steps(n=distance,rest=90),'1')))
            self.assertTrue(resolve(work,instructions(steps(n=distance,rest=90),'1')))
            self.assertEqual(comparison(s,series(work)),'different')
            self.assertEqual(comparison(s,series(laps(distance))),'unverified')

    def test_distinct_goals_not_pooled_and_unknown_pulse(self):
        work=laps()
        plan=instructions(steps(),'1')
        plan[2]=('active','DISTANCE',400,280)
        work[0]['pulse']=None
        self.assertTrue(resolve(work,plan))
        g=series(work)['trends'][0]
        self.assertEqual(g['numbers'],[1,3])
        self.assertIsNone(g['pulse'])
        self.assertFalse(g['similarPulse'])
        self.assertFalse(resolve(laps(),plan[:-1]))
        self.assertEqual(instructions([dict(steps=steps()[0]['steps'],activityId='2')],'1'),[])

    def test_drop_requires_measured_edges_and_food_is_not_imputed(self):
        sample=[SimpleNamespace(time=t,hr=h) for t,h in [(0,150),(5,152),(55,131),(60,129)]]
        self.assertEqual(recovery(sample,0,60),21)
        self.assertIsNone(recovery(sample[1:],0,60))
        self.assertIsNone(recovery(sample,0,15))
        item={'complete':True,'entries':1,'carbs':0}
        self.assertEqual(fuel({'food':[item]})['grams'],0)
        for replace in ({'estimated':True},{'complete':False},{'entries':0}):
            self.assertIsNone(fuel({'food':[{**item,**replace}]})['grams'])

    def test_standing_rest_and_distinct_source_states(self):
        raw=dict(activityId=1,splits=[dict(type='INTERVAL_'+kind,distance=n,duration=60,
            startTimeGMT=f'2025-01-01T10:0{i}:00',endTimeGMT=f'2025-01-01T10:0{i+1}:00')
            for i,(kind,n) in enumerate([('ACTIVE',200),('REST',0),('ACTIVE',200)])])
        anchor=dict(id='1',distanceMeters=400,durationSeconds=180)
        self.assertIsNone(execution(raw,anchor,[])[1]['pace'])
        for status,data in [('ready',dict(ok=True,data=raw)),('unavailable',dict(ok=False)),
                            ('partial',dict(ok=True,data=raw,partial=True)),('none',dict(ok=True,data=dict(raw,splits=[]))),
                            ('identity',dict(ok=True,data=dict(raw,activityId=2))),('stale',dict(ok=True,freshness='stale'))]:
            core=SimpleNamespace(run_intervals=lambda i:data)
            self.assertEqual(watch(core,anchor,[])[1],status)
        self.assertEqual(watch(SimpleNamespace(run_intervals=lambda i:dict(ok=True,data=raw)),
                               dict(anchor,distanceMeters=666),[])[1],'totals')

    def test_concurrent_reads_share_one_reduced_trace(self):
        reader=SectionReader(None,None)
        entered,release=Event(),Event()
        def fetch(r):
            entered.set()
            release.wait(5)
            return {'legs':(1,)}
        reader._fetch=Mock(side_effect=fetch)
        with ThreadPoolExecutor(4) as pool:
            jobs=[pool.submit(reader.load,{'id':'1'}) for _ in range(4)]
            self.assertTrue(entered.wait(5))
            release.set()
            self.assertEqual([x.result()['legs'] for x in jobs],[(1,)]*4)
        reader._fetch.assert_called_once()

    def test_halves_and_first_sustained_miss_by_task(self):
        from studio_analytics.run_repeats import pattern
        group=[dict(number=i*2+1,meters=400,pace=p,pulse=141+i,target=240)
               for i,p in enumerate((239,247,240,240,246,247,251))]
        stats=pattern(group)
        self.assertEqual(stats['half'],3)
        self.assertEqual(stats['first']['pace'],240)
        self.assertEqual(stats['last']['pace'],247)
        self.assertEqual(stats['streaks'][0]['count'],1)
        self.assertEqual(stats['streaks'][1],dict(start=9,end=13,count=3,band='slow'))
        self.assertAlmostEqual(group[-1]['secondsOff'],4.4)

    def test_links_need_same_task_both_sides_without_rest(self):
        from studio_analytics.run_repeats import transitions
        work=[dict(number=i,rest=None,planned=400,unit='DISTANCE',target=p,pace=p-3,
                   startHR=140,endHR=141,pulse=141) for i,p in enumerate((230,260,230,260),1)]
        self.assertEqual(len(transitions(work)),1)
        for k,v in [('rest',60),('planned',500),('target',None)]:
            copy=[dict(x) for x in work]
            copy[0][k]=v
            self.assertEqual(transitions(copy),[])

    def test_two_days_never_impute_missing_or_estimated(self):
        f=dict(complete=True,entries=1,estimated=False,carbs=100)
        self.assertEqual(fuel(dict(food=[f,f]))['two'],200)
        for food in [[f],[f,dict(f,estimated=True)],[dict(f,complete=False),f]]:
            self.assertIsNone(fuel(dict(food=food))['two'])
        self.assertIsNone(fuel(dict(food=[f],retained=['hrv'],hrv=51))['hrv'])

    def test_checkpoints_do_not_cross_lap_or_watch_pause(self):
        from studio_analytics.run_repeats import checkpoint
        row=dict(_from=100,_to=160,seconds=60)
        points=[SimpleNamespace(time=t,hr=v) for t,v in ((124,145),(127,149),(127,149),(130,230),(155,150),(159,154),(160,199))]
        self.assertEqual(checkpoint(points,row,30),147)
        self.assertEqual(checkpoint(points,row,60),152)
        self.assertIsNone(checkpoint(points,dict(row,_to=165),30))
        self.assertIsNone(checkpoint(points,dict(row,seconds=59),60))
        self.assertIsNone(checkpoint(points[1:],row,30))
        self.assertIsNone(checkpoint(points,dict(row,_to=159),60))

    def test_selective_source_retries_hold_other_data_and_reject_wrong_identity(self):
        from studio_analytics.run_repeats import read_series,repeat_source
        from unittest.mock import patch
        run=dict(id='1',date='2025-01-03',intent='intervals')
        reader=SectionReader(Mock(),lambda key:dict(workouts=('plan',None),chart=('pulse',{})))
        rows=laps()
        for i,row in enumerate(rows):
            row.update(_from=i*100,_to=i*100+row['seconds'])
        reader.read.side_effect=[dict(ok=False),dict(ok=True,data={'activityId':'1'})]
        samples=[SimpleNamespace(time=t,hr=150) for t in (25,29)]
        with patch('studio_analytics.run_repeats._chart_points',return_value=samples):
            initial=read_series(reader,run,rows,with_recovery=True,remember=True)
        token=initial['snapshot']
        self.assertEqual(initial['planState'],'unavailable')
        self.assertEqual(initial['work'][0]['hr30'],150)
        for key in ('id','date','intent'):
            self.assertIsNone(repeat_source(reader,dict(run,**{key:'invalid'}),token,'plan'))
        reader.read.reset_mock()
        reader.read.side_effect=[dict(ok=True,data=steps())]
        new=repeat_source(reader,run,token,'plan')
        reader.read.assert_called_once_with('plan',None,True)
        self.assertEqual(new['series']['work'][0]['hr30'],150)
        self.assertEqual(new['actual'][0]['target'],240)
        self.assertNotIn('_from',new['actual'][0])
        token=new['series']['snapshot']
        reader.read.reset_mock()
        reader.read.side_effect=[dict(ok=True,data={'activityId':'1'})]
        with patch('studio_analytics.run_repeats._chart_points',return_value=[SimpleNamespace(time=t,hr=155) for t in (25,29)]):
            updated=repeat_source(reader,run,token,'pulse')
        reader.read.assert_called_once_with('pulse',{},True)
        self.assertEqual(updated['series']['work'][0]['hr30'],155)
        self.assertEqual(updated['actual'][0]['target'],240)
        reader.read.side_effect=[dict(ok=True,data={'activityId':'2'})]
        self.assertEqual(repeat_source(reader,run,token,'pulse')['state'],'identity')
        with patch('studio_analytics.run_repeats.monotonic',return_value=10**14):
            self.assertIsNone(repeat_source(reader,run,token,'plan'))

    def test_terrain_clips_time_windows_and_rejects_missing_coverage(self):
        from studio_analytics.run_repeats import terrain
        from unittest.mock import patch
        rows=[dict(kind='active',_from=5,_to=105,seconds=100,startMeters=0,endMeters=400)]
        legs=[SimpleNamespace(start=t,end=t+10,meters=40,ascent=1) for t in range(0,110,10)]
        with patch('studio_analytics.run_progression._projected_wind',return_value=[-2]*5+[2]*6):
            result=terrain(dict(legs=legs),rows)[0]
            self.assertAlmostEqual(result['head'],.2)
            self.assertEqual(result['ascent'],10)
            sparse=terrain(dict(legs=legs[:6]),rows)[0]
            self.assertIsNone(sparse['head'])
            self.assertIsNone(sparse['ascent'])
        with patch('studio_analytics.run_progression._projected_wind',return_value=[]):
            self.assertIsNone(terrain(dict(legs=legs),rows)[0]['head'])

    def test_history_skips_pulse_if_plan_differs(self):
        from studio_analytics.run_repeats import read_series
        run=dict(id='1')
        reader=SectionReader(Mock(return_value=dict(ok=True,data=steps())),lambda key:dict(workouts=('plan',None),chart=('pulse',{})))
        ref=laps(600)
        resolve(ref,instructions(steps(n=600),'1'))
        earlier=read_series(reader,run,laps(),with_recovery=True,reference=series(ref))
        reader.read.assert_called_once_with('plan',None)
        self.assertEqual(earlier['chartState'],'skipped')
        self.assertEqual(comparison(series(ref),earlier),'different')

    def test_interrupted_sources_share_only_a_safe_reason_and_delay(self):
        from studio_analytics.run_repeats import read_series,repeat_source,source_issue,delay
        for data,reason in [({'status':429},'limited'),({'status':504},'timeout'),
                            ({'ok':True,'freshness':'stale'},'stale'),({'status':503},'busy'),
                            ({'status':404},'missing'),({'ok':True,'partial':True},'partial')]:
            self.assertEqual(source_issue(data),reason)
        from studio_analytics.run_review import watch
        core=Mock()
        core.run_intervals.side_effect=TimeoutError()
        self.assertEqual(watch(core,{'id':'1'},[]),([],'timeout'))
        self.assertEqual(delay({'retryAfter':'18'}),18)
        for t in (True,0,'NaN',90000,'-1',None):
            self.assertIsNone(delay(dict(retryAfter=t)))
        run=dict(id='1',date='2025-01-03',intent='intervals')
        reader=SectionReader(Mock(return_value=dict(ok=False,status=429,message='sensitive',retryAfter=25)),
                             lambda key:dict(workouts=('plan',None),chart=('pulse',{})))
        data=read_series(reader,run,laps(),with_recovery=True,remember=True)
        self.assertEqual(data['planState'],'limited')
        self.assertEqual(data['chartState'],'limited')
        self.assertEqual(data['retryAfter'],dict(plan=25,pulse=25))
        self.assertNotIn('sensitive',str(data))
        part=repeat_source(reader,run,data['snapshot'],'pulse')
        self.assertEqual(part['retryAfter'],25)
        self.assertNotIn('sensitive',str(part))

    def test_history_reuses_verified_anchor_and_isolated_coverage(self):
        from studio_analytics.run_repeats import read_series,cached_series,pulse_coverage,terrain
        from unittest.mock import patch
        run=dict(id='1',date='2025-01-03',intent='intervals')
        reader=SectionReader(Mock(return_value=dict(ok=True,data=steps())),lambda key:dict(workouts=('plan',None)))
        data=read_series(reader,run,laps(),remember=True)
        again=cached_series(reader,run,data['snapshot'])
        self.assertEqual(again['protocol'],data['protocol'])
        self.assertEqual(again['work'],data['work'])
        self.assertIsNone(cached_series(reader,dict(run,id='2'),data['snapshot']))
        self.assertEqual(reader.read.call_count,1)
        pts=[SimpleNamespace(time=t,hr=130) for t in (2.5,2.5,7.5,20)]
        self.assertEqual(pulse_coverage(pts,dict(_from=0,_to=20,seconds=20)),.5)
        legs=[SimpleNamespace(start=t,end=t+10,meters=40,ascent=0 if t<80 else None) for t in range(0,100,10)]
        rows=[dict(kind='active',_from=0,_to=100,seconds=100,startMeters=0,endMeters=400)]
        with patch('studio_analytics.run_progression._projected_wind',return_value=[0]*9+[None]):
            item=terrain(dict(legs=legs),rows)[0]
            self.assertEqual((item['durationCoverage'],item['coverage'],item['windCoverage'],item['elevationCoverage']),(1,1,.9,.8))
            self.assertIsNone(item['ascent'])
            self.assertEqual(item['head'],0)
