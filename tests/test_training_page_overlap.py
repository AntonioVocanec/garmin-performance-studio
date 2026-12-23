"""A repeated raw page item must not become two calendar activities."""
import unittest
from datetime import date
import server

DAY = date(2026,12,21)
def raw(key, metres=5000, **extra):
    return {'activityId':key,'activityType':{'typeKey':'running'},'distance':metres,
            'duration':1500,'startTimeLocal':str(DAY)+'T09:30:00',**extra}

class TrainingPageOverlap(unittest.TestCase):
    def pages(self, pages):
        starts = []
        def read(_, q):
            starts.append(q['start'])
            return {'ok':True,'data':pages[len(starts)-1]}
        return server._activity_pages(DAY,DAY,read), starts

    def test_exact_page_overlap_preserves_count_distance_offsets_and_last_short_page(self):
        first=[raw(i) for i in range(1,101)]
        last=[raw(100),raw(101)]
        combined, starts=self.pages([first,last])
        self.assertEqual(starts,[0,100])
        rows=[];server.normalize_activities(combined['data'],DAY,dashboard_rows=rows)
        stats=server.summarize_training(rows,DAY)['trainingPatterns']['last28Days']
        self.assertEqual((stats['runCount'],stats['distanceKm']),(101,505))
        self.assertFalse(combined['partial'])

    def test_no_id_is_not_deduplicated_and_complementary_sources_are_not_suppressed(self):
        no_id=raw(None)
        combined, starts=self.pages([[no_id,dict(no_id),raw(10,hrTimeInZone1=0),
                                      raw(10,hrTimeInZone2=90),raw(11)]])
        self.assertEqual((starts,len(combined['data'])),([0],5))
        zones=server.overview_running_zones(combined['data'],DAY)
        self.assertEqual([r['daySeconds'] for r in zones['zones']][:2],[0,90])

    def test_duplicate_only_middle_page_does_not_consume_the_terminal_condition(self):
        first=[raw(i) for i in range(1,101)]
        combined, starts=self.pages([first,first,[raw(101)]])
        self.assertEqual(starts,[0,100,200])
        self.assertEqual(len(combined['data']),101)

    def test_complementary_raw_records_remain_available_without_doubling_equal_wire_data(self):
        combined, _ = self.pages([[raw(10, waterEstimated=170), raw(10, waterEstimated=171)]])
        self.assertEqual(len(combined["data"]), 2)
        rows = []
        server.normalize_activities(combined["data"], DAY, dashboard_rows=rows)
        stats = server.summarize_training(rows, DAY)["trainingPatterns"]["last28Days"]
        self.assertEqual((stats["runCount"], stats["distanceKm"]), (1, 5))
