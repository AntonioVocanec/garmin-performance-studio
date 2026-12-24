"""Synthetic scoped fallback tests for the unified profile and training APIs."""
from datetime import date
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch, Mock
import server as core
from studio_analytics import mcp_rich_passive as local, mcp_ecg, mcp_running_economy, mcp_training_archive, mcp_endurance

DAY=date(2026,12,24)
OWNER=('a'*64,'b'*64)

class UnifiedProfile(TestCase):
    def setUp(self):
        self.client=Mock(); self.client.current_scope.return_value=OWNER
        self.client.guard.blocked.return_value=object()
        self.enterContext(patch.object(core,'GARMIN_MCP_EXECUTABLE','synthetic'))
        self.enterContext(patch.object(local,'context',return_value=(self.client,OWNER)))
        self.scope=self.enterContext(patch.object(local,'verified_scope',return_value=OWNER))
        self.native=self.enterContext(patch.object(core,'_get_garmin_connect_client',side_effect=AssertionError('No native fallback during hold')))
        self.reported={'ok':True,'source':'garmin-mcp-running-economy-daily','metric':'economy','day':str(DAY),'from':'2025-12-25','rows':[]}
        self.reading={'id':'synthetic','date':str(DAY),'localTime':str(DAY)+'T05:30:00'}
        self.ecg={'ok':True,'data':{'readings':[self.reading],'latest':self.reading,'waveform':{'date':str(DAY),'samples':[10,None,20]}},'_noSourceRead':True}
        self.enterContext(patch.object(mcp_ecg,'local_list',return_value=self.ecg))
        self.enterContext(patch.object(mcp_running_economy,'read_reported',return_value=None))
    def test_local_ecg_survives_provider_hold_without_native_read(self):
        result=core.safe_garmin_connect_profile_call(DAY,force_refresh=True)
        self.assertTrue(result['ok']);self.assertTrue(result['_noSourceRead'])
        self.assertEqual(result['data']['ecg']['waveform']['samples'],[10,None,20])
        self.native.assert_not_called()
    def test_scope_revocation_never_returns_ecg(self):
        self.scope.return_value=('a'*64,'c'*64)
        self.assertFalse(core.safe_garmin_connect_profile_call(DAY)['ok']);self.native.assert_not_called()
    def test_training_hold_returns_verified_local_status_not_native(self):
        status={'date':str(DAY),'trainingStatus':1,'acuteLoad':700}
        with patch.object(mcp_training_archive,'selected',return_value={'trainingStatus':status}),patch.object(mcp_endurance,'read_reported',return_value=None):
            value=core.safe_garmin_training_call(DAY,force_refresh=True)
        self.assertTrue(value['ok']);self.assertEqual(value['data']['trainingStatus'],status)
        self.native.assert_not_called()
