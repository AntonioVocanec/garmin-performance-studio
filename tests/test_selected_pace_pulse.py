from unittest import TestCase
from unittest.mock import patch
from fastapi import HTTPException
import app
from tests.test_session_pace_pulse import fixture
from studio_analytics.pace_pulse import compare_session


class SelectedRange(TestCase):
    def test_linear_interpolation_and_measured_points(self):
        for times in (range(0,181,5), sorted(set(range(0,181,5))|{29,62,132})):
            inputs=fixture(times,hr=lambda t:100+t/3)
            for a,b in [(0,180),(10,140),(12,142)]:
                result=compare_session(*inputs,bounds=(a,b))
                self.assertEqual(result['status'],'available')
                mid=(a+b)/2
                expected=[100+(a+mid)/6,100+(mid+b)/6]
                for h,y in zip(result['halves'],expected):
                    self.assertAlmostEqual(h['meanHR'],y)
                    self.assertAlmostEqual(h['paceSecondsPerKm'],1000/3)
                    self.assertEqual(h['pairedPoints'],sum(h['startSeconds']<=t<=h['endSeconds'] for t in times))
                self.assertAlmostEqual(result['changePercent'],100*(1-expected[0]/expected[1]))
            whole=compare_session(*inputs)
            full=compare_session(*inputs,bounds=(0,180))
            for field in ('status','halves','changePercent','reasons'):
                self.assertEqual(whole[field],full[field])

    def test_global_and_local(self):
        inputs=fixture(hr=lambda t:120 if 30<=t<=150 else None)
        self.assertEqual(compare_session(*inputs)['status'],'unavailable')
        self.assertEqual(compare_session(*inputs,bounds=(30,150))['status'],'available')
        for field,value,reason in [('duration',165,'pause_boundaries_unknown'),('startTimeGMT',None,'unknown_clock')]:
            a,d,g=fixture()
            d['summaryDTO'][field]=value
            self.assertIn(reason,compare_session(a,d,g,bounds=(30,150))['reasons'])
        inputs=fixture(times=range(3,175))
        self.assertIn('graph_extent_mismatch',compare_session(*inputs,bounds=(20,150))['reasons'])
        inputs=fixture(hr=lambda t:None if 110<t<151 else 120)
        result=compare_session(*inputs,bounds=(30,160))
        self.assertIn('gap_half_2',result['reasons'])
        self.assertEqual(result['channelCoverage'][1]['speed'],1)
        self.assertLess(result['channelCoverage'][1]['heartRate'],1)
        self.assertEqual(result['halves'][0]['endSeconds'],95)
        self.assertIsNone(result['changePercent'])
        for bounds in [(-1,180),(1,1),(3,2),(0,181),(float('nan'),180),(0,float('inf'))]:
            with self.assertRaises(ValueError):compare_session(*inputs,bounds=bounds)
        for short in [(30,149),(0,5e-324)]:
            self.assertIn('range_too_short',compare_session(*inputs,bounds=short)['reasons'])

    def test_zero_duplicates_and_unchanged_gap_limit(self):
        inputs=fixture(times=sorted([*range(181),75]),speed=lambda t:0 if t>=95 else 3)
        result=compare_session(*inputs,bounds=(35,155))
        self.assertEqual(result['status'],'available')
        self.assertEqual(result['halves'][1]['meanSignal'],0)
        self.assertEqual(result['halves'][0]['longestGap'],2)
        self.assertEqual(result['changePercent'],100)
        inputs=fixture(times=[*range(85),*range(85,180,5),180])
        result=compare_session(*inputs,bounds=(60,180))
        self.assertEqual(result['halves'][1]['supportedSeconds'],0)

    def test_endpoint_uses_only_bound_cache(self):
        activity,detail,chart=fixture()
        sources={'summary':dict(ok=True,data=detail,_activityVersion='s1'),
                 'chart':dict(ok=True,data=chart,_activityVersion='g1')}
        snapshot=app._comparison_snapshot(activity,sources)
        with patch.object(app,'_catalog_activity',return_value=activity),patch.object(app.core,'cached_activity_sources',return_value=sources) as read,patch.object(app.core,'safe_call',side_effect=AssertionError('external read')):
            for a in (1,2,3):
                result=app.get_selected_pace_pulse('1',snapshot,a,150)
                self.assertTrue(result['ok'])
                self.assertEqual((result['snapshotId'],result['startSeconds'],result['endSeconds']),(snapshot,a,150))
            sources['chart']['_activityVersion']='g2'
            with self.assertRaises(HTTPException) as changed:app.get_selected_pace_pulse('1',snapshot,1,150)
            self.assertEqual(changed.exception.status_code,409)
            read.return_value=None
            with self.assertRaises(HTTPException) as expired:app.get_selected_pace_pulse('1',snapshot,1,150)
            self.assertEqual(expired.exception.status_code,409)

    def test_cached_reads_reuse_summary_and_chart_without_outbound_io(self):
        activity,detail,chart=fixture()
        core=app.core
        paths=app._detail_paths('1')
        for name in ('_data_cache','_source_limits','_source_requests'):
            self.enterContext(patch.object(core,name,{}))
        self.enterContext(patch.object(app,'_catalog_activity',return_value=activity))
        # A previous app lifespan may have configured a different archive/guard.
        self.enterContext(patch.object(core.garmin_mcp_source,'client',core.garmin_mcp_source.GarminMcp()))
        self.enterContext(patch.object(core,'GARMIN_MCP_EXECUTABLE',''))
        read=self.enterContext(patch.object(core.garmin_mcp_source,'read_compatible',side_effect=[detail,chart]))
        http=self.enterContext(patch.object(core,'garmin_get',side_effect=AssertionError('unexpected network call')))
        sources={key:core.safe_call(*paths[key]) for key in ('summary','chart')}
        token=app._comparison_snapshot(activity,sources)
        for start in range(10):
            self.assertEqual(app.get_selected_pace_pulse('1',token,start,150)['status'],'available')
        self.assertEqual(read.call_count,2)
        http.assert_not_called()
        core._data_cache.clear()
        with self.assertRaises(HTTPException) as missing:app.get_selected_pace_pulse('1',token,0,180)
        self.assertEqual(missing.exception.status_code,409)
