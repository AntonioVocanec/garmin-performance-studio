import json
from types import SimpleNamespace
from unittest import TestCase

from studio_analytics.run_expected import expected


def activity(day, pulse=140, **changes):
    return dict(id=day, date=f'2026-03-{day:02d}', type='running', plan=dict(intent='easy'),
                distanceMeters=4000, durationSeconds=1200, avgHeartRate=pulse,
                paceSecondsPerKm=300, elevationGain=8, previousLoad=0) | changes


def metrics(run):
    return dict(temperature=15, humidity=50, km=[
        dict(km=i, pulse=run['avgHeartRate'], pace=run['paceSecondsPerKm'], stopped=0,
             coverage=1, pulseCoverage=1, power=300, head=0)
        for i in range(1, 5)])


class ExpectedPulse(TestCase):
    def setUp(self):
        self.current = activity(20, 148)
        self.runs = [activity(i, p) for i, p in enumerate([140]*5 + [144, 132, 142], 1)]
        self.rows = [dict(day=r['date'], activityId=str(r['id']), load=0, pulse=r['avgHeartRate'])
                     for r in self.runs]
        self.data = {r['id']: metrics(r) for r in self.runs + [self.current]}

    def predict(self):
        store = SimpleNamespace(read=lambda r: self.data[r['id']])
        result = expected(self.current, self.rows[::-1], self.runs + [self.current], store)
        json.dumps(result, allow_nan=False)
        return result

    def test_validation_independent_of_selected_distance_and_future_records(self):
        store = SimpleNamespace(read=lambda r: self.data[r['id']])
        for r in self.runs:
            r.update(distanceMeters=3500, durationSeconds=1050)
            self.data[r['id']]['km'].pop()
        older = [activity(i, distanceMeters=3000, durationSeconds=900) for i in range(9, 15)]
        for r in older:
            self.data[r['id']] = metrics(r)
            self.data[r['id']]['km'].pop()
        r = expected(self.current, self.rows, self.runs+older+[activity(21)], store, validation_loads={})
        self.assertEqual(r['n'],8)
        self.assertEqual(len(r['checks']),9)
        self.assertTrue(all(c['through']<c['day']<self.current['date'] for c in r['checks']))

    def test_two_runs_on_a_date_choose_nearest_for_each_validation_target(self):
        store = SimpleNamespace(read=lambda r: self.data[r['id']])
        for r in self.runs[:5]:
            r['avgHeartRate'] = 155
            self.data[r['id']] = metrics(r)
        for r in self.runs[5:]:
            r['avgHeartRate'] = 135
            self.data[r['id']] = metrics(r)
        extra = [activity(i,135,id='0'+str(i),distanceMeters=3500,durationSeconds=1050) for i in range(1,6)]
        for r in extra:
            self.data[r['id']] = metrics(r)
            self.data[r['id']]['km'].pop()
        r = expected(self.current,self.rows,extra+self.runs,store,validation_loads={})
        self.assertEqual(r['mae'],20)
        self.assertEqual(r['n'],8)

    def test_calendar_folds_mae_and_empirical_band(self):
        r = self.predict()
        self.assertEqual((r['status'], r['n'], r['center'], r['actual'], r['delta']),
                         ('ok', 8, 140, 148, 8))
        self.assertEqual((r['mae'], r['low'], r['high']), (4.67, 133.6, 146.4))
        self.assertEqual(r['dates'], [row['day'] for row in self.rows])
        self.assertEqual([x['n'] for x in r['checks']], [5, 6, 7])
        self.assertEqual([x['day'] for x in r['checks']], r['dates'][5:])
        for check in r['checks']:
            self.assertLess(check['through'], check['day'])
            self.assertEqual(check['predicted'], 140)
        self.assertEqual(set(r['factors']),
                         {'power', 'pace', 'duration', 'temp', 'humidity', 'head', 'ascent', 'load'})

    def test_anchor_outcome_and_same_day_training_load_cannot_inform_model(self):
        before = self.predict()
        self.current.update(avgHeartRate=125, trainingLoad=1000)
        self.data[20] = metrics(self.current)
        self.assertEqual(self.predict(), dict(before, actual=125, delta=-15))

    def test_fold_fits_all_earlier_eligible_runs_before_anchor_similarity_filter(self):
        before = self.predict()
        # Day 8 differs from day 20 by 7 s/km but is within 6 s/km of days 1-7.
        for r in self.runs:
            r.update(paceSecondsPerKm=307 if r['id']==8 else 301)
            self.data[r['id']] = metrics(r)
        after = self.predict()
        self.assertEqual(after['n'], 7)
        self.assertEqual(after['checks'], before['checks'])
        self.runs[-1].update(avgHeartRate=170)
        self.rows[-1].update(pulse=170)
        self.data[8] = metrics(self.runs[-1])
        self.assertEqual(self.predict()['checks'][:2], before['checks'][:2])

    def test_duplicates_overlap_and_future_do_not_change_evidence(self):
        before = self.predict()
        for day in (1, 20, 21):
            extra = activity(day, 170, id=100+day)
            self.runs.append(extra)
            self.rows.append(dict(day=extra['date'], activityId=str(extra['id']), pulse=170))
        self.rows.append(self.rows[1])
        self.assertEqual(self.predict(), before)

    def test_no_number_until_both_sample_and_validation_have_support(self):
        for size, status in ((7, 'validation'), (4, 'history'), (0, 'history')):
            self.rows = self.rows[:size]
            r = self.predict()
            self.assertEqual((r['status'], r['n'], len(r['checks'])), (status, size, max(0, size-5)))
            for key in ('low', 'high', 'center', 'mae', 'delta'):
                self.assertIsNone(r[key])

    def test_missing_and_conflicting_sensors(self):
        self.rows[0].update(pulse=None)
        self.data[2]['km'][0]['pulseCoverage'] = .89
        self.runs[2]['avgHeartRate'] = 155
        self.assertEqual(self.predict()['n'], 5)
        self.current['avgHeartRate'] = 160
        self.assertEqual(self.predict()['status'], 'sensor')
        self.data[20] = {}
        self.assertEqual(self.predict()['status'], 'sensor')

    def test_nonsteady_and_different_tasks(self):
        self.runs[0]['plan']['intent'] = 'recovery'
        self.runs[1]['type'] = 'trail_running'
        self.assertEqual(self.predict()['n'], 6)
        for intent in ('intervals', 'long', 'tempo', 'undecided'):
            self.current['plan']['intent'] = intent
            self.assertEqual(self.predict()['status'], 'task')

    def test_known_mismatches_excluded_missing_factors_are_not_zero(self):
        self.runs[0]['paceSecondsPerKm'] += 7
        self.runs[1]['durationSeconds'] = 1500
        self.runs[2]['elevationGain'] = 24
        self.data[4]['temperature'] = 20
        self.data[5]['humidity'] = 61
        self.rows[5]['load'] = 31
        for split in self.data[7]['km']:
            split['head'] = -4
        for split in self.data[8]['km']:
            split['power'] = 325
        self.assertEqual(self.predict()['n'], 0)
        self.current.update(previousLoad=None, elevationGain=None)
        self.data[20].update(temperature=None, humidity=None)
        for split in self.data[20]['km']:
            split.update(power=None, head=None)
        r = self.predict()
        self.assertEqual(r['n'], 6)
        self.assertEqual(set(r['factors']), {'pace', 'duration'})
