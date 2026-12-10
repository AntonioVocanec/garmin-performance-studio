import unittest
from datetime import date,timedelta
from server import personal_recovery_baseline, normalize_stride_length_cm
from studio_analytics.baseline import reference
from studio_analytics.recovery import contributions


class ReferenceTests(unittest.TestCase):
    day=date(2026,12,10)

    def rows(self,n):
        return [(str(self.day-timedelta(days=i)),float(i)) for i in range(1,n+1)]

    def test_calendar_window(self):
        for n in (0,1,6,7,14,28):
            with self.subTest(n=n):
                readings=self.rows(n)+[(str(self.day),999),(str(self.day+timedelta(days=1)),888)]
                result=reference('hrv',self.day,55,readings)
                self.assertEqual(result['sampleDays'],n)
                self.assertEqual(result['missingDays'],28-n)
                self.assertEqual(result['median28d'],(n+1)/2 if n>=7 else None)
                self.assertEqual(result['delta'],55-(n+1)/2 if n>=7 else None)
                self.assertEqual(result['current'],55)
        self.assertEqual(reference('hrv',self.day-timedelta(days=1),99,self.rows(7))['sampleDays'],6)

    def test_variability_missing_and_duplicates(self):
        rows=self.rows(8)
        readings=rows+[rows[0],(rows[1][0],400),(str(self.day-timedelta(days=10)),float('nan'))]
        r=reference('hrv',self.day,None,readings,'stale')
        self.assertEqual((r['sampleDays'],r['currentStatus'],r['freshness']),(7,'unavailable','stale'))
        self.assertIsNone(r['relativePercent'])
        self.assertIsNone(r['position'])
        values=[(key,0) for key,_ in rows]
        r=reference('sleepSeconds',self.day,9,values)
        self.assertEqual((r['typical'],r['position'],r['relativePercent']),([0,0],'above',None))
        r=reference('hrv',self.day,55,[(k,49 if i!=8 else 400) for k,i in rows])
        self.assertEqual((r['sampleDays'],r['typical'],r['delta']),(8,[49,49],6))
        self.assertAlmostEqual(r['relativePercent'],600/49)

    def test_shared_dashboard_and_card(self):
        for n in (1,7):
            rows=[dict(date=k,hrv=49,restingHeartRate=50,totalSeconds=25000) for k,_ in self.rows(n)]
            sleep=dict(history=rows,totalSeconds=25500)
            recovery=dict(hrvLastNight=55,restingHeartRate=51)
            b=personal_recovery_baseline(sleep,recovery,rows,self.day)
            signals=contributions(self.day,sleep,{},recovery,b,{}, {})['signals']
            for key,metric in [('sleep','sleep'),('hrv','hrv'),('rhr','restingHeartRate')]:
                s=next(x for x in signals if x['key']==key)
                self.assertEqual(s['reference'],b[metric])
                self.assertEqual((s['value'],s['delta'],s['baseline']),(b[metric]['current'],b[metric]['delta'],b[metric]['median28d']))
        self.assertEqual(normalize_stride_length_cm(120),1.2)
