"""Isolated round-five USDA basic import + immutable local database regression tests."""
import csv
import io
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
import zipfile

from nutrition.providers.usda_local_store import finish,get_food,initialize,open_readonly,put_food,search
from nutrition.providers.usda_local_basics import import_foundation,import_sr_legacy


def food(fid=42, name='Egg whole raw', typ='Foundation', **extra):
    return {'fdcId':fid,'description':name,'dataType':typ,'_studioBasis':'100 g',
            'foodNutrients':[{'nutrient':{'id':1003,'name':'Protein','unitName':'g'},'amount':12.5}],**extra}


def foundation(path, foods):
    with zipfile.ZipFile(path,'x') as out:
        out.writestr('folder/foundation.json',json.dumps({'FoundationFoods':foods}))


def sr(path, bad=None):
    tables={
        'all_downloaded_table_record_counts':('Table,Number of Records',[('food',2),('food_nutrient',3),('food_portion',1),('sr_legacy_food',2)]),
        'food':('fdc_id,data_type,description,food_category_id,publication_date',
                [('200','sr_legacy_food','Egg cooked',1,'2019-04-01'),('210','sr_legacy_food','Salt table',1,'2019-04-01')]),
        'sr_legacy_food':('fdc_id,NDB_number',[(200,'01234'),(210,'05678')]),
        'nutrient':('id,name,unit_name,nutrient_nbr',[(1003,'Protein','G','203'),(1093,'Sodium','MG','307')]),
        'food_category':('id,description',[(1,'Example')]), 'measure_unit':('id,name',[(3,'unit')]),
        'food_nutrient_derivation':('id,code,description',[(1,'A','Analytical')]),
        'food_nutrient':('id,fdc_id,nutrient_id,amount,derivation_id,data_points,footnote',
                         [(10,200,1003,'12.30',1,5,''),(11,200,1093,'',1,'','not measured'),
                          (12,210,1003,'0',1,3,'')]),
        'food_portion':('fdc_id,id,amount,gram_weight,measure_unit_id,portion_description,modifier,seq_num',
                        [(200,22,'2','100',3,'large','egg',1)])
    }
    if bad: bad(tables)
    with zipfile.ZipFile(path,'x') as out:
        for name,(header,rows) in tables.items():
            raw=io.StringIO(newline='');w=csv.writer(raw);w.writerow(header.split(','));w.writerows(rows)
            out.writestr(name+'.csv',raw.getvalue())


class BasicCatalog(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name)
        self.db=sqlite3.connect(self.root/'c.db'); self.addCleanup(self.db.close); initialize(self.db)

    def test_lossless_distinct_foods_release_and_market(self):
        a,b=food(),food(43,'Milk skim','Branded',gtinUpc='00123456789', marketCountry='Germany',
                         brandName='Früh',brandOwner='Maker',_studioBasis='100 ml')
        for d in (a,b):put_food(self.db,d,'R1')
        finish(self.db)
        self.assertEqual(get_food(self.db,43),{**b,'_catalogRelease':'R1'})
        self.assertEqual([x['fdcId'] for x in search(self.db,'fruh skim')],[43])
        self.assertEqual(search(self.db,'fruh',data_types=('Foundation',)),[])
        self.assertEqual([x['fdcId'] for x in search(self.db,'egg wh',data_types=('SR Legacy','Foundation'))],[42])

    def test_id_integrity_and_queries(self):
        put_food(self.db,food(),'1')
        with self.assertRaises(sqlite3.IntegrityError):put_food(self.db,food(name='Different'),'2')
        finish(self.db)
        for key in (False,0,'42',2**80):
            self.assertIsNone(get_food(self.db,key))
        for term in ('???','"()','OR NEAR NOT',None,'a'*151):
            self.assertEqual(search(self.db,term),[])
        for limit in (False,-1,0):
            self.assertEqual(search(self.db,'raw',limit),[])
        with self.assertRaises(sqlite3.IntegrityError):put_food(self.db,food(85),'1')
        with self.assertRaises(ValueError):finish(self.db)

    def test_only_read_sealed_immutable_generation(self):
        self.db.commit()
        with self.assertRaises(ValueError):open_readonly(self.root/'c.db')
        with self.assertRaises(sqlite3.OperationalError):open_readonly(self.root/'absent')
        self.assertFalse((self.root/'absent').exists())
        with self.assertRaises(ValueError):finish(self.db)
        with self.assertRaises(ValueError):initialize(self.db)
        with sqlite3.connect(self.root/'fresh') as dbc:
            initialize(dbc);put_food(dbc,food(),'1');finish(dbc)
        dbc.close()
        ro=open_readonly(self.root/'fresh')
        try:
            self.assertEqual(get_food(ro,42)['fdcId'],42)
            with self.assertRaises(sqlite3.OperationalError):ro.execute("delete from foods")
        finally:ro.close()

    def test_foundation_usable_distinctions_and_portion(self):
        rows=[{'nutrient':{'id':1005,'name':'Carbohydrate, by difference','unitName':'g'},'amount':-.475},
              {'nutrient':{'id':1003,'name':'Protein','unitName':'g'},'amount':0},
              {'nutrient':{'id':1004,'name':'Fat','unitName':'g'}},
              {'nutrient':{'id':1093,'name':'Sodium','unitName':'mg'},'amount':0,'loq':.1}]
        f=food(foodNutrients=rows,foodPortions=[{'gramWeight':100,'amount':2,'modifier':'large'}])
        path=self.root/'f.zip';foundation(path,[f]);self.assertEqual(import_foundation(self.db,path,'2026-10-29'),1)
        d=get_food(self.db,42)
        self.assertEqual(d['foodPortions'],f['foodPortions']);self.assertEqual(d['_studioBasis'],'100 g')
        self.assertEqual([r['amount'] for r in d['foodNutrients']],[None,0,None,None])
        self.assertEqual(d['foodNutrients'][0]['_sourceAmount'],-.475)
        self.assertEqual(d['foodNutrients'][3]['_sourceAmount'],0)

    def test_sr_relationships_units_zeros_counts(self):
        path=self.root/'sr.zip';sr(path);self.assertEqual(import_sr_legacy(self.db,path,'2018-04'),2)
        d=get_food(self.db,200)
        self.assertEqual(d['ndbNumber'],'01234');self.assertEqual(d['dataType'],'SR Legacy')
        self.assertEqual(d['_catalogRelease'],'2018-04')
        self.assertEqual(d['foodNutrients'][0]['amount'],'12.30')
        self.assertEqual(d['foodNutrients'][1]['nutrient']['unitName'],'MG')
        self.assertIsNone(d['foodNutrients'][1]['amount'])
        self.assertEqual(d['foodPortions'][0]['amount'],'2');self.assertEqual(d['foodPortions'][0]['gramWeight'],'100')
        self.assertEqual(get_food(self.db,210)['foodNutrients'][0]['amount'],'0')

    def test_sr_truncated(self):
        path=self.root/'z';sr(path,lambda t:t['food_nutrient'][1].pop())
        with self.assertRaises(ValueError):import_sr_legacy(self.db,path,'2018-04')
        self.db.rollback()
        self.assertEqual(self.db.execute('select count(*) from foods').fetchone()[0],0)

    def test_sr_orphan_rejected(self):
        path=self.root/'z';sr(path,lambda t:t['food_nutrient'][1].append((20,250,1093,'7',1,3,'')))
        with self.assertRaises(ValueError):import_sr_legacy(self.db,path,'2018-04')

    def test_sr_reordered_rejected(self):
        path=self.root/'z';sr(path,lambda t:t['food_nutrient'][1].reverse())
        with self.assertRaises(ValueError):import_sr_legacy(self.db,path,'2018-04')

    def test_foundation_invalid_type_and_empty(self):
        for i,foods in enumerate(([],[food(typ='Branded')],[food(foodNutrients=None)])):
            path=self.root/str(i);foundation(path,foods)
            with self.assertRaises(ValueError):import_foundation(self.db,path,'1')
        with self.assertRaises(ValueError):put_food(self.db,food(fid=True),'1')

    def test_duplicate_archive_entry_and_bad_unit(self):
        path=self.root/'a';foundation(path,[food()])
        with zipfile.ZipFile(path,'a') as z:z.writestr('extra.json','{}')
        with self.assertRaises(ValueError):import_foundation(self.db,path,'1')
        path=self.root/'b'; foundation(path,[food(foodNutrients=[{'nutrient':{'id':42,'name':'invalid'}}])])
        with self.assertRaises(ValueError):import_foundation(self.db,path,'1')

if __name__=='__main__':unittest.main()

