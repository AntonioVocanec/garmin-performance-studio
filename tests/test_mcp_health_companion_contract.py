"""Mock SDK only: no installed package import or provider traffic."""
from datetime import date, timedelta
from unittest import IsolatedAsyncioTestCase
from unittest.mock import Mock
from types import SimpleNamespace
import json
from studio_analytics import mcp_health_companion_contract as module

DAY=str(date.today()-timedelta(days=2))
OTHER=str(date.today()-timedelta(days=3))

class App:
    def __init__(self):self.tools={}
    def tool(self):
        def add(fn):self.tools[fn.__name__]=fn;return fn
        return add

class HealthCompanionTests(IsolatedAsyncioTestCase):
    def setUp(self):
        self.app=App(); self.client=SimpleNamespace(**{key:Mock() for key in (
            'get_spo2_data','get_hrv_data','get_hydration_data','get_ecg_list','get_ecg')})
        self.names=module.register_tools(self.app,self.client)
        for fn in vars(self.client).values():fn.assert_not_called()
    async def call(self,tool,**kw):return json.loads(await self.app.tools[tool](**kw))

    async def test_pulse_preserves_raw_descriptors_not_guessed_columns(self):
        descriptors=[{'spo2ValueDescKey':'spo2Level','spo2ValueDescIndex':1},
                     {'spo2ValueDescKey':'timestamp','spo2ValueDescIndex':0}]
        raw={'calendarDate':DAY,'userProfilePk':123,'spO2HourlyAverages':[[10000,95]],
             'spO2HourlyAveragesDescriptorList':descriptors,'otherPrivate':'ignored'}
        self.client.get_spo2_data.return_value=raw
        out=await self.call('get_studio_dated_spo2_raw',date=DAY)
        self.assertEqual(out['spO2HourlyAveragesDescriptorList'],descriptors)
        self.assertEqual(out['spO2HourlyAverages'],raw['spO2HourlyAverages'])
        self.assertEqual(out['userProfilePk'],123);self.assertNotIn('otherPrivate',out)
        self.client.get_spo2_data.assert_called_once_with(DAY)
        self.client.get_spo2_data.return_value={'calendarDate':OTHER}
        with self.assertRaises(ValueError):await self.call('get_studio_dated_spo2_raw',date=DAY)

    async def test_hrv_requires_original_date_and_preserves_no_synthetic_baseline(self):
        self.client.get_hrv_data.return_value={'userProfilePk':123,'hrvSummary':{'calendarDate':DAY,'weeklyAvg':50,
            'baseline':{'lowUpper':35,'balancedLow':40,'balancedUpper':55},'status':'BALANCED'}}
        out=await self.call('get_studio_dated_hrv_raw',date=DAY)
        self.assertEqual(out['hrvSummary']['calendarDate'],DAY);self.assertEqual(out['hrvSummary']['baseline']['balancedUpper'],55)
        self.assertNotIn('calendarDate',out)
        self.client.get_hrv_data.return_value={'hrvSummary':{'weeklyAvg':50}}
        self.assertEqual(await self.call('get_studio_dated_hrv_raw',date=DAY),
            {'requestedDate':DAY,'hrvAvailability':'deferred','reason':'unverified_date','hrvSummary':{}})

    async def test_hrv_missing_or_wrong_date_defers_only_local_observation(self):
        for raw,reason in (
            ({'calendarDate':DAY,'hrvSummary':None},'missing_summary'),
            ({'hrvSummary':{}},'unverified_date'),
            ({'hrvSummary':{'calendarDate':OTHER,'lastNightAvg':73,'ownerId':123}},'unverified_date'),
            ({'calendarDate':DAY},'missing_summary'),
        ):
            self.client.get_hrv_data.reset_mock()
            self.client.get_hrv_data.return_value=raw
            out=await self.call('get_studio_dated_hrv_raw',date=DAY)
            self.assertEqual((out['requestedDate'],out['hrvAvailability'],out['reason']),(DAY,'deferred',reason))
            self.assertNotIn('calendarDate',out)
            self.assertNotIn('lastNightAvg',out.get('hrvSummary',{}))
            if reason=='unverified_date' and raw.get('hrvSummary',{}).get('ownerId'):self.assertEqual(out['hrvSummary']['ownerId'],123)
            self.client.get_hrv_data.assert_called_once_with(DAY)

    async def test_hrv_error_envelopes_never_defer(self):
        for raw,expected in [(None,'Invalid'),({'nonsense':1},'Invalid'),({'hrvSummary':123},'Invalid'),
            ({'hrvSummary':None,'statusCode':429},'429'),({'hrvSummary':None,'error':'401 unauthorized'},'403'),
            ({'hrvSummary':None,'request_errors':[{'status':429}]},'429'),({'hrvSummary':None,'error':'timed out'},'error')]:
            self.client.get_hrv_data.return_value=raw
            with self.assertRaisesRegex(ValueError,expected):await self.call('get_studio_dated_hrv_raw',date=DAY)

    async def test_hydration_raw_fixture_without_date_is_rejected(self):
        self.client.get_hydration_data.return_value={'valueInML':2000,'goalInML':2500,'sweatLossInML':500}
        with self.assertRaises(ValueError):await self.call('get_studio_dated_hydration_raw',date=DAY)
        self.client.get_hydration_data.return_value={'calendarDate':DAY,'valueInML':0,'goalInML':2500}
        self.assertEqual(await self.call('get_studio_dated_hydration_raw',date=DAY),self.client.get_hydration_data.return_value)

    async def test_ecg_not_advertised_on_missing_sdk_methods(self):
        app=App(); client=SimpleNamespace(get_spo2_data=Mock(),get_hrv_data=Mock(),get_hydration_data=Mock())
        names=module.register_tools(app,client)
        self.assertEqual(len(names),3); self.assertNotIn('get_studio_ecg_list',names);self.assertNotIn('get_studio_ecg_detail',names)

    async def test_registration_does_not_resolve_pending_auth_proxy(self):
        class Proxy:
            def __getattr__(self,key):raise AssertionError('Do not resolve pending client')
        class Sdk:
            def get_spo2_data(self, date):pass
            def get_hrv_data(self, date):pass
            def get_hydration_data(self, date):pass
        names=module.register_tools(App(),Proxy(),capability_type=Sdk)
        self.assertEqual(len(names),3)

    async def test_ecg_bounded_one_page_and_detail_match(self):
        row={'detailId':'A','startTimeLocal':DAY+'T12:00:00+01:00','userProfilePK':123}
        self.client.get_ecg_list.return_value={'content':[row],'nextPageToken':'future'}
        page=await self.call('get_studio_ecg_list',start_date=OTHER,end_date=DAY)
        self.assertEqual(page['content'],[row]);self.assertEqual(page['nextPageToken'],'future')
        self.client.get_ecg_list.assert_called_once_with(start=OTHER,end=DAY,page_size=20)
        detail={'summary':row,'reading':{'samples':[42,None,0,-1],'sampleRate':100}}
        self.client.get_ecg.return_value=detail
        out=await self.call('get_studio_ecg_detail',ecg_id='A',date=DAY)
        self.assertEqual(out,detail); self.client.get_ecg.assert_called_once_with('A')
        with self.assertRaises(ValueError):await self.call('get_studio_ecg_detail',ecg_id='B',date=DAY)
        with self.assertRaises(ValueError):await self.call('get_studio_ecg_detail',ecg_id='A',date=OTHER)
        self.client.get_ecg.return_value={**detail,'reading':{**detail['reading'],'detailId':'B'}}
        with self.assertRaises(ValueError):await self.call('get_studio_ecg_detail',ecg_id='A',date=DAY)

    async def test_invalid_args_before_sdk_and_foreign_record_rejected(self):
        invalid=str(date.today()+timedelta(days=1))
        with self.assertRaises(ValueError):await self.call('get_studio_dated_spo2_raw',date=invalid)
        self.client.get_spo2_data.assert_not_called()
        with self.assertRaises(ValueError):await self.call('get_studio_ecg_detail',ecg_id='../B',date=DAY)
        self.client.get_ecg.assert_not_called()
        with self.assertRaises(ValueError):await self.call('get_studio_ecg_list',start_date=str(date.today()-timedelta(days=33)),end_date=DAY)
        self.client.get_ecg_list.assert_not_called()
        self.client.get_ecg_list.return_value={'content':[{'detailId':'B','startTimeLocal':OTHER+'T01:00:00'}]}
        with self.assertRaises(ValueError):await self.call('get_studio_ecg_list',start_date=DAY,end_date=DAY)

    async def test_sdk_error_propagates_no_retry(self):
        self.client.get_hrv_data.side_effect=RuntimeError('synthetic 429')
        with self.assertRaises(RuntimeError):await self.call('get_studio_dated_hrv_raw',date=DAY)
        self.client.get_hrv_data.assert_called_once_with(DAY)


    async def test_ecg_page_cursor_preserved_opaque_and_one_sdk_request(self):
        self.client.get_ecg_list.return_value={'content':[],'totalElements':0}
        invalid=['', 'abc\n', 'x'*1025, 1]
        for v in invalid:
            with self.assertRaises(ValueError):
                await self.call('get_studio_ecg_list',start_date=OTHER,end_date=DAY,page=v)
        self.client.get_ecg_list.assert_not_called()
        out=await self.call('get_studio_ecg_list',start_date=OTHER,end_date=DAY,page='abc/+=1')
        self.assertEqual(out,{'content':[],'totalElements':0})
        self.client.get_ecg_list.assert_called_once_with(start=OTHER,end=DAY,page_size=20,page='abc/+=1')
