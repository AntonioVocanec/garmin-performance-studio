"""Independent round-two recovery fixtures. Only locally bound synthetic servers and the bundled public catalogue."""
import sys
from pathlib import Path
w=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(w), str(w/'tests')]
import contextlib, json, os, threading, time, unittest, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
import test_food_provider_runtime_team as qa

good={"foods":[{"fdcId":123,"description":"QA food","dataType":"Foundation"}]}
bad={"error":"Bad Request","message":"Invalid request. Please try again."}

class Fresh(qa.Runtime):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        orig=qa.Fake.do_GET
        def serve(h):
            original_mode=h.server.mode
            if callable(original_mode) or not str(original_mode).startswith('r2:'):return orig(h)
            q=urllib.parse.parse_qs(urllib.parse.urlsplit(h.path).query)['query'][0]
            h.server.calls.append(q)
            mode=original_mode[3:]
            if mode=='race':
                if q=='pear':
                    h.server.got.set();h.server.release.wait(2)
                code,data=(200,good) if q=='pear' else (503,{})
            elif mode.startswith('field:'):
                field=mode[6:]
                code,data=400,{'errors':[{'field':field,'message':'invalid value'}]}
            elif mode=='plain_errors':
                code,data=400,{'errors':[{'message':'Temporarily unavailable. Please try again.'}]}
            elif mode.startswith('http:'):
                code,data=int(mode[5:]),{}
            elif mode=='nested_query':
                code,data=400,{'error':{'errors':[{'field':'query','message':'invalid input'}]}}
            elif mode in ('short200','whole200','slow200','chunk200','cut200','short400'):
                code=400 if mode=='short400' else 200
                payload=json.dumps(bad if code==400 else good).encode()
                if mode in ('chunk200','cut200'):
                    chunks=[payload[:20],payload[20:40],payload[40:]]
                    h.send_response(code);h.send_header('Transfer-Encoding','chunked');h.end_headers()
                    for i,p in enumerate(chunks):
                        with contextlib.suppress(ConnectionError):
                            h.wfile.write(('%x\r\n'%len(p)).encode()+p+(b'' if i==2 and mode=='cut200' else b'\r\n'));h.wfile.flush()
                    if mode=='chunk200':h.wfile.write(b'0\r\n\r\n');h.wfile.flush()
                else:
                    h.send_response(code);h.send_header('Content-Length',str(len(payload)));h.end_headers()
                    with contextlib.suppress(ConnectionError):
                        if mode in ('whole200','slow200'):
                            if mode=='slow200':h.server.got.set();h.server.release.wait(4)
                            for i in range(0,len(payload),10):
                                h.wfile.write(payload[i:i+10]);h.wfile.flush()
                                time.sleep(.045 if mode=='slow200' else .001)
                        else:
                            h.wfile.write(payload[:len(payload)//2]);h.wfile.flush()
                h.close_connection=True;return
            else:
                raise RuntimeError(mode)
            payload=json.dumps(data).encode()
            with contextlib.suppress(ConnectionError):
                h.send_response(code);h.send_header('Content-Length',str(len(payload)));h.end_headers();h.wfile.write(payload)
        cls.stack.enter_context(patch.object(qa.Fake,'do_GET',serve))

    def test_round2_completed_length_split_across_reads(self):
        self.up.mode='r2:whole200';self.assertEqual(self.legacy_ids('kiwi'),['123'])
    def test_round2_completed_chunked_split_across_reads(self):
        self.up.mode='r2:chunk200';self.assertEqual(self.legacy_ids('kiwi'),['123'])

    def assert_legacy_error_auto_unchanged(self,mode):
        self.up.mode=mode;self.assertEqual(self.get('kiwi','usda')[0],503)
        self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))

    def test_round2_truncated_content_length_success(self):
        self.assert_legacy_error_auto_unchanged('r2:short200');self.assertEqual(self.up.calls,['kiwi'])
    def test_round2_truncated_chunked_success(self):
        self.assert_legacy_error_auto_unchanged('r2:cut200');self.assertEqual(self.up.calls,['kiwi'])
    def test_round2_truncated_content_length_error(self):
        self.assert_legacy_error_auto_unchanged('r2:short400');self.assertEqual(self.up.calls,['kiwi'])

    def test_round2_slow_body_does_not_block_or_duplicate_manual_queries(self):
        self.up.mode='r2:slow200'
        with ThreadPoolExecutor(2) as pool:
            legacy=pool.submit(self.legacy_ids,'kiwi')
            try:
                self.assertTrue(self.up.got.wait(2))
                self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
                self.assertEqual(self.source('sol')[0],('matvaretabellen','12.022'))
                self.assertFalse(legacy.done());self.assertEqual(self.up.calls,['kiwi'])
            finally:self.up.release.set()
            self.assertEqual(legacy.result(timeout=4),['123'])

    def test_round2_earlier_success_does_not_obscure_failure_or_poison_local(self):
        self.up.mode='r2:race'
        with ThreadPoolExecutor(2) as pool:
            earlier=pool.submit(self.legacy_ids,'pear')
            try:
                self.assertTrue(self.up.got.wait(2))
                self.assertEqual(self.get('kiwi','usda')[0],503)
                self.assertEqual(self.source('jaje')[0],('matvaretabellen','02.001'))
            finally:self.up.release.set()
            self.assertEqual(earlier.result(timeout=3),['123'])
        self.assertEqual(self.source('sol')[0],('matvaretabellen','12.022'));self.assertEqual(self.up.calls,['pear','kiwi'])

    def test_round2_invalid_remote_query_cannot_mark_valid_local_query_invalid(self):
        for mode in ('r2:field:query','r2:nested_query'):
            self.assert_legacy_error_auto_unchanged(mode)
        self.assertEqual(self.get('  ')[0],422)
        self.up.mode='healthy';self.assertEqual(self.legacy_ids('pear'),['123']);self.assertEqual(self.up.calls,['kiwi','kiwi','pear'])
    def test_round2_error_envelope_only_does_not_blame_users_food_name(self):
        self.assert_legacy_error_auto_unchanged('r2:plain_errors');self.assertEqual(self.up.calls,['kiwi'])
    def test_round2_provider_parameter_not_editable_by_user_does_not_hide_archive(self):
        self.assert_legacy_error_auto_unchanged('r2:field:pageSize');self.assertEqual(self.up.calls,['kiwi'])

    def test_round2_cold_index_single_snapshot_then_warm_local_queries(self):
        qa.n._catalogue.cache_clear()
        with patch.object(qa.n,'_document',wraps=qa.n._document) as loader:
            self.up.mode='r2:http:503'
            with ThreadPoolExecutor(3) as pool:
                results=list(pool.map(self.source,['jaje','sol','banana']))
            self.assertEqual([x[0][1] for x in results],['02.001','12.022','06.525'])
            self.assertEqual([c.args[0] for c in loader.call_args_list],['foods','nutrients'])
            self.assertEqual(self.source('sol')[0][1],'12.022')
            self.assertEqual(loader.call_count,2);self.assertEqual(self.up.calls,[])

    def test_round2_persistent_errors_then_healthy_empty_and_reopened(self):
        for i,code in enumerate((401,403,408,429,500,502,503,504)):
            self.assert_legacy_error_auto_unchanged(f'r2:http:{code}')
            self.assertEqual(self.source('sol')[0],('matvaretabellen','12.022'))
            self.assertEqual(len(self.up.calls),i+1)
        self.up.mode='empty';self.assertEqual(self.legacy_ids('kiwi'),[])
        self.up.mode='healthy';self.assertEqual(self.legacy_ids('pear'),['123'])
        self.assert_legacy_error_auto_unchanged('bad_gateway');self.assertEqual(len(self.up.calls),11)

if __name__=='__main__':unittest.main(verbosity=2)
