from unittest import TestCase
from studio_analytics.run_similarity import similar_session
from studio_analytics.run_duel import compare_splits
from studio_analytics.run_similarity_segments import compare_segments

class DifferentIntervalStructureTest(TestCase):
    def test_same_title_shows_whole_workouts_not_false_split_match(self):
        first,second,store=case()
        self.assertIs(compare_segments(store.read(first),store.read(second)),False)
        before={}
        found=similar_session(first,[second],store,report=before)
        self.assertIsNotNone(found)
        self.assertEqual(found['id'],str(second['id']))
        self.assertEqual(found['basis'],'title')
        self.assertIs(found['differentStructure'],True)
        self.assertFalse(found['differentRecovery'])
        self.assertIsNone(found['segments'])
        self.assertEqual(found['currentPace'],320)
        self.assertEqual(found['pulse'],151)
        self.assertNotIn('differentSegmentsDay',before)
        verdict=compare_splits(first,second,store.read(first),store.read(second))
        self.assertEqual(verdict['matched'],0)
        self.assertTrue(all(not row['comparable'] for row in verdict['km']))

    def test_can_compare_one_valid_measurement_without_fabricating_other(self):
        first,second,store=case()
        second['avgHeartRate']=None
        found=similar_session(first,[second],store)
        self.assertIsNotNone(found)
        self.assertIsNone(found['pulse'])
        self.assertIsNotNone(found['pace'])

    def test_unchanged_strict_match_beats_same_name_with_different_structure(self):
        first,second,store=case()
        exact={**second,'id':12,'date':'2026-12-12'}
        store.data[12]=variants(200, 400,400,400)
        found=similar_session(first,[second,exact],store)
        self.assertEqual(found['id'],'12')
        self.assertEqual(found['basis'],'blocks')
        self.assertFalse(found.get('differentStructure',False))

    def test_does_not_relax_qualifiers_for_generic_or_cross_subtype(self):
        first,second,store=case()
        self.assertIsNone(similar_session(first,[{**second,'type':'track_running'}],store))
        for row in (first,second):
            row['name']='Intervals'
            row['plan']['title']='Intervals'
        self.assertIsNone(similar_session(first,[second],store))

def variants(warm,*lengths):
    pos=warm; parts=[dict(kind='warmup',startMeters=0,endMeters=pos,seconds=80)]
    for length in lengths:
        parts.append(dict(kind='active',startMeters=pos,endMeters=pos+length,seconds=120));pos+=length
        parts.append(dict(kind='recovery',startMeters=pos,endMeters=pos+80,seconds=38));pos+=80
    parts.append(dict(kind='cooldown',startMeters=pos,endMeters=pos+420,seconds=90))
    return {'actualBlocks':parts}

class Store:
    def __init__(self):
        self.data={24:variants(300,400,400,400), 10:variants(450,800,400)}
    def read(self,row):
        return self.data[row['id']]

def case():
    def run(i,meters):
        return dict(id=i,date=f'2026-12-{i:02d}',type='running',name='Hill Sprint Ladder',
             distanceMeters=meters,paceSecondsPerKm=320,avgHeartRate=151,
             plan=dict(title='Hill Sprint Ladder',intent='intervals',status='matched'))
    return run(24,12000),run(10,8900),Store()

from studio_analytics.run_flexible_comparison import phase_comparison

def phases(count,warm=420,cool=260):
    offset=0
    result=[]
    def add(kind,meters,seconds):
        nonlocal offset
        result.append(dict(kind=kind,startMeters=offset,endMeters=offset+meters,seconds=seconds))
        offset+=meters
    add('warmup',warm,warm*.3)
    for i in range(count):
        add('active',1000,250+i)
        add('recovery',60+i,40+i)
    add('cooldown',cool,cool*.3)
    return result

def pair():
    a,b,store=case()
    one=phases(7,warm=1800,cool=2400); two=phases(5,warm=1500,cool=900)
    # A has a warmup composed of exactly two recorded laps; owner proof is opaque.
    pos,records=0,[]
    for phase in one:
        pos+=1
        view=dict(intensity={'active':'ACTIVE','warmup':'WARMUP','cooldown':'COOLDOWN','recovery':'REST'}[phase['kind']],
             distanceMeters=phase['endMeters']-phase['startMeters'],
             durationSeconds=phase['seconds'], avgHeartRate=158)
        if pos==1:
            records.extend([dict(view,lap=1,distanceMeters=700,durationSeconds=240,avgHeartRate=110),
                            dict(view,lap=2,distanceMeters=1100,durationSeconds=300,avgHeartRate=128)])
        else:
            records.append(dict(view,lap=pos+1))
    scope=('fixture-archive','fixture-account')
    left=dict(actualBlocks=one,mcpActivity={'schema':1,'scope':list(scope),'attempts':{'splits':{'state':'verified'}},'splits':records})
    right=dict(actualBlocks=two,protocol='fixture-confirmed',
          work=[{'number':i+1,'meters':1000,'seconds':250+i,'pulse':155,'pulseCoverage':.95} for i in range(5)])
    return a,b,left,right,scope

class PhaseComparisonTest(TestCase):
    def test_seven_vs_five_warmup_recovery_cooldown_actuals_and_no_fabricated_pulse(self):
        a,b,left,right,scope=pair()
        result=phase_comparison(a,b,left,right,scope)
        self.assertEqual((result['firstWork'],result['secondWork'],result['pairedWork']),(7,5,5))
        active=[r for r in result['rows'] if r['kind']=='active']
        self.assertEqual([r['number'] for r in active],list(range(1,8)))
        self.assertTrue(all(r['first'] and r['second'] for r in active[:5]))
        self.assertTrue(all(r['second'] is None for r in active[5:]))
        self.assertEqual(active[0]['first']['pulse'],158)
        self.assertEqual(active[0]['second']['pulse'],155)
        warm=next(r for r in result['rows'] if r['kind']=='warmup')
        cool=next(r for r in result['rows'] if r['kind']=='cooldown')
        self.assertEqual((warm['first']['seconds'],warm['second']['seconds']),(540,450))
        self.assertEqual((cool['first']['meters'],cool['second']['meters']),(2400,900))
        self.assertEqual(warm['first']['pulse'],120)
        self.assertIsNone(warm['second']['pulse'])
        self.assertEqual(warm['first']['pulseSource'],'weightedSplits')
        rest=[r for r in result['rows'] if r['kind']=='recovery']
        self.assertEqual([r['after'] for r in rest if r['second'] is not None],[1,2,3,4,5])
        self.assertEqual([r['after'] for r in rest if r['second'] is None],[6,7])

    def test_bad_scope_incomplete_metrics_and_wrong_lap_proof_leave_optional_pulse_blank(self):
        a,b,left,right,scope=pair()
        candidates=(phase_comparison(a,b,left,right,('fixture-archive','other')),
                    phase_comparison(a,b,left,right,None))
        left['mcpActivity']['splits'][4]['distanceMeters']+=1
        candidates+=phase_comparison(a,b,left,right,scope),
        for result in candidates:
            self.assertEqual(result['pairedWork'],5)
            self.assertTrue(all(r['first']['pulse'] is None for r in result['rows'] if r['first']))
        right['work'][0]['pulseCoverage']=.1
        first=next(r for r in phase_comparison(a,b,left,right,scope)['rows'] if r['kind']=='active')
        self.assertIsNone(first['second']['pulse'])

    def test_unequal_recovery_durations_do_not_equalize_or_block_known_pair(self):
        a,b,left,right,scope=pair()
        right['actualBlocks'][2]['seconds']=60
        first=next(r for r in phase_comparison(a,b,left,right,None)['rows'] if r['kind']=='recovery')
        self.assertEqual((first['first']['seconds'],first['second']['seconds']),(40,60))

    def test_differing_work_at_same_rank_is_never_shifted(self):
        a,b,left,right,scope=pair()
        # Insert a measured 600-m work phase in place of 1km at ordinal 2 and
        # preserve the chronology. The later known 1km work keeps its original index.
        for r in right['actualBlocks'][3:]:
            r['endMeters']-=400
            if r is not right['actualBlocks'][3]:
                r['startMeters']-=400
        result=phase_comparison(a,b,left,right,None)
        self.assertEqual(result['pairedWork'],4)
        second=[r for r in result['rows'] if r['kind']=='active' and r['number']==2]
        self.assertEqual(len(second),2)
        self.assertTrue(all(not (r['first'] and r['second']) for r in second))
        third=next(r for r in result['rows'] if r['kind']=='active' and r['number']==3)
        self.assertTrue(third['first'] and third['second'])