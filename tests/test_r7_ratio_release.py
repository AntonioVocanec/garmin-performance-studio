from datetime import date,timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import asyncio,json,time,unittest
from unittest.mock import patch,Mock
from fastapi.testclient import TestClient
import app as web
from garmin_mcp_source import GarminMcp
from studio_analytics.load_ratio_history import CONTRACT,LoadRatioHistory,RateLimited

DAY=date(2026,3,10)
def verified(day,ratio,chronic,**args):
 return dict(date=str(day),source_calendar_date=str(day),load_ratio_provenance=CONTRACT,
             source_primary_tracker_verified=True,load_ratio=ratio,chronic_load=chronic,**args)
class HttpFixture(unittest.TestCase):
 def test_actual_route_transient_error_zero_recovery_and_fallback_contract(self):
  with TemporaryDirectory() as tmp:
   upstream=Mock(side_effect=AssertionError('passive GET only'))
   service=LoadRatioHistory(Path(tmp)/'synthetic.sqlite3',lambda:DAY,upstream,enabled=True)
   service.archive.add(DAY,.95,DAY,1800000001)
   service.archive.add_chronic(DAY,500,DAY,1800000001)
   original=service.archive.path.read_bytes()
   base='/api/analytics/garmin-load-ratio-history?day='+str(DAY)
   def pair():
    full=client.get(base,headers={'If-None-Match':'"synthetic-prior"'})
    one=client.get(base+'&selected_only=true')
    for response in (full,one):
     self.assertEqual(response.status_code,200)
     self.assertEqual(response.headers['cache-control'],'private, no-store')
     self.assertNotIn('etag',response.headers)
    return dict(graph=full.json(),ring=one.json())
   with patch.object(web.app.state,'load_ratio_history',service,create=True):
    client=TestClient(web.app)
    healthy=pair()
    service.archive.path.write_text('{partial simulated local error',encoding='utf8')
    error=pair()
    service.archive.path.write_bytes(original)
    service.archive.add(DAY,0,DAY,1800000002)
    service.archive.add_chronic(DAY,0,DAY,1800000002)
    recovered=pair()
    # Valid empty for an unobserved, distinct day is not an acquisition/storage error.
    # Preserve same selected date in synthetic response checks.
    self.assertEqual(healthy['graph']['observations'],healthy['ring']['observations'])
    self.assertEqual(error['graph']['state'],'archive_error')
    self.assertEqual(error['ring']['state'],'archive_error')
    self.assertEqual(recovered['graph']['observations'],recovered['ring']['observations'])
    self.assertEqual(recovered['graph']['observations'][0]['ratio'],0)
    self.assertEqual(recovered['graph']['chronicObservations'][0]['chronicLoad'],0)
    upstream.assert_not_called()
    if __import__('os').environ.get('R7_FIXTURE'):
     Path(__import__('os').environ['R7_FIXTURE']).write_text(json.dumps(dict(healthy=healthy,error=error,recovered=recovered),indent=2),encoding='utf8')

class LateConnection(unittest.IsolatedAsyncioTestCase):
 async def test_old_session_completion_must_not_replace_confirmed_ratio_or_chronic(self):
  with TemporaryDirectory() as tmp:
   client=GarminMcp();client.ratio_capability=True
   calls=[];now=1800005000
   async def stale(name,args):
    calls.append((name,args))
    client.session=None;client.ratio_capability=False
    return SimpleNamespace(isError=False,content=[SimpleNamespace(text=json.dumps(verified(DAY,0,0)))])
   client.session=SimpleNamespace(call_tool=stale)
   service=LoadRatioHistory(Path(tmp)/'synthetic.sqlite',lambda:DAY,client.ratio_status,enabled=True,
                            available=lambda:client.session is not None,contract_available=lambda:client.ratio_capability,clock=lambda:now)
   service.archive.add(DAY,.95,DAY,1800000001);service.archive.add_chronic(DAY,500,DAY,1800000001)
   original=(service.archive.path.read_bytes(),service.archive.chronic_path.read_bytes())
   service.start_today();await service.task
   self.assertEqual(calls,[('get_studio_dated_load_ratio',{'date':str(DAY)})])
   self.assertEqual((service.archive.path.read_bytes(),service.archive.chronic_path.read_bytes()),original)
   self.assertEqual(service.result(DAY)['observations'][0]['ratio'],.95)
   self.assertEqual(service.result(DAY)['chronicObservations'][0]['chronicLoad'],500)
   self.assertEqual(service.result(DAY)['state'],'backoff')
 async def test_current_verified_session_zero_and_unverified_ignores_conflicts(self):
  with TemporaryDirectory() as tmp:
   client=GarminMcp();client.ratio_capability=True
   now=1800005000
   def reply(raw):
    async def call(*args,**kwargs):
     return SimpleNamespace(isError=False,content=[SimpleNamespace(text=json.dumps(raw))])
    return SimpleNamespace(call_tool=call)
   client.session=reply(verified(DAY,0,0))
   s=LoadRatioHistory(Path(tmp)/'synthetic.sqlite',lambda:DAY,client.ratio_status,enabled=True,
                            available=lambda:client.session is not None,clock=lambda:now)
   s.start_today();await s.task
   self.assertEqual(s.result(DAY)['observations'][0]['ratio'],0)
   self.assertEqual(s.result(DAY)['chronicObservations'][0]['chronicLoad'],0)
   for invalid in [dict(verified(DAY,8,900),source_primary_tracker_verified=False,verification_reason="conflicting_status_device"),
                   verified(DAY,None,None)]:
    now+=3700
    client.session=reply(invalid)
    s.start_today();await s.task
    self.assertEqual(s.result(DAY)['observations'][0]['ratio'],0)
    self.assertEqual(s.result(DAY)['chronicObservations'][0]['chronicLoad'],0)
 async def test_disconnected_late_429_still_honors_existing_rate_contract(self):
  client=GarminMcp();client.ratio_capability=True
  async def stale(*args):
   client.session=None;client.ratio_capability=False
   return SimpleNamespace(isError=True,content=[SimpleNamespace(text='Error 429')])
  client.session=SimpleNamespace(call_tool=stale)
  with self.assertRaises(RateLimited):await client.ratio_status(DAY)
  self.assertGreater(client.retry_after,time.monotonic())
