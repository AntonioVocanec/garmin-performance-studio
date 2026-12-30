"""Run under the existing pinned MCP interpreter, not a live Garmin session.
Mock download bytes (one call), real FIT 1.2.0 decoder and Studio validation.
"""
import asyncio
import gzip
import io
import json
from pathlib import Path
import sys
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from studio_analytics import mcp_activity_fit_companion_contract as contract
from studio_analytics.mcp_activity_details import collect_fit_pages,fit_trace_rich,fit_chart,FIT_CHART_PARAMS
from mcp13_fit_fixture import build_fit,START
from datetime import datetime,timezone

class MockGarmin:
    class ActivityDownloadFormat:
        ORIGINAL='ORIGINAL'

    def __init__(self,raw):
        self.raw=raw;self.calls=[];self.profile_id=123;self.display_name='synthetic'
    def download_activity(self,activity_id,dl_fmt):
        self.calls.append((activity_id,dl_fmt))
        if isinstance(self.raw,Exception):raise self.raw
        return self.raw


def validate(raw,seconds,*,timer=None,sport='running',distance=None,is_run=None):
    if timer is None:timer=seconds
    if distance is None:distance=seconds*3
    if is_run is None:is_run=sport=='running'
    row={'id':'321','type':sport,'isRun':is_run,'durationSeconds':timer,'distanceMeters':distance}
    summary={'startTimeGMT':datetime.fromtimestamp(START,timezone.utc).isoformat(),'elapsedDuration':seconds}
    return fit_trace_rich(row,summary,raw)


def download(raw,*,pages=None):
    client=MockGarmin(raw)
    reader=contract.FitPages(client,MockGarmin)
    def read(arguments):
        response=reader.read(**arguments)
        if pages is not None:pages.append(response['state'])
        return response
    result=collect_fit_pages(read,'321')
    if result['state']=='complete':assert reader.active is None
    return result,client,reader


class CompanionFit(unittest.TestCase):
    def test_running_dynamics_in_one_original_fit(self):
        response,client,_=download(build_fit(1800,dynamics=True))
        trace=validate(response,1800)
        self.assertEqual(len(client.calls),1)
        self.assertEqual(len(trace['samples']),1801)
        self.assertEqual(trace['samples'][0][-4:],[1093,271.2,73,None])
        self.assertEqual(trace['samples'][-1][-4:],[1093,271.2,73,6.68])
        chart=fit_chart(trace,'321',FIT_CHART_PARAMS)
        self.assertEqual([(x['key'],x['unit']) for x in chart['metricDescriptors'][-4:]],
                         [('strideLength','mm'),('groundContactTime','ms'),
                          ('verticalOscillation','mm'),('verticalRatio','%')])
        self.assertEqual(chart['activityDetailMetrics'][0]['metrics'][-4:],[1093,271.2,73,None])
        response,_,_=download(build_fit(60,sport=2,dynamics=True))
        self.assertNotIn('strideLength',validate(response,60,sport='cycling')['fields'])

    def test_actual_binary_eight_durations(self):
        for minutes in (30,60,80,90,120,240,360,720):
            with self.subTest(minutes=minutes):
                seconds=minutes*60
                original=build_fit(seconds)
                pages=[];started=time.perf_counter()
                response,client,reader=download(original,pages=pages)
                self.assertEqual(response.get('state'),'complete',response.get('reason'))
                self.assertEqual(client.calls,[(321,'ORIGINAL')])
                self.assertEqual(pages[0],'opened');self.assertEqual(pages[-1],'complete')
                self.assertIsNone(reader.active)
                trace=validate(response,seconds)
                self.assertEqual(len(trace['samples']),seconds+1)
                self.assertEqual(trace['samples'][0][0],START)
                self.assertEqual(trace['samples'][-1][0],START+seconds)
                self.assertEqual(trace['fields'],['distance','heartRate','enhancedSpeed','speed','enhancedAltitude','altitude','power','cadence','fractionalCadence'])
                power=trace['fields'].index('power')+1
                self.assertEqual(trace['samples'][1][power],0)
                self.assertEqual(trace['samples'][0][trace['fields'].index('fractionalCadence')+1],.25)
                self.assertNotIn('position_lat',json.dumps(trace))
                chart=fit_chart(trace,'321',FIT_CHART_PARAMS)
                self.assertEqual(len(chart['activityDetailMetrics']),seconds+1)
                self.assertEqual(chart['selectedRecordCount'],seconds+1)
                print('FIT synthetic',minutes,'min',seconds+1,'points',len(pages),'MCP calls',len(client.calls),'mock downloads',
                      round(time.perf_counter()-started,3),'s',flush=True)

    def test_near_old_boundary_irregular_pause_and_multisport(self):
        for seconds in (4998,4999,5000):
            response,client,_=download(build_fit(seconds))
            trace=validate(response,seconds)
            self.assertEqual(len(trace['samples']),seconds+1);self.assertEqual(len(client.calls),1)
        response,_,_=download(build_fit(9,times=[0,1,2,6,7,9],timer=5))
        trace=validate(response,9,timer=5)
        self.assertEqual([x[0]-START for x in trace['samples']],[0,1,2,6,7,9])
        response,client,_=download(build_fit(600,multisport=True))
        trace=validate(response,600,sport='multi_sport',distance=1740)
        self.assertEqual([x['sport'] for x in trace['sessions']],['running','transition','cycling'])
        self.assertEqual(len(trace['samples']),601);self.assertEqual(len(client.calls),1)
        response,_,_=download(build_fit(60,sport=2))
        self.assertEqual(len(validate(response,60,sport='cycling')['samples']),61)

    def test_crc_and_container_and_record_count_bounds(self):
        raw=build_fit(4800);bad=raw[:-1]+bytes([raw[-1]^0xff])
        pages=[];response,client,reader=download(bad,pages=pages)
        self.assertEqual(response['state'],'invalid',response)
        self.assertIn('partial',pages);self.assertNotIn('records',response)
        self.assertIsNone(reader.active);self.assertEqual(len(client.calls),1)
        raw=build_fit(10);response,_,_=download(gzip.compress(raw))
        self.assertEqual(response['state'],'complete')
        out=io.BytesIO()
        with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:z.writestr('abc.fit',raw)
        response,_,_=download(out.getvalue());self.assertEqual(response['state'],'complete')
        out=io.BytesIO()
        with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
            z.writestr('abc.fit',raw);z.writestr('def.fit',raw)
        response,_,_=download(out.getvalue())
        self.assertEqual(response['state'],'bounded');self.assertEqual(response['reason'],'multiple_or_missing_fit_files')
        response,_,_=download(raw+b'ignored')
        self.assertEqual(response['state'],'invalid')
        with patch.object(contract,'MAX_RECORDS',8):
            response,client,reader=download(raw)
        self.assertEqual(response['state'],'bounded');self.assertEqual(response['reason'],'record_count')
        self.assertIsNone(reader.active);self.assertEqual(len(client.calls),1)

    def test_cursor_order_foreign_expired_and_empty_no_hidden_download(self):
        client=MockGarmin(build_fit(4800));clock=[0.]
        reader=contract.FitPages(client,MockGarmin,clock=lambda:clock[0])
        started=reader.read('321')
        self.assertEqual(started['state'],'opened');token=started['token']
        self.assertEqual(reader.read('999',0,token)['reason'],'unknown_cursor')
        self.assertEqual(len(client.calls),1)
        partial=reader.read('321',0,token)
        self.assertEqual(partial['state'],'partial')
        self.assertEqual(reader.read('321',0,token)['reason'],'cursor_order')
        self.assertIsNone(reader.active);self.assertEqual(len(client.calls),1)
        started=reader.read('321');token=started['token'];clock[0]+=contract.TTL_SECONDS+1
        self.assertEqual(reader.read('321',0,token)['reason'],'unknown_cursor')
        self.assertEqual(len(client.calls),2);self.assertIsNone(reader.active)
        started=reader.read('321');token=started['token'];client.profile_id=999
        with self.assertRaisesRegex(ValueError,'profile_changed'):reader.read('321',0,token)
        self.assertEqual(len(client.calls),3);self.assertIsNone(reader.active)
        for empty in (None,b''):
            response,client,_=download(empty);self.assertEqual(response['state'],'empty')
            self.assertEqual(client.calls,[(321,'ORIGINAL')])
        client=MockGarmin(RuntimeError('HTTP 429'));reader=contract.FitPages(client,MockGarmin)
        with self.assertRaisesRegex(RuntimeError,'429'):reader.read('321')
        self.assertIsNone(reader.active);self.assertEqual(len(client.calls),1)

    def test_tool_registry_returns_local_pages(self):
        class App:
            def __init__(self):self.tools={}
            def tool(self):
                def register(fn):self.tools[fn.__name__]=fn;return fn
                return register
        app=App();client=MockGarmin(build_fit(10))
        self.assertEqual(contract.register_tools(app,client,capability_type=MockGarmin),(contract.TOOL,))
        async def run():
            fn=app.tools[contract.TOOL]
            opened=json.loads(await fn('321'))
            page=json.loads(await fn('321',0,opened['token']))
            self.assertEqual(page['state'],'complete')
        asyncio.run(run());self.assertEqual(len(client.calls),1)

if __name__=='__main__':unittest.main(verbosity=2)
