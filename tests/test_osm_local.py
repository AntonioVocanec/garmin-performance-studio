"""Synthetic GP geometries. No private activity or external service."""
import unittest
from unittest.mock import patch
from struct import pack
import sqlite3
from studio_analytics import run_gps_view as gps_view, osm_local as osm

class MapTests(unittest.TestCase):
    def test_route_and_map_share_projection_at_any_zoom(self):
        points=[[0,45,16],[1000,45.00003,16.00002],[3000,45.00008,16.00011]]
        data=dict(state='recorded',count=len(points),points=points)
        frame=gps_view.project(data,frame_only=True)
        path=gps_view.project(data)['path']
        shape=b'GP\0\3'+bytes(36)+pack('<BII',1,2,len(points))+b''.join(pack('<dd',lon,lat) for _,lat,lon in points)
        class Features:
            def execute(self,sql,params):
                if 'idx_roads ' not in sql:return []
                return [('cycleway','Example',shape,16,16.001,45,45.001)]
        road,=osm.vectors(Features(),frame,350,300)
        self.assertEqual(road[:2],('cycleway','Example'))
        for scale,tx,ty in [(1,0,0),(.5,120,-100),(8,-1800,275)]:
            for i,(x,y) in enumerate(path):
                a,b=road[2][0][2*i:2*i+2]
                self.assertAlmostEqual(x*scale+tx,a*scale/100+tx,delta=.05)
                self.assertAlmostEqual(y*scale+ty,b*scale/100+ty,delta=.05)

    def test_gps_offset_uses_local_start_and_dst(self):
        for day,t in [('2026-01-01 01:00:00',1767225600),('2026-07-01 02:00:00',1782864000)]:
            entry=dict(state='recorded',count=2,points=[[1000*t+3400,45,16],[1000*t+4400,45,16.00001]])
            with patch.object(gps_view,'record',return_value=entry):
                out=gps_view.selected(None,None,{'date':day})
                self.assertEqual(out['gps']['offset'],3.4)

    def test_holes_are_separate_rings(self):
        def ring(size):
            coords=[(0,0),(size,0),(size,size),(0,0)]
            return pack('<I',4)+b''.join(pack('<dd',*p) for p in coords)
        blob=b'GP\0\3'+bytes(36)+pack('<BIIBII',1,6,1,1,3,2)+ring(5)+ring(2)
        self.assertEqual([len(list(r)) for r in osm.rings(blob)],[4,4])
        with self.assertRaises(ValueError):list(osm.rings(blob[:-1]))
        square=[(-5,-5),(5,-5),(5,5),(-5,5)]
        clipped=osm.clip(square,((0,-1,1),(0,1,-1),(1,-1,1),(1,1,-1)))
        self.assertEqual(set(clipped),{(-1,-1),(-1,1),(1,1),(1,-1)})

    def test_no_map_without_route_or_on_unavailable_geopackage(self):
        with patch.object(sqlite3,'connect',side_effect=sqlite3.OperationalError()) as connect:
            for frame in (None,{'gpsState':'no_gps'},{'gpsState':'unavailable'}):
                self.assertEqual(osm.packet(frame),{'available':False})
            connect.assert_not_called()
            self.assertEqual(osm.packet((16,45,.7,.00003)),{'available':False})
            connect.assert_called_once_with(osm.URI,uri=True)
            self.assertTrue(osm.URI.endswith('?mode=ro&immutable=1'))

if __name__=='__main__':unittest.main()
