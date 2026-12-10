from datetime import date
from types import SimpleNamespace
import sqlite3
import json
import math
import unittest

from studio_analytics.running import explain, summary


class ExplainRunningTests(unittest.TestCase):
    def setUp(self):
        self.target = dict(id='100', date='2026-12-10', startedAt='2026-12-10T12:00:00',
                        type='running', isRun=True, distanceMeters=10000, elevationGain=30,
                        avgHeartRate=140, paceSecondsPerKm=330, strideLength=1.2, averagePower=300)

    def prior(self, identifier, **fields):
        return {**self.target, 'id': str(identifier), 'date': '2026-12-03', **fields}

    def test_inclusive_boundaries_and_disjoint_groups(self):
        rows = [self.prior(1, distanceMeters=9000, elevationGain=10, avgHeartRate=145, paceSecondsPerKm=350),
                self.prior(2, distanceMeters=11000, elevationGain=50, avgHeartRate=160, paceSecondsPerKm=320),
                self.prior(3, distanceMeters=11000.01), self.prior(4, elevationGain=50.01),
                self.prior(5, avgHeartRate=145.01, paceSecondsPerKm=340.01)]
        pace, pulse = explain(self.target, rows)['groups']
        self.assertEqual(pace['acceptedIds'], ['1'])
        self.assertEqual(pulse['acceptedIds'], ['2'])
        self.assertEqual(pace['reasons'], dict(distance=1, ascent=1, pulse=2))
        self.assertEqual(pulse['reasons'], dict(distance=1, ascent=1, pace=2))
        self.assertEqual((pace['delta'], pulse['delta']), (-20, -20))
        self.assertEqual(pulse['accepted'][0]['differences']['distanceMeters'], 1000)
        self.assertEqual(pace['considered'], pace['excluded'] + pace['count'])

    def test_chronology_duplicates_invalid_and_treadmill(self):
        rows = [self.target, self.prior(1, date='2026-12-02'), self.prior(2, date='2026-12-11'),
                self.prior(3, date=self.target['date'], startedAt='2026-12-10T08:00:00'),
                self.prior(4, date=self.target['date'], startedAt='2026-12-10T13:00:00'),
                self.prior(5, date=self.target['date'], startedAt=None),
                self.prior(6, date=self.target['date'], startedAt='2026-12-10T08:00:00Z'),
                self.prior(7), self.prior(7), self.prior('invalid'), self.prior(8, type='treadmill_running'),
                self.prior(9, avgHeartRate=math.nan), self.prior(10, elevationGain=None), self.prior(11,date='2026-12-0?')]
        for g in explain(self.target, rows)['groups']:
            self.assertEqual(g['acceptedIds'], ['3'])
            self.assertEqual(g['reasons'], dict(chronology=3, unknownStartOrder=2, duplicate=2, invalidId=1, subtype=1,
                                                missingMeasurement=2, invalidDate=1))
        empty = explain(self.target, [])['groups'][0]
        self.assertEqual(empty['current'], 330)
        self.assertIsNone(empty['reference'])
        self.assertIsNone(empty['relativePercent'])

    def test_descriptive_stats_and_pace_matched_dynamics(self):
        rows = [self.prior(i+1, avgHeartRate=hr, paceSecondsPerKm=p, strideLength=s, groundContactTime=240)
                for i,(hr,p,s) in enumerate([(140,350,2), (142,320,1.1),(160,330,1.2),(190,340,None),(140,335,1.3)])]
        rep=explain(self.target,rows)
        a,b=rep['groups']
        self.assertEqual(a['reference'],335)
        self.assertEqual(b['reference'],158)
        self.assertEqual(b['median'],151)
        self.assertEqual(b['quartiles'],[141.5,167.5])
        self.assertEqual((b['minimum'],b['maximum']),(140,190))
        stride=rep['dynamics']['strideLength']
        self.assertEqual((stride['count'],stride['current'],stride['median'],stride['unit']),(3,1.2,1.2,'m'))
        self.assertEqual(stride['delta'],0)
        self.assertEqual(rep['dynamics']['groundContactTime']['status'],'missingCurrent')
        self.assertEqual(rep['dynamics']['averageCadence']['count'],0)
        self.assertEqual(rep['dynamics']['averagePower']['delta'],0)
        self.assertIsNone(summary(0,[0,0],'W')['relativePercent'])
        self.assertEqual(a['absoluteDelta'],5)
        self.assertAlmostEqual(a['relativePercent'],-500/335)
        self.assertIsNone(explain({**self.target,'avgHeartRate':None},rows)['groups'][0]['reference'])

    def test_existing_activity_endpoint_joins_snapshot_and_looks_before_search_boundary(self):
        from studio_analytics.routes import create_router
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE activities(activity_id TEXT, activity_date TEXT, name TEXT, sport TEXT, is_run INTEGER,
              distance_meters REAL, duration_seconds REAL, pace_seconds_per_km REAL, average_heart_rate REAL,
              training_load REAL,elevation_gain REAL);
            CREATE TABLE analytics_activity_snapshots(activity_id TEXT,data_json TEXT,fetched_at TEXT);
            CREATE TABLE analytics_activity_coverage(activity_date TEXT,complete INTEGER,fetched_at TEXT);
        """)
        for identifier, day, time in [('1','2026-12-03','09:00'),('2','2026-12-10','07:00'),('3','2026-12-10','09:00')]:
            db.execute("INSERT INTO activities VALUES (?,?,?,'running',1,5000,1500,300,140,20,10)",(identifier,day,identifier))
            db.execute("INSERT INTO analytics_activity_snapshots VALUES (?,?,?)",(identifier,json.dumps({'date':day+'T'+time,'strideLength':1.2}),day))
        db.execute("INSERT INTO analytics_activity_coverage VALUES ('2026-12-03',1,'2026-12-04')")
        core=SimpleNamespace(archive_connection=lambda:db,iso_today=lambda:date(2026,12,10))
        endpoint=next(r.endpoint for r in create_router(core).routes if r.name=='activities')
        result=endpoint(core.iso_today(),core.iso_today(),q='3',reference='3',offset=0,limit=1)
        self.assertEqual(len(result['items']),1)
        report=result['comparison']
        self.assertEqual(report['groups'][0]['acceptedIds'],['2','1'])
        self.assertEqual(report['archiveCoverage']['completeDates'],1)
        self.assertEqual(report['measurementCoverage']['avgHeartRate']['observedRows'],2)
        self.assertEqual(report['dynamics']['strideLength']['median'],1.2)
        db.execute("INSERT INTO activities VALUES ('4','2026-11-12','older','running',1,5000,1500,300,140,20,10)")
        db.execute("INSERT INTO activities VALUES ('5','2026-11-11','outside','running',1,5000,1500,300,140,20,10)")
        wider=endpoint(core.iso_today(),core.iso_today(),q='absent',reference='3',offset=50,limit=1,windowDays=28)
        self.assertEqual(wider['items'],[])
        self.assertEqual(wider['comparison']['groups'][0]['acceptedIds'],['2','1','4'])
        self.assertEqual(wider['comparison']['method'],'prior28-run-match-v1')
        self.assertEqual(wider['comparison']['archiveCoverage']['expectedDates'],29)
        self.assertEqual(explain({**self.target,'date':'2027-01-03'},[],28)['start'],'2026-12-06')
        db.execute("UPDATE analytics_activity_snapshots SET data_json=? WHERE activity_id='3'", (json.dumps({'date':'2026-12-11','strideLength':9}),))
        corrected = endpoint(core.iso_today(),core.iso_today(),q='',reference='3',offset=0,limit=1)['comparison']
        self.assertIsNone(corrected['dynamics']['strideLength']['current'])
        self.assertEqual(corrected['groups'][0]['acceptedIds'],['1'])

        history=next(r.endpoint for r in create_router(core).routes if r.name=='running_history')
        old=history('3')
        self.assertEqual(old['start'],'2026-09-17')
        self.assertEqual(old['coverage']['completeDays'],1)
        self.assertEqual(old['groups'][0]['reasons']['unknownStartOrder'],1)
        for group in old['groups']:
            self.assertEqual(set(group['acceptedIds']),{'1','4','5'})
        db.execute("UPDATE activities SET pace_seconds_per_km=600 WHERE activity_id='1'")
        db.execute("UPDATE activities SET average_heart_rate=190 WHERE activity_id='4'")
        new=history('3')
        self.assertEqual(set(new['groups'][0]['acceptedIds']),{'1','5'})
        self.assertEqual(set(new['groups'][1]['acceptedIds']),{'4','5'})
        db.execute("INSERT INTO activities VALUES ('6','2026-11-11','extra','running',1,5000,1500,300,140,20,10)")
        plus=history('3')
        self.assertEqual(new['criteria'],plus['criteria'])
        for a,b in zip(new['groups'],plus['groups']):
            self.assertEqual(set(b['acceptedIds']),set(a['acceptedIds'])|{'6'})
            self.assertEqual(a['distinctDates'],b['distinctDates'])
        self.assertEqual(history('6')['anchor']['id'],'6')
        db.execute("UPDATE activities SET elevation_gain=NULL WHERE activity_id='6'")
        no=history('6')
        self.assertEqual(no['missingAnchorFields'],['elevationGain'])
        self.assertEqual(no['groups'][0]['count'],0)
        self.assertEqual(no['groups'][0]['current'],300)

    def test_treadmill_opt_in_context_and_window(self):
        target = dict(self.target, type='treadmill_running', elevationGain=None)
        a = dict(target, id='1', date='2026-12-03', avgHeartRate=145, paceSecondsPerKm=410, distanceMeters=9000)
        b = dict(a, id='2', avgHeartRate=180, paceSecondsPerKm=320, distanceMeters=11000, elevationGain=0)
        partial = dict(inclinePercent=0)
        all_fields = dict(inclinePercent=0, equipmentId='a', calibration='calibrated', speedSource='belt', distanceSource='belt')
        for days in (7,28,84):
            for left,right,status in [({}, {}, 'unknown'),(partial,partial,'partial'),
                                       (partial,dict(inclinePercent=3),'different'),(all_fields,all_fields,'confirmed')]:
                anchor = dict(target,treadmillContext=left)
                rows = [dict(a,treadmillContext=right), b, dict(a,id='3',type='running')]
                before = explain(anchor,rows,days)
                self.assertEqual(before['groups'][0]['count'],0)
                r = explain(anchor,rows,days,treadmill=True)
                pace,hr = r['groups']
                self.assertEqual((pace['acceptedIds'],hr['acceptedIds']),(['1'],['2']))
                self.assertEqual((pace['reference'],hr['reference']),(410,180))
                self.assertEqual(pace['accepted'][0]['conditions']['status'],status)
                self.assertIsNone(pace['accepted'][0]['elevationGain'])
                self.assertEqual(hr['accepted'][0]['elevationGain'],0)
                self.assertEqual(r['dynamics']['strideLength']['count'],1)
                self.assertIsNone(r['criteria']['ascentMeters'])
        outdoor = dict(self.target,elevationGain=None)
        self.assertEqual(explain(outdoor,[self.prior(1)],7,True),explain(outdoor,[self.prior(1)]))
