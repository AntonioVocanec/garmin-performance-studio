import tempfile,unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock,Mock
from garmin_mcp_source import GarminMcp, ProviderGuard, Reservation, SourceBlocked, SourceLimited


class ConfirmedEmpty(unittest.IsolatedAsyncioTestCase):
    async def invoke(self,tool,args,raw,*,is_error=False,bound=True,retire=False,structured=None):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        client=GarminMcp();client.guard=ProviderGuard(Path(d.name)/'guard.json')
        session=SimpleNamespace();client.session=session;client.ratio_generation=1
        async def message(*_):
            if retire:client.ratio_generation=2
            return SimpleNamespace(isError=is_error,structuredContent=structured,content=[SimpleNamespace(text=raw)])
        session.call_tool=AsyncMock(side_effect=message)
        validator=Mock() if bound else None
        self.client,self.validator,self.session=client,validator,session
        return await client._invoke(tool,args,(session,1),Reservation(),validator)
    async def test_exact_pinned_activity_empty_literals_same_requested_id(self):
        for tool,text in [('get_activity_splits','No splits found'),('get_activity_typed_splits','No typed splits found'),('get_activity_gear','No gear data found')]:
            with self.subTest(tool=tool):
                out=await self.invoke(tool,{'activity_id':'123'},text+' for activity with ID 123')
                self.assertEqual(out,{'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedActivityId':'123'})
                self.assertEqual(self.client.guard.phase,'clear');self.validator.assert_called_once_with(out)
                self.session.call_tool.assert_awaited_once()
    async def test_exact_pinned_health_empty_literals_same_requested_day(self):
        for tool,text in [('get_spo2_data','No SpO2 data found for '),('get_training_readiness','No training readiness data found for ')]:
            out=await self.invoke(tool,{'date':'2024-02-29'},text+'2024-02-29')
            self.assertEqual(out,{'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedDate':'2024-02-29'})
            self.assertEqual(self.client.guard.phase,'clear');self.validator.assert_called_once_with(out)
    async def test_weight_empty_exact_bounded_range_and_reserved_marker(self):
        start,end='2025-11-01','2025-11-14';args={'start_date':start,'end_date':end}
        literal=f'No weight measurements found between {start} and {end}.'
        expected={'_studioConfirmedEmpty':True,'emptyTool':'get_weigh_ins','requestedStart':start,'requestedEnd':end}
        self.assertEqual(await self.invoke('get_weigh_ins',args,literal,structured={'result':literal}),expected)
        self.assertEqual(self.client.guard.phase,'clear')
        for invalid,raw,structured in [(args,literal[:-1],None),(args,'Error retrieving weight measurements: '+literal,None),
            (args,literal,{'result':'different'}),({'start_date':'2025-11-01','end_date':'2025-11-15'},'No weight measurements found between 2025-11-01 and 2025-11-15.',None),
            ({'start_date':'2025-11-1','end_date':end},literal,None)]:
            with self.assertRaises(SourceBlocked):await self.invoke('get_weigh_ins',invalid,raw,structured=structured)
            self.assertNotEqual(self.client.guard.phase,'clear')
        with self.assertRaises(SourceBlocked):
            await self.invoke('get_spo2_data',{'date':'2024-02-29'},'{"_studioConfirmedEmpty":true,"emptyTool":"get_spo2_data","requestedDate":"2024-02-29"}')
        self.assertNotEqual(self.client.guard.phase,'clear')
    async def test_daily_tolerance_empty_exact_range_only(self):
        start,end='2025-11-01','2025-11-03';tool='get_running_tolerance_trend'
        args={'start_date':start,'end_date':end,'aggregation':'daily'}
        literal=f'No running tolerance data found between {start} and {end}.'
        expected={'_studioConfirmedEmpty':True,'emptyTool':tool,'requestedStart':start,'requestedEnd':end}
        self.assertEqual(await self.invoke(tool,args,literal,structured={'result':literal}),expected)
        self.assertEqual(self.client.guard.phase,'clear');self.validator.assert_called_once_with(expected)
        self.session.call_tool.assert_awaited_once()
        for invalid,raw,structured in [({**args,'aggregation':'weekly'},literal,None),
            ({**args,'end_date':'2025-11-04'},'No running tolerance data found between 2025-11-01 and 2025-11-04.',None),
            ({'start_date':start,'end_date':end},literal,None),
            ({**args,'start_date':'2025-11-1'},literal,None),
            (args,literal[:-1],None),(args,literal,{'result':'different'}),
            (args,'Error retrieving running tolerance trend: '+literal,None),
            (args,'No running tolerance data found between 2025-10-31 and 2025-11-03.',None)]:
            with self.assertRaises(SourceBlocked):await self.invoke(tool,invalid,raw,structured=structured)
            self.assertNotEqual(self.client.guard.phase,'clear')
        for flag,bind,retire in [(True,True,False),(False,False,False),(False,True,True),(None,True,False)]:
            with self.assertRaises(SourceBlocked):await self.invoke(tool,args,literal,is_error=flag,bound=bind,retire=retire)
            self.assertNotEqual(self.client.guard.phase,'clear')
        for code in (401,403,429):
            with self.assertRaises(SourceBlocked) as exc:
                await self.invoke(tool,args,f'Error retrieving running tolerance trend: API Error {code}')
            self.assertEqual(exc.exception.status,code);self.assertNotEqual(self.client.guard.phase,'clear')

    async def test_wrong_id_date_unbound_generic_error_flag_unknown_tool_hold(self):
        cases=[('get_activity_splits',{'activity_id':'123'},'No splits found for activity with ID 124',False,True),
          ('get_activity_splits',{'activity_id':'0123'},'No splits found for activity with ID 123',False,True),
          ('get_activity_splits',{'activity_id':'123'},'No splits found for activity with ID 123',True,True),
          ('get_activity_splits',{'activity_id':'123'},'No splits found for activity with ID 123',False,False),
          ('get_activity_splits',{'activity_id':'123'},'No data found',False,True),
          ('get_activity',{'activity_id':'123'},'No splits found for activity with ID 123',False,True),
          ('get_spo2_data',{'date':'2024-02-29'},'No SpO2 data found for 2024-02-28',False,True),
          ('get_training_readiness',{'date':'2024-02-29'},'Error retrieving training readiness data: No training readiness data found for 2024-02-29',False,True)]
        for tool,args,raw,flag,bound in cases:
            with self.subTest(tool=tool,raw=raw):
                with self.assertRaises(SourceBlocked):await self.invoke(tool,args,raw,is_error=flag,bound=bound)
                self.assertNotEqual(self.client.guard.phase,'clear')
    async def test_refusal_prefix_still_holds_and_no_generation_clearing(self):
        for code in (401,403,429):
            with self.assertRaises(SourceBlocked) as exc:
                await self.invoke('get_activity_splits',{'activity_id':'123'},f'Error retrieving activity splits: API Error {code}')
            self.assertEqual(exc.exception.status,code);self.assertNotEqual(self.client.guard.phase,'clear')
        with self.assertRaises(SourceBlocked):await self.invoke('get_activity_splits',{'activity_id':'123'},'No splits found for activity with ID 123',retire=True)
        self.assertNotEqual(self.client.guard.phase,'clear')
