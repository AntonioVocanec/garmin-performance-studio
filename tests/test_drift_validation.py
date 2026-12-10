from datetime import datetime, timezone, timedelta
from unittest import TestCase
from studio_analytics.drift_validation import compare_segment, drift, graph_series, halves, series, timer_intervals


def points(times, speed=lambda t:3, hr=lambda t:120):
    return series([(t,dict(speed=speed(t),heartRate=hr(t))) for t in times])


class DriftValidation(TestCase):
    def test_linear_signal_sampling_density_and_irregularity(self):
        # Linear speed 2..4, constant HR 120. Means 2.5/3.5; D=-40%.
        dense=points(range(61),lambda t:2+t/30)
        sparse=points([0,2,5,8,10]+list(range(12,61,3)),lambda t:2+t/30)
        v=compare_segment(dense,sparse,[(0,60)],0,60,'speed')
        self.assertAlmostEqual(v['fitD'],-40)
        self.assertAlmostEqual(v['deltaPP'],0)
        self.assertTrue(v['withinEngineeringBounds'])
        self.assertIsNone(compare_segment(dense,sparse,[(0,60)],0,60,'power')['chartD'])

    def test_half_gap_stopped_and_running_timer(self):
        source=points(range(101),lambda t:0 if 21<=t<=60 else 3)
        missing=points(range(101),hr=lambda t:None if 72<=t<=82 else 120)
        windows=[(0,20),(60,100)]
        self.assertEqual(halves(windows,0,100),[[(0,20),(60,70)],[(70,100)]])
        a=compare_segment(source,missing,windows,0,100,'speed')
        self.assertEqual(a['fit'][0]['coverage'],1)
        self.assertEqual(a['fit'][1]['supportedSeconds'],18)
        self.assertEqual(a['fit'][1]['longestGap'],12)
        self.assertFalse(a['withinEngineeringBounds'])
        moving=compare_segment(source,source,[(0,100)],0,100,'speed')
        self.assertEqual(moving['fit'][0]['supportedSeconds'],50)

    def test_duplicate_sparse_extreme_and_missing_channel(self):
        sparse=points([0,15,30,45,60])
        self.assertIsNone(compare_segment(sparse,sparse,[(0,60)],0,60,'speed')['fitD'])
        x=points([0,1,2,3,3,4,5,6],hr=lambda t:245)
        self.assertEqual(x[2]['duplicatedTimes'],1)
        v=compare_segment(x,x,[(0,6)],0,6,'speed')
        self.assertEqual(v['fit'][0]['meanHR'],245)
        self.assertEqual(v['fit'][0]['supportedSeconds'],2)
        a=points(range(10),lambda t:None);self.assertIsNone(compare_segment(a,a,[(0,9)],0,9,'speed')['fitD'])

    def test_graph_units_and_incomplete_timer(self):
        cols=[dict(key=k,unit=u,metricsIndex=i) for i,(k,u) in enumerate([('elapsedseconds','s'),('directSpeed','unknown'),('directHeartRate','bpm')])]
        x=graph_series(dict(metricDescriptors=cols,activityDetailMetrics=[dict(metrics=[i,3,120]) for i in range(5)]),0)
        self.assertNotIn('speed',x[0][0][1])
        start=datetime(2026,1,1,tzinfo=timezone.utc)
        events=[dict(event='timer',event_type=k,timestamp=start+timedelta(seconds=t),timer_trigger='manual') for k,t in [('start',0),('stop',20),('start',40),('stop_all',60)]]
        self.assertEqual(timer_intervals(events,start.timestamp(),40)[0],[(0,20),(40,60)])
        self.assertEqual(timer_intervals(events[1:],start.timestamp(),40)[0],[])
        self.assertEqual(timer_intervals([],start.timestamp(),40)[0],[])
