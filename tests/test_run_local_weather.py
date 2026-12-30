"""Synthetic outdoor runs. The production GPS library and weather service are never called."""
from contextlib import nullcontext
from datetime import date
from math import degrees
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from fastapi.testclient import TestClient

import app
from studio_analytics import run_conditions, run_insights_api, run_local_weather as local
from studio_analytics.run_archive import LocalRuns
from studio_analytics.run_queue import Control, History
from studio_analytics.run_weather import Hour
from studio_analytics.run_wind_cache import WindHistory
from test_run_insights_fit import DAY, SCOPE, START, fixture


class LocalWeather(TestCase):
    def setUp(self):
        path = Path(self.enterContext(TemporaryDirectory())) / 'synthetic.sqlite3'
        self.store = LocalRuns(path)
        self.enterContext(patch.object(app.core, 'ARCHIVE_PATH', path))
        self.row, self.mcp = fixture()
        self.run = dict(id='42', type='running', date=DAY, isRun=True, plan=dict(intent='easy'),
                        distanceMeters=2000, durationSeconds=500)
        self.current = self.enterContext(patch.object(local.mcp_rich_passive, 'verified_scope', return_value=SCOPE))
        self.points = [[(START+i)*1000, 0, 10.0321+degrees(min(i, 500-i)*4/6371008.8)] for i in range(501)]
        self.gps = self.enterContext(patch.object(local.run_gps_view, 'record',
            return_value=dict(state='recorded', count=len(self.points), points=self.points)))
        self.enterContext(patch.object(app.core,'safe_call',side_effect=AssertionError('unexpected provider read')))
        hour = Hour(0, 70, 0, 12, 90, 15)
        self.wx = self.enterContext(patch.object(run_conditions.run_weather, 'history',
                                                return_value={START:hour, START+3600:hour}))
        self.store.update(self.run, mcpActivity=self.mcp)

    def report(self, **kw):
        return local.for_run(app.core, self.run, self.store, **kw)

    def detail(self):
        return run_insights_api.one(self.row, self.store, SCOPE, {'account':SCOPE[1]})

    def test_api_joins_wind_with_fit_and_preserves_every_sensor(self):
        before = self.detail()
        with patch.object(app,'_catalog_activity',return_value=self.run):
            client = TestClient(app.app)
            self.addCleanup(client.close)
            report = client.get('/api/activities/42/conditions').json()
        self.assertEqual(report['wind']['status'],'available')
        self.assertEqual([s['head'] for s in report['segments']],[12,-12])
        self.assertEqual([s['cross'] for s in report['segments']],[0,0])
        self.wx.assert_called_once_with(0.0,10.0,START,START+500)
        after = self.detail()
        self.assertEqual(after.pop('weather'), dict(wind=12,direction=90,gust=15,humidity=70,rain=0,temperature=0))
        self.assertFalse(before.pop('weather'))
        self.assertEqual([s.pop('head') for s in after['km']],[12,-12])
        self.assertEqual(before,after)
        self.assertEqual(self.store.read(self.run)['mcpActivity'],self.mcp)
        for obj in [report, self.store.read(self.run), self.store.read(self.run,'wind')]:
            for forbidden in ('latitude','longitude','geoPolylineDTO','10.0321'):
                self.assertNotIn(forbidden, str(obj))
        self.assertEqual(self.report()['windCache'], 'local')
        self.assertEqual(self.wx.call_count,1)

    def test_history_loads_without_opening_the_activity_when_gps_arrives(self):
        # Exercise the actual registered callbacks with an isolated queue.
        history = app._analytics_router.run_history
        core = SimpleNamespace(iso_today=lambda:date.fromisoformat(DAY),archive_connection=lambda:nullcontext(None))
        q = History(core,self.store,lambda *_:[self.run],lambda run:None)
        q.control(Control(action='start',days=90))
        q.wind_ready = history.wind_ready
        q.wind_load = lambda run: local.for_run(app.core,run,self.store,allowed=q.wind_allowed,retry=True)
        with patch.object(local.run_gps_view,'record',return_value=None):
            q.tick()
        self.wx.assert_not_called()
        with patch('studio_analytics.run_queue.time',return_value=q.state()['until']+1):
            q.tick()
        self.assertEqual(self.wx.call_count,1)
        self.assertEqual([k['head'] for k in self.detail()['km']],[12,-12])
        self.assertEqual(q.status(q.state()['until']+1)['bothDone'],1)

    def test_missing_gps_and_pending_fit_do_not_request_weather(self):
        with patch.object(local.run_gps_view,'record',return_value={'state':'no_gps'}):
            self.assertIn('nema GPS',self.report()['reason'])
        self.mcp['attempts']['fit']['state']='deferred'
        self.store.update(self.run,mcpActivity=self.mcp)
        self.assertFalse(local.ready(app.core,self.run,self.store.read(self.run)))
        self.assertIn('Čekam',self.report()['reason'])
        self.wx.assert_not_called()

    def test_other_profile_day_and_invalid_fit_are_rejected(self):
        self.current.return_value=('archive','other')
        self.assertEqual(self.report()['wind']['status'],'unavailable')
        self.current.return_value=SCOPE
        self.mcp['summaryDTO']['startTimeLocal']='2026-01-03T01:00:00'
        self.store.update(self.run,mcpActivity=self.mcp)
        self.assertEqual(self.report()['weather']['status'],'unavailable')
        self.gps.assert_not_called()
        self.mcp['summaryDTO']['startTimeLocal']=DAY+'T01:00:00'
        self.mcp['fitTrace']['sessions'][0]['sport']='cycling'
        self.store.update(self.run,mcpActivity=self.mcp)
        self.assertEqual(self.report()['wind']['status'],'unavailable')
        self.wx.assert_not_called()

    def test_no_index_join_or_gap_interpolation(self):
        for point in self.points:
            point[0] += 500
        self.assertFalse(self.report()['segments'])
        self.wx.assert_not_called()
        for point in self.points[:350]:
            point[0] -= 500
        report=self.report()
        self.assertEqual(report['wind']['status'],'partial')
        self.assertEqual([k.get('head') for k in self.detail()['km']],[12,None])

    def test_no_write_when_scope_changes_while_waiting_for_weather(self):
        hours=self.wx.return_value
        def changed(*args,**kwargs):
            self.current.return_value=None
            return hours
        self.wx.side_effect=changed
        self.assertFalse(self.report()['segments'])
        self.assertFalse(self.store.read(self.run,'wind'))
        self.assertNotIn('km',self.store.read(self.run))

    def test_calm_is_preserved_and_deletion_waits_for_explicit_retry(self):
        hour=Hour(0,73,0,0,None,0)
        self.wx.return_value={START:hour, START+3600:hour}
        self.assertEqual(self.report()['weather']['wind'],0)
        self.assertEqual([k['head'] for k in self.detail()['km']],[0,0])
        WindHistory(self.store,self.run).forget()
        self.assertFalse(self.report()['segments'])
        self.assertFalse(self.report(retry=True,allowed=lambda:True)['segments'])
        self.assertEqual(self.wx.call_count,1)
        self.assertEqual(self.report(retry=True)['wind']['status'],'available')
        self.assertFalse(self.store.read(self.run).get('windForgotten'))

    def test_gps_only_on_confirmed_absence_requires_full_geometry(self):
        self.mcp.pop('fitTrace')
        self.mcp['attempts']['fit']['state']='confirmed-absent'
        self.store.update(self.run,mcpActivity=self.mcp)
        self.assertEqual(self.report()['wind']['status'],'available')
        del self.points[110:150]
        self.assertFalse(self.report()['segments'])
        self.assertEqual(self.wx.call_count,1)

    def test_no_weather_for_indoor_run(self):
        self.run['type']='treadmill_running'
        self.assertIsNone(self.report())
        self.gps.assert_not_called()
        self.wx.assert_not_called()
