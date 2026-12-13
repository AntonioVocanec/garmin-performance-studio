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
