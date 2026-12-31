"""Synthetic, in-memory run projections only. No provider, database or filesystem."""
from datetime import datetime, timezone
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

from studio_analytics import run_insights_api as api


DAY = '2026-01-01'
START = int(datetime(2026,1,1,tzinfo=timezone.utc).timestamp())
SCOPE = ('archive', 'owner')


def fixture(seconds=500):
    total = 4*seconds
    dto = dict(startTimeLocal=DAY+'T01:00:00', startTimeGMT=DAY+'T00:00:00Z',
               duration=seconds, elapsedDuration=seconds, distance=total, averageRunCadence=175,
               strideLength=115, verticalOscillation=7.4, verticalRatio=6.5, groundContactTime=263)
    session = dict(messageIndex=seconds+1, sport='running', subSport=None, startGmt=START,
                   endGmt=START+seconds, timerSeconds=seconds, elapsedSeconds=seconds, distanceMeters=total)
    fields = ['distance','heartRate','speed','enhancedSpeed','power','altitude','enhancedAltitude',
              'cadence','fractionalCadence','strideLength','groundContactTime','verticalOscillation','verticalRatio']
    samples = [[START+t, 4*t, 120, 3.5, 4, 0, 20, 100+t*.02, 87, .5, 1140, 262, 73, 6.4]
               for t in range(seconds+1)]
    trace = dict(version=2, source='garmin_original_fit', startGmt=START, endGmt=START+seconds,
                 fields=fields, samples=samples, recordCount=len(samples), sessions=[session],
                 messageIndices=list(range(len(samples))))
    mcp = dict(schema=1, scope=list(SCOPE), summaryDTO=dto, fitTrace=trace,
               attempts={k:{'state':'verified'} for k in ('summary','fit','splits')})
    row = dict(activity_id='42', activity_date=DAY, sport='running', data_json=None,
               distance_meters=total, duration_seconds=seconds, average_heart_rate=120,
               elevation_gain=0, training_load=10, rpe=None, feel=None, name='Synthetic')
    return row, mcp


class FitProjection(unittest.TestCase):
    def setUp(self):
        self.row,self.mcp = fixture()
        self.hill = dict(account=SCOPE[1])
        self.legacy = {}

    def read(self, run, kind='metrics'):
        return dict(mcpActivity=self.mcp, **self.legacy) if kind=='metrics' else {}

    def project(self):
        return api.one(self.row, self, SCOPE, self.hill)

    def test_pulse_zones_fallback_uses_measured_seconds_only(self):
        def view(bounds):
            return api.one(self.row, self, SCOPE, self.hill, profile_floors=bounds)
        floors = [100, 120, 140, 160, 180]
        self.assertEqual(view(floors)['zones'], [0,500,0,0,0])
        self.assertEqual(view(floors)['zoneSource'], 'fit')
        self.assertEqual(view([100,120,None,160,180])['zones'], [])
        self.assertEqual(view([100,120,110,160,180])['zones'], [])
        samples = self.mcp['fitTrace']['samples']
        samples[30][2] = None
        self.assertEqual(view(floors)['zones'], [0,498,0,0,0])
        for sample in samples[:60]:
            sample[2] = None
        self.assertEqual(view(floors)['zones'], [])

    def test_pulse_zones_original_precedes_fit_and_pause_is_not_timer_time(self):
        floors = [100, 120, 140, 160, 180]
        def view():
            return api.one(self.row, self, SCOPE, self.hill, profile_floors=floors)
        self.row['data_json'] = json.dumps(dict(id='42',date=DAY,type='running',isRun=True,
            distanceMeters=2000,durationSeconds=500,zoneSeconds=[0,50,450,0,0]))
        self.assertEqual(view()['zones'],[0,50,450,0,0])
        self.assertNotIn('zoneSource',view())
        self.row['data_json'] = None
        self.row['duration_seconds'] = 450
        self.mcp['summaryDTO']['duration'] = 450
        self.mcp['fitTrace']['sessions'][0]['timerSeconds'] = 450
        self.assertEqual(view()['zones'], [])

    def test_one_second_recordings_and_units(self):
        before = json.dumps(self.mcp)
        run = self.project()
        self.assertEqual(len(run['bins']),34)
        self.assertEqual(run['period'],15)
        self.assertEqual(run['bins'][0],[0,60,120,4,0,100.15,87.5])
        self.assertEqual(run['bins'][-1][:2],[495,2000])
        self.assertEqual(run['cadenceUnit'],'rpm')
        self.assertEqual([x['km'] for x in run['km']],[1,2])
        for km in run['km']:
            self.assertEqual(km['pace'],250)
            self.assertEqual(km['coverage'],1)
            self.assertEqual(km['pulse'],120)
            self.assertEqual(km['power'],0)
            self.assertEqual(km['cadenceSpm'],175)
            self.assertEqual(km['strideLength'],1.14)
            self.assertEqual(km['groundContactTime'],262)
            self.assertEqual(km['verticalOscillation'],7.3)
            self.assertEqual(km['verticalRatio'],6.4)
        self.assertEqual(run['s']['strideLength'],1.15)
        self.assertEqual(run['s']['averageCadence'],175)
        self.assertEqual(run['s']['verticalOscillation'],7.4)
        self.assertEqual(run['s']['verticalRatio'],6.5)
        self.assertEqual(run['s']['groundContactTime'],263)
        self.assertEqual(len(run['hill']['points']),21)
        self.assertEqual(run['hill']['gaps'],[])
        self.assertEqual(run['hill']['points'][0],0)
        self.assertEqual(run['path'],[])
        self.assertNotIn(str(START),json.dumps(run))
        self.assertEqual(json.dumps(self.mcp),before)

    def test_measured_distance_at_start_preserves_first_crossing_and_dynamics(self):
        trace = self.mcp['fitTrace']
        trace['samples'][0][1] = 1.5
        del self.mcp['summaryDTO']['verticalRatio']
        run = self.project()
        self.assertEqual(run['s']['verticalRatio'],6.4)
        self.assertEqual([x['km'] for x in run['km']],[1,2])
        first = run['km'][0]
        self.assertEqual(first['coverage'],.9985)
        self.assertEqual(first['pace'],250)
        self.assertEqual(first['moving'],250)
        self.assertEqual(first['stopped'],0)
        self.assertEqual(first['ascent'],5)
        self.assertEqual(trace['samples'][0][1],1.5)
        for sample in trace['samples'][:100]:
            sample[-1] = None
            sample[6] = sample[7] = None
        trace['samples'][3][1] = trace['samples'][2][1]
        run = self.project()
        self.assertNotIn('verticalRatio',run['s'])
        self.assertNotIn('ascent',run['km'][0])
        self.assertEqual(run['km'][0]['stopped'],1)
        self.assertEqual(run['km'][0]['moving'],249)
        for sample in trace['samples']:
            sample[1] = max(25,sample[1])
        self.assertEqual([km['km'] for km in self.project()['km']],[2])

    def test_short_run_partial_bin_and_exact_boundary(self):
        for seconds, expected in ((7,1),(15,1),(16,2),(30,2)):
            self.row,self.mcp = fixture(seconds)
            run = self.project()
            self.assertEqual(len(run['bins']),expected)
            self.assertEqual(run['bins'][-1][1],4*seconds)
            self.assertEqual(run['km'],[])
            self.assertEqual(bool(run['hill']),4*seconds>=100)

    def test_legacy_and_matching_km_are_preserved(self):
        self.row['data_json'] = json.dumps(dict(id='42', date=DAY, type='running', isRun=True,
                                                 distanceMeters=2000, durationSeconds=500, strideLength=1.2))
        self.legacy = dict(km=[dict(km=1, coverage=1, pace=241, power=275, pulse=122, pulseCoverage=1)],
                           multisport={'track':dict(periodSeconds=10,bins=[
                               dict(fromSeconds=0, metrics={'distance':dict(v=40,n=1), 'heartRate':dict(v=128,n=2)})])})
        name = sha256(b'42').hexdigest()[:20]+'.json'
        info = dict(kind='run',date=DAY,distance=2000)
        self.hill['profiles'] = {name:dict(metadata=dict(file=name,**info),
                                           summary=dict(profile=[0,3],breaks=[1],**info))}
        run = self.project()
        self.assertEqual(run['s']['strideLength'],1.2)
        self.assertEqual(run['period'],10)
        self.assertEqual(run['bins'][0][:3],[0,40,128])
        self.assertEqual(run['hill'],dict(points=[0,3],gaps=[1]))
        self.assertEqual([x['km'] for x in run['km']],[1,2])
        self.assertEqual(run['km'][0]['pace'],241)
        self.assertEqual(run['km'][0]['power'],275)
        self.assertEqual(run['km'][0]['strideLength'],1.14)

    def test_lap_cadence_must_agree_with_duration_weighted_summary(self):
        for values, expected in (((87,88),[174,176]), ((174,176),[174,176]), ((71,72),[None,None])):
            self.mcp['splits'] = [dict(lap=i+1,distanceMeters=1000,durationSeconds=250,cadence=v)
                                  for i,v in enumerate(values)]
            self.assertEqual([x.get('cadenceSpm') for x in self.project()['laps']],expected)
        self.mcp['splits'][0]['durationSeconds'] = 200
        self.assertFalse(any('cadenceSpm' in lap for lap in self.project()['unalignedLaps']))

    def test_reject_foreign_unverified_or_inconsistent_records(self):
        for change in (
            lambda m: m.update(scope=['archive','different']),
            lambda m: m['attempts']['fit'].update(state='partial'),
            lambda m: m['summaryDTO'].update(startTimeLocal='2025-01-01'),
            lambda m: m['summaryDTO'].update(startTimeGMT=DAY+'T12:00:00'),
            lambda m: m['fitTrace']['sessions'][0].update(sport='cycling'),
            lambda m: m['fitTrace']['sessions'][0].update(distanceMeters=1500),
            lambda m: m['fitTrace']['samples'][200].__setitem__(1,50),
            lambda m: m['fitTrace']['samples'][200].__setitem__(2,float('nan')),
        ):
            self.row,self.mcp = fixture()
            change(self.mcp)
            run = self.project()
            self.assertEqual((run['bins'],run['hill'],run['km']),([],{},[]))

    def test_short_fit_v1_and_enhanced_value_fallback(self):
        self.row,self.mcp = fixture(60)
        trace = self.mcp['fitTrace']
        for row in trace['samples']:
            row[4] = row[7] = None
        self.assertEqual(self.project()['bins'][0][3:6],[3.5,0,20])
        self.mcp['fitTrace'] = dict(version=1, source=trace['source'],startGmt=START,endGmt=START+60,
                                    fields=trace['fields'][:3],samples=[r[:4] for r in trace['samples']])
        self.assertEqual(self.project()['bins'][0],[0,60,120,3.5,None,None,None])

    def test_do_not_bridge_missing_data_or_infer_timer_from_elapsed(self):
        trace = self.mcp['fitTrace']
        del trace['samples'][91:130]
        del trace['messageIndices'][91:130]
        trace['recordCount'] = len(trace['samples'])
        projected = self.project()
        self.assertNotIn(105,[row[0] for row in projected['bins']])
        self.assertTrue(projected['hill']['gaps'])
        self.assertEqual([km['km'] for km in projected['km']],[2])
        self.row,self.mcp = fixture()
        self.row['duration_seconds'] = 450
        self.mcp['summaryDTO']['duration'] = 450
        self.mcp['fitTrace']['sessions'][0]['timerSeconds'] = 450
        self.assertFalse(self.project()['km'])

    def test_first_sample_at_one_second_and_stationary_gap(self):
        trace = self.mcp['fitTrace']
        trace['samples'].pop(0)
        trace['messageIndices'].pop(0)
        trace['recordCount'] -= 1
        km = self.project()['km']
        self.assertEqual([x['pace'] for x in km],[250,250])
        self.assertAlmostEqual(km[0]['pulseCoverage'],249/250)
        # A hole with the same distance at both ends must invalidate that
        # kilometre even though all 1,000 metres were actually measured.
        del trace['samples'][100:114]
        del trace['messageIndices'][100:114]
        trace['recordCount'] -= 14
        for sample in trace['samples'][100:]:
            t = sample[0]-START
            sample[1] = 400+600*(t-115)/135 if t<250 else 4*t
        self.assertEqual([x['km'] for x in self.project()['km']],[2])

    def test_indoor_has_dynamics_but_no_outdoor_profile_or_invented_cadence(self):
        self.row['sport'] = 'treadmill_running'
        for sample in self.mcp['fitTrace']['samples']:
            sample[8] = None
        result = self.project()
        self.assertEqual(result['hill'],{})
        self.assertEqual(len(result['km']),2)
        self.assertEqual(result['km'][0]['groundContactTime'],262)
        self.assertIsNone(result['km'][0]['cadenceSpm'])
        self.assertIsNone(result['cadenceUnit'])

    def test_no_projection_for_activities_without_fit(self):
        del self.mcp['fitTrace']
        with patch.object(api.run_insights_fit,'projection',side_effect=AssertionError('unexpected projection')):
            self.assertEqual(self.project()['bins'],[])
