"""Synthetic fixtures only. No account or network is needed."""
import unittest
from unittest.mock import patch
from studio_analytics.run_gps_view import project, selected

def gps(points):
    return {'state':'recorded','points':points,'count':len(points)}

class GpsView(unittest.TestCase):
    def test_absence_is_distinct_from_unavailable(self):
        for body,state in [(None,'unavailable'),({'state':'no_gps'},'no_gps'),(gps([[1,0,0]]),'unavailable')]:
            self.assertEqual(project(body),{'path':[],'gpsState':state})

    def test_bad_ownership_or_invalid_content_never_gives_a_route(self):
        with patch('studio_analytics.run_gps_view.gps_private.read',side_effect=ValueError('bad binding')) as read:
            self.assertEqual(selected('db',None,{}),{'path':[],'gpsState':'unavailable'})
            read.assert_not_called()
            self.assertEqual(selected('db',('x','y'),{'id':'1','day':'2026-01-01'}),{'path':[],'gpsState':'unavailable'})

    def test_degenerate_or_ambiguous_time(self):
        for points in ([[0,0,0],[1000,0,0]],[[1,0,0],[1,.00001,0]],[[5000,0,0],[0,.00002,0]]):
            self.assertEqual(project(gps(points))['gpsState'],'unavailable')

    def test_breaks_and_irregular_time(self):
        result=project(gps([[10000,0,0],[11000,0,.00002],[54000,0,.00006],[56000,0,.00008]]))
        self.assertEqual(result['gps']['breaks'],[2])
        self.assertEqual(result['gps']['times'],[0,1,44,46])
        self.assertAlmostEqual(result['gps']['fractions'][1],.25,places=5)
        self.assertEqual(result['gps']['fractions'][-1],1.)
        self.assertEqual(len(result['path']),4)
        self.assertEqual(set(result),{'path','gps','gpsState'})

    def test_stationary_distinct_time(self):
        out=project(gps([[0,0,0],[1000,0,0],[2000,.00002,0],[3000,.00002,0]]))
        axis=out['gps']['fractions']
        self.assertTrue(all(b>a for a,b in zip(axis,axis[1:])))

    def test_no_bridge_over_jump(self):
        out=project(gps([[0,0,0],[1000,0,.00002],[2000,0,.002],[3000,0,.00202]]))
        self.assertEqual(out['gps']['breaks'],[2])
        self.assertLess(out['gps']['meters'],10)

    def test_date_line(self):
        out=project(gps([[0,0,179.99999],[1000,0,-179.99999],[2000,0,-179.99997]]))
        self.assertLess(out['gps']['meters'],10)
        self.assertEqual(out['gps']['breaks'],[])
