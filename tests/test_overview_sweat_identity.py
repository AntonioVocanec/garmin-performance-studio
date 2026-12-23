"""Only unambiguous source identities contribute to the Overview Sweat Loss ring."""
import unittest
from unittest.mock import patch

import server
from test_overview_source_ranges import DashboardSourceRanges as _Fixture, DAY, TODAY, YESTERDAY


def run(key, day, ml, **fields):
    row = dict(activityId=key, startTimeLocal=day+'T07:00:00', activityType={'typeKey':'running'},
               activityName='Run', duration=1800, **fields)
    if ml is not None:
        row['waterEstimated'] = ml
    return row


class RingSourceIntegrity(unittest.TestCase):
    setUp = _Fixture.setUp

    def dashboard(self, rows):
        with patch.object(server,'fetch_activity_history',return_value={'ok': True,'freshness':'fresh','data': rows}), \
             patch.object(server,'safe_call',return_value={'ok':True,'data':[]}):
            return server.build_dashboard(DAY)['normalized']

    def test_conflicting_versions_never_cover_checked_water_in_either_order(self):
        for distances, amounts in [((6000,8000),(250,750)), ((6000,8000),(0,750))]:
            pair=[run(151,TODAY,ml,distance=dist) for ml,dist in zip(amounts,distances)]
            for order in (pair,pair[::-1]):
                with self.subTest(amounts=[r['waterEstimated'] for r in order]):
                    sweat=self.dashboard(order)['overviewSweat']
                    self.assertTrue(sweat['incomplete'])
                    self.assertEqual((sweat['ml'],sweat['covered'],sweat['usedDetail']),(None,0,False))

    def test_unknown_stays_unknown_but_unrelated_real_zero_and_history_survive(self):
        pair=[run(151,YESTERDAY,250,distance=6000),run('151',YESTERDAY,750,distance=8000)]
        result=self.dashboard([*pair,run(154,YESTERDAY,30),run(152,TODAY,0),run(153,TODAY,None)])['overviewSweat']
        history=next(d for d in result['history'] if d['date']==YESTERDAY)
        self.assertEqual((result['ml'],result['covered'],len(result['entries'])),(0,1,2))
        self.assertEqual((history['ml'],history['covered']),(30,1))
        self.assertNotIn('151',[e['id'] for e in history['entries']])

    def test_raw_standalone_read_does_not_need_prelabelled_conflict(self):
        pair=[run(151,TODAY,250,distance=6000),run(151,TODAY,750,distance=8000)]
        result=server.overview_sweat({'activities':{'ok':True,'data':pair}},DAY)
        self.assertTrue(result['incomplete'])
        self.assertEqual((result['ml'],result['covered']),(None,0))

    def test_complementary_zone_and_water_maintain_coverage_in_both_orders(self):
        for ml in (0,250):
            pair=[run(151,TODAY,None,hrTimeInZone1=0,distance=6000),
                  run(151,TODAY,ml,hrTimeInZone2=90,distance=6000)]
            for order in (pair,pair[::-1]):
                with self.subTest(ml=ml,first=order[0].get('waterEstimated')):
                    n=self.dashboard(order);s=n['overviewSweat']
                    self.assertFalse(s['incomplete'])
                    self.assertEqual((s['ml'],s['covered'],len(s['entries'])),(ml,1,1))
                    self.assertEqual(n['activities'][0]['zoneSeconds'][:2],[0,90])

    def test_unreliable_parent_is_not_replaced_by_a_child_or_cached_detail(self):
        rows=[run(151,TODAY,250,distance=6000),run(151,TODAY,750,distance=8000),
              run(300,TODAY,100,parentId=151)]
        source={'ok':True,'data':rows,'_incomplete':True}
        detail={'ok':True,'data':{'activityId':151,'summaryDTO':{'waterEstimated':101}}}
        with patch.object(server,'_data_cache',{}):
            result=server.overview_sweat({'activities':source,'activityDetail':detail},DAY)
        self.assertEqual((result['ml'], result['covered'], result['usedDetail']),(None,0,False))

del _Fixture
