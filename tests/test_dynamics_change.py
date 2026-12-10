import math
import unittest
from datetime import date,timedelta

from studio_analytics.running import explain
from studio_analytics.performance_change import change_report
from studio_analytics.dynamics_change import dynamics_report


class DynamicsChangeTests(unittest.TestCase):
    def make(self, before, after, *, belt=False, updates=None, duplicate_date=False):
        day=date(2027,1,16)
        anchor=dict(id='90',date=str(day),type='treadmill_running' if belt else 'running',isRun=True,
                    avgHeartRate=140,paceSecondsPerKm=320,distanceMeters=10000,elevationGain=None if belt else 10)
        rows=[]
        for j, values in enumerate((before,after)):
            for i,v in enumerate(values):
                row=dict(anchor,id=str(len(rows)+1),date=str(day-timedelta(days=84-42*j-4*i)),
                         averageCadence=v,groundContactTime=None if v is None else 450-v,
                         strideLength=1.2+j*.1,verticalRatio=8+j*.5,averagePower=300)
                row.update((updates or {}).get((j,i),{}))
                rows.append(row)
        if duplicate_date:rows.append(dict(rows[0],id='88'))
        ref=explain(anchor,rows,84,belt)
        h=dict(anchor=anchor,end=str(day),method=ref['method'],criteria=ref['criteria'],limitations=[],groups=ref['groups'])
        if belt:h['treadmillContext']={}
        h['performanceChange']=change_report(h,{str(day-timedelta(days=i)) for i in range(1,85)})
        return dynamics_report(h,rows)

    def test_primary_statistic_and_stability(self):
        r=self.make([100,150,180],[150,151,140])
        m=r['metrics'][0]
        self.assertEqual(m['pairedDifferences'],[50,1,-40])
        self.assertEqual(m['differenceOfMedians'],0)
        self.assertEqual(m['paired']['median'],1)
        self.assertEqual(m['paired']['iqr'],45)
        self.assertEqual(m['paired']['mad'],41)
        self.assertFalse(m['stability']['sameDirection'])
        self.assertEqual((m['positive'],m['negative'],m['equal']),(2,1,0))

    def test_dates_and_pair_choice_are_outcome_blind(self):
        rows=self.make([170]*5,[175]*5,duplicate_date=True)
        changed=self.make([110,172,140,175,190],[210,110,180,180,200],duplicate_date=True)
        ids=lambda r:[(p['olderId'],p['newerId']) for p in r['basePairs']]
        self.assertEqual(ids(rows),ids(changed))
        self.assertEqual(len(set(x['olderDate'] for x in rows['basePairs'])),5)
        metrics={m['metric']:m for m in rows['metrics']}
        self.assertEqual(metrics['averageCadence']['status'],'mostly_higher')
        self.assertEqual(metrics['groundContactTime']['status'],'mostly_lower')
        self.assertEqual(metrics['verticalRatio']['deltaUnit'],'pp')
        self.assertEqual(metrics['verticalRatio']['paired']['median'],0.5)
        self.assertAlmostEqual(metrics['strideLength']['paired']['median'],0.1)
        reversed_run=self.make([175]*5,[170]*5)
        self.assertEqual(reversed_run['metrics'][0]['status'],'mostly_lower')
        self.assertEqual(reversed_run['metrics'][1]['status'],'mostly_higher')

    def test_channel_missingness_and_zero(self):
        r=self.make([None,160,math.nan,180],[170,None,None,900],updates={(0,3):{'averagePower':0}})
        m=r['metrics'][0]
        self.assertEqual(m['coverage'],dict(total=4,both=1,olderOnly=1,newerOnly=1,neither=1,percent=25))
        self.assertEqual(m['status'],'single_pair')
        self.assertEqual(m['pairedDifferences'],[720])
        power=r['metrics'][-1]
        self.assertEqual(power['relativeCount'],3)
        self.assertEqual(power['coverage']['both'],4)
        one=self.make([160],[160],updates={(0,0):{'averagePower':0}})
        self.assertIsNone(one['metrics'][-1]['relativeMedianPercent'])
        self.assertIsNone(one['metrics'][2]['paired'])
        self.assertEqual(one['metrics'][0]['equal'],1)

    def test_known_change_and_unknown_treadmill_context(self):
        r=self.make([170]*5,[175]*5,updates={(0,0):{'confirmedMetricSources':{'averageCadence':'a'}},
                                             (1,0):{'confirmedMetricSources':{'averageCadence':'b'}}})
        self.assertIn('equipment_change',r['metrics'][0]['reasons'])
        self.assertNotIn('equipment_change',r['metrics'][1]['reasons'])
        r=self.make([170]*5,[175]*5,belt=True,updates={(0,0):{'treadmillContext':{'equipmentId':'a'}},
                                                       (1,0):{'treadmillContext':{'equipmentId':'b'}}})
        self.assertEqual(r['basePairs'][0]['equipment'],'different')
        self.assertIn('belt_context',r['metrics'][0]['reasons'])
