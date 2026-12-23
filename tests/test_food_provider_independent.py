"""Independent acceptance checks using only synthetic HTTP and disposable SQLite."""
import sqlite3
from types import SimpleNamespace
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from io import BytesIO
from pathlib import Path
from threading import Event
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from fastapi import HTTPException
from nutrition.models import Food
from nutrition.normalization import comparison
from nutrition.providers import matvaretabellen as n, usda, usda_manual_local as local, usda_local_store as store
from nutrition.repository import DomainError
from test_food_provider_fallback import FoodFallbackTests as _fixture

class Independent(unittest.TestCase):
    def setUp(self):
        harness=_fixture('test_complete_real_fixture_and_valid_named_search')
        harness.setUp()
        self.addCleanup(harness.doCleanups)
        self.endpoint=harness.endpoint
        self.conn=harness.conn
        self.core=harness.core
        self.search=harness.endpoint('/food-search')

    def test_auto_recovers_on_installing_a_local_generation_without_contacting_usda(self):
        # A miss/outage must not be cached over a new local generation.
        with TemporaryDirectory() as td:
            db_path=Path(td)/'catalog.sqlite3'
            with closing(sqlite3.connect(db_path)) as db:
                store.initialize(db)
                store.put_food(db, dict(fdcId=123,description='Bananas, raw',dataType='Foundation',
                    foodNutrients=[dict(nutrient=dict(id=1008,name='Energy',unitName='KCAL'),amount=89)]),'r3-test')
                store.finish(db);db.commit()
            generation=SimpleNamespace(db_path=db_path,version='r3-test')
            with patch.object(local.refresh,'read_active',side_effect=[
                    local.refresh.CatalogUnavailable('missing fixture'),generation]) as read, \
                    patch.object(usda,'urlopen',side_effect=AssertionError('auto must be offline')) as net:
                fallback=self.search('banana','auto')['data']
                self.assertEqual((fallback[0]['provider'],fallback[0]['sourceId']),(n.PROVIDER,'06.525'))
                healthy=self.search('banana','auto')['data']
                self.assertEqual((healthy[0]['sourceId'],healthy[0]['release']),('123','r3-test'))
                self.assertTrue(all(x['provider']=='usda' and x['release']=='r3-test' for x in healthy))
                self.assertEqual(read.call_count,2);net.assert_not_called()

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

    def test_invalid_queries_reject_before_io_and_legacy_errors_do_not_affect_auto(self):
        with patch.object(local,'search',wraps=local.search) as local_search, \
                patch.object(usda,'urlopen',side_effect=AssertionError('invalid query must not contact USDA')) as net:
            for provider in ('auto','usda'):
                for q in ('  ','!!!!','a\nb'):
                    with self.subTest(provider=provider,q=q),self.assertRaises(HTTPException) as ex:
                        self.search(q,provider)
                    self.assertEqual(ex.exception.status_code,422)
            local_search.assert_not_called();net.assert_not_called()
        for code,raw in ((400,b'{"errors":[{"field":"query","message":"invalid"}]}'),(422,b'{}'),
                         (400,b'{"error":"Bad Request","message":"Invalid request. Please try again."}')):
            error=HTTPError('https://example.invalid',code,'Synthetic',{},BytesIO(raw))
            with self.subTest(code=code,raw=raw),patch.object(usda,'urlopen',side_effect=error) as net:
                with self.assertRaises(HTTPException) as ex:self.search('bad query','usda')
                self.assertEqual(ex.exception.status_code,503)
                self.assertEqual(self.search('banana','auto')['data'][0]['sourceId'],'06.525')
                net.assert_called_once()

    def test_hung_explicit_provider_does_not_block_or_add_network_calls_to_auto_burst(self):
        started,release=Event(),Event()
        def hang(*args,**kw):
            started.set()
            if not release.wait(5):raise AssertionError('legacy request was not released')
            return BytesIO(b'{"foods":[]}')
        with patch.object(usda,'urlopen',side_effect=hang) as net,ThreadPoolExecutor(max_workers=8) as pool:
            legacy=pool.submit(self.search,'synthetic lookup','usda')
            try:
                self.assertTrue(started.wait(1))
                queued=[pool.submit(self.search,'banana','auto') for _ in range(18)]
                for job in queued:
                    hits=job.result(timeout=3)['data']
                    self.assertEqual((hits[0]['provider'],hits[0]['sourceId']),(n.PROVIDER,'06.525'))
                self.assertFalse(legacy.done());net.assert_called_once()
            finally:release.set()
            self.assertEqual(legacy.result(timeout=2)['data'],[])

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

