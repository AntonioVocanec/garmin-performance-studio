"""Two real, ephemeral loopback HTTP servers; only synthetic fixtures, no real keys/db/network."""
import contextlib, json, os, socket, sqlite3, sys, tempfile, threading, time, unittest, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from fastapi import FastAPI
import uvicorn
from nutrition.providers import usda, usda_local_store as store, matvaretabellen as n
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
        temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
        home=Path(temp.name);self.catalog=home/'usda-catalog'
        env=patch.dict(os.environ,{'GPS_USDA_CATALOG_ROOT':''});env.start();self.addCleanup(env.stop)
        def no_db(): raise AssertionError('public food search must not read the private user DB')
        core=SimpleNamespace(ARCHIVE_PATH=home/'private-fixture.sqlite3',initialize_archive=lambda:None, archive_connection=no_db,iso_today=lambda:date(2026,12,20),ENV={},OPENAI_API_KEY='',OPENAI_LAB_MODEL='qa')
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
    def legacy_ids(self,q):
        status,body=self.get(q,'usda')
        self.assertEqual(status,200,body);self.assertTrue(body['ok'])
        for hit in body['data']:
            self.assertEqual((hit['name'],hit['dataType']),('QA food','Foundation'))
        return [hit['sourceId'] for hit in body['data']]

    def install_catalog(self):
        version='v1-'+'a'*64
        folder=self.catalog/'generations'/version;folder.mkdir(parents=True)
        with contextlib.closing(sqlite3.connect(folder/'catalog.sqlite3')) as db:
            store.initialize(db)
            store.put_food(db,dict(fdcId=123,description='Bananas, raw',dataType='Foundation',
                foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=89)]),version)
            store.finish(db);db.commit()
        (self.catalog/'active.json').write_text(json.dumps({'current':version}),'utf8')
        return version

    def test_local_primary_vs_no_matching_food(self):
        self.install_catalog()
        self.assertEqual(self.source('banana')[0],('usda','123'))
        self.assertEqual(self.source('zzzzqsynqa'),[])
        self.assertEqual(self.up.calls,[])

    def test_validation_code_without_complete_body_does_not_affect_auto(self):
        self.up.mode='cut_422';self.assertEqual(self.get('kiwi','usda')[0],503)
        self.assertEqual(self.source('banana')[0],('matvaretabellen','06.525'))
        self.up.mode='healthy';self.assertEqual(self.legacy_ids('kiwi'),['123'])
        self.assertEqual(self.up.calls,['kiwi','kiwi'])

    def test_outage_and_parallel_local_requests(self):
        self.up.mode='bad_gateway';self.assertEqual(self.get('kiwi','usda')[0],503)
        with ThreadPoolExecutor(5) as pool:
            result=list(pool.map(self.source,['banana','sol','jaje','brokula','zobene']))
        self.assertEqual([x[0] for x in result],[('matvaretabellen',k) for k in ('06.525','12.022','02.001','06.748','05.004')])
        self.assertEqual(self.up.calls,['kiwi'])

    def test_invalid_queries_and_explicit_provider_validation(self):
        for invalid in ('!', '  ', 'a\nb'):
            for provider in ('auto','usda'):
                self.assertEqual(self.get(invalid,provider)[0],422)
        self.assertEqual(self.up.calls,[])
        for mode in ('bad_field','validation'):
            self.up.mode=mode;self.assertEqual(self.get('kiwi','usda')[0],503)
            self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
        self.assertEqual(self.up.calls,['kiwi','kiwi'])

    def test_legacy_endpoint_not_silently_substituted(self):
        self.up.mode='bad_gateway';self.assertEqual(self.get('jaje','usda')[0],503)
        self.up.mode='healthy';self.assertEqual(self.legacy_ids('kiwi'),['123'])
        self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
        self.assertEqual(len(self.up.calls),2)

    def test_slow_provider_cannot_block_parallel_manual_queries(self):
        self.up.mode='slow'
        with ThreadPoolExecutor(6) as pool:
            upstream=pool.submit(self.legacy_ids,'kiwi')
            try:
                self.assertTrue(self.up.got.wait(2))
                pending=[pool.submit(self.source,'jaje') for _ in range(5)]
                self.assertEqual([f.result(timeout=2)[0] for f in pending],[('matvaretabellen','02.001')]*5)
                self.assertFalse(upstream.done());self.assertEqual(self.up.calls,['kiwi'])
            finally:self.up.release.set()
            self.assertEqual(upstream.result(timeout=3),['123'])

    def test_missing_corrupt_then_installed_local_generation(self):
        self.assertEqual(self.source('banana')[0],('matvaretabellen','06.525'))
        self.catalog.mkdir();(self.catalog/'active.json').write_text('{','utf8')
        self.assertEqual(self.source('banana')[0],('matvaretabellen','06.525'))
        version=self.install_catalog();status,payload=self.get('banana');self.assertEqual(status,200)
        hit=payload['data'][0];self.assertEqual((hit['provider'],hit['sourceId'],hit['release']),('usda','123',version))
        self.assertEqual(self.up.calls,[])

    def test_malformed_provider_page_keeps_local_archive_available(self):
        self.up.mode='malformed';self.assertEqual(self.get('kiwi','usda')[0],502)
        self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'));self.assertEqual(self.up.calls,['kiwi'])

    def test_disconnect_while_reading_error_does_not_poison_auto(self):
        self.up.mode='cut_error';self.assertEqual(self.get('kiwi','usda')[0],503)
        self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
        self.assertEqual(self.source('sol')[0],('matvaretabellen','12.022'));self.assertEqual(self.up.calls,['kiwi'])

    def test_cold_and_warm_auto_ignore_unresponsive_remote(self):
        self.up.mode='slow'
        for _ in range(2):
            self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
            self.assertEqual(self.source('sol')[0],('matvaretabellen','12.022'))
        self.assertFalse(self.up.got.is_set());self.assertEqual(self.up.calls,[])

    def test_manual_food_enrichment_never_starts_optional_remote_search(self):
        self.up.mode=lambda q:'slow' if q=='egg whole raw fresh' else 'healthy'
        self.install_catalog()
        self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
        self.assertEqual(self.source('banana')[0],('usda','123'))
        self.assertFalse(self.up.got.is_set());self.assertEqual(self.up.calls,[])


if __name__=='__main__':unittest.main(verbosity=2)
