import json
from unittest.mock import patch
from studio_analytics import hill_dated_archive as hill
from tests.test_vo2_dated_read_only import LocalArchiveFixture
import unittest


class HillArchiveReadTest(LocalArchiveFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.hill = self.root / "fixture-hill.json"
        row = dict(date="2026-03-26", sourceDate="2026-03-26", scope="account",
                   source=hill.MCP, score=61, strength=59, endurance=63)
        self.hill.write_text(json.dumps(dict(contract=hill.CONTRACT, observations=[row])), encoding="utf-8")
        patcher = patch.object(hill, 'private_destination', lambda: self.hill)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_annual_hill_profile_and_independent_vo2_and_unknown(self):
        before = self.hill.read_bytes()
        def get():
            return self.client.get('/api/analytics/hill-history', params={'day': '2026-03-29'})
        reply = get()
        self.assertEqual(reply.headers['cache-control'], 'private, no-store')
        rows = reply.json()['days']
        self.assertEqual(len(rows), 365)
        self.assertEqual(rows[-4], dict(date="2026-03-26", score=61, strength=59, endurance=63, vo2=58.5))
        self.assertEqual(rows[-1], dict(date="2026-03-29", score=None, strength=None, endurance=None, vo2=None))
        self.pack.write_text('{}')
        self.assertIsNone(get().json()['days'][-4]['vo2'])
        self.assertEqual(get().json()['days'][-4]['score'], 61)
        self.assertEqual(self.hill.read_bytes(), before)
        self.pin.unlink()
        self.assertEqual(get().status_code, 503)

    def test_hill_vo2_matches_main_chart_including_confirmed_equal_value(self):
        from studio_analytics import period_archive_retention as r, vo2_reported as m
        scope=r.checked_bound_scope(self.root,self.db,{'account':self.owner})
        day='2026-03-29';record='2026-03-28'
        payload=dict(start_date=record,end_date=day,sport='running',trend=[
            dict(date=record,source='get_max_metrics',vo2_max=self.rec['value'],carried_forward=True,source_date=self.rec['date'])])
        self.assertEqual(r.retain_mcp_vo2(self.root,self.db,payload,start=record,end=day,producer_scope=scope,current_producer=lambda:scope,today=day),1)
        p=self.root/m.FILE;before=(self.hill.read_bytes(),self.pack.read_bytes(),p.read_bytes())
        v=self.client.get('/api/analytics/vo2-history',params={'day':day}).json()['history']
        h=self.client.get('/api/analytics/hill-history',params={'day':day}).json()['days']
        self.assertEqual([(x['date'],x['value']) for x in v],[(x['date'],x['vo2']) for x in h])
        self.assertEqual(h[-2]['vo2'],self.rec['value']);self.assertIsNone(h[-1]['vo2'])
        self.assertEqual(before,(self.hill.read_bytes(),self.pack.read_bytes(),p.read_bytes()))
    def test_corrupt_or_foreign_mcp_overlay_keeps_native_only(self):
        from studio_analytics import vo2_reported as m
        p=self.root/m.FILE
        for raw in (b'{',json.dumps({'contract':m.CONTRACT,'owner':'c'*64,'rows':[dict(date='2026-03-28',value=99,source='get_max_metrics',carriedForward=False,sourceDate='2026-03-28')]}).encode()):
            p.write_bytes(raw)
            v=self.client.get('/api/analytics/vo2-history',params={'day':'2026-03-29'}).json()
            h=self.client.get('/api/analytics/hill-history',params={'day':'2026-03-29'}).json()['days']
            self.assertEqual(v['mcpReportedStatus'],'unavailable')
            self.assertEqual([(x['date'],x['value']) for x in v['history']],[(x['date'],x['vo2']) for x in h])
            self.assertEqual(h[-4]['vo2'],self.rec['value']);self.assertIsNone(h[-2]['vo2'])
