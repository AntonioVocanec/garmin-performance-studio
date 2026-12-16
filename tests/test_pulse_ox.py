from datetime import date, datetime
from unittest import TestCase
from zoneinfo import ZoneInfo
from studio_analytics.pulse_ox import daily_profile, offline_profiles

TZ = ZoneInfo('Europe/Zagreb')


def millis(iso):
    return int(datetime.fromisoformat(iso).timestamp() * 1000)


def descriptors(keys, prefix):
    return [{prefix+'Key': k, prefix+'Index': i} for i, k in enumerate(keys)]


def fixture(day, rows):
    return dict(calendarDate=str(day), spO2HourlyAverages=rows,
                spO2HourlyAveragesDescriptorList=descriptors(
                    ['spo2Level', 'timestamp', 'monitoringEnvironmentLevel'], 'spo2ValueDesc'),
                monitoringEnvironmentValuesDescriptorList=descriptors(
                    ['timestamp', 'monitoringEnvironmentLevel'], 'monEnvValueDesc'))


class TestPulseOx(TestCase):
    day = date(2026, 12, 1)
    t = millis('2026-11-30T23:00Z')

    def test_calendar_boundaries_descriptors_and_missing(self):
        data = fixture(self.day, [[97,self.t,0],[None,self.t+3600000,-3],
                                  [100,self.t-3600000,123],[0,self.t+7200000,None]])
        data.update(userProfilePK=123,latestSpO2=98,latestSpO2TimestampGMT='2026-12-01T23:04:00.0')
        p = daily_profile(data,self.day,TZ)
        self.assertNotIn('latest',p)
        self.assertNotIn('userProfilePK',p)
        self.assertEqual(len(p['hours']),24)
        self.assertEqual([(h['spo2'],h['elevation']) for h in p['hours'][:3]],[(97,0),(None,-3),(None,None)])
        self.assertIsNone(p['hours'][-1]['spo2'])
        self.assertIsNone(daily_profile(data,date(2026,12,2),TZ))

    def test_partial_and_deduplication(self):
        data = fixture(self.day, [[97,self.t,None],[96,self.t,None],[97,self.t+3600000,300]])
        data.update(endTimestampGMT='2026-11-30T23:12:00.0',latestSpO2=96,
                    latestSpO2TimestampGMT='2026-11-30T23:09:00.0',
                    monitoringEnvironmentValues=[[self.t,5],[self.t,5],[self.t+360000,9],[self.t+720000,90]])
        p = daily_profile(data,self.day,TZ)
        self.assertEqual(p['through'],'00:12')
        self.assertEqual(p['latest'],{'time':'00:09','value':96})
        self.assertIsNone(p['hours'][0]['spo2'])
        self.assertEqual(p['hours'][0]['elevation'],7)
        self.assertEqual(p['hours'][0]['samples'],[[0,5],[6,9]])
        self.assertIsNone(p['hours'][1]['elevation'])

    def test_dst(self):
        day = date(2026,10,25)
        t = millis('2026-10-25T00:00Z')
        p = daily_profile(fixture(day,[[95,t,90],[96,t+3600000,100]]),day,TZ)
        self.assertEqual(len(p['hours']),25)
        self.assertEqual([(h['hour'],h['zone'],h['spo2']) for h in p['hours'][2:4]],
                         [(2,'CEST',95),(2,'CET',96)])
        day = date(2026,3,29)
        p = daily_profile(fixture(day,[[95,millis('2026-03-29T01:00Z'),90]]),day,TZ)
        self.assertEqual(len(p['hours']),23)
        self.assertEqual(p['hours'][2]['hour'],3)

    def test_history_cannot_overwrite_native(self):
        data = fixture(self.day, [[97,self.t,130]])
        history = dict(spo2AccValueDescriptorList=descriptors(['timestamp','spo2Reading'],'spo2ValueDesc'),
                       spo2HourlyAverageArray=[[self.t,97]],
                       monitoringEnvironmentValueDescriptorList=descriptors(
                           ['timestamp','monitoringEnvironmentLevel'],'monEnvValueDesc'),
                       monitoringEnvironmentValuesArray=[[self.t,129],[self.t+3600000,120]])
        daily = {str(self.day):data}
        slots = offline_profiles(daily,history,self.day,size=1)[0]['hours']
        self.assertEqual(slots[0]['elevation'],130)
        self.assertTrue(slots[1]['calculated'])
        self.assertEqual(slots[1]['elevation'],120)
        history['spo2HourlyAverageArray'][0][1] = 90
        with self.assertRaises(ValueError):
            offline_profiles(daily,history,self.day,size=1)

    def test_invalid(self):
        for x in [None,{},[],fixture(self.day, [[],None,[101,self.t,None],[98,'bad',80],
                                            [False,self.t,float('nan')]])]:
            self.assertIsNone(daily_profile(x,self.day,TZ))

    def test_api_filters_older_data_and_preserves_partial_history(self):
        from unittest.mock import patch, Mock
        import server
        import app
        client = Mock()
        history = dict(spo2AccValueDescriptorList=descriptors(['timestamp','spo2Reading'],'spo2ValueDesc'),
                       spo2HourlyAverageArray=[[self.t,97]], userProfilePK=123)
        earlier = dict(history, spo2HourlyAverageArray=[[self.t-28*86400000,96]])
        client.get_acclimation_stats.side_effect = [history, earlier, TimeoutError()]
        response = app.Response()
        with patch.object(server, 'cached_call', side_effect=lambda key, read, force: read()), \
             patch.object(server, '_get_garmin_connect_client', return_value=client), \
             patch.object(server, 'safe_call', return_value={'ok':False}), \
             patch.object(server, 'iso_today', return_value=date(2026,12,2)):
            data = app.get_pulse_ox(response, str(self.day))
        self.assertIn('no-store', response.headers['Cache-Control'])
        self.assertTrue(data['partial'])
        self.assertEqual(len(data['profiles']),1)
        self.assertEqual(data['profiles'][0]['hours'][0]['spo2'],97)
        older = data['analysis']['earlier'][0]['hours']
        self.assertEqual(len(older),8)
        self.assertEqual(older[0]['spo2'],96)
        self.assertNotIn('samples',older[0])
        self.assertNotIn('userProfilePK',str(data))

    def test_api_rejects_bad_dates_before_garmin_read(self):
        from unittest.mock import patch
        import app
        with patch.object(app.core, 'safe_pulse_ox_call') as fetch:
            for day in ('invalid','0001-01-01','9999-12-31'):
                with self.assertRaises(app.HTTPException) as ctx:
                    app.get_pulse_ox(app.Response(),day)
                self.assertEqual(ctx.exception.status_code,400)
            fetch.assert_not_called()
