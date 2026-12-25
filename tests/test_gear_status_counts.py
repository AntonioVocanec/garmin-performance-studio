import unittest
import server as core

class GearStatusCounts(unittest.TestCase):
    def test_only_explicit_retired_is_retired(self):
        rows=[dict(uuid=str(i),name='synthetic',status=status) for i,status in enumerate(('ACTIVE','RETIRED','UNKNOWN',None))]
        items=core.normalize_garmin_gear_inventory(rows)
        self.assertEqual((items['activeCount'],items['retiredCount'],items['unknownCount'],items['count']),(1,1,2,4))
        self.assertEqual(sorted(x['status'] for x in items['items']),['active','retired','unknown','unknown'])
        self.assertTrue(items['available'])
    def test_confirmed_empty_is_distinct_from_unavailable(self):
        for raw,available in (([],True),(None,False)):
            got=core.normalize_garmin_gear_inventory(raw)
            self.assertEqual((got['activeCount'],got['retiredCount'],got['unknownCount']),(0,0,0))
            self.assertIs(got['available'],available)
