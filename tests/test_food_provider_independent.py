"""Independent acceptance checks using only synthetic HTTP and disposable SQLite."""
import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from threading import Event
from time import monotonic
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from fastapi import HTTPException
from nutrition.models import Food
from nutrition.normalization import comparison
from nutrition.providers import matvaretabellen as n, usda
from nutrition.repository import DomainError
from test_food_provider_fallback import FoodFallbackTests as _fixture

class Independent(unittest.TestCase):
    def setUp(self):
        harness=_fixture('test_complete_real_fixture_and_valid_named_search')
        harness.setUp()
        self.addCleanup(harness.doCleanups)
        self.endpoint=harness.endpoint
        self.conn=harness.conn
        self.search=harness.endpoint('/food-search')

    def test_outage_and_expiry_recover_healthy_without_caching_user_or_local_results(self):
        with patch.object(usda,'monotonic',return_value=100) as tick, patch.object(usda,'urlopen',side_effect=[
            TimeoutError(), BytesIO(b'{"foods":[{"fdcId":123,"description":"Good","dataType":"Foundation"}]}')
        ]) as net:
            self.assertEqual(self.search('jaje','auto')['data'][0]['provider'],n.PROVIDER)
            self.assertEqual(self.search('banana','auto')['data'][0]['sourceId'],'06.525')
            self.assertEqual(net.call_count,1)
            tick.return_value=131
            self.assertEqual(self.search('legume','auto')['data'][0]['provider'],'usda')
            self.assertEqual(net.call_count,2)

    def test_croatian_staples_and_qualifiers(self):
        for hr,id_ in [('sol','12.022'),('kuhinjska sol','12.022'),('crni papar','12.111'),
                        ('špinat',None),('brokula','06.748'),('zobene','05.004'),('bijeli šećer','09.002'),
                        ('riža','05.212'),('kuhana bijela riža','05.289'),('naranca','06.520')]:
            with self.subTest(hr=hr):
                found=n.search(hr)
                self.assertTrue(found)
                if id_:self.assertEqual(found[0]['sourceId'],id_)
        self.assertIn('salt',n.search('sol')[0]['name'].casefold())
        self.assertNotIn('soil',n.search('sol')[0]['name'].casefold())

    def test_specific_invalid_query_not_an_outage_generic_gateway_400_is(self):
        bad=lambda code,raw:HTTPError('https://api.nal.usda.gov',code,'Synthetic',{},BytesIO(raw))
        with patch.object(usda,'urlopen',side_effect=[
            bad(400,b'{"errors":[{"field":"query","message":"invalid"}]}'),
            bad(422,b'{}'), bad(400,b'{"error":"Bad Request","message":"Invalid request. Please try again."}')
        ]) as net, patch.object(n,'search',wraps=n.search) as other:
            for q in ('  ','!!!!','a\nb'):
                with self.assertRaises(HTTPException) as ex:self.search(q,'auto')
                self.assertEqual(ex.exception.status_code,422)
            self.assertEqual(net.call_count,0)
            for _ in range(2):
                with self.assertRaises(HTTPException) as ex:self.search('bad query','auto')
                self.assertEqual(ex.exception.status_code,422)
            self.assertEqual(other.call_count,0)
            self.assertEqual(self.search('banana','auto')['data'][0]['provider'],n.PROVIDER)
            self.assertEqual(net.call_count,3)

    def test_hung_provider_has_wall_budget_and_burst_does_not_keep_trying(self):
        started,release,ended=Event(),Event(),Event()
        def hang(*args,**kw):
            started.set();release.wait(5);ended.set()
            return BytesIO(b'{"foods":[]}')
        with patch.object(usda,'_AUTO_WAIT',0.15), patch.object(usda,'urlopen',side_effect=hang) as net, patch.object(n,'search',return_value=[]):
            try:
                begin=monotonic();self.assertEqual(self.search('abc','auto')['data'],[])
                self.assertTrue(started.is_set())
                self.assertLess(monotonic()-begin,1.0)
                with ThreadPoolExecutor(max_workers=7) as workers:
                    self.assertTrue(all(r['data']==[] for r in workers.map(lambda _:self.search('another','auto'),range(18))))
                self.assertEqual(net.call_count,1)
            finally:release.set();self.assertTrue(ended.wait(2))

    def test_halfopen_and_old_results_cannot_erase_new_outage(self):
        gate=usda.AutoSearchGate()
        with patch.object(usda,'monotonic',return_value=1) as tick:
            a=gate.begin();b=gate.begin();gate.finish(b,True);gate.finish(a,False)
            self.assertIsNone(gate.begin())
            tick.return_value=32;probe=gate.begin()
            self.assertIsNotNone(probe);self.assertIsNone(gate.begin())
            gate.finish(probe,False)
            self.assertIsNotNone(gate.begin())

    def test_concurrent_first_open_reads_each_pinned_document_once(self):
        n._catalogue.cache_clear()
        with patch.object(n,'_document',wraps=n._document) as read, ThreadPoolExecutor(max_workers=4) as pool:
            result=list(pool.map(n.search,['jaje','sol','banana','brokula']))
            self.assertTrue(all(result))
            self.assertEqual(read.call_count,2)

    def test_corrupt_local_source_never_becomes_no_hits(self):
        with TemporaryDirectory() as td, patch.object(n,'DATA',Path(td)):
            n._catalogue.cache_clear()
            try:
                (Path(td)/'foods.en.json.gz').write_bytes(b'broken compact source')
                with patch.object(usda,'urlopen',side_effect=TimeoutError), self.assertRaises(HTTPException) as err:
                    self.search('banana','auto')
                self.assertEqual(err.exception.status_code,503)
                self.assertNotIn('USDA',err.exception.detail)
            finally:n._catalogue.cache_clear()

    def test_missing_and_zero_stay_distinct_available_carbs_never_deduct_fiber_twice(self):
        oats=n.draft('05.004').model_dump(mode='json')
        raw=oats['nutrients'];meta=oats['nutritionData']
        self.assertGreater(float(raw['fiber']),0)
        self.assertEqual(comparison(raw,meta)[0]['carbs'],raw['carbs'])
        self.assertEqual(comparison(raw,meta)[1],'exact')
        self.assertTrue(any(o['value'] is None for o in meta['originalValues']))
        self.assertTrue(any(o['value'] is not None and float(o['value'])==0 for o in meta['originalValues']))
        self.assertIsNone(n._quantity({'quantity': 'trace'}))
        self.assertIsNone(n._quantity({'quantity':None}))
        self.assertEqual(n._quantity({'quantity':0}),0)

    def test_old_client_roundtrip_may_not_blend_openfoodfacts_into_same_source(self):
        data=n.draft('02.001').model_dump(mode='json');create=self.endpoint('/foods','POST')
        saved=create(Food.model_validate(data),False,'review-1')['data']
        data.update(expectedVersion=saved['version'],nutritionData={'openFoodFacts':{'code':'12345678','name':'Synthetic','brand':'Synthetic'}})
        with self.assertRaises(HTTPException) as ex:
            self.endpoint('/foods/{food_id}','PATCH')(saved['id'],Food.model_validate(data))
        self.assertEqual(ex.exception.status_code,422)
        with self.conn() as db:self.assertEqual(db.execute('select count(*) from nutrition_nutrition_versions').fetchone()[0],1)

    def test_duplicate_replay_micros_frozen_and_expired_release_rejected(self):
        data=n.draft('02.001').model_dump(mode='json');create=self.endpoint('/foods','POST')
        saved=create(Food.model_validate(data),False,'review-idempotent')['data']
        self.assertEqual(create(Food.model_validate(data),False,'review-idempotent')['data']['id'],saved['id'])
        key=next(iter(data['micronutrients'])); original=data['micronutrients'][key].copy()
        data['micronutrients'][key]={'value':'1.234','unit':original['unit']}
        data['expectedVersion']=saved['version']
        edit=self.endpoint('/foods/{food_id}','PATCH')
        changed=edit(saved['id'],Food.model_validate(data))['data']
        self.assertTrue(changed['nutritionData']['matvaretabellen']['modified'])
        self.assertEqual(float(changed['nutritionData']['matvaretabellenOriginalMicros'][key]['value']),float(original['value']))
        data['source']=data['source'].replace('2026','2025');data['nutritionData']['matvaretabellen']['release']='2025'
        with self.assertRaises(HTTPException) as err:create(Food.model_validate(data),True,'review-old-edition')
        self.assertEqual(err.exception.status_code,422)
        with self.conn() as db:self.assertEqual(db.execute('select count(*) from nutrition_foods').fetchone()[0],1)

# Imported fixture is a harness only; don't run inherited tests twice via unittest discovery.
def load_tests(loader, tests, pattern):
    return loader.loadTestsFromTestCase(Independent)

