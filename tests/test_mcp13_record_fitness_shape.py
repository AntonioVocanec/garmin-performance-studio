"""Synthetic reproductions of the sanitized live PR/Fitness Age field shapes."""
from datetime import timedelta
import unittest
from tests import test_mcp_profile_extra as fixtures
from tests.test_mcp_profile_extra import TODAY, DAY, PRIOR, pr
from studio_analytics import mcp_profile_companion_contract as contract, mcp_profile_extra as local


def actual_record(n=1, type_id=3, **changes):
    row=pr(n,typeId=type_id,activityStartDateTimeLocal=1_700_000_000_000,
           activityStartDateTimeLocalFormatted=DAY+'T23:45:00.0',
           activityStartDateTimeInGMT=1_700_000_000_000,
           actStartDateTimeInGMTFormatted=(TODAY+timedelta(days=1)).isoformat()+'T01:45:00.0',
           prStartTimeLocalFormatted=None,prStartTimeLocal=None)
    row.update(changes)
    return row


def goal_record(typ):
    return pr(typ,typeId=typ,activityType=None,activityId=0,activityName=None,
              activityStartDateTimeLocal=None,activityStartDateTimeLocalFormatted=None,
              prStartTimeLocal=1_700_000_000_000,value=0.0 if typ==16 else 42.0)


def actual_fitness(**changes):
    # No calendarDate: actual provider instead returned explicit lastUpdated.
    raw=dict(lastUpdated=DAY+'T08:13:00.0',fitnessAge=26.375,chronologicalAge=32,
             achievableFitnessAge=24.25,previousFitnessAge=26.5,
             components={"bmi": {"lastMeasurementDate": PRIOR, "stale": False, "value": 23.125},
                         "rhr": {"stale": False, "value": 44},
                         "vigorousDaysAvg": {"numOfWeeksForIm": 4, "potentialAge": 25.25,"priority": 1,
                                              "stale": False,"targetValue": 3,"value": 2.125}})
    raw.update(changes)
    return raw


class SourceShape(unittest.TestCase):
    def test_numeric_activity_timestamp_uses_formatted_local_day_not_gmt(self):
        raw=actual_record();item=contract.record_item(raw)
        self.assertEqual(item['date'],DAY)
        self.assertEqual(item['activityStartDateTimeLocal'],raw['activityStartDateTimeLocal'])
        self.assertEqual(item['activityStartDateTimeLocalFormatted'],raw['activityStartDateTimeLocalFormatted'])
        self.assertEqual(item['value'],raw['value'])
        self.assertEqual(contract.record_item(item),item)

    def test_missing_conflicting_local_date_remains_unknown(self):
        for raw in (actual_record(activityStartDateTimeLocalFormatted=None),
                    actual_record(prStartTimeLocalFormatted=PRIOR+'T23:45:00.0'),
                    actual_record(activityStartDateTimeLocalFormatted='not a date'),
                    actual_record(status='PENDING'),actual_record(activityType='cycling')):
            with self.subTest(raw=raw):
                self.assertEqual(contract.project_records([raw])['items'],[])

    def test_activity_and_record_id_exceptions_are_narrow(self):
        ride=actual_record(10,10,activityType='virtual_ride')
        goal=goal_record(12)
        for raw in (actual_record(activityId=0),dict(ride,activityId=0),dict(ride,typeId=11),
                    dict(ride,activityType='other'),dict(goal,activityType='running'),
                    dict(goal,prStartTimeLocalFormatted=None),
                    *(dict(goal,id=v) for v in (0,-1,None,False,'0')),
                    *(dict(goal,activityId=v) for v in (-1,False,'0',0.0))):
            with self.subTest(raw=raw):
                self.assertEqual(contract.project_records([raw]),{'coverage':'partial','items':[]})

    def test_zero_only_for_explicit_weekly_streak_without_activity(self):
        weekly=goal_record(16)
        for zero in (0,0.0):
            item=contract.record_item(dict(weekly,value=zero))
            self.assertEqual(item['value'],0)
            self.assertNotIn('activityId',item)
            self.assertEqual(contract.record_item(item),item)
        for raw in (actual_record(value=0),actual_record(10,10,activityType='virtual_ride',value=0),
                    dict(weekly,activityId=123),dict(weekly,activityId=123,activityType='running'),
                    *(dict(goal_record(t),value=0) for t in range(12,16)),
                    *(dict(weekly,value=v) for v in (False,None,'0',-1))):
            with self.subTest(raw=raw):
                self.assertEqual(contract.project_records([raw]),{'coverage':'partial','items':[]})

    def test_fitness_detail_uses_explicit_last_updated_and_preserves_precision(self):
        raw=actual_fitness();result=contract.project_fitness_detail(raw,DAY)
        row=result['items'][0]
        self.assertEqual(row['calendarDate'],DAY)
        self.assertEqual(row['lastUpdated'],raw['lastUpdated'])
        self.assertEqual(row['fitnessAge'],26.375)
        self.assertEqual(row['components']['vigorousDaysAvg']['value'],2.125)
        self.assertEqual(row['components']['vigorousDaysAvg']['numOfWeeksForIm'],4)
        self.assertEqual(row['components']['bmi']['lastMeasurementDate'],PRIOR)
        self.assertEqual(contract.fitness_item(row,details=True),row)

    def test_daily_nested_values_are_exact_and_sparse(self):
        raw=[dict(calendarDate=DAY,values=dict(fitnessAge=26.375,achievableFitnessAge=24.25,bmi=23.125,rhr=44,vigorousDaysAvg=2.125))]
        result=contract.project_range(raw,PRIOR,DAY,kind='fitness_age_history')
        self.assertEqual(result['coverage'],'partial')
        self.assertEqual(result['items'][0]['fitnessAge'],26.375)
        self.assertEqual(result['items'][0]['values'],raw[0]['values'])
        self.assertEqual(contract.fitness_item(result['items'][0],details=False),result['items'][0])
        self.assertEqual(result['items'][0]['calendarDate'],DAY)
        for invalid in (dict(raw[0],fitnessAge=30),dict(raw[0],calendarDate='not-a-date'),dict(raw[0],values={'fitnessAge':'26.375'})):
            self.assertEqual(contract.project_range([invalid],PRIOR,DAY,kind='fitness_age_history')['items'],[])

    def test_current_fitness_refuses_undated_wrong_day_and_conflicts(self):
        for raw in (actual_fitness(lastUpdated=None),actual_fitness(lastUpdated=PRIOR+'T08:13:00'),
                    actual_fitness(calendarDate=PRIOR),actual_fitness(lastUpdated='today')):
            with self.subTest(raw=raw):
                with self.assertRaises(ValueError):contract.project_fitness_detail(raw,DAY)


class RetainedShape(unittest.TestCase):
    setUp=fixtures.Archive.setUp
    response=fixtures.Archive.response
    save=fixtures.Archive.save
    def test_six_running_records_survive_capture_and_local_projection(self):
        self.sdk.records=[actual_record(i,typ) for i,typ in enumerate((1,2,3,4,5,7),1)]
        self.sdk.records += [actual_record(7,6,status='PENDING'),actual_record(8,12,activityType=None,activityId=0)]
        observed=self.save('profile_records',{})
        self.assertEqual((observed.coverage,observed.records),('current',7))
        results=local.personal_records(self.core,self.owner,TODAY)
        self.assertEqual([r['typeId'] for r in results['items']],[1,2,3,4,5,7])
        self.assertEqual(results['items'][2]['timeSeconds'],self.sdk.records[2]['value'])
        self.assertEqual(results['items'][5]['distanceKm'],self.sdk.records[5]['value']/1000)

    def test_full_mixed_records_round_trip_keeps_six_running_records(self):
        running=[1,2,3,4,5,7]
        self.sdk.records=([actual_record(t,t) for t in running]
                          +[actual_record(t,t,activityType='virtual_ride' if t==10 else 'cycling')
                            for t in range(8,12)]
                          +[goal_record(t) for t in range(12,17)])
        saved=self.save('profile_records',{})
        self.assertEqual((saved.state,saved.coverage,saved.records),('received','current',15))
        retained=fixtures.Archive.read_snapshot(self,'profile_records')
        self.assertEqual(retained['history'],retained['snapshot']['items'])
        items={r['typeId']:r for r in retained['snapshot']['items']}
        self.assertEqual(set(items),set(running)|set(range(8,17)))
        self.assertEqual(items[10]['activityType'],'virtual_ride')
        for t in range(12,17):
            self.assertNotIn('activityId',items[t])
            self.assertEqual(items[t]['date'],DAY)
        self.assertEqual((items[16]['value'],items[16]['unit']),(0,'days'))
        result=local.personal_records(self.core,self.owner,TODAY)
        self.assertFalse(result['partial'])
        self.assertEqual([r['typeId'] for r in result['items']],running)
        self.assertFalse(self.save('profile_records',{}).changed)

    def test_daily_nested_capture_retains_only_actual_source_dates(self):
        start=str(TODAY-timedelta(days=6));dates=[start,str(TODAY-timedelta(days=3)),PRIOR,DAY]
        self.sdk.history=[dict(calendarDate=d,values=dict(fitnessAge=26.375,achievableFitnessAge=24.25,bmi=23.125,rhr=44,vigorousDaysAvg=2.125)) for d in dates]
        saved=self.save('fitness_age_history',dict(start_date=start,end_date=DAY))
        self.assertEqual((saved.coverage,saved.records),('partial',4))
        self.assertEqual(list(local.recorded_dates(self.core,self.owner,'fitness_age_history',start,DAY)),dates)
        self.assertEqual([x['calendarDate'] for x in local.fitness_history(self.core,self.owner,start,DAY)],dates)
        self.assertIsNone(local.read_exact(self.core,'fitnessage-service/fitnessage/v2/'+str(TODAY-timedelta(days=2)),None,self.owner))
        self.assertEqual(local.read_exact(self.core,'fitnessage-service/fitnessage/v2/'+DAY,None,self.owner)['data']['fitnessAge'],26.375)

    def test_dated_detail_stays_exact_and_local(self):
        self.sdk.fitness=actual_fitness()
        self.assertEqual(self.save('fitness_age',{'date':DAY}).state,'received')
        path='fitnessage-service/fitnessage/v2/'+DAY
        observed=local.read_exact(self.core,path,None,self.owner)
        self.assertEqual(observed['data']['lastUpdated'],self.sdk.fitness['lastUpdated'])
        self.assertEqual(observed['data']['calendarDate'],DAY)
        self.assertIsNone(local.read_exact(self.core,path[:-10]+PRIOR,None,self.owner))


if __name__=='__main__':unittest.main()
