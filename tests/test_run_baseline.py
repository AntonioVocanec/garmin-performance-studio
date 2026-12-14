import unittest
from datetime import date,timedelta

from studio_analytics.run_baseline import demand_profile, personal_ranges, relative_peer, stability
from studio_analytics.run_insights import efforts, peer


def row(n, pulse=140, pace=300, kind='easy', **values):
    day = date(2026,1,1)+timedelta(days=n)
    run = dict(date=str(day),id=str(n),intent='long',type='running',distanceMeters=20000,
               avgHeartRate=pulse,paceSecondsPerKm=pace,elevationGain=4,
               section=dict(movingPace=pace,stoppedSeconds=0),
               blocks=[dict(startMeters=0,endMeters=20000,kind=kind)],
               food=[dict(date=str(day-timedelta(days=i)),carbs=300,complete=True,entries=1) for i in [1,2]])
    return dict(run,**values)


def model(past, current=None, partial=False):
    w=dict(startMeters=0,endMeters=1000,tail=False)
    stats=personal_ranges([dict(anchor=current or row(20),candidates=past)],[w],
                          {r['id'] for r in past},partial)
    return w.get('ranges',{}),stats


class ReferenceTests(unittest.TestCase):
    def test_time_order_and_holdout(self):
        old=[row(n,130+n) for n in range(1,6)]
        ranges,stats=model(old[::-1]+[row(21,190),row(20,190)])
        self.assertEqual(ranges['pulse']['center'],133)
        self.assertEqual(ranges['pulse']['check']['n'],5)
        self.assertEqual(stats['pulse'],dict(tests=2,dates=2,error=2.25,inside=0))
        self.assertEqual(stats,model(old,row(20,180))[1])

    def test_pace_and_pulse_are_separate(self):
        past=[row(n,pace=340) for n in range(4)]
        self.assertEqual(set(model(past)[0]),{'pace'})
        self.assertEqual(set(model([row(n,170) for n in range(4)])[0]),{'pulse'})

    def test_profile_roles_coverage_and_time(self):
        past=[row(1,kind='fast'),row(2,elevationGain=35),row(3,reason='missing'),
              row(4,section=dict(movingPace=300,stoppedSeconds=6)),row(5,intent='easy')]
        self.assertEqual(model(past)[0],{})

    def test_unknown_roles_limit_claims(self):
        ranges,_=model([row(n,blocks=[]) for n in range(4)])
        self.assertEqual(ranges['pace']['check']['state'],'limited')

    def test_partial(self):
        self.assertEqual(model([row(n) for n in range(4)],partial=True)[0]['pulse']['check']['state'],'partial')

    def test_stability_exposes_one_influential_date(self):
        rows=[('a',130,False),('b',138,False),('c',139,False)]
        result=stability(140,rows,3)
        self.assertEqual(result['state'],'sensitive')
        self.assertIn('c',result['changed'])
        self.assertEqual(stability(140,rows[:2],3),None)

    def test_different_windows_change_the_result(self):
        rows=[(row(n)['date'],130 if n<12 else 150,False) for n in range(1,16)]
        result=stability(140,rows,3,day=row(40)['date'])
        self.assertEqual(result['state'],'sensitive')
        self.assertEqual([x['n'] for x in result['windows']],[4,15,15])
        self.assertEqual(result['consistent'],15)

    def test_inference_changes_direction(self):
        rows=[(str(n),130 if n<3 else 150,n>=3) for n in range(7)]
        result=stability(140,rows,3)
        self.assertEqual(result['state'],'sensitive')
        self.assertEqual(result['strict'],10)


class DemandTests(unittest.TestCase):
    def test_type_volume_and_faster_block(self):
        profile=demand_profile(dict(anchor=row(20),candidates=[row(1),row(1),row(2,kind='fast'),
              row(3,distanceMeters=24001),row(4,intent='easy'),row(20),row(21),row(6,type='track_running')]))
        self.assertEqual(profile['count'],1)
        self.assertIsNone(profile['spans'][0]['center'])

    def test_independent_days_and_zero(self):
        now=row(20)
        now['food'][0]['carbs']=0
        spans=demand_profile(dict(anchor=now,candidates=[row(n) for n in range(13,20)]))['spans']
        self.assertEqual(spans[0]['current'],0)
        self.assertEqual(len(spans[0]['dates']),7)
        self.assertEqual(len(spans[1]['dates']),3)
        self.assertEqual(spans[1]['current'],300)
        self.assertEqual(spans[1]['center'],600)

    def test_reasons(self):
        day=row(20)
        day['food'][0]['complete']=False
        day['food'][1]['estimated']=True
        past=row(3)
        past['food'][0]['entries']=0
        past['food'][1]['carbs']=None
        data=demand_profile(dict(anchor=day,candidates=[past]))['spans'][1]
        self.assertIsNone(data['current'])
        self.assertEqual([x['reason'] for x in data['issues']],['open','estimated','empty','missing'])

    def test_unknown(self):
        self.assertIsNone(demand_profile(dict(anchor=row(20,intent='undecided'))))


def series(n,pace=250,rest=60):
    return dict(protocol=['known'],links=[],work=[dict(number=i+1,unit='DISTANCE',meters=400,
        seconds=pace*.4,planned=400,pace=pace,target=pace,rest=rest) for i in range(n)])


class RelativeTests(unittest.TestCase):
    def test_similar_phase_does_not_change_direct_pair(self):
        current=series(8)
        lap=efforts(current)[8]
        prior=series(10,260)
        self.assertEqual(peer(lap,prior)[1],'task')
        picked,info=relative_peer(lap,current,prior)
        self.assertEqual(picked['lap']['number'],10)
        self.assertEqual(info['there'],1)

    def test_incompatible_recovery(self):
        current=series(8)
        chosen,info=relative_peer(efforts(current)[7],current,series(10,rest=0))
        self.assertIsNone(chosen)
        self.assertEqual(info['limit'],'mode')

    def test_too_short(self):
        current=series(2)
        self.assertEqual(relative_peer(efforts(current)[2],current,series(10)),(None,None))
