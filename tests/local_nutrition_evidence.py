"""Synthetic owner-bound daily archive used by revised legacy-neighbour tests.

Only changed tests use this helper; no provider credentials or real requests.
"""
from contextlib import contextmanager, ExitStack
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from zoneinfo import ZoneInfo
import server as core
from nutrition import garmin_adapter
from studio_analytics import daily_source_archive as archive, mcp_passive_daily, health
from studio_analytics import period_archive_retention as retention

ZONE=ZoneInfo('Europe/Zagreb')
SUMMARY='usersummary-service/v2/dailysummaries'

class LocalDays:
    def __init__(self, stack, today, *, folder=None, configure=True, deny=True):
        self.stack,self.today=stack,today
        self.folder=Path(stack.enter_context(TemporaryDirectory())) if folder is None else Path(folder)
        self.db=self.folder/'local-days.sqlite3'
        owner=sha256(b'Synthetic neighbourhood fixture').hexdigest()
        self.scope=(retention._ref(self.db),owner)
        (self.folder/retention.BIND).write_bytes(retention._binding(self.db,owner))
        stack.enter_context(patch.object(retention,'root',return_value=self.folder))
        stack.enter_context(patch.multiple(core,ARCHIVE_PATH=self.db,_archive_schema_ready=False,
            LOCAL_TZ=ZONE,iso_today=lambda:today,_data_cache={},_source_requests={}))
        self.mcp=core.garmin_mcp_source.GarminMcp()
        self.mcp.configure(self.folder/'synthetic-guard.json',lambda:self.scope,
            local_loader=(lambda path,params,scope:mcp_passive_daily.read_registered(core,path,params,scope)) if configure else None,
            local_covered=mcp_passive_daily.registered if configure else None)
        stack.enter_context(patch.object(core.garmin_mcp_source,'client',self.mcp))
        self.guards=[]
        if deny:
            for name in ('safe_call','fetch_activity_history','garmin_get','cached_activity_history',
                         '_get_garmin_connect_client','_json_request','garmin_weight_history'):
                self.guards.append(stack.enter_context(patch.object(core,name,side_effect=AssertionError('Forbidden provider '+name))))
            self.guards.append(stack.enter_context(patch.object(self.mcp,'read_bound',side_effect=AssertionError('Provider not admitted'))))
        core.initialize_archive()
        self.api=FastAPI()
        garmin_adapter.attach_energy_routes(self.api.router,core,None,lambda work:work())
        self.client=stack.enter_context(TestClient(self.api))

    def stamp(self, day, hour=12, second=0):
        return datetime(day.year,day.month,day.day,hour,0,second,tzinfo=ZONE).isoformat()

    def save(self, day, total=None, active=None, rest=None, *, stamp=None, producer='mcp'):
        values={key:value for key,value in (('totalCalories',total),('activeCalories',active),('restingCalories',rest)) if value is not None}
        stamp=stamp or self.stamp(self.today)
        return archive.save_day(self.folder,self.db,self.scope,day=str(day),source_date=str(day),source='dailySummaries',
            producer=producer,values=values,requested_at=stamp,fetched_at=stamp,zone=ZONE)

    def activities(self, day, rows, *, first=None, stamp=None):
        # The real legacy normalization+archive contract, not pre-resolved
        # input, reproduces conflict ownership on the actual local reader.
        conflicts=set()
        normalized=core.normalize_activities(rows,day,conflicting_dates=conflicts)
        coverage={'ok':True,'_fetchedAt':stamp or self.stamp(self.today)}
        if conflicts:
            coverage.update(partial=True,_conflictDays=sorted(conflicts),_conflictOnly=True,freshness='partial')
        health.store_activities(core,normalized,coverage,first or day,day,persist_base=True)

    def energy(self,day,**params):
        response=self.client.get('/energy',params={'date':str(day),'daily':'true',**params})
        assert response.status_code==200,response.status_code
        return response.json()

    def verify_no_provider(self):
        for guard in self.guards:guard.assert_not_called()
