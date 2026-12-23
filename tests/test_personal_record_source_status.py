from datetime import date
from unittest import TestCase
from unittest.mock import Mock, patch

import server


class PersonalRecordSourceStatus(TestCase):
    def profile(self, source, unrelated_failure=False):
        api=Mock()
        for method in ('get_gear_list','get_running_economy_range','get_activity_types'):
            getattr(api,method).return_value=[]
        api.get_ecg_list.return_value={'content':[]}
        api.get_body_composition.return_value={}
        api.get_race_predictions.return_value={'time5K':1200,'calendarDate':'2026-12-17'}
        if isinstance(source,Exception):
            api.get_personal_record.side_effect=source
        else:
            api.get_personal_record.return_value=source
        if unrelated_failure:
            api.get_body_composition.side_effect=RuntimeError('synthetic unrelated source')
        with patch.object(server,'_get_garmin_connect_client',return_value=api), patch.object(server,'cached_call',side_effect=lambda key,fetch,force:fetch()):
            result=server.safe_garmin_connect_profile_call(date(2026,12,17))
        api.get_personal_record.assert_called_once_with()
        self.assertTrue(result['ok'])
        self.assertEqual(result['data']['racePredictions']['predictions'][0]['timeSeconds'],1200)
        return result

    def test_partial_source_failure_is_not_an_assertion_of_zero_records(self):
        r=self.profile(RuntimeError('synthetic unavailable source'))
        self.assertTrue(r['partial'])
        self.assertTrue(r['data'].get('personalRecordsUnavailable'))
        self.assertEqual(r['data']['personalRecords'],[])

    def test_successful_empty_source_stays_empty_even_if_another_source_failed(self):
        for other in (False,True):
            r=self.profile([],other)
            self.assertEqual(r['partial'],other)
            self.assertFalse(r['data'].get('personalRecordsUnavailable',False))
            self.assertEqual(r['data']['personalRecords'],[])

    def test_existing_accepted_rows_keep_identity_when_another_source_fails(self):
        r=self.profile([dict(typeId=3,status='ACCEPTED',value=1190,activityType='running',activityName='Synthetic record',activityStartDateTimeLocal='2026-12-17T08:30:00')],True)
        self.assertFalse(r['data'].get('personalRecordsUnavailable',False))
        record,=r['data']['personalRecords']
        self.assertEqual((record['typeId'],record['timeSeconds'],record['date'],record['activityName']),(3,1190,'2026-12-17','Synthetic record'))
