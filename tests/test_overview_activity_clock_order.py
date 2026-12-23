"""Known local starts sort by time, independently of Garmin's space/T separator."""
from datetime import datetime
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import app
import server
import test_overview_week as fx
import test_overview_source_ranges as src
from studio_analytics import overview_week


class OverviewActivityOrder(unittest.TestCase):
    def dashboard(self, morning, evening, reverse):
        fixture = src.DashboardSourceRanges()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        day = src.TODAY
        def raw(i, stamp):
            return dict(activityId=i, startTimeLocal=day+stamp, activityName='Run '+str(i),
                        activityType={'typeKey':'running'}, distance=1000, duration=360)
        inputs = [raw(710, morning+'07:10:00'), raw(1910, evening+'19:10:00')]
        if reverse: inputs.reverse()
        details = {('activity-service/activity/'+str(i),str(i)): {'data': {'activityId':i,'summaryDTO':{'averageHR':hr}}}
                   for i,hr in ((710,108),(1910,153))}
        with patch.object(server,'fetch_activity_history',return_value={'ok':True,'data':inputs}):
            projection = fixture.dashboard(details)
        self.assertEqual((projection['activity']['id'],projection['activityDetail']['averageHeartRate']), (1910,153))
        self.assertEqual([x['id'] for x in projection['activitiesOnDate']], [1910,710])
        self.assertEqual([x['date'] for x in projection['activitiesOnDate']], [day+evening+'19:10:00',day+morning+'07:10:00'])
        # This is presentation only, not a change to the collection/archive order.
        legacy = server.normalize_activities(inputs,src.DAY)
        self.assertEqual([x['date'] for x in legacy], sorted([day+morning+'07:10:00',day+evening+'19:10:00'],reverse=True))

    def test_dashboard_latest_and_detail_agree_across_mixed_source_separators(self):
        self.dashboard('T',' ',False)

    def test_dashboard_default_separator_and_reverse_input_control(self):
        self.dashboard(' ','T',True)

    def test_week_registered_route_places_morning_before_evening_without_changing_original_times_or_ids(self):
        f=fx.WeekTests(); f.setUp(); self.addCleanup(f.doCleanups)
        pointer=str(fx.D)
        records=[('900',pointer+' 19:10:00'),('100',pointer+'T07:10:00'),
                 ('222',pointer+'T12:15:30'),('220',pointer+' 12:15:30'),('555',pointer)]
        f.activities(*[{**fx.activity(k),'date':v} for k,v in records])
        self.enterContext(patch.object(server,'iso_today',lambda:fx.D))
        with TestClient(app.app) as client:
            response=client.get('/api/analytics/overview-week',params={'start':str(fx.D-6*fx.DAY)})
        self.assertEqual(response.status_code,200)
        runs=response.json()['days'][6]['activities']
        self.assertEqual([(a['id'],a['date']) for a in runs], [records[i] for i in [4,1,3,2,0]])

    def test_explicit_dst_offsets_beat_printed_time_and_do_not_guess_a_repeated_or_skipped_local_start(self):
        from zoneinfo import ZoneInfo
        from studio_analytics.overview_series import order_activity_starts as order
        z=ZoneInfo('Europe/Zagreb')
        autumn='2026-10-25'
        vals=[{'date':autumn+s,'id':str(i)} for i,s in enumerate(
              ['T02:25:00+01:00',' 02:50:00+02:00','T02:35:00', '', ' 03:10:00'])]
        # Unknown 02:35 keeps its previous wall-clock slot; definite instants
        # on either side are chronological and neither ambiguous fold is assigned.
        before=[x.copy() for x in vals]
        self.assertEqual([x['id'] for x in order(vals,z)],['3','1','2','0','4'])
        self.assertEqual([x['id'] for x in order(vals,z,newest=True)],['4','0','2','1','3'])
        self.assertEqual(vals,before)
        spring='2026-03-29'
        values=[{'date':spring+s} for s in ['T03:01:00',' 01:58:00','T02:05:00']]
        self.assertEqual([x['date'] for x in order(values,z)],[values[i]['date'] for i in [1,2,0]])


    def test_week_uses_existing_configured_zone_without_requiring_named_tzdata(self):
        from datetime import timezone, timedelta
        from zoneinfo import ZoneInfoNotFoundError
        f=fx.WeekTests(); f.setUp(); self.addCleanup(f.doCleanups)
        pointer=str(fx.D)
        records=[('100',pointer+'T08:15:00'),('900',pointer+'T07:00:00Z')]
        f.activities(*[{**fx.activity(k),'date':v} for k,v in records])
        self.enterContext(patch.object(server,'iso_today',lambda:fx.D))
        self.enterContext(patch.object(server,'LOCAL_TZ',timezone(timedelta(hours=2))))
        self.enterContext(patch.object(overview_week,'ZoneInfo',side_effect=ZoneInfoNotFoundError('synthetic unavailable'),create=True))
        with TestClient(app.app,raise_server_exceptions=False) as client:
            response=client.get('/api/analytics/overview-week',params={'start':str(fx.D-6*fx.DAY)})
        self.assertEqual(response.status_code,200)
        runs=response.json()['days'][6]['activities']
        self.assertEqual([(a['id'],a['date']) for a in runs],records)
