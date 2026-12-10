import json
from unittest import TestCase

from studio_analytics.pace_pulse import compare_session


def fixture(times=range(181),speed=lambda t:3,hr=lambda t:120):
    detail={'activityId':'1','summaryDTO':{'startTimeGMT':'2026-01-01T00:00:00','elapsedDuration':180,'duration':180}}
    fields=[('elapsedSeconds','second'),('directSpeed','mps'),('directHeartRate','bpm')]
    graph={'activityId':'1','metricDescriptors':[dict(metricsIndex=i,key=k,unit=u) for i,(k,u) in enumerate(fields)],
           'activityDetailMetrics':[dict(metrics=[t,speed(t),hr(t)]) for t in times]}
    return dict(id='1',type='running'),detail,graph


class SessionPacePulse(TestCase):
    def test_constant_and_sampling_density(self):
        for times in (range(181),range(0,181,6),sorted(set(range(0,181,5))|{1,43,123})):
            obj=compare_session(*fixture(times))
            self.assertEqual(obj['status'],'available')
            self.assertEqual(obj['changePercent'],0)
            for h in obj['halves']:
                self.assertEqual((h['activeSeconds'],h['coverage'],h['efficiency']),(90,1,1.5))
                self.assertAlmostEqual(h['paceSecondsPerKm'],1000/3)

    def test_linear_hr_speed_and_warmup(self):
        hr=compare_session(*fixture(hr=lambda t:100+t/3))
        # Means of linear HR are 115 and 145. Same 3 m/s in both halves.
        self.assertAlmostEqual(hr['changePercent'],100*(1-115/145))
        progressive=compare_session(*fixture(speed=lambda t:2+t/90))
        self.assertAlmostEqual(progressive['changePercent'],-40)
        warmup=compare_session(*fixture(speed=lambda t:min(3,2+t/45)))
        self.assertAlmostEqual(warmup['halves'][0]['meanSignal'],2.75)
        interval=compare_session(*fixture(speed=lambda t:2+abs(t%30-15)/5))
        self.assertEqual(interval['interpretation'],'descriptive_only')
        self.assertAlmostEqual(interval['changePercent'],0)

    def test_shared_time_and_end_gaps(self):
        a,d,g=fixture(range(2,180),hr=lambda t:None if t>=130 else 120)
        x=compare_session(a,d,g)
        self.assertEqual(x['halves'][0]['longestGap'],2)
        self.assertEqual(x['halves'][1]['startSeconds'],90)
        self.assertEqual(x['halves'][1]['longestGap'],51)
        self.assertIn('insufficient_half_2',x['reasons'])
        self.assertIsNone(x['changePercent'])
        self.assertIn('graph_extent_mismatch',compare_session(*fixture(range(10,171)))['reasons'])
        a,d,g=fixture(hr=lambda t:None if 100<t<131 else 120)
        self.assertIn('gap_half_2',compare_session(a,d,g)['reasons'])

    def test_timer_and_revision_integrity(self):
        a,d,g=fixture()
        d['summaryDTO']['duration']=174
        self.assertIn('pause_boundaries_unknown',compare_session(a,d,g)['reasons'])
        d['summaryDTO']['duration']=184
        self.assertIn('clock_mismatch',compare_session(a,d,g)['reasons'])
        d['summaryDTO']['duration']=180
        self.assertIn('source_revision_unconfirmed',compare_session(a,d,g,'available','stale')['reasons'])
        self.assertEqual(compare_session(a,d,g,'partial','available')['status'],'available')
        self.assertIn('identity_unconfirmed',compare_session({**a,'id':'2'},d,g)['reasons'])
        self.assertIn('unknown_duration',compare_session(a,{'activityId':'1','summaryDTO':{'startTimeGMT':'2026-01-01T00:00:00','elapsedDuration':180}},g)['reasons'])
        d['summaryDTO'].update(duration=100,elapsedDuration=100)
        self.assertIn('too_short',compare_session(a,d,g)['reasons'])

    def test_zero_and_nonfinite(self):
        obj=compare_session(*fixture(speed=lambda t:0 if t<90 else 3))
        self.assertEqual(obj['halves'][0]['supportedSeconds'],90)
        self.assertEqual(obj['halves'][0]['meanSignal'],1.5/90)
        obj=compare_session(*fixture(speed=lambda t:0 if t>=90 else 3))
        self.assertEqual(obj['changePercent'],100)
        self.assertIsNone(obj['halves'][1]['paceSecondsPerKm'])
        z=compare_session(*fixture(speed=lambda t:0))
        self.assertIn('undefined_ratio',z['reasons'])
        self.assertIsNone(z['changePercent'])
        for bad in (float('nan'),float('inf'),-1):
            v=compare_session(*fixture(hr=lambda t:bad));json.dumps(v,allow_nan=False)
            self.assertIsNone(v['changePercent'])

    def test_duplicates_unknown_units_and_absolute_time(self):
        a,d,g=fixture([*range(181),61])
        x=compare_session(a,d,g)
        self.assertEqual(x['halves'][0]['supportedSeconds'],88)
        self.assertEqual(x['sampling']['duplicatedTimes'],1)
        g['metricDescriptors'][1]['unit']='arbitrary'
        self.assertIn('unknown_unit_speed',compare_session(a,d,g)['reasons'])
        a,d,g=fixture();g['metricDescriptors'][0].update(key='directTimestamp',unit='gmt')
        for row in g['activityDetailMetrics']:row['metrics'][0]=(1767225600+row['metrics'][0])*1000
        self.assertEqual(compare_session(a,d,g)['changePercent'],0)
        del d['summaryDTO']['startTimeGMT']
        self.assertIn('unknown_clock',compare_session(a,d,g)['reasons'])
