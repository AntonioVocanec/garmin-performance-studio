from unittest import TestCase
from unittest.mock import patch
from tests.test_session_pace_pulse import fixture
from studio_analytics.steady_pace import suggest
from studio_analytics.pace_pulse import compare_session
import app


def recording(seconds=1200, times=None, speed=lambda t:3., hr=lambda t:140.):
    a,d,g=fixture(range(0,seconds+1,2) if times is None else times,speed,hr)
    d['summaryDTO'].update(elapsedDuration=seconds,duration=seconds)
    return a,d,g


def options(*inputs):
    return suggest(*inputs,snapshot='one')


class SteadyPaceTests(TestCase):
    def test_hr_values_have_no_role_in_selection(self):
        results=[]; changes=[]
        for hr in (lambda t:140.,lambda t:110+t/40,lambda t:175-t/40,lambda t:155+(t%100)/8):
            inputs=recording(2400,speed=lambda t:2.9 if t<1180 else .2 if t<1220 else 3.2,
                             hr=lambda t:None if 600<t<610 else hr(t))
            with patch('studio_analytics.pace_pulse.drift',side_effect=AssertionError('D used in search')):
                result=options(*inputs)
            results.append(result)
            for s in result['suggestions']:
                self.assertNotIn('changePercent',s)
                val=compare_session(*inputs,bounds=(s['startSeconds'],s['endSeconds']))
                self.assertEqual(val['status'],'available')
                changes.append(val['changePercent'])
        self.assertEqual(len(results[0]['suggestions']),2)
        self.assertTrue(all(r==results[0] for r in results))
        self.assertGreater(len(set(changes)),2)

    def test_constant_speed_density_and_order(self):
        for times in (range(0,1201),range(0,1201,5),sorted(set(range(0,1201,5))|{9,36,117})):
            r=options(*recording(times=times))
            self.assertEqual(r['status'],'available')
            s,=r['suggestions']
            self.assertEqual((s['startSeconds'],s['endSeconds'],s['durationSeconds']),(0,1200,1200))
            self.assertAlmostEqual(s['meanSpeedMps'],3.)
            self.assertAlmostEqual(s['speedCV'],0.)
            self.assertAlmostEqual(s['relativeSpeedTrend'],0.)
            self.assertEqual(s['halfCoverage'],[1.,1.])

    def test_linear_statistics_are_time_weighted(self):
        # For v=3+t/6000 over 600s, mean=3.05, SD=0.1/sqrt(12), slope*duration=0.1.
        s,=options(*recording(600,times=sorted(set(range(0,601,5))|set(range(0,80,2))),speed=lambda t:3+t/6000))['suggestions']
        self.assertAlmostEqual(s['meanSpeedMps'],3.05)
        self.assertAlmostEqual(s['speedCV'],.1/(12**.5*3.05))
        self.assertAlmostEqual(s['relativeSpeedTrend'],.1/3.05)

    def test_intervals_progression_recoveries_and_standing(self):
        for speed in (lambda t:.0,lambda t:.3,lambda t:2+t/800,
                      lambda t:4. if t%120<60 else 2.,lambda t:1.1 if t%360<160 else 3.):
            r=options(*recording(speed=speed))
            self.assertEqual((r['status'],r['suggestions']),('no_candidates',[]))
        r=options(*recording(1800,speed=lambda t:3 if t>=600 else (1 if t%60<30 else 5)))
        self.assertGreaterEqual(r['suggestions'][0]['startSeconds'],540)
        self.assertEqual(r['suggestions'][0]['endSeconds'],1800)

    def test_coverage_speed_without_hr_and_duplicate_timestamps(self):
        r=options(*recording(600,speed=lambda t:3 if t!=300 else 25.,hr=lambda t:None if 297<t<303 else 140))
        self.assertEqual(r['status'],'no_candidates')
        r=options(*recording(hr=lambda t:None if t<600 else 140))
        self.assertEqual(r['suggestions'][0]['startSeconds'],600)
        self.assertEqual(options(*recording(hr=lambda t:None))['status'],'insufficient_data')
        for times in (sorted([*range(0,1201,2),600]),[t for t in range(0,1201,2) if not 585<t<610]):
            self.assertEqual(options(*recording(times=times))['suggestions'],[])

    def test_snapshot_and_source_checks(self):
        a,d,g=recording()
        d['summaryDTO']['duration']=1150
        self.assertIn('pause_boundaries_unknown',options(a,d,g)['reasons'])
        d['summaryDTO']['duration']=1200
        g['activityDetailMetrics']=g['activityDetailMetrics'][:-80]
        self.assertEqual(options(a,d,g)['status'],'unreliable_source')
        core=app.core
        for name in ('_data_cache','_source_limits','_source_requests'):
            self.enterContext(patch.object(core,name,{}))
        self.enterContext(patch.object(app,'_catalog_activity',return_value=a))
        # A previous app lifespan may have configured a different archive/guard.
        self.enterContext(patch.object(core.garmin_mcp_source,'client',core.garmin_mcp_source.GarminMcp()))
        self.enterContext(patch.object(core,'GARMIN_MCP_EXECUTABLE',''))
        read=self.enterContext(patch.object(core.garmin_mcp_source,'read_compatible',side_effect=[d,g]))
        http=self.enterContext(patch.object(core,'garmin_get',side_effect=AssertionError('unexpected network call')))
        paths=app._detail_paths('1')
        sources={key:core.safe_call(*paths[key]) for key in ('summary','chart')}
        token=app._comparison_snapshot(a,sources)
        for _ in range(3):
            self.assertEqual(app.get_pace_suggestions('1',token)['snapshotId'],token)
        self.assertEqual(read.call_count,2);http.assert_not_called()
        core._data_cache.clear()
        with self.assertRaises(app.HTTPException) as exc:app.get_pace_suggestions('1',token)
        self.assertEqual(exc.exception.status_code,409)

    def test_limit_overlap_and_short_session(self):
        result=options(*recording(3600,speed=lambda t:.1 if t%900<30 else 3.))
        self.assertEqual(len(result['suggestions']),3)
        self.assertEqual([s['startSeconds'] for s in result['suggestions']],[30,930,1830])
        short=options(*recording(590))
        self.assertEqual((short['status'],short['reasons']),('no_candidates',['short_session']))
