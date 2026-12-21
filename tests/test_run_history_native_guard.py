from threading import RLock,BoundedSemaphore
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from studio_analytics.run_history_native_guard import ExistingActivitySession, NativeHold

class PinnedReader(unittest.TestCase):
    def setUp(self):
        self.core=SimpleNamespace(_garmin_connect_api_lock=RLock(),_external_reads=BoundedSemaphore(1),_cooldown=lambda k:0)
        self.r=ExistingActivitySession(self.core)
        self.paths=[]
    def mock_api(self,code,extra=False,wrong_host=False):
        status=SimpleNamespace(status_code=code)
        def request(method,url,**kw):
            self.paths.append((method,url,kw))
            return status
        sess=SimpleNamespace(request=request)
        client=SimpleNamespace(_api_session=sess)
        host='https://invalid.example' if wrong_host else 'https://connectapi.garmin.com'
        def native(id_,maxchart=10000,maxpoly=0):
            endpoint='/activity-service/activity/'+id_+'/details';kw={'maxChartSize':str(maxchart),'maxPolylineSize':str(maxpoly)}
            sess.request('GET',host+endpoint,params=kw)
            if extra:sess.request('GET',host+endpoint,params=kw)
            return dict(activityId=id_)
        return SimpleNamespace(garmin_connect_activity='/activity-service/activity',client=client,get_activity_details=native)
    def test_exact_native_get_guards_no_redirect(self):
        with patch.object(self.r,'_session',return_value=self.mock_api(200)):
            self.assertEqual(self.r.read('track','123')['activityId'],'123')
        self.assertEqual(len(self.paths),1)
        self.assertEqual(self.paths[0][2],dict(params={'maxChartSize':'10000','maxPolylineSize':'0'},timeout=12,allow_redirects=False))
    def test_bad_host_and_extra_attempt_blocked(self):
        for extras,host,allowed in [(False,True,0),(True,False,1)]:
            self.paths=[]
            with patch.object(self.r,'_session',return_value=self.mock_api(200,extras,host)):
                with self.assertRaises(NativeHold):self.r.read('track','123')
            self.assertEqual(len(self.paths),allowed)
    def test_non_success_is_never_retried(self):
        for code in (301,401,403,429,503):
            self.paths=[]
            with patch.object(self.r,'_session',return_value=self.mock_api(code)):
                with self.assertRaises(NativeHold) as err:self.r.read('track','123')
            self.assertEqual(err.exception.status,code)
            self.assertEqual(len(self.paths),1)
    def test_shared_rate_gate_and_bad_ids_do_not_open_session(self):
        self.core._cooldown=lambda k:1
        with patch.object(self.r,'_session',side_effect=AssertionError):
            for bad in (('track','123'),('track','/profile'),('profile','123')):
                with self.assertRaises(NativeHold):self.r.read(*bad)
        self.assertEqual(self.paths,[])

