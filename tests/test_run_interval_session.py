import json
from types import SimpleNamespace
from unittest import TestCase

from studio_analytics.run_expected import expected


def workout(pulses, floating=False):
    work, easy, steps = [], [], []
    for i, pulse in enumerate(pulses):
        steps.append(['active','DISTANCE',400,240])
        work.append(dict(number=len(work)+1, unit='DISTANCE', planned=400, target=240,
                         pace=240, pulse=pulse, pulseCoverage=.9, seconds=96, meters=400,
                         startHR=120+i, endHR=160+i, power=300+i, restKind='active',
                         floatSeconds=61 if floating else None, rest=None if floating else 61,
                         drop60=20-i, drop30=10-i))
        if floating:
            easy.append(len(work)+1)
            steps.append(['active','DISTANCE',200,305])
            work.append(dict(number=len(work)+1, unit='DISTANCE', planned=200, target=305,
                             pace=305, pulse=145, pulseCoverage=.98, seconds=61, rest=None))
        else:
            steps.append(['recovery','TIME',60,None])
    return dict(protocol='hash', work=work, easy=easy, steps=steps)


class IntervalSession(TestCase):
    def session(self, data):
        store = SimpleNamespace(read=lambda r:data)
        target = dict(id=1,date='2026-03-10',type='running',plan=dict(intent='intervals'),
                      distanceMeters=6000,avgHeartRate=152,paceSecondsPerKm=270)
        result = expected(target,[],[target],store,validation_loads={})['repeats']
        json.dumps(result,allow_nan=False)
        self.assertEqual(result['n'],0)
        return result['session']

    def test_explicit_active_floats_odd_middle_and_prior_work(self):
        result = self.session(workout([150,152,196,160,162],floating=True))
        self.assertEqual(result['status'],'ok')
        self.assertEqual(result['early'],[1,3])
        self.assertEqual(result['late'],[7,9])
        self.assertEqual(result['workBefore'],288)
        self.assertEqual(result['pulse'],dict(early=151,late=161,delta=10,n=2,
                                              earlyNumbers=[1,3],lateNumbers=[7,9]))
        self.assertEqual((result['paceBand'],result['pulseBand']),('similar','higher'))
        self.assertEqual(result['firstRise'],7)
        for key in ('power','startHR','endHR'):
            self.assertEqual(result[key]['delta'],3)
        for key in ('drop30','drop60'):
            self.assertEqual(result[key]['lateNumbers'],[5,7])
            self.assertEqual(result[key]['delta'],-2)

    def test_compare_unrounded_values_and_ignore_unpaired_pulse(self):
        data = workout([150]*3+[156]*3)
        for lap in data['work'][3:]:
            lap['pace']=245.04
        result=self.session(data)
        self.assertEqual(result['paceBand'],'slower')
        self.assertIsNone(result['firstRise'])
        odd=workout([150]*5)
        odd['work'][2].update(pulse=None,pulseCoverage=0)
        self.assertEqual(self.session(odd)['status'],'ok')

    def test_unavailable_or_short(self):
        self.assertIsNone(self.session(dict(workout([140]*4),protocol=None)))
        self.assertEqual(self.session(workout([140]*3))['status'],'short')
        for update in (dict(pulseCoverage=.89),dict(pulse=None),dict(seconds=19),dict(meters=40)):
            data = workout([150]*4)
            data['work'][1].update(update)
            self.assertEqual(self.session(data)['status'],'pulse')
        self.assertIsNone(self.session(workout([150]*4))['drop60'])

    def test_recovery_excludes_last_and_insufficient_measurements(self):
        data = workout([140]*7)
        data['work'][-1].update(drop30=-99,drop60=-99)
        data['work'][0].update(drop30=None,drop60=None,power=None,startHR=30)
        data['work'][1].update(drop60=None,power=0)
        result = self.session(data)
        self.assertEqual(result['status'],'ok')
        self.assertIsNone(result['power'])
        self.assertIsNone(result['drop60'])
        self.assertEqual(result['drop30']['n'],2)
        self.assertEqual(result['drop30']['earlyNumbers'],[2,3])
        self.assertEqual(result['drop30']['lateNumbers'],[5,6])
        self.assertEqual(result['startHR']['earlyNumbers'],[2,3])
        self.assertEqual(result['endHR']['n'],3)

    def test_mixed_or_unknown_recovery_suppresses_verdict(self):
        for update in (dict(restKind='still'),dict(restKind='mixed'),dict(rest=None),
                       dict(rest=67),dict(restReason='gap')):
            data = workout([140,145,150,155,160,165])
            data['work'][1].update(update)
            result = self.session(data)
            self.assertEqual(result['status'],'rest')
            self.assertIsNotNone(result['pulse'])
            for k in ('drop30','drop60','paceBand','pulseBand','firstRise'):
                self.assertIsNone(result[k])
        data = workout([150]*6)
        data['steps'][3][2] = 62
        self.assertEqual(self.session(data)['status'],'rest')
        data = workout([150]*6, floating=True)
        data['work'][1]['pace'] += 11
        self.assertEqual(self.session(data)['status'],'rest')

    def test_repetitions_do_not_bridge_a_different_work_task(self):
        data = workout([150]*7)
        data['work'][3]['planned'] = data['steps'][6][2] = 800
        self.assertEqual(self.session(data)['status'],'short')
        data = workout([150]*8)
        data['work'][3]['planned'] = data['steps'][6][2] = 800
        result = self.session(data)
        self.assertEqual(result['early'],[5,6])
        self.assertEqual(result['late'],[7,8])
        self.assertEqual(result['workBefore'],576)

    def test_first_rise_requires_consecutive_late_repeats_at_similar_pace(self):
        data = workout([150,150,150,157,150,157])
        self.assertIsNone(self.session(data)['firstRise'])
        data['work'][4].update(pulse=156,pace=246)
        self.assertIsNone(self.session(data)['firstRise'])
        data['work'][4]['pace'] = 245
        self.assertEqual(self.session(data)['firstRise'],4)
        for r in data['work'][3:]:
            r.update(pulse=155,pace=245)
        result = self.session(data)
        self.assertEqual((result['pulseBand'],result['paceBand']),('similar','similar'))
        self.assertIsNone(result['firstRise'])
        for r in data['work'][3:]:
            r.update(pulse=142,pace=246)
        result = self.session(data)
        self.assertEqual((result['pulseBand'],result['paceBand']),('lower','slower'))

    def test_drop_checkpoint_cannot_exceed_recovery_length(self):
        data = workout([150]*6)
        for lap in data['work']:
            lap['rest'] = 45
        result = self.session(data)
        self.assertIsNone(result['drop60'])
        self.assertEqual(result['drop30']['n'],2)
