from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch, Mock
from zoneinfo import ZoneInfo
from fastapi.testclient import TestClient
import app as application
import server as core
from studio_analytics import daily_source_archive as archive, period_archive_retention as retention, mcp_rich_passive

class IntradayLocal(TestCase):
    def setUp(self):
        self.temp=self.enterContext(TemporaryDirectory())
        self.folder=Path(self.temp)
        self.db=self.folder/'local.sqlite3'
        self.scope=(retention._ref(self.db),'a'*64)
        self.pin=self.folder/retention.BIND
        self.pin.write_bytes(retention._binding(self.db,self.scope[1]))
        self.zone=ZoneInfo('Europe/Zagreb')
        self.day=datetime.now(self.zone).date()
        self.now=datetime.now(timezone.utc)
        self.mock=SimpleNamespace(current_scope=lambda:self.scope,read_bound=Mock(side_effect=AssertionError('Provider read forbidden')))
        self.enterContext(patch.object(retention,'root',return_value=self.folder))
        self.enterContext(patch.multiple(core,ARCHIVE_PATH=self.db,GARMIN_MCP_EXECUTABLE='synthetic',
                                         iso_today=lambda:self.day))
        self.enterContext(patch.object(core.garmin_mcp_source,'client',self.mock))
        self.client=TestClient(application.app)
        self.addCleanup(self.client.close)
        # Today's date is fixed in the civil zone; choose only already occurred
        # instants, including when tests happen very close to midnight.
        midnight=datetime.combine(self.day,datetime.min.time(),self.zone).astimezone(timezone.utc)
        self.at=max(midnight,self.now-timedelta(minutes=40))
        self.at2=self.at+min(timedelta(minutes=5),(self.now-self.at)/2)
        self.at3=self.at2+(self.now-self.at2)/2
        self.stamps=[int(x.timestamp()*1000) for x in (self.at,self.at2,self.at3)]
        self.target='/api/overview-intraday?day='+str(self.day)

    def save(self,source,values,version=1):
        # Real archive writes only to the fixture and before the route reads.
        # Distinct start stamps model successive autonomous observations.
        fetched=self.now-timedelta(microseconds=100-version)
        archive.save_day(self.folder,self.db,self.scope,day=str(self.day),source_date=str(self.day),
            source=source,producer='mcp',values=values,
            requested_at=(fetched-timedelta(microseconds=10)).isoformat(),fetched_at=fetched.isoformat(),zone=self.zone)

    def point(self,n,v):return {'timestamp':self.stamps[n],'value':v}

    def write(self,version):
        self.save('heartRate',{'points':[self.point(0,65),self.point(version,71+version)],
                              'restingHeartRate':41},version)
        self.save('bodyBatteryIntraday',{'batteryPoints':[self.point(0,90),self.point(version,84-version)],
                                         'stressPoints':[self.point(0,0),self.point(1,None)]+
                                         ([self.point(2,None)] if version==2 else [])},version)
        self.save('bodyBattery',{'bodyBatteryCharged':17},version)

    def test_exact_local_current_revision_etag_and_no_new_provider(self):
        self.write(1)
        first=self.client.get(self.target)
        self.assertEqual(first.status_code,200);data=first.json()
        self.assertEqual(first.headers['cache-control'],'private, no-store')
        self.assertEqual(data['date'],str(self.day))
        self.assertEqual(data['representationScope'],mcp_rich_passive.intraday_scope(core))
        r=data['recovery']
        self.assertEqual(r['heartRateHistory']['latestValue'],72)
        self.assertEqual(r['bodyBatteryHistory']['latestLevel'],83)
        self.assertEqual(r['stressHistory']['latestValue'],0)
        self.assertEqual(r['stressHistory']['sampleCount'],1)
        self.assertIsNone(r['stressHistory']['points'][-1]['value'])
        self.assertEqual(data['sources']['heartRate']['freshness'],'stale')
        etag=first.headers['etag']
        unchanged=self.client.get(self.target,headers={'If-None-Match':etag})
        self.assertEqual(unchanged.status_code,304);self.assertEqual(unchanged.content,b'')
        self.write(2)
        newer=self.client.get(self.target,headers={'If-None-Match':etag})
        self.assertEqual(newer.status_code,200);self.assertNotEqual(newer.headers['etag'],etag)
        r=newer.json()['recovery']
        self.assertEqual(r['heartRateHistory']['points'][-1]['timestamp'],self.stamps[2])
        self.assertEqual(r['bodyBatteryHistory']['points'][-1]['timestamp'],self.stamps[2])
        self.assertEqual(r['stressHistory']['sampleCount'],1)
        self.assertEqual(r['stressHistory']['latestValue'],0)
        self.mock.read_bound.assert_not_called()

    def test_empty_stays_unavailable_and_cold_get_does_not_write(self):
        before={p.relative_to(self.folder):p.read_bytes() for p in self.folder.rglob('*') if p.is_file()}
        got=self.client.get(self.target)
        self.assertEqual(got.status_code,200)
        for key in ('bodyBatteryHistory','heartRateHistory','stressHistory'):
            self.assertEqual(got.json()['recovery'][key]['points'],[])
        after={p.relative_to(self.folder):p.read_bytes() for p in self.folder.rglob('*') if p.is_file()}
        self.assertEqual(after,before)
        self.mock.read_bound.assert_not_called()

    def test_wrong_owner_and_missing_pin_never_return_samples_or_304(self):
        self.write(1)
        etag=self.client.get(self.target).headers['etag']
        with patch.object(self.mock,'current_scope',return_value=(self.scope[0],'b'*64)):
            wrong=self.client.get(self.target,headers={'If-None-Match':etag})
        self.assertEqual(wrong.status_code,503);self.assertEqual(wrong.headers['X-Studio-Archive-Scope'],'unavailable')
        self.pin.unlink()
        missing=self.client.get(self.target,headers={'If-None-Match':etag})
        self.assertEqual(missing.status_code,503);self.assertNotIn('recovery',missing.json())
        self.mock.read_bound.assert_not_called()

    def test_retired_day_and_disabled_no_read(self):
        self.assertEqual(self.client.get('/api/overview-intraday?day='+str(self.day-timedelta(days=1))).status_code,422)
        self.assertEqual(self.client.get('/api/overview-intraday?day='+str(self.day+timedelta(days=1))).status_code,422)
        with patch.object(core,'GARMIN_MCP_EXECUTABLE',None):
            self.assertEqual(self.client.get(self.target).status_code,404)
        self.mock.read_bound.assert_not_called()

    def test_unavailable_corrupt_archive_transient_not_relabelled(self):
        self.write(1)
        p=archive._scope(self.folder,self.db,self.scope)/(str(self.day)+'.json')
        p.write_bytes(b'broken')
        response=self.client.get(self.target)
        self.assertEqual(response.status_code,503)
        self.assertNotIn('X-Studio-Archive-Scope',response.headers)
        self.mock.read_bound.assert_not_called()

    def test_daily_stress_is_separate_from_last_intraday_sample(self):
        self.write(1)
        self.save('stress',{'stressLevel':27},1)
        first=self.client.get(self.target)
        self.assertEqual(first.status_code,200)
        self.assertEqual(first.json()['recovery']['stressLevel'],27)
        self.assertEqual(first.json()['recovery']['stressHistory']['latestValue'],0)
        self.assertTrue(first.json()['sources']['stress']['ok'])
        self.save('stress',{'stressLevel':0},2)
        second=self.client.get(self.target,headers={'If-None-Match':first.headers['etag']})
        self.assertEqual(second.status_code,200)
        self.assertEqual(second.json()['recovery']['stressLevel'],0)
        self.assertEqual(second.json()['recovery']['stressHistory'],first.json()['recovery']['stressHistory'])
        self.mock.read_bound.assert_not_called()

    def test_owner_change_inside_archive_read_cannot_publish(self):
        from studio_analytics import daily_source_api
        self.write(1);actual=daily_source_api.read_local_api
        switched=False
        def read(*args,**kwargs):
            nonlocal switched
            result=actual(*args,**kwargs)
            if not switched:
                switched=True
                self.mock.current_scope=lambda:(self.scope[0],'b'*64)
            return result
        with patch.object(daily_source_api,'read_local_api',side_effect=read):
            got=self.client.get(self.target)
        self.assertEqual(got.status_code,503)
        self.assertEqual(got.headers['X-Studio-Archive-Scope'],'unavailable')
        self.assertNotIn('recovery',got.json())
        self.mock.read_bound.assert_not_called()
