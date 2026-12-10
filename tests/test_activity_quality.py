import unittest

from studio_analytics.activity_quality import analyze
from studio_analytics.coverage_audit import coverage


def chart(rows, fields=None):
    fields=fields or [('elapsedSeconds','s'),('directHeartRate','bpm'),('directSpeed','m/s'),
                      ('directPower','W'),('sumDistance','m'),('directElevation','m')]
    return dict(metricDescriptors=[dict(metricsIndex=i,key=k,unit={'key':u}) for i,(k,u) in enumerate(fields)],
                activityDetailMetrics=[{'metrics':r} for r in rows])


def report(rows,fields=None,elapsed=100):
    return analyze(chart(rows,fields),dict(elapsedDuration=elapsed,movingDuration=10),
                   dict(id='sample',date='2026-10-10',type='running'))


class ActivityQualityTests(unittest.TestCase):
    def test_numeric_and_temporal_coverage(self):
        q=report([[i,140,4,250,i*4,50+i] for i in range(11)])
        self.assertEqual(q['metrics']['speed']['sampleFraction'],1)
        self.assertEqual(q['metrics']['speed']['elapsedFraction'],.1)
        self.assertEqual(q['pairs']['speed+grade']['validIntervals'],10)
        self.assertEqual(q['pairs']['heartRate+power']['supportedSeconds'],10)
        self.assertEqual(q['segments'][0]['distanceMeters'],40)
        self.assertEqual(q['segments'][0]['powerSD'],0)

    def test_missing_different_frequencies_and_unknown_units(self):
        q=report([[0,140,4,170],[1,None,5,170],[2,155,None,170],[3,160,6,171]],
                 [('elapsedSeconds','s'),('directHeartRate','bpm'),('directSpeed','m/s'),('directRunCadence','cycles/min')])
        self.assertEqual(q['pairs']['heartRate+speed']['valid'],2)
        self.assertEqual(q['pairs']['heartRate+speed']['supportedSeconds'],0)
        self.assertEqual(q['metrics']['power']['missing'],4)
        self.assertEqual(q['metrics']['cadence']['unknownUnit'],4)

    def test_malformed_timestamps_duplicates_gaps_and_pause(self):
        q=report([[v,130,3] for v in [0,2,1,1,3,None,-1,240,241,243]],elapsed=245)
        self.assertEqual(q['timing']['unusableTime'],2)
        self.assertEqual(q['timing']['duplicateRows'],2)
        self.assertGreater(q['timing']['outOfOrder'],0)
        self.assertEqual(q['timing']['longestGap'],237)
        self.assertEqual(q['metrics']['heartRate']['duplicates'],2)
        self.assertEqual(q['timing']['gaps'],1)
        self.assertEqual([s['duration'] for s in q['segments']],[1,3])
        self.assertEqual(q['pauseEvidence'],'unknown')
        self.assertGreater(q['timing']['irregularIntervals'],0)

    def test_workout_phases_autopause_and_sensor_anomaly(self):
        # Warm-up, work/recovery, gap, cooldown. Their purpose is fixture truth only.
        q=report([[t,hr,s,None,d,12] for t,hr,s,d in [(0,110,2,0),(1,145,4,4),
            (2,180,9,13),(3,139,3,16),(4,250,20,2),(300,90,1,20),(301,None,0,20)]])
        self.assertEqual(q['metrics']['heartRate']['valid'],6)
        self.assertEqual(q['metrics']['speed']['valid'],7)
        self.assertEqual(q['timing']['decreasingDistanceIntervals'],1)
        self.assertIsNone(q['segments'][0]['distanceMeters'])
        self.assertEqual(q['structure']['executedStepBoundaries'],'unknown')
        self.assertEqual(len(q['segments']),2)

    def test_timezones_relative_and_unit_conversions(self):
        fields=[('timestamp','s'),('directStrideLength','cm'),('verticalOscillation','mm')]
        q=report([['2026-10-10T10:00:00+02:00',120,84],['2026-10-10T08:00:01Z',None,80]],fields)
        self.assertEqual(q['timing']['spanSeconds'],1)
        self.assertEqual(q['metrics']['strideLength']['unit'],'m')
        self.assertEqual(q['metrics']['strideLength']['valid'],1)
        q=report([['2026-10-10T08:00:02',1],['bad',2]],fields)
        self.assertEqual(q['status'],'noUsableSamples')
        q=report([[0,200],[1000,201]],[('elapsedMilliseconds','ms'),('directHeartRate','bpm')])
        self.assertEqual(q['timing']['spanSeconds'],1)
        q=report([[0,125],['2026-12-10T08:00:00Z',124]],[('elapsedSeconds','s'),('directHeartRate','bpm')])
        self.assertTrue(q['timing']['mixedClocks'])
        self.assertEqual(q['timing']['unique'],0)

    def test_garmin_clock_and_explicit_timer_break(self):
        q=report([[1700000000000+t*1000,timer,140,4] for t,timer in [(0,0),(1,1),(2,1),(3,2)]],
                 [('directTimestamp','gmt'),('sumTimerDuration','second'),('directHeartRate','bpm'),('directSpeed','mps')])
        self.assertEqual(q['timing']['timerBreakIntervals'],1)
        self.assertEqual(q['pauseEvidence'],'elapsedTimeWithoutTimerAdvance')
        self.assertEqual(len(q['segments']),2)
        self.assertEqual(q['pairs']['heartRate+speed']['supportedSeconds'],2)

    def test_treadmill_no_gps_invalid_measurement_and_partial_source(self):
        q=analyze(chart([[0,145,3],[1,'invalid',3],[2,150,-1]]),{},
                  {'id':'1','type':'treadmill_running'},'stale')
        self.assertEqual(q['status'],'stale')
        self.assertEqual(q['metrics']['speed']['valid'],2)
        self.assertEqual(q['metrics']['speed']['invalid'],1)
        self.assertIsNone(q['metrics']['speed']['elapsedFraction'])
        self.assertEqual(q['pairs']['speed+grade']['validIntervals'],0)

    def test_coverage_counts_means_and_censoring(self):
        rows=[dict(id=str(i),date='2026-12-'+day,startedAt='2026-12-'+day+'T'+hour+':00:00',
              isRun=True,type=kind,distanceMeters=5000,paceSecondsPerKm=300,avgHeartRate=hr,elevationGain=10)
              for i,(day,hour,kind,hr) in enumerate([('01','07','running',130),('08','08','running',130),
                ('08','09','running',130),('08','10','running',160),('08','11','running',140),('09','08','treadmill_running',140)],1)]
        out=coverage(rows,set())
        data={(r['group'],r['days'],r['metric']):r for r in out}
        for days in (7,14,28,56):
            pulse=data['running',days,'avgHeartRate']
            self.assertEqual(pulse['bins'],[1,1,1,2])
            self.assertEqual(pulse['meanMinusMedian']['maximum'],7.5)
            self.assertEqual(pulse['zeroIncomplete'],1)
            self.assertEqual(data['treadmill_running',days,'avgHeartRate']['bins'],[1,0,0,0])
