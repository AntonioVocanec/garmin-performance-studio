"""Two real, ephemeral loopback HTTP servers; only synthetic fixtures, no real keys/db/network."""
import contextlib, http.client, io, json, os, socket, sys, threading, time, unittest, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from types import SimpleNamespace
from unittest.mock import patch
from fastapi import FastAPI
import uvicorn
from nutrition.providers import usda,matvaretabellen as n
from nutrition.routes import create_router

class Fake(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        q=urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)['query'][0]
        self.server.calls.append(q)
        mode=self.server.mode(q) if callable(self.server.mode) else self.server.mode
        code=200;data={"foods":[{"fdcId":123,"description":"QA food","dataType":"Foundation"}]}
        if mode=='bad_gateway':
            code=400;data={"error":"Bad Request","message":"Invalid request. Please try again."}
        if mode=='bad_field':
            code=400;data={"fieldErrors":[{"field":"query","message":"invalid"}]}
        if mode=='validation':
            code=422;data={}
        if mode=='empty': data={'foods':[]}
        if mode=='malformed': data={'foods':[None]}
        if mode=='slow': self.server.got.set();self.server.release.wait(3)
        if mode in ('cut_error','cut_422'):
            # Upstream reported a temporary gateway error but lost its network connection mid-body.
            self.send_response(422 if mode=='cut_422' else 400);self.send_header('Transfer-Encoding','chunked')
            self.end_headers();self.wfile.write(b'8\r\n{"error"\r\n3\r\nx');self.wfile.flush()
            self.close_connection=True;return
        payload=json.dumps(data).encode()
        with contextlib.suppress(ConnectionError):
            self.send_response(code);self.send_header('Content-Length',str(len(payload)));self.end_headers();self.wfile.write(payload)

class Runtime(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        stack=cls.stack=contextlib.ExitStack();cls.addClassCleanup(stack.close)
        real=socket.socket.connect
        def local_only(sock,address):
            pair=sys._getframe(1).f_code is getattr(getattr(socket,'_fallback_socketpair',None),'__code__',None)
            if address[0]!='127.0.0.1' or (address[1] not in cls.allowed and not pair):raise AssertionError('socket outside QA')
            return real(sock,address)
        stack.enter_context(patch.object(socket.socket,'connect',local_only))
        stack.enter_context(patch.dict(os.environ,{'USDA_API_KEY':'qa-never-valid'}))
        cls.up=ThreadingHTTPServer(('127.0.0.1',0),Fake)
        cls.up.daemon_threads=True
        cls.allowed={cls.up.server_port}
        cls.up.release=threading.Event();cls.up.got=threading.Event()
        th=threading.Thread(target=cls.up.serve_forever,args=(0.05,),daemon=True);th.start()
        stack.callback(cls.up.server_close);stack.callback(cls.up.shutdown)
        def local_upstream(url,timeout):
            parts=urllib.parse.urlsplit(url)
            assert parts.hostname=='api.nal.usda.gov' and parts.path=='/fdc/v1/foods/search'
            return cls.opener.open(f'http://127.0.0.1:{cls.up.server_port}'+parts.path+'?'+parts.query,timeout=timeout)
        stack.enter_context(patch.object(usda,'urlopen',local_upstream))
        # Warm the pinned public archive for the latency scenarios; coverage of first load is separate.
        n.catalogue()
    def setUp(self):
        self.up.release=threading.Event();self.up.got=threading.Event();self.up.calls=[];self.up.mode='healthy'
        def no_db(): raise AssertionError('the search path must not use a database; test uses no external DB')
        core=SimpleNamespace(initialize_archive=lambda:None, archive_connection=no_db,iso_today=lambda:date(2026,12,20),ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='qa')
        app=FastAPI();app.include_router(create_router(core))
        sock=socket.socket();sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];self.allowed.add(port)
        self.server=uvicorn.Server(uvicorn.Config(app,log_level='critical',lifespan='off',ws='none'))
        th=threading.Thread(target=self.server.run,kwargs={'sockets':[sock]},daemon=True);th.start()
        self.base=f'http://127.0.0.1:{port}/api/nutrition/food-search'
        self.addCleanup(self.allowed.discard,port);self.addCleanup(sock.close)
        self.addCleanup(th.join,3);self.addCleanup(setattr,self.server,'should_exit',True);self.addCleanup(self.up.release.set)
        end=time.perf_counter()+3
        while not self.server.started and time.perf_counter()<end:time.sleep(.005)
        self.assertTrue(self.server.started)
    def get(self,q,provider='auto'):
        query=urllib.parse.urlencode({'q':q,'provider':provider})
        try:
            with self.opener.open(self.base+'?'+query,timeout=5) as res:return res.status,json.load(res)
        except urllib.error.HTTPError as err:
            with err:
                s=err.read()
                try:body=json.loads(s)
                except ValueError:body=s.decode()
                return err.code,body
    def source(self,q,provider='auto'):
        status,body=self.get(q,provider);self.assertEqual(status,200,body)
        self.assertTrue(body['ok']);return [(f['provider'],f['sourceId']) for f in body['data']]
    def test_primary_vs_empty(self):
        self.assertEqual(self.source('kiwi'),[('usda','123')])
        self.up.mode='empty';self.assertEqual(self.source('jaje'),[])
        self.assertEqual(len(self.up.calls),2)
    def test_validation_code_without_complete_body_still_not_an_outage(self):
        self.up.mode='cut_422';self.assertEqual(self.get('kiwi')[0],422)
        self.up.mode='healthy';self.assertEqual(self.source('kiwi'),[('usda','123')])
    def test_exact_outage_and_parallel_shared_cooldown(self):
        self.up.mode='bad_gateway';self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
        with ThreadPoolExecutor(5) as pool:
            result=list(pool.map(self.source,['banana','sol','jaje','brokula','zobene']))
        self.assertTrue(all(x[0][0]=='matvaretabellen' for x in result))
        self.assertEqual(len(self.up.calls),1)
    def test_local_and_remote_validation_do_not_open_circuit(self):
        for invalid in ('!', '  ', 'a\nb'):
            self.assertEqual(self.get(invalid)[0],422)
        self.assertEqual(self.up.calls,[])
        for mode in ('bad_field','validation'):
            self.up.mode=mode;self.assertEqual(self.get('kiwi')[0],422)
        self.up.mode='healthy';self.assertEqual(self.source('pear'),[('usda','123')])
    def test_legacy_endpoint_not_silently_substituted(self):
        self.up.mode='bad_gateway';self.assertEqual(self.get('jaje','usda')[0],503)
        self.up.mode='healthy';self.assertEqual(self.source('kiwi'),[('usda','123')])
    def test_timeout_budget_and_burst(self):
        self.up.mode='slow'
        with patch.object(usda,'_AUTO_WAIT',0.25):
            t=time.perf_counter();self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'));elapsed=time.perf_counter()-t
            self.assertTrue(self.up.got.is_set());self.assertLess(elapsed,1.0,elapsed)
            with ThreadPoolExecutor(5) as pool:
                self.assertEqual([x[0][1] for x in pool.map(self.source,['jaje']*5)],['02.001']*5)
            self.assertEqual(len(self.up.calls),1)
        self.up.release.set()
    def test_single_half_open_and_recovery(self):
        with patch.object(usda,'_AUTO_COOLDOWN',.10):
            self.up.mode='bad_gateway';self.source('jaje');time.sleep(.13)
            self.up.mode='slow'
            with ThreadPoolExecutor(4) as pool:
                leader=pool.submit(self.source,'kiwi')
                self.assertTrue(self.up.got.wait(2))
                self.assertEqual([x[0][1] for x in pool.map(self.source,['jaje','jaje','jaje'])],['02.001']*3)
                self.assertEqual(len(self.up.calls),2);self.up.release.set()
                self.assertEqual(leader.result(),[('usda','123')])
            self.up.mode='healthy';self.assertEqual(self.source('kiwi'),[('usda','123')]);self.assertEqual(len(self.up.calls),3)
    def test_malformed_page_uses_archive(self):
        self.up.mode='malformed';self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
    def test_disconnect_while_reading_error_uses_archive(self):
        self.up.mode='cut_error';self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
        self.assertEqual(self.source('sol')[0],('matvaretabellen','12.022'));self.assertEqual(len(self.up.calls),1)

    def test_default_budget_and_warm_cooldown_time(self):
        self.up.mode='slow'
        t=time.perf_counter();self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'));cold=time.perf_counter()-t
        t=time.perf_counter();self.assertEqual(self.source('sol')[0],('matvaretabellen','12.022'));warm=time.perf_counter()-t
        self.assertLess(cold,usda._AUTO_WAIT+1.25,cold);self.assertLess(warm,0.9,warm)
        self.assertEqual(len(self.up.calls),1)
        print(f'  upstream wait budget {usda._AUTO_WAIT:.1f}s: first={cold:.3f}s subsequent={warm:.3f}s (warmed local index)')
    def test_optional_timeout_keeps_healthy_primary(self):
        self.up.mode=lambda q: 'slow' if q=='egg whole raw fresh' else 'healthy'
        t=time.perf_counter();self.assertEqual(self.source('jaje'),[('usda','123')]);elapsed=time.perf_counter()-t
        self.assertLess(elapsed,1.8,elapsed);self.assertEqual(len(self.up.calls),2)
        self.assertEqual(self.source('kiwi'),[('usda','123')])
        print(f'  slow optional enrichment: first={elapsed:.3f}s; healthy primary retained')


if __name__=='__main__':unittest.main(verbosity=2)

