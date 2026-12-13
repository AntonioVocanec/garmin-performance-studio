import unittest
from types import SimpleNamespace
from unittest.mock import patch
from studio_analytics.run_review import execution, review
from studio_analytics.run_section_weather import conditions
from studio_analytics.run_track import Leg
from studio_analytics.run_weather import Hour
from studio_analytics.training_nutrition import select_window


def lap(i, meters):
    return dict(type='INTERVAL_ACTIVE',startTimeGMT=f'2025-01-01T10:{i*5:02}:00',
                endTimeGMT=f'2025-01-01T10:{i*5+5:02}:00',distance=meters,duration=300,
                averageHR=131,startLatitude=51)


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.data=dict(activityId=1,splits=[lap(1,1005),dict(type='RWD_RUN'),lap(0,1000)])
        self.anchor=dict(id='1',date='2025-01-01',distanceMeters=2005,durationSeconds=600)
        self.plan=[dict(startMeters=0,endMeters=1000,kind='fast',targetPace=300),
                   dict(startMeters=1000,endMeters=2000,kind='easy')]

    def test_native_boundaries_and_time_not_replaced_by_schedule(self):
        result=execution(self.data,self.anchor,self.plan)
        self.assertEqual([r['endMeters'] for r in result],[1000,2005])
        self.assertEqual(result[0]['target'],300)
        self.assertEqual(result[1]['plannedEnd'],2000)
        self.assertAlmostEqual(result[1]['pace'],300000/1005)
        self.assertNotIn('Latitude',str(result))

    def test_unmatched_timed_blocks_are_still_measured(self):
        result=execution(self.data,self.anchor,self.plan[:1])
        self.assertEqual(len(result),2)
        self.assertNotIn('target',result[0])
        self.assertEqual(result[0]['kind'],'active')

    def test_malformed_wrong_id_duplicate_partial_gap_are_rejected(self):
        for data in [None,dict(self.data,activityId=2),dict(self.data,splits=[lap(0,1000)]),
                     dict(self.data,splits=[lap(0,1000),lap(2,1005)]),
                     dict(self.data,splits=[lap(0,1000),lap(0,1005)]),
                     dict(self.data,splits=[lap(0,1000),lap(1,2000)]),
                     dict(self.data,splits=[lap(0,1000),dict(lap(1,1005),duration=None)])]:
            self.assertEqual(execution(data,self.anchor,self.plan),[])

    def test_stale_intervals_are_ignored(self):
        core=SimpleNamespace(run_intervals=lambda _:dict(ok=True,data=self.data,freshness='stale'))
        result=review(core,object(),dict(anchor=self.anchor))
        self.assertEqual(result['actual'],[])
        self.assertIsNone(result['finish'])

    def test_confirmed_filter_precedes_window_choice(self):
        anchor=dict(self.anchor,type='running',plan={'intent':'easy'})
        prior=[dict(anchor,id='2',plan={'intent':'undecided'}),dict(anchor,id='3')]
        with patch('studio_analytics.training_nutrition.explain',return_value={'groups':[]}) as explain:
            select_window(anchor,prior,'7',False,confirmed=True)
            self.assertEqual(explain.call_args.args[1],[prior[1]])
            select_window(anchor,prior,'7',False)
            self.assertEqual(len(explain.call_args.args[1]),2)

    def test_only_the_requested_direction_and_distance_are_used(self):
        source=dict(start=0,end=600,legs=tuple(
            Leg(1, i*10, (i+1)*10, 50, 90 if i<20 else 270, 10.037,12.077,140,0,i*50)
            for i in range(60)))
        hours={i*3600:Hour(0,70,0,10,90,15) for i in range(2)}
        with patch('studio_analytics.run_weather.history',return_value=hours) as read:
            self.assertEqual(conditions(source,0,1000),dict(head=10,temp=0))
            self.assertEqual(conditions(source,1000,2000),dict(head=-10,temp=0))
            self.assertAlmostEqual(conditions(source,475,1525)['head'],0)
            read.assert_called_with(10.0,12.1,0,600)
            read.return_value={}
            self.assertIsNone(conditions(source,0,1000))
