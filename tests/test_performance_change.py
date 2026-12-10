import unittest
from datetime import date, timedelta

from studio_analytics.performance_change import change_report
from studio_analytics.running import explain


class PerformanceChangeTests(unittest.TestCase):
    day = date(2027, 1, 15)

    def report(self, older, newer, metric='paceSecondsPerKm', *, extra=(), coverage=True,
               companion_shift=0, step=4, belt=None, belt_enabled=True):
        subject = dict(id='99', date=str(self.day), type='running' if belt is None else 'treadmill_running',
                       startedAt=str(self.day)+'T18:00', isRun=True, avgHeartRate=140, distanceMeters=10000,
                       elevationGain=10, paceSecondsPerKm=320)
        if belt is not None:
            subject.update(treadmillContext=belt,elevationGain=None)
        companion = 'avgHeartRate' if metric=='paceSecondsPerKm' else 'paceSecondsPerKm'
        rows = []
        for j,values in enumerate((older,newer)):
            for i,v in enumerate(values):
                d = self.day-timedelta(days=84-42*j-step*i)
                rows.append({**subject,'id':str(len(rows)+1),'date':str(d),metric:v,
                             companion:subject[companion]+j*companion_shift})
        for i,coords in extra:
            rows.append({**rows[i], **coords})
        g=explain(subject,rows,84,belt_enabled and belt is not None)
        history=dict(anchor=subject,method=g['method'],criteria=g['criteria'],end=str(self.day),
                     limitations=[],groups=g['groups'])
        if belt is not None and belt_enabled:history['treadmillContext']=belt
        result=change_report(history,{str(self.day-timedelta(days=i)) for i in range(1,85 if coverage else 84)})
        if result is None:return None
        return next(x for x in result['groups'] if x['metric']==metric)

    def test_signed_changes_and_exact_practical_boundaries(self):
        for metric,center,step in [('paceSecondsPerKm',320,5),('avgHeartRate',140,3)]:
            for sign in (-1,1):
                r=self.report([center]*5,[center+sign*step]*5,metric)
                self.assertEqual(r['status'],'consistent_lower_values' if sign<0 else 'consistent_higher_values')
                self.assertEqual((r['delta'],r['agreement'],r['sensitivity']['count']),(sign*step,1,10))
                self.assertEqual(r['older']['stats']['mad'],0)
                self.assertEqual(r['newer']['spanDays'],16)
                self.assertAlmostEqual(r['percent'],100*sign*step/center)

    def test_daily_medians_ties_outlier_and_instability(self):
        r=self.report([320]*5,[310,310,315,320,320])
        self.assertEqual(r['agreeingPairs'],15)
        self.assertEqual(r['agreement'],0.6)
        self.assertEqual(r['sensitivity']['maximum'],-2.5)
        self.assertEqual(r['newer']['stats']['q1'],310)
        self.assertEqual(r['newer']['stats']['q3'],320)
        self.assertEqual(r['newer']['stats']['mad'],5)
        self.assertIn('within_mad',r['reasons'])
        s=self.report([320]*5,[313,314,315,316,320])
        self.assertEqual(s['status'],'boundary_or_sample_sensitive')
        r=self.report([320]*5,[320]*5,extra=[(0,dict(id='55',paceSecondsPerKm=900))])
        self.assertEqual((r['older']['activities'],r['older']['dates'],r['older']['stats']['maximum']),(6,5,610))
        self.assertEqual(r['status'],'no_clear_change')

    def test_dates_missing_and_coverage(self):
        r=self.report([320]*5,[300]*5,extra=[(0,dict(id='55',date=str(self.day),startedAt=str(self.day)+'T07:00')),
                                             (0,dict(id='99')),(0,dict(id='56',paceSecondsPerKm=float('nan')))])
        self.assertEqual((r['older']['start'],r['older']['end']),('2026-10-23','2026-12-03'))
        self.assertEqual((r['newer']['start'],r['newer']['end']),('2026-12-04','2027-01-14'))
        self.assertEqual((r['older']['activities'],r['newer']['activities']),(5,5))
        self.assertIn('short_span',self.report([320]*5,[310]*5,step=1)['reasons'])
        r=self.report([320]*5,[310]*5,coverage=False)
        self.assertEqual(r['status'],'descriptive_difference')
        self.assertEqual(r['older']['covered'],41)
        self.assertIsNone(self.report([],[310]*5)['delta'])
        self.assertIn('few_dates',self.report([320]*4,[310]*5)['reasons'])

    def test_context_matching_independent_of_outcome(self):
        a,b=[320]*5,[310]*5
        r=self.report(a,b);s=self.report([330,329,328,327,326],[306,305,304,303,302])
        key=lambda x:[(p['olderId'],p['newerId']) for p in x['matching']['pairs']]
        self.assertEqual(key(r),key(s))
        self.assertEqual(len(set(key(r))),5)
        for shift in (-4,4):
            r=self.report(a,b,companion_shift=shift)
            self.assertEqual(r['status'],'context_limited')
            self.assertIn('few_matches',r['reasons'])
            self.assertIn('companion_shift',r['reasons'])
        r=self.report(a,b,belt={})
        self.assertIn('unknown_belt',r['reasons'])
        self.assertIsNone(self.report(a,b,belt={},belt_enabled=False))
        r=self.report(a,b,belt={'inclinePercent':1},extra=[(0,dict(id='55',treadmillContext={'inclinePercent':2}))])
        self.assertIn('different_belt',r['reasons'])

    def test_exact_agreement_threshold_and_longitudinal_direction(self):
        # Four old days at 320 and one at 300, versus alternating faster days.
        # Independently enumerate the strict ordering, including all ties in the denominator.
        older = [320,320,320,320,300,340]
        newer = [300,305,310,315,320,325,290,295]
        r = self.report(older,newer,step=3)
        lower = sum(1 for o in older for n in newer if n<o)
        self.assertEqual((r['agreeingPairs'],r['totalPairs']),(lower,48))
        pace = self.report([332,331,330,329,328],[322,321,320,319,318])
        self.assertEqual((pace['delta'],pace['status']),(-10,'consistent_lower_values'))
        self.assertEqual(pace['older']['stats']['iqr'],2)
        self.assertEqual(pace['older']['stats']['mad'],1)

    def test_matched_dates_are_unique_and_outcomes_do_not_break_ties(self):
        rows = [(0,dict(id='51',paceSecondsPerKm=280)),(5,dict(id='52',paceSecondsPerKm=330))]
        a = self.report([320]*5,[300]*5,extra=rows)
        b = self.report([320]*5,[300]*5,extra=[(i,{**r,'paceSecondsPerKm':500}) for i,r in rows])
        pairs = a['matching']['pairs']
        self.assertEqual(len({p['olderDate'] for p in pairs}),len(pairs))
        self.assertEqual(len({p['newerDate'] for p in pairs}),len(pairs))
        self.assertEqual([(p['olderId'],p['newerId']) for p in pairs],
                         [(p['olderId'],p['newerId']) for p in b['matching']['pairs']])
