from contextlib import nullcontext
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase

from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_queue import History, Control, ForegroundRuns
from studio_analytics.run_patterns import same_task
from studio_analytics.run_diagnostics import blocks, tasks, comparable, contrasts, series_summary, confirmed, diary_issue
from studio_analytics.run_repeats import series, lap_dynamics, _Pulse


def lap(i, target=250, start=0, kind='active', seconds=100):
    return dict(number=i,kind=kind,unit='DISTANCE',planned=400,target=target,seconds=seconds,
                startMeters=i*400,endMeters=(i+1)*400,pace=260,pulse=145,_from=start,_to=start+seconds)


def run(i=1,parts=()):
    return dict(id=str(i),date=f'2026-03-{i:02d}',plan=dict(intent='long',blocks=parts),
                distanceMeters=6000,type='running',durationSeconds=1800)


def block(i,k='fast',target=300):
    return dict(kind=k,startMeters=i*3000,endMeters=(i+1)*3000,targetPace=target)


class Diagnostics(TestCase):
    def test_planned_float_is_not_a_ninth_effort(self):
        rows=[lap(i,250 if i%2==0 else 300,i*100) for i in range(16)]
        pts=[_Pulse(t,150 if t%200<100 else 130) for t in range(1600)]
        result=series(rows,pts)
        work=tasks(dict(work=result['work'],easy=[p['easy'] for p in result['links']],protocol='seq'))
        self.assertEqual([x['number'] for x in work],list(range(1,16,2)))
        self.assertEqual(work[-1]['drop90'],20)
        self.assertEqual(work[-1]['recovery'],100)
        self.assertEqual(work[1]['mode'],'float')

    def test_rest_uses_end_of_work_and_excludes_next_lap(self):
        rest=lap(2,None,100,'recovery',60)
        rows=[lap(1),rest,lap(3,start=160)]
        samples=[_Pulse(i,150 if i<100 else 120 if i<160 else 180) for i in range(260)]
        w=series(rows,samples)['work'][0]
        self.assertEqual([w['drop30'],w['drop60']],[30,30])
        self.assertNotIn('drop90',w)
        rest['_to']+=15
        self.assertNotIn('drop60',series(rows,samples)['work'][0])

    def test_biomechanics_require_known_unit_and_valid_lap_time(self):
        rows=[lap(1),lap(2,start=100)]
        chart=dict(metricDescriptors=[dict(metricsIndex=i,key=k,unit=u) for i,(k,u) in enumerate(
            [('elapsedSeconds','s'),('directPower','watt'),('directRunCadence','?')])],
            activityDetailMetrics=[dict(metrics=[i,300 if i<100 else 350,180]) for i in range(200)])
        lap_dynamics(chart,rows)
        self.assertEqual([r['power'] for r in rows],[300,350])
        self.assertNotIn('cadence',rows[0])

    def test_match_different_set_sizes_without_mixing_order_and_recovery(self):
        def test_set(n):
            return tasks(dict(protocol=str(n),work=[dict(lap(i),rest=60,restKind='still') for i in range(n)]))
        a,b=test_set(6),test_set(8)
        self.assertTrue(comparable(a[3],b[3]))
        for changes in [dict(mode='active'),dict(restBefore=70),dict(position=2),dict(prior=10),
                        dict(planned=600),dict(target=265)]:
            self.assertFalse(comparable(a[3],dict(b[3],**changes)))
        self.assertFalse(tasks(dict(work=a)))
        self.assertIsNone(series_summary([a[0],a[2]])[0]['first'])

    def test_no_drift_across_task_boundary_or_unmeasured_gap(self):
        rows=[dict(km=i,pace=p,moving=p,pulse=140) for i,p in enumerate([300,300,311,330,330,330],1)]
        plan=run(parts=[block(0),block(1,'easy',None)])
        parts=blocks(plan,dict(km=rows))
        self.assertTrue(parts[1]['eased'])
        self.assertIsNone(parts[0]['miss'])
        rows[1].update(pace=310,moving=310)
        self.assertEqual(blocks(plan,dict(km=rows))[0]['miss'],2)
        rows[2]['stopped']=10
        self.assertIsNone(blocks(plan,dict(km=rows))[0]['miss'])
        self.assertFalse(same_task(run(2,plan['plan']['blocks']),run()))

    def test_confirmed_zero_and_independent_pairs(self):
        self.assertEqual(confirmed({'d':dict(complete=True,entries=1,carbs=0)},'d'),0)
        self.assertIsNone(confirmed({'d':dict(complete=True,entries=1,carbs=200,estimated=True)},'d'))
        rows=[dict(day=str(i),diary=str(i-1),carbs=100 if i%2 else 200,two=300 if i%2 else 400,
                   pace=300,load=120,during=None,onset=None,finish=None,pulse=140 if i%2 else 135)
              for i in range(1,7)]
        c=contrasts(rows)
        self.assertEqual(c[0]['delta'],5)
        self.assertIsNone(c[3]['delta'])
        self.assertFalse(c[6]['pairs'])
        separate=[rows[0],rows[3]]
        self.assertTrue(contrasts(separate)[3]['pairs'])
        self.assertFalse(contrasts(separate,dict(day='5',diary='4'))[3]['pairs'])
        rows[0]['load']=None
        self.assertIsNone(contrasts(rows)[0]['delta'])


class PairCoverage(TestCase):
    def row(self, days, carbs=100, **values):
        from datetime import date, timedelta
        day=date(2026,10,31)-timedelta(days=days)
        row=dict(day=str(day),diary=str(day-timedelta(days=1)),carbs=carbs,two=carbs*2,
                 pace=300,load=120,during=carbs/2,onset=1,finish=0,pulse=140 if carbs==100 else 135)
        return row | values

    def test_single_reason_and_boundary_gates(self):
        for reason,other in [('gap',self.row(4,110)),('paceGap',self.row(4,200,pace=307)),
                             ('loadGap',self.row(4,200,load=151)),('carbs',self.row(4,0)|{'carbs':None}),
                             ('pulse',self.row(4,200,pulse=None))]:
            pair=contrasts([self.row(2),other])[0]
            self.assertEqual(pair['omitted'][other['day']],reason)
        rows=[self.row(1),self.row(2,200,pace=306,load=150),self.row(3)]
        pair=contrasts(rows)[0]
        self.assertEqual(list(pair['omitted'].values()),['taken'])
        self.assertEqual(len(pair['pairs']),1)
        self.assertEqual(contrasts(rows,self.row(0))[3]['omitted'][rows[0]['day']],'overlap')

    def test_disjoint_periods_and_unavailable_median(self):
        from datetime import date
        runs=[self.row(i,100 if i%2 else 200) for i in [2,3,4,5,6,7,92,93,94,95,96,97]]
        end=date(2026,10,31)
        reports=contrasts(runs,self.row(0),end)
        self.assertEqual(len(reports),9)
        for report in reports:
            used=[p[key] for p in report['pairs'] for key in ('low','high')]
            self.assertEqual(len(set(used)),len(used))
            self.assertEqual(set(used)|set(report['omitted']),{r['day'] for r in runs})
            self.assertFalse(set(used)&set(report['omitted']))
        self.assertEqual(reports[0]['periods'],[dict(n=3,up=3,down=0,delta=5)]*2)
        runs[-1]['pulse']=155
        runs[-3]['pulse']=155
        pair=contrasts(runs,self.row(0),end)[0]
        self.assertEqual(pair['periods'][0]['up'],3)
        runs[6]['pulse']=180
        runs[8]['pulse']=180
        self.assertLess(contrasts(runs,self.row(0),end)[0]['periods'][0]['delta'],0)
        self.assertIsNone(contrasts(runs[:-1],self.row(0),end)[0]['periods'][0]['delta'])
        cross=contrasts([self.row(90),self.row(86,200)],self.row(0),end)[3]
        self.assertEqual(cross['periods'][1]['n'],0)
        self.assertEqual(len(cross['pairs']),1)

    def test_diary_issues_keep_zero(self):
        food=dict(complete=True,entries=1,carbs=0)
        for change,issue in [({},None),({'entries':0},'empty'),({'complete':False},'open'),
                             ({'estimated':True},'estimate'),({'carbs':None},'unknown')]:
            self.assertEqual(diary_issue({'d':food|change},'d'),issue)


class QueueControl(TestCase):
    def setUp(self):
        folder=TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store=LocalRuns(Path(folder.name)/'tests.sqlite3')
        self.core=SimpleNamespace(iso_today=lambda:date(2026,3,14),archive_connection=lambda:nullcontext(None))
        self.q=History(self.core,self.store,lambda *_:[run()],lambda r:self.fail('Unexpected background read'))

    def test_automatic_predictions_are_explicit_and_independent_of_archive(self):
        calls=[]
        self.q.predict=lambda:calls.append(1)
        self.q.tick()
        self.assertEqual(calls,[])
        self.q.set_auto(True)
        self.q.tick()
        self.q.tick()
        self.assertEqual(calls,[1])
        self.q.set_auto(False)
        self.q.tick()
        self.assertEqual(calls,[1])

    def test_shared_rate_limit_and_active_job(self):
        self.q.control(Control(action='start',days=90))
        self.core._cooldown=lambda s:360
        self.assertTrue(self.q.status(10)['limited'])
        self.assertEqual(self.q.tick(),10)
        self.core._cooldown=lambda s:0
        self.q.foreground=1
        self.assertEqual(self.q.tick(),10)
        self.assertTrue(self.q.status(10)['priority'])

    def test_foreground_is_released_even_when_request_fails(self):
        import asyncio
        async def handler(*args):
            self.assertEqual(self.q.foreground,1)
            raise RuntimeError
        with self.assertRaises(RuntimeError):
            asyncio.run(ForegroundRuns(handler,self.q)(dict(type='http',path='/api/analytics/run-local'),None,None))
        self.assertEqual(self.q.foreground,0)
        self.assertGreater(self.q.resume_at,0)
