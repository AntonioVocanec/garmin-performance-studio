import unittest
from unittest.mock import patch

from studio_analytics.run_insights import (annotate_names, efforts, peer, peer_report, scan,
                                            intake_pairs, recurrence)
from studio_analytics.run_structure import attribution
from studio_analytics.training_nutrition import select_window


def fixture(day='2026-12-12', name='W3 Sat Easy Run #5 - 3.5km Easy',manual=None,plans=()):
    r = dict(date=day,name=name,distanceMeters=3500,durationSeconds=1110,id=day,type='running')
    r['plan'] = attribution(r,plans,1,manual)
    return r


class Purpose(unittest.TestCase):
    def test_inference_does_not_invent_plan(self):
        r = fixture()
        annotate_names([r])
        self.assertEqual((r['plan']['intent'],r['plan']['status']),('easy','inferred'))
        self.assertFalse(r['plan']['blocks'])
        self.assertIsNone(r['plan']['title'])

    def test_conflict_and_manual(self):
        a,b = fixture(manual='long'),fixture(plans=[('Easy run',15)])
        c = fixture(day='2026-12-11',manual='tempo')
        d = fixture()
        annotate_names([a,b,c,d])
        self.assertEqual(a['plan']['intent'],'long')
        self.assertEqual(b['plan']['status'],'unverified')
        self.assertEqual(d['plan']['evidence'],'conflict')
        self.assertEqual(d['plan']['intent'],'undecided')

    def test_no_future_or_same_day_learning(self):
        earlier = fixture()
        annotate_names([earlier,fixture(manual='long'),fixture(day='2026-12-13',manual='long')])
        self.assertEqual(earlier['plan']['intent'],'easy')

    def test_strict_window_excludes_inferred(self):
        a,b = fixture(),fixture(day='2026-12-10',manual='easy')
        annotate_names([a,b])
        with patch('studio_analytics.training_nutrition.explain',return_value={'groups':[]}) as explain:
            select_window(a,[b],7,False,confirmed=True)
            self.assertEqual(explain.call_args.args[1],[])

    def test_shortcut_labels_require_checks(self):
        for name in ('W3 Sun Easy Run 3.5km','W3 Sat Easy Run 9 km','Easy Run','W3 Sat Easy Run Tempo 3.5km',
                     'W3 Sat Race Easy Run 3.5km','W3 Sat Time Trial','Trčanje'):
            r=fixture(name=name)
            annotate_names([r])
            self.assertEqual(r['plan']['intent'],'undecided',name)


def series(n,meters=400,seconds=96,rest=60):
    return dict(protocol=['known'],links=[],work=[dict(number=i+1,unit='DISTANCE',meters=meters,
        seconds=seconds,planned=meters,pace=240,target=240,startHR=140,hr60=151,hr30=145,rest=rest)
        for i in range(n)])


class Efforts(unittest.TestCase):
    def test_different_ordinal_equal_work_and_time(self):
        current=efforts(series(5))[5]
        prior=series(3,800,192,60)
        prior['work'][0]['rest']=180
        prior['work'][2].update(planned=400,meters=400,seconds=96)
        match,reason=peer(current,prior)
        self.assertIsNone(reason)
        self.assertEqual(match['lap']['number'],3)

    def test_reasons_and_unknown_work(self):
        current=efforts(series(5))[5]
        self.assertIsNone(peer(None,series(3))[0])
        self.assertEqual(peer(current,series(3))[1],'work')
        self.assertEqual(peer(current,series(5,rest=90))[1],'recovery')
        self.assertEqual(peer(current,series(5,800))[1],'task')
        self.assertFalse(efforts(dict(protocol=None)))
        a=series(6)
        a['links']=[{'easy':2}]
        self.assertNotIn(2,efforts(a))
        self.assertEqual(efforts(a)[3]['meters'],400)

    def test_heart_rate_does_not_select_peer(self):
        current=efforts(series(5))[5]
        prior=series(6)
        prior['work'][4].update(hr60=None,pulse=210)
        self.assertEqual(peer(current,prior)[0]['lap']['number'],5)

    def test_other_purpose_and_same_day_are_excluded(self):
        a=dict(id='a',date='2026-12-13',type='running',intent='intervals')
        result=peer_report(None,None,dict(anchor=a,candidates=[a,dict(a,date='2026-11-22',intent='easy')]),series(3),3,0)
        self.assertEqual(result['total'],0)


def km(n,pulse=135,pace=310,block=1):
    return dict(km=n,pulse=pulse,pace=pace,moving=pace,block=block,ascent=2)


class Drift(unittest.TestCase):
    def test_duration_and_start(self):
        rows=[km(2),km(3),km(4,140),km(5,143),km(6,144),km(7)]
        e=scan(rows)['event']
        self.assertEqual((e['kind'],e['start'],e['end'],e['pulse']),('pulse',4,6,8))

    def test_gap_block_pause_and_one_spike(self):
        for mid in (None,km(5,145,block=2),km(5),dict(km(5,145),moving=330)):
            self.assertIsNone(scan([km(2),km(3),km(4,145),mid,km(6,145)])['event'])

    def test_pace(self):
        e=scan([km(2),km(3),km(4,136,321),km(5,134,323)])['event']
        self.assertEqual((e['kind'],e['pace']),('pace',12))

    def test_recurrence_wind_only_when_available(self):
        def row(i):
            return dict(reason=None,section=dict(movingPace=300,stoppedSeconds=0),avgHeartRate=140 if i>=3 else 130,
                        paceSecondsPerKm=300,elevationGain=0)
        results=[dict(anchor=row(i),candidates=[dict(row(i),id='b')]) for i in range(5)]
        args=(results,[dict(tail=False)]*5,dict(id='a'),{'b':{'date':'2026-11-10'}})
        r=recurrence(*args,{'a':[0,1,2,7,8]})
        self.assertEqual(r['matches'],['2026-11-10'])
        self.assertEqual(r['wind'],6)
        self.assertIsNone(recurrence(*args,{})['wind'])


def reference(i):
    day='2026-11-'+str(i).zfill(2)
    return dict(date=day,id=str(i),type='running',intent='easy',distanceMeters=6000,paceSecondsPerKm=300,
        avgHeartRate=150 if i%2 else 143,sleepSeconds=28000,elevationGain=2,load=32,food=[
            dict(complete=True,entries=1,carbs=190 if i%2 else 270,estimated=False),
            dict(complete=True,entries=1,carbs=190 if i%2 else 270,estimated=False)])


class Pairs(unittest.TestCase):
    def test_stability_and_duplicates(self):
        a=reference(20)
        result=intake_pairs(dict(anchor=a,candidates=[reference(i) for i in range(1,7)]+[a,reference(6),reference(21)]),1,'pulse')
        self.assertEqual((result['center'],result['dates'],len(result['pairs']),result['stable']),(7,6,3,True))

    def test_no_overlapping_exposure_or_imputation(self):
        a,b=reference(1),reference(2)
        report=dict(anchor=reference(20),candidates=[a,b])
        self.assertFalse(intake_pairs(report,2,'pulse')['pairs'])
        a['food'][0]['carbs']=0
        self.assertEqual(intake_pairs(report,1,'pulse')['available'],2)
        a['food'][0]['estimated']=True
        self.assertEqual(intake_pairs(report,1,'pulse')['available'],1)
        b['retained']=['sleepSeconds']
        self.assertEqual(intake_pairs(report,1,'pulse')['available'],0)

    def test_confounders(self):
        for key,value in [('sleepSeconds',19000),('elevationGain',44),('load',97),('paceSecondsPerKm',340),('intent','long')]:
            report=dict(anchor=reference(20),candidates=[reference(1),dict(reference(2),**{key:value})])
            self.assertFalse(intake_pairs(report,1,'pulse')['pairs'],key)
