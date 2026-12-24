from unittest import TestCase
from unittest.mock import patch
import test_mcp_activity_refresh as baseline
import server as core
from studio_analytics.mcp_activity_gear import local_activity_gear


class LocalActivityGear(TestCase):
    setUp=baseline.Activity.setUp
    job=baseline.Activity.job
    run_slot=baseline.Activity.run_slot
    row=baseline.Activity.row

    def test_uncovered_then_pending_then_verified(self):
        self.run_slot()
        self.assertIsNone(local_activity_gear(core,'321',self.scope))
        self.run_slot()
        self.assertFalse(local_activity_gear(core,'321',self.scope)['ok'])
        for _ in range(4):self.run_slot()
        before=self.store.path(self.row(),'metrics').read_bytes()
        calls=list(self.mcp.calls)
        data=local_activity_gear(core,'321',self.scope)
        self.assertTrue(data['ok']);self.assertTrue(data['_noSourceRead']);self.assertTrue(data['partial'])
        self.assertEqual(data['data']['items'],[{'name':'Synthetic shoe'}])
        self.assertEqual(data['data']['linkedCount'],1)
        self.assertEqual(self.mcp.calls,calls)
        self.assertEqual(self.store.path(self.row(),'metrics').read_bytes(),before)
        self.assertEqual(local_activity_gear(core,'321',self.scope),data)

    def test_foreign_or_missing_owner_never_falls_through(self):
        for _ in range(6):self.run_slot()
        for denied in (None,(self.scope[0],'a'*64),('x',self.scope[1])):
            result=local_activity_gear(core,'321',denied)
            self.assertFalse(result['ok']);self.assertTrue(result['_noSourceRead'])
        self.mcp.scope=(self.scope[0],'a'*64)
        self.assertFalse(local_activity_gear(core,'321',self.scope)['ok'])

    def test_confirmed_empty_is_not_failure_or_fabricated_gear(self):
        self.mcp.raw['get_activity_gear']={'_studioConfirmedEmpty':True,'emptyTool':'get_activity_gear','requestedActivityId':'321'}
        for _ in range(6):self.run_slot()
        result=local_activity_gear(core,'321',self.scope)
        self.assertTrue(result['ok']);self.assertFalse(result['partial']);self.assertEqual(result['data']['items'],[])
        self.assertEqual(result['data']['linkedCount'],0)

    def test_damaged_metrics_not_native_fallback(self):
        self.run_slot();self.run_slot()
        self.store.path(self.row(),'metrics').write_text('invalid')
        self.assertFalse(local_activity_gear(core,'321',self.scope)['ok'])

    def test_positive_projection_keeps_whole_rich_fallback_without_merging(self):
        from studio_analytics.mcp_activity_gear import activity_gear_response
        for _ in range(6):self.run_slot()
        original=self.store.path(self.row(),'metrics').read_bytes()
        native={'ok':True,'data':{'items':[{'name':'Native shoe','usagePercent':25,'totalActivities':14,'remainingDistanceKm':375}], 'available':True}}
        with patch.object(core,'safe_garmin_activity_gear_call',return_value=native) as fallback:
            got=activity_gear_response(core,'321',self.scope,fallback)
            self.assertIs(got,native);fallback.assert_called_once_with()
            self.assertNotIn('profileBound',got['data']);self.assertNotIn('Synthetic shoe',str(got))
        self.assertEqual(self.store.path(self.row(),'metrics').read_bytes(),original)
        for unavailable in ({'ok':False,'status':429},{'ok':True,'data':{'items':[]}}):
            with patch.object(core,'safe_garmin_activity_gear_call',return_value=unavailable) as fallback:
                got=activity_gear_response(core,'321',self.scope,fallback)
                self.assertEqual(got['data']['items'],[{'name':'Synthetic shoe'}])
                self.assertTrue(got['partial']);fallback.assert_called_once_with()

    def test_empty_and_denied_do_not_call_rich_fallback(self):
        from studio_analytics.mcp_activity_gear import activity_gear_response
        self.mcp.raw['get_activity_gear']={'_studioConfirmedEmpty':True,'emptyTool':'get_activity_gear','requestedActivityId':'321'}
        for _ in range(6):self.run_slot()
        with patch.object(core,'safe_garmin_activity_gear_call',side_effect=AssertionError('No fallback')) as fallback:
            self.assertTrue(activity_gear_response(core,'321',self.scope,fallback)['ok'])
            self.assertFalse(activity_gear_response(core,'321',(self.scope[0],'a'*64),fallback)['ok'])
            fallback.assert_not_called()

    def test_scope_switch_during_rich_fallback_fails_closed(self):
        from studio_analytics.mcp_activity_gear import activity_gear_response
        for _ in range(6):self.run_slot()
        def native():
            self.mcp.scope=(self.scope[0],'a'*64)
            return {'ok':True,'data':{'items':[{'name':'Other'}]}}
        self.assertFalse(activity_gear_response(core,'321',self.scope,native)['ok'])
