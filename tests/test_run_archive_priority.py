from contextlib import nullcontext
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from fastapi import HTTPException

from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_archive_priority import choose, recovery_coverage
from studio_analytics.run_queue import History, Control


def run(number, pace=315, km=3):
    return dict(id=str(number),date=f'2026-03-{number:02d}',plan=dict(intent='easy'),
                distanceMeters=km*1000,type='running',durationSeconds=km*pace,
                paceSecondsPerKm=pace,avgHeartRate=131)


def data(r, known=False):
    splits=[dict(km=n+1,pace=r['paceSecondsPerKm'],pulse=131,ascent=0,coverage=1,
                 pulseCoverage=1,head=0 if known else None) for n in range(r['distanceMeters']//1000)]
    return dict(km=splits,temperature=0 if known else None,humidity=0 if known else None)


class QueuePlan(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.core=SimpleNamespace(iso_today=lambda:date(2026,3,14),archive_connection=lambda:nullcontext(None))
        self.rows=[run(2),run(3),run(4,pace=329),run(5,pace=329),run(6)]
        self.archive={r['id']:data(r,r['id'] in ('2','6')) for r in self.rows}
        self.loads={f'2026-03-{n:02d}':dict(load=8) for n in range(1,6)}
        self.jobs=[(r,'wind:'+r['id']) for r in self.rows[1:4]]

    def test_passive_metrics_reused_until_archive_or_identity_changes(self):
        store=LocalRuns(self.root/'test.sqlite')
        for row in self.rows:
            store.update(row,**self.archive[row['id']])
        q=History(self.core,store,lambda *_:self.rows,None)
        with patch.object(store,'read',wraps=store.read) as read:
            first=q.status(100)
            self.assertEqual(read.call_count,len(self.rows))
            self.assertEqual(first,q.status(100))
            self.assertEqual(read.call_count,len(self.rows))
            self.core._cooldown=lambda *_:60
            self.assertEqual(q.status(101)['wait'],60)
            self.assertEqual(read.call_count,len(self.rows))
            store.write(self.rows[0],'metrics',{'km':[]})
            read.reset_mock()
            changed=q.status(102)
            self.assertEqual(read.call_count,1)
            self.assertEqual(changed['coverage']['km'],first['coverage']['km']-1)
            self.rows[1]['durationSeconds']+=1
            q.status(103)
            self.assertEqual(read.call_count,2)
            store.path(self.rows[2],'metrics').unlink()
            self.assertEqual(q.status(104)['coverage']['km'],first['coverage']['km']-3)

    def plan(self):
        return choose(self.core,self.archive,self.rows,self.loads,'2026-03-01',self.jobs)

    def test_prefer_partner_then_an_incomplete_pair_without_known_weather(self):
        job,plan=self.plan()
        self.assertEqual(job[0]['id'],'3')
        self.assertEqual((plan['focus'],plan['reason'],plan['next']),('latest','pair','weather'))
        self.assertEqual((plan['comparable'],plan['temperature'],plan['wind'],plan['pairCandidates']),(4,1,1,3))
        self.loads['2026-03-01']['load']=51
        job,plan=self.plan()
        self.assertEqual((job[0]['id'],plan['pairCandidates']),('5',2))
        self.archive['5']['km'][0]['pulseCoverage']=.1
        self.assertEqual(self.plan()[1]['pairCandidates'],0)

    def test_count_each_day_once_and_require_load(self):
        self.rows.append(dict(run(2),id='11'))
        self.archive['11']=data(self.rows[-1])
        self.loads.clear()
        plan=self.plan()[1]
        self.assertEqual((plan['comparable'],plan['pairCandidates']),(4,0))

    def test_active_weather_question_prioritises_its_own_task_after_anchor(self):
        anchor=self.rows[0]
        self.core.ARCHIVE_PATH=self.root/'tmp.sqlite'
        self.core.ROOT=self.root
        self.rows[-1].update(distanceMeters=12000)
        self.jobs.append((self.rows[-1],'wind:6'))
        watch=SimpleNamespace(day=anchor['date'],activityId=anchor['id'],key='temp')
        with patch('studio_analytics.run_monitor.active_watches',return_value=[watch],create=True):
            job,plan=self.plan()
            self.assertEqual(plan['focus'],'monitor')
            self.assertEqual((job[0]['id'],plan['comparable']),('5',3))
        with patch('studio_analytics.run_monitor.active_watches',side_effect=HTTPException(503),create=True):
            self.assertEqual(self.plan()[1]['focus'],'latest')

    def test_interval_before_automatic_weather_and_explicit_pause_preserved(self):
        self.rows[1]['plan']['intent']='intervals'
        store=LocalRuns(self.root/'test.sqlite')
        store.update(self.rows[-1],**self.archive['6'])
        q=History(self.core,store,lambda *_:self.rows,None)
        self.assertIsNone(q.status(0)['priorityPlan']['next'])
        q.control(Control(action='start',days=90))
        self.assertEqual(q.status(0)['priorityPlan']['next'],'intervals')
        self.assertEqual(q.status(0,True)[0]['id'],'3')
        self.assertTrue(q.wind_allowed())
        q.set_wind(False)
        self.assertFalse(q.wind_allowed())
        self.assertFalse(History(self.core,store,lambda *_:self.rows,None).wind_allowed())

    def test_legacy_recovery_refresh_once_and_not_on_known_hr_gaps(self):
        r=self.rows[0]
        r['plan']['intent']='intervals'
        store=LocalRuns(self.root/'test.sqlite')
        laps=[dict(number=1,rest=60,restKind='active',restReason=None),
              dict(number=2,rest=42,restKind='still',restReason=None,drop30=0),
              dict(number=3,rest=80,restReason='gap'),
              dict(number=4,rest=65,restReason='samples'),
              dict(number=5,rest=29,restReason=None)]
        store.update(r,**self.archive['2'],protocol='abc',work=laps)
        calls=[]
        q=History(self.core,store,lambda *_:[r],lambda run:calls.append(run['id']))
        q.control(Control(action='start',days=90))
        plan=q.status(0)['priorityPlan']
        self.assertEqual((plan['recovery'],plan['recoveryTotal'],plan['recoveryPending']),(1,4,1))
        with patch('studio_analytics.run_queue.time',return_value=1):
            q.tick()
        self.assertEqual(calls,['2'])
        restored=History(self.core,store,lambda *_:[r],None)
        self.assertIsNone(restored.status(100000,True))
        self.assertEqual(restored.status(100000)['priorityPlan']['recoveryPending'],0)
        laps[0]['drop60']=0
        self.assertEqual(recovery_coverage(dict(work=laps,protocol='abc')),(2,4,False))
        laps[0].update(drop30=20,drop60=None,restReason='boundary')
        self.assertEqual(recovery_coverage(dict(work=laps,protocol='abc')),(2,4,False))
        laps[0].update(drop60=35,restReason=None)
        self.assertEqual(recovery_coverage(dict(work=laps,protocol='abc')),(2,4,False))
        laps[0].update(restReason='gap')
        self.assertEqual(recovery_coverage(dict(work=laps,protocol='abc')),(1,4,False))
