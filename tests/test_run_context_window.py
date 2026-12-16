from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from studio_analytics.run_context_window import (
    WINDOWS, carb_reference, evidence, recovery_bins, screen, since_long,
)
from studio_analytics.training_nutrition import preceding_load


NOW = datetime(2026, 2, 20, 7, 45, tzinfo=timezone(timedelta(hours=1)))


def run(key, hours=0, intent='easy', load=20, **fields):
    stamp = NOW - timedelta(hours=hours)
    return dict(id=str(key), type='running', date=str(stamp.date()), startedAt=stamp.isoformat(),
                plan=dict(intent=intent, status='matched'), distanceMeters=10000,
                avgHeartRate=142, paceSecondsPerKm=310, isSauna=False, trainingLoad=load) | fields


def coverage(day=NOW.date(), days=35):
    return {str(day-timedelta(days=i)): True for i in range(days)}


def obs(row, pulse, **fields):
    return dict(activityId=row['id'], day=row['date'], pace=310, pulse=pulse, measured=9,
                expected=10, partial=False) | fields


class ContextWindow(TestCase):
    def test_reference_excludes_shared_recent_days_and_requires_seven_confirmed_days(self):
        day = NOW.date()
        def key(i):
            return str(day-timedelta(days=i))

        def entry(n):
            return dict(entries=1, complete=True, estimated=False, carbs=n)

        food = {key(i):entry(500) for i in (-1,0,1,2,3,32)}
        food.update({key(4+i):entry(i*10) for i in range(6)})
        food[key(10)] = dict(entry(80), estimated=True)
        food[key(11)] = dict(entry(90), complete=False)
        food[key(12)] = entry(None)
        food[key(13)] = entry(-1)
        self.assertEqual(carb_reference(food,day), dict(n=6,center=None))
        food[key(31)] = entry(120)
        self.assertEqual(carb_reference(food,day), dict(n=7,center=30))

    def test_elapsed_96_includes_exact_boundary_and_excludes_future_and_sauna(self):
        self.assertEqual(WINDOWS, (24,48,72,96))
        anchor = run(1)
        rows = [anchor, run(2,-.1), run(3,0), run(4,96.001,'long'),
                run(5,1,isSauna=True), run(6,24,load=2), run(7,48,load=4),
                run(8,72,load=8), run(9,96,'long',16)]
        result = preceding_load(anchor,rows,coverage(),windows=WINDOWS)
        self.assertEqual([(r['hours'],r['load'],r['count']) for r in result],
                         [(24,2,1),(48,6,2),(72,14,3),(96,30,4)])
        self.assertEqual(since_long(anchor,rows,coverage())['hours'],96)
        self.assertEqual(since_long(anchor,rows[:-1],coverage()),dict(bucket=0))

    def test_nearest_prior_long_start_beats_list_order(self):
        anchor = run(1, intent='long')
        older, prior = run(2,73,'long'), run(3,24.5,'long',distanceMeters=21500)
        prior['plan']['status']='inferred'
        rows = [anchor, prior, older, run(4,0,'long'), run(5,-1,'long')]
        for records in [rows,rows[::-1]]:
            result = since_long(anchor,records,coverage())
            self.assertEqual(result['activityId'],prior['id'])
            self.assertEqual((result['hours'],result['bucket'],result['km'],result['inferred']),
                             (24.5,48,21.5,True))
        self.assertEqual(since_long(anchor,[run(6,0.5,'long')],coverage())['bucket'],24)

    def test_missing_coverage_ambiguous_time_and_unknown_load_are_not_rest(self):
        anchor = run(1)
        gaps = coverage(days=4)
        self.assertIsNone(since_long(anchor,[],gaps))
        self.assertIsNone(since_long(anchor,[run(2,48,'long',startedAt=None)],coverage()))
        self.assertIsNone(since_long(dict(anchor,startedAt=None),[],coverage()))
        for rows,days in [([],gaps),([run(2,95,load=None)],coverage()),
                          ([run(3,96,startedAt=None)],coverage())]:
            loads = preceding_load(anchor,rows,days,windows=WINDOWS)
            self.assertEqual([x['load'] for x in loads],[0,0,0,None])
            self.assertIsNone(loads[-1]['count'])

    def test_crossing_clock_transition_counts_elapsed_hours(self):
        # Four calendar days straddling a fall clock change contain 97 elapsed hours.
        end = date(2026,10,26)
        a = run(1,date=str(end),startedAt='2026-10-26T08:00:00+01:00')
        b = run(2,intent='long',date='2026-10-22',startedAt='2026-10-22T08:00:00+02:00')
        self.assertEqual(since_long(a,[b],coverage(end)),dict(bucket=0))
        c = dict(b,startedAt='2026-10-22T09:00:00+02:00')
        self.assertEqual(since_long(a,[c],coverage(end))['hours'],96)
        self.assertEqual(preceding_load(a,[c],coverage(end),windows=WINDOWS)[-1]['count'],1)
        ambiguous = dict(b,date='2026-10-25',startedAt='2026-10-25T02:15')
        self.assertIsNone(since_long(a,[ambiguous],coverage(end)))

    def test_recovery_bins_control_pace_coverage_and_sample_size(self):
        anchor = run(1)
        prior = [run(10+i,24*(i+1)) for i in range(9)]
        rows = [anchor,*prior,run(99,24*5+12,'long')]
        history = [obs(prior[0],130), obs(prior[1],140), obs(prior[2],135,pace=316),
                   obs(prior[3],154,pace=316.1),obs(prior[4],144),
                   obs(prior[5],130,measured=8),obs(prior[6],158,partial=True),
                   obs(prior[7],None),obs(prior[8],137,expected=0)]
        result = recovery_bins(anchor,rows,history,coverage(),dict(pace=310))
        by_hour = {r['hours']: r for r in result}
        self.assertEqual(by_hour[24],dict(hours=24,n=1,pulse=None))
        self.assertEqual(by_hour[0],dict(hours=0,n=1,pulse=None))
        self.assertEqual(by_hour[96]['n'],1)
        self.assertEqual(by_hour[72]['n'],1)
        self.assertEqual(sum(r['n'] for r in result),4)
        self.assertFalse(any(r['pulse'] for r in result))
        rows.pop()
        result = recovery_bins(anchor,rows,history[:3],coverage(),dict(pace=310))
        self.assertEqual(next(r for r in result if r['hours']==0),dict(hours=0,n=3,pulse=135))
        for r in recovery_bins(run(1,intent='intervals'),rows,history,coverage(),dict(pace=310)):
            self.assertEqual(r['n'],0)

    def test_sensor_screen_retains_no_archive_and_excludes_only_earlier_same_tasks(self):
        anchor = run(1)
        suspect = run(2,24,avgHeartRate=1)
        other = run(3,48,'tempo',avgHeartRate=1)
        same_day = run(4,1,avgHeartRate=1)
        missing = run(5,72)
        kept, skipped = screen(anchor,[anchor,suspect,other,same_day,missing],SimpleNamespace(read=lambda r:{}))
        self.assertEqual(kept,[anchor,other,same_day,missing])
        self.assertEqual(skipped,[dict(day=suspect['date'],reason='sensor')])

    def test_facts_follow_selected_activity_id_and_previous_day_on_two_run_days(self):
        anchor, other, previous = run(1),run(2,23),run(3,24)
        long_run = run(4,67,'long')
        rows = [anchor,other,previous,long_run]
        diagnostics = dict(history=[obs(previous,145)],current=obs(anchor,142),
                           overview=dict(previous=dict(day=previous['date'])))
        def data(r):
            pulse = {'1':142,'2':139,'3':145,'4':143}[r['id']]
            return dict(km=[dict(km=i,pace=310,pulse=pulse,coverage=1,pulseCoverage=1,stopped=0)
                            for i in range(1,11)])

        db = SimpleNamespace(execute=lambda *args: coverage().items())
        with patch('studio_analytics.run_context_window.read_activities',return_value=rows):
            facts = evidence(db,anchor,rows,SimpleNamespace(read=data),diagnostics,{})
        self.assertEqual(facts['startMs'],int(NOW.timestamp()*1000))
        self.assertEqual(diagnostics['history'][0]['startMs'],int((NOW-timedelta(days=1)).timestamp()*1000))
        self.assertEqual(facts['splits']['lower'],10)
        self.assertEqual(facts['longRun']['hours'],67)
        self.assertEqual(facts['previousLong']['hours'],43)
        self.assertEqual(facts['previousLong']['activityId'],facts['longRun']['activityId'])
        self.assertEqual([r['hours'] for r in facts['windows']],[24,48,72,96])
