"""Different versions without a source revision are not an order of authority."""
import unittest
from unittest.mock import patch
from datetime import timedelta
import server as core
from test_overview_source_ranges import DashboardSourceRanges as _Fixture, DAY, TODAY, YESTERDAY

def rec(i, day, distance):
    return {'activityId':i,'activityType':{'typeKey':'running'},'distance':distance,
        'duration':1500,'startTimeLocal':day+'T09:00:00','activityName':'QA'}

class ConflictingActivitySource(unittest.TestCase):
    setUp = _Fixture.setUp
    def read(self, rows):
        with patch.object(core, "fetch_activity_history", return_value={"ok":True,"freshness":"fresh","data":rows}), \
             patch.object(core,"safe_call",return_value={"ok":True,"data":[]}):
            return core.build_dashboard(DAY)
    def test_existing_confirmed_database_distance_cannot_be_chosen_by_page_order(self):
        for distance in (0,5000):
            with self.subTest(distance=distance):
                self.read([rec(79,TODAY,4300)])
                r=self.read([rec(79,TODAY,distance),rec(79,TODAY,6000),rec(80,YESTERDAY,1000)])
                self.assertEqual(self.db.execute("SELECT distance_meters FROM activities WHERE activity_id='79'").fetchone()[0],4300)
                self.assertTrue(r['sources']['activities']['partial'])
                n=r['normalized'];self.assertNotIn(79,[x['id'] for x in n['activities']])
                p=n['training']['trainingPatterns'];days={x['date']:x for x in p['dailyRunCalendar']}
                self.assertTrue(days[TODAY]['conflict']);self.assertIsNone(days[TODAY]['count'])
                self.assertIsNone(days[TODAY]['distanceKm']);self.assertEqual(days[YESTERDAY]['distanceKm'],1)
                self.assertIsNone(p['last28Days']['distanceKm']);self.assertIsNone(p['last28Days']['runCount'])
                self.assertFalse(p['loadPattern']['allActivities']['last7']['complete'])
    def test_cross_date_conflicts_mark_both_days_but_days_outside_window_are_untouched(self):
        r=self.read([rec(41,YESTERDAY,5000),rec(41,TODAY,5000),
                    rec(40,str(DAY-timedelta(days=4)),0)])
        pl=r['normalized']['training']['trainingPatterns'];days={x['date']:x for x in pl['dailyRunCalendar']}
        for d in (TODAY,YESTERDAY):
            self.assertTrue(days[d].get('conflict'));self.assertIsNone(days[d]['distanceKm'])
        self.assertEqual(days[str(DAY-timedelta(days=4))]['distanceKm'],0)
        self.assertFalse(any(row[0]=='41' for row in self.db.execute('SELECT activity_id FROM activities')))
    def test_complementary_source_facts_preserve_single_confirmed_run(self):
        base=rec(95,TODAY,5000)
        first=dict(base,hrTimeInZone1=0);del first['duration']
        second=dict(base,averageHR=143,hrTimeInZone2=90)
        first['startTimeLocal']=TODAY
        for ns in ([first,second],[second,first]):
            with self.subTest(order=list(ns[0].keys())):
                r=self.read(ns)
                self.assertFalse(r['sources']['activities']['partial'])
                nn=r['normalized']
                one=[v for v in nn['activities'] if v['id']==95]
                self.assertEqual(len(one),1)
                self.assertEqual((one[0]['distanceMeters'],one[0]['avgHeartRate'],one[0]['durationSeconds'],one[0]['date'],one[0]['zoneSeconds'][:2]),(5000,143,1500,TODAY+'T09:00:00',[0,90]))
                ag=nn['training']['trainingPatterns']['last28Days']
                self.assertEqual((ag['runCount'], ag['distanceKm']),(1,5))
    def test_zero_and_unknown_is_not_the_same_as_zero_and_genuine_positive(self):
        base=rec(11,TODAY,0)
        missing=dict(base);del missing['distance']
        r=self.read([missing,base]);self.assertFalse(r['sources']['activities']['partial'])
        self.assertEqual(r['normalized']['activities'][0]['distanceMeters'],0)
        r=self.read([dict(base,hrTimeInZone2=0),dict(base,hrTimeInZone2=90)])
        self.assertTrue(r['sources']['activities']['partial'])
        self.assertEqual(r['normalized']['activities'],[])
    def test_activity_coverage_only_marks_disputed_dates_when_other_days_are_complete(self):
        from studio_analytics.health import store_activities
        from studio_analytics.migrations import migration_12
        import sqlite3
        from contextlib import closing
        with closing(sqlite3.connect(":memory:")) as db:
            migration_12(db)
            start=DAY-timedelta(days=2)
            store_activities(core,[],{'ok':True,'partial':True,'_conflictDays':[YESTERDAY],
                             '_conflictOnly':True},start,DAY,connection=db)
            self.assertEqual(dict(db.execute("SELECT activity_date,complete FROM analytics_activity_coverage")),
                             {str(start):1,YESTERDAY:0,TODAY:1})
    def test_standalone_read_only_consumer_excludes_conflicted_rows(self):
        rows=[rec(4,TODAY,5000),rec(4,TODAY,5100),rec(5,TODAY,0)]
        self.assertEqual([x['id'] for x in core.normalize_activities(rows,DAY)],[5])
del _Fixture
