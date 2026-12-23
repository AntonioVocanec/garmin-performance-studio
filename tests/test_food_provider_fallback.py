import json
import sqlite3
import tempfile
import unittest
from contextlib import contextmanager
from datetime import date
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from urllib.error import HTTPError, URLError
from unittest.mock import patch

from fastapi import HTTPException
from pydantic import ValidationError

from nutrition.migrations import MIGRATIONS
from nutrition.models import Food
from nutrition.providers import matvaretabellen as n
from nutrition.repository import DomainError
from nutrition.routes import create_router

class FoodFallbackTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        path=Path(self.temp.name)/'synthetic.sqlite3'
        @contextmanager
        def connection():
            db=sqlite3.connect(path)
            try:
                with db:yield db
            finally:db.close()
        self.conn=connection
        with connection() as db:
            for m in MIGRATIONS.values():m(db)
        self.core=SimpleNamespace(ARCHIVE_PATH=path,archive_connection=connection,iso_today=lambda:date(2026,12,20),
            initialize_archive=lambda:None,ENV={'USDA_API_KEY':'synthetic-not-valid'},OPENAI_API_KEY='',OPENAI_LAB_MODEL='synthetic')
        isolated=patch.dict('os.environ',{'GPS_USDA_CATALOG_ROOT':''})
        isolated.start()
        self.addCleanup(isolated.stop)
        self.routes=create_router(self.core).routes
    def endpoint(self,suffix,method='GET'):
        return next(r.endpoint for r in self.routes if r.path.endswith(suffix) and method in r.methods)

    def test_complete_real_fixture_and_valid_named_search(self):
        by_id,_,_=n.catalogue()
        self.assertEqual(len(by_id),2121)
        for q,first in [('jaje','02.001'),('kuhano jaje','02.026'),('zobene pahuljice','05.004'),('banana','06.525')]:
            hit=n.search(q)[0]
            self.assertEqual((hit['sourceId'],hit['provider'],hit['release']),(first,n.PROVIDER,n.RELEASE))
        self.assertEqual(n.search('ksjksdbwzqpdvn'),[])
        egg=n.draft('02.001').model_dump(mode='json')
        self.assertEqual(egg['unit'],'g');self.assertIsNone(egg['gramsPerUnit'])
        self.assertEqual(egg['nutritionData']['basis'],'100g')
        self.assertEqual(egg['nutritionData']['carbDefinition'],'eu_available')
        self.assertEqual(egg['nutrients']['kcal'],'149')
        self.assertEqual(egg['nutrients']['fiber'],'0.0')
        self.assertEqual(egg['nutrients']['carbs'],'0.3')
        self.assertGreater(len(egg['micronutrients']),12)
        self.assertTrue(all(o['nutrientId'].startswith('NO:') for o in egg['nutritionData']['originalValues']))
        self.assertNotIn('Vitamin B7 (biotin)',n.draft('05.004').micronutrients)
        self.assertEqual(n.draft('01.332').sourceId,'01.332')

    def test_each_food_can_be_projected_without_creating_data(self):
        counts=sum(n.draft(i).sourceId==i for i in n.catalogue()[0])
        self.assertEqual(counts,2121)

    def test_legacy_usda_and_empty_never_read_fallback(self):
        search=self.endpoint('/food-search')
        for foods in ([],[{'fdcId':123,'description':'Synthetic cereal','dataType':'Foundation'}]):
            with patch('nutrition.providers.usda.urlopen',return_value=BytesIO(json.dumps({'foods':foods}).encode())) as net,patch.object(n,'search',side_effect=AssertionError('No fallback on healthy USDA')):
                results=search('Synthetic cereal','usda')['data']
                net.assert_called_once()
                self.assertEqual(len(results),len(foods))
                if results:self.assertEqual((results[0]['sourceId'],results[0]['dataType']),('123','Foundation'))

    def test_offline_auto_and_explicit_legacy_transport_failures(self):
        search=self.endpoint('/food-search')
        for error in (TimeoutError(),URLError('network unavailable'),
              *(HTTPError('https://api.nal.usda.gov',x,'synthetic',None,BytesIO()) for x in (400,401,403,429,500,503))):
            with self.subTest(error=type(error).__name__,status=getattr(error,'code',None)):
                with patch('nutrition.providers.usda.urlopen',side_effect=error) as net:
                    # Each HTTP case starts with a new router; cross-query outage caching is checked separately.
                    self.routes=create_router(self.core).routes
                    search=self.endpoint('/food-search')
                    results=search('jaje','auto')['data']
                    self.assertEqual(results[0]['sourceId'],'02.001')
                    self.assertTrue(all(x['provider']==n.PROVIDER for x in results))
                    net.assert_not_called()
                    with self.assertRaises(HTTPException) as legacy:search('jaje')
                    self.assertEqual(legacy.exception.status_code,503)
                    self.assertEqual(net.call_count,1)
                if isinstance(error,HTTPError):error.close()
        with patch('nutrition.providers.usda.urlopen',side_effect=TimeoutError),patch.object(n,'catalogue',side_effect=DomainError('missing snapshot',503)):
            with self.assertRaises(HTTPException) as both:search('banana','auto')
            self.assertEqual(both.exception.status_code,503);self.assertNotIn('USDA',both.exception.detail)
        with patch('nutrition.providers.usda.urlopen',side_effect=TimeoutError):
            self.assertEqual(search('ksjksdbwzqpdvn','auto')['data'],[])
        with patch('nutrition.providers.usda.urlopen',side_effect=AssertionError('No request for invalid terms')):
            with self.assertRaises(HTTPException) as invalid:search('  ','auto')
            self.assertEqual(invalid.exception.status_code,422)

    def test_source_pinned_review_save_edit_piece_preference_and_duplicate(self):
        preview=self.endpoint('/food-imports/matvaretabellen/{source_id}/preview')
        data=preview('02.001')['data']
        self.assertEqual((data['provider'],data['release']),('matvaretabellen','2026'))
        data.pop('provider');data.pop('release')
        data['unit']='piece';data['gramsPerUnit']='50'
        data['nutritionData']['preferredQuantityUnit']='piece'
        create=self.endpoint('/foods','POST')
        update=self.endpoint('/foods/{food_id}','PATCH')
        parsed=Food.model_validate(data)
        first=create(parsed,False,'fallback-first')['data']
        self.assertEqual(first['nutritionData']['preferredQuantityUnit'],'piece')
        self.assertEqual(first['unit'],'piece')
        self.assertEqual(first['nutritionData']['matvaretabellen']['modified'],False)
        with self.assertRaises(HTTPException) as duplicate:create(parsed,False,'different-key')
        self.assertEqual(duplicate.exception.status_code,409)
        data['name']='Jaje';data['expectedVersion']=first['version']
        data['nutritionData']['preferredQuantityUnit']='g';data['nutrients']['kcal']='150'
        second=update(first['id'],Food.model_validate(data))['data']
        self.assertEqual(second['nutritionData']['preferredQuantityUnit'],'g')
        self.assertTrue(second['nutritionData']['matvaretabellen']['modified'])
        self.assertEqual(second['nutritionData']['matvaretabellen']['nutrients']['kcal'],'149')
        self.assertEqual(second['nutrients']['kcal'],'150')
        self.assertIsNone(second['nutritionData'].get('usda'))
        with self.conn() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_foods').fetchone()[0],1)
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_inventory_lots').fetchone()[0],0)
            self.assertEqual(db.execute('SELECT count(*) FROM nutrition_food_log_entries').fetchone()[0],0)
        data['gramsPerUnit']=None
        with self.assertRaises(ValidationError):Food.model_validate(data)
