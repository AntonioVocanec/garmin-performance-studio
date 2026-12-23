"""Only the matching, current Runna report may supply missing instructions/URL."""
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
import app
import server
import test_overview_week as fx
from studio_analytics import overview_week as week

def plan(**fields):
    return {**fx.scheduled('tempo',title='Synthetic tempo',km=12),'title':'Synthetic tempo','sequence':1,**fields}

def finish(seq,text,*,uid='tempo',title='Synthetic tempo',precise=True):
    description=('Summary: Distance: '+('7.22km' if precise else '7.2km')+' Time: 38:40 Avg Pace: 5:21 /km\nDescription: '+text+'\nLaps: 7km')
    return {**fx.reported(uid,title=title),'description':description,'sequence':seq,
            'runnaUrl':'https://club.runna.com/workouts/'+str(seq),'start':f'{fx.D}T07:30:00+01:00'}

class ReportMetadataTests(unittest.TestCase):
    def setUp(self):
        self.fx=fx.WeekTests();self.fx.setUp();self.addCleanup(self.fx.doCleanups)
        class Clock(fx.datetime):
            @classmethod
            def now(cls,tz=None):return fx.NOW.astimezone(tz) if tz else fx.NOW.replace(tzinfo=None)
        self.enterContext(patch.object(server,'iso_today',return_value=fx.D))
        self.enterContext(patch.object(week,'datetime',Clock))
        self.http=self.enterContext(TestClient(app.app))
        self.fx.activities(fx.activity('100'),fx.activity('1200',12000,3600))
    def read(self):
        res=self.http.get('/api/analytics/overview-week',params={'start':str(fx.D)})
        self.assertEqual(res.status_code,200);return res.json()['days'][0]['plans']
    def check_meta(self,p,seq,text):
        self.assertEqual((p['description'],p['runnaUrl']),(text,'https://club.runna.com/workouts/'+str(seq)))
        self.assertFalse(any(k.startswith('_') for k in p))
    def test_delayed_report_cannot_overwrite_newer_visible_fallback_or_manual_choice(self):
        self.fx.schedule(plan()); before,=self.read()
        res=self.http.post('/api/analytics/overview-links',json=dict(start=str(fx.D),planId=before['id'],revision=before['revision'],activityId='100',expectedVersion=before['link']['version'],action='confirm'))
        self.assertEqual(res.status_code,200)
        self.fx.schedule(finish(4,'Current tempo instructions')); self.fx.schedule(finish(2,'Retired instructions'))
        p,=self.read();self.check_meta(p,4,'Current tempo instructions')
        self.assertEqual((p['id'],p['revision'],p['link']['state'],p['link']['activityId'],p['distanceKm']),(before['id'],before['revision'],'confirmed','100',12))
    def test_unrelated_report_cannot_donate_display_metadata_even_with_same_day_and_uid(self):
        self.fx.schedule(plan());before,=self.read();self.fx.schedule(finish(4,'Wrong workout',title='Unrelated long trail'))
        p,=self.read();self.assertEqual((p['description'],p['runnaUrl'],p['revision']),('',None,before['revision']))
    def test_less_precise_result_with_valid_instructions_keeps_own_order_across_original_replay(self):
        self.fx.schedule(plan());self.fx.schedule(finish(4,'Current instructions only',precise=False));self.fx.schedule(plan())
        self.fx.schedule(finish(2,'Old instructions',precise=False));p,=self.read();self.check_meta(p,4,'Current instructions only')
        self.fx.schedule(finish(6,'Revised instructions only',precise=False));self.fx.schedule(finish(6,'Revised instructions only',precise=False))
        p,=self.read();self.check_meta(p,6,'Revised instructions only')
    def test_original_instructions_win_and_cancellation_remains_in_effect(self):
        full=plan(description='Original prescription',runnaUrl='https://club.runna.com/workouts/original')
        self.fx.schedule(full);self.fx.schedule(finish(8,'Report supplement'));p,=self.read()
        self.assertEqual((p['description'],p['runnaUrl']),(full['description'],full['runnaUrl']))
        self.fx.schedule({**full,'cancelled':True,'sequence':9});self.fx.schedule(finish(8,'Older copy'))
        self.assertEqual(self.read(),[])
    def test_metadata_only_observation_does_not_conflict_with_independent_exact_report(self):
        self.fx.schedule(plan());self.fx.schedule(finish(4,'Current instructions only',precise=False))
        self.fx.schedule(finish(3,'Secondary evidence',uid='report-another'));p,=self.read()
        self.assertEqual((p['link']['basis'],p['link']['activityId']),('report','100'))
