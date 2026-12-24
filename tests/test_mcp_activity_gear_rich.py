from unittest import TestCase
from types import SimpleNamespace
from unittest.mock import patch
from copy import deepcopy
import asyncio,json
import test_mcp_activity_refresh as baseline
import server as core
from studio_analytics.mcp_activity_gear_companion_contract import project,fetch,register_tools,TOOL,CONTRACT
from studio_analytics.mcp_activity_gear import activity_gear_response
from studio_analytics.mcp_activity_refresh import read_record

UID='01234567-89ab-cdef-0123-456789abcdef'
RAW=[dict(uuid=UID,name='Synthetic',brand='Test',model='Shoe',status='ACTIVE',gearType='SHOES',distanceUsedMeters=125000,maxUsageDistanceMeters=500000,numActivitiesLinked=14,durationUsedSeconds=0,daysUsed=4,notes='private not needed')]

class RichContract(TestCase):
    def test_registered_source_and_only_one_call(self):
        calls=[]
        class Client:
            profile_id='123';display_name='synthetic'
            def get_activity_gear_v2(self,aid):calls.append(aid);return deepcopy(RAW)
        class App:
            def tool(self):
                def decorate(fn):self.tool_fn=fn;return fn
                return decorate
        class UnauthenticatedProxy:
            def __getattribute__(self,key):raise AssertionError('Do not inspect proxy at registration')
        app=App();self.assertEqual(register_tools(app,UnauthenticatedProxy(),capability_type=object),())
        self.assertEqual(register_tools(app,Client(),capability_type=Client),(TOOL,))
        raw=json.loads(asyncio.run(app.tool_fn('321')))
        self.assertEqual(raw['profileId'],'123');self.assertEqual(calls,['321']);self.assertEqual(raw['requestedActivityId'],'321')
        self.assertNotIn('notes',raw['items'][0]);self.assertEqual(raw['items'][0]['durationUsedSeconds'],0)

    def test_wrong_identity_type_duplicate_and_bad_metrics(self):
        for row in (dict(RAW[0],activityId='999'),dict(RAW[0],userProfilePk='124'),dict(RAW[0],distanceUsedMeters=True),dict(RAW[0],uuid='bad')):
            with self.assertRaises(ValueError):project([row],'321',client_owner='123')
        with self.assertRaises(ValueError):project([RAW[0],dict(RAW[0],uuid=UID.replace('-',''))],'321')
        self.assertEqual(project([],'321')['items'],[])
        self.assertEqual(len(project([RAW[0],dict(RAW[0],uuid='11234567-89ab-cdef-0123-456789abcdef')],'321')['items']),2)

class RichStage(TestCase):
    setUp=baseline.Activity.setUp
    job=baseline.Activity.job
    run_slot=baseline.Activity.run_slot
    row=baseline.Activity.row
    def _enable(self,raw=None):
        self.mcp.tools.add(TOOL);self.mcp.raw[TOOL]=project(RAW,'321') if raw is None else raw
    def test_rich_replaces_stock_gear_and_preserves_stats_and_no_new_slot(self):
        self._enable()
        for _ in range(6):self.run_slot()
        self.assertEqual(self.mcp.calls,['get_activities','get_activity','get_activity_splits','get_activities','get_activity_typed_splits',TOOL])
        entry=read_record(core,'321',self.scope);self.assertEqual(entry['gearRich'][0]['distanceUsedMeters'],125000)
        with patch.object(core,'safe_garmin_activity_gear_call',side_effect=AssertionError('No native fallback')) as fallback:
            got=activity_gear_response(core,'321',self.scope,fallback)
            self.assertTrue(got['ok']);self.assertFalse(got['partial']);item=got['data']['items'][0]
            self.assertEqual(item['usagePercent'],25);self.assertEqual(item['remainingDistanceKm'],375);self.assertEqual(item['totalActivities'],14)
            self.assertEqual(item['usedDurationSeconds'],0);self.assertTrue(got['data']['profileBound']);fallback.assert_not_called()
        self.assertEqual(self.mcp.calls.count(TOOL),1)
    def test_rich_empty_and_malformed_do_not_fall_back_stock(self):
        self._enable(project([],'321'))
        for _ in range(6):self.run_slot()
        self.assertEqual(read_record(core,'321',self.scope)['gearRich'],[])
        with patch.object(core,'safe_garmin_activity_gear_call',side_effect=AssertionError('No native fallback')) as fallback:
            got=activity_gear_response(core,'321',self.scope,fallback);self.assertEqual(got['data']['items'],[]);fallback.assert_not_called()
    def test_bad_rich_rejected_no_stock_fallback(self):
        self._enable(project(RAW,'999'))
        for _ in range(6):self.run_slot()
        entry=read_record(core,'321',self.scope);self.assertNotIn('gearRich',entry)
        self.assertNotIn('get_activity_gear',self.mcp.calls);self.assertIn(TOOL,self.mcp.calls)
        with patch.object(core,'safe_garmin_activity_gear_call',side_effect=AssertionError('No native fallback')) as fallback:
            self.assertFalse(activity_gear_response(core,'321',self.scope,fallback)['ok']);fallback.assert_not_called()
    def test_explicit_429_rich_never_dispatches_stock_gear(self):
        from garmin_mcp_source import SourceBlocked
        self._enable()
        for _ in range(5):self.run_slot()
        def reject(tool):
            if tool==TOOL:raise SourceBlocked(429,'limited')
        self.mcp.onread=reject
        with self.assertRaises(SourceBlocked):self.run_slot()
        self.assertIn(TOOL,self.mcp.calls);self.assertNotIn('get_activity_gear',self.mcp.calls)
        self.assertNotIn('gearRich',read_record(core,'321',self.scope))
