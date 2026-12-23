"""An omitted conflicting workout is not proof of an empty day."""
import unittest
from datetime import date
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
import server
from garmin_reads import GarminReadPool
from nutrition import garmin_adapter


class DailyEnergyConflicts(unittest.TestCase):
    def test_partial_workouts_do_not_discard_independent_daily_calories(self):
        day = date(2026, 12, 23)
        sample = dict(activityId=151, startTimeLocal='2026-12-23T09:00:00',
                      activityType={'typeKey': 'running'}, activityName='A', distance=6000,
                      duration=1500, activeKilocalories=300)
        changed = dict(sample, distance=8000)
        known = dict(sample, activityId=152, activityName='B')
        prior = dict(sample, startTimeLocal='2026-12-22T09:00:00')
        old_changed = dict(prior, distance=8000)
        source = {'ok': True, 'freshness': 'fresh'}
        summary = dict(source, data=[{'calendarDate':str(day), 'calories':{'burnedTotal':2333}}])
        app = FastAPI()
        garmin_adapter.attach_energy_routes(app.router, server, None, lambda work:work())
        with TestClient(app) as client, patch.object(server,'iso_today',return_value=day), patch.object(server,'safe_call',return_value=summary):
            for name,rows,result,status in (
                ('conflict',[sample,changed],[],'partial'),
                ('reversed',[changed,sample],[],'partial'),
                ('one-known',[sample,known,changed],['B'],'partial'),
                ('prior-day-only',[prior,old_changed,known],['B'],'available'),
                ('duplicate',[sample,sample],['A'],'available'),
                ('empty',[],[],'available'),
            ):
                with self.subTest(name=name):
                    pool=GarminReadPool()
                    try:
                        with patch.object(garmin_adapter,'dashboard_reads',pool), patch.object(server,'fetch_activity_history',return_value=dict(source,data=rows)):
                            response=client.get('/energy',params={'date':str(day),'daily':'true'})
                        self.assertEqual(response.status_code,200)
                        data=response.json()
                        self.assertEqual(([w['name'] for w in data['workouts']], data['workoutStatus'], data['status'], data['totalCalories']), (result,status,'available',2333))
                    finally:
                        pool.executor.shutdown()
