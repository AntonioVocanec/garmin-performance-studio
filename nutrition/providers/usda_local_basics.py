"""Import the published USDA Foundation JSON and final SR Legacy CSV, offline.

No editing of source ZIPs and no live requests. The caller owns a *private* staging
transaction. Any invalid or changed source format aborts this generation. SR tables
are checked in ascending FDC-ID order and streamed together, one food at a time.
"""
import csv
from collections import Counter
import io
import itertools
import json
import math
from pathlib import PurePosixPath
import zipfile

from .usda_local_store import put_food


def _member(z, name=None, suffix=None):
    rows=[m for m in z.infolist() if not m.is_dir() and
          ((name is not None and PurePosixPath(m.filename).name==name) or
           (suffix is not None and m.filename.lower().endswith(suffix)))]
    if len(rows)!=1 or rows[0].file_size > (96 << 20):
        raise ValueError('missing, ambiguous or oversized USDA basic-food archive member')
    return rows[0]


def _amount(a):
    if a is None or a=='':
        return None
    if isinstance(a,bool) or not math.isfinite(float(a)):
        raise ValueError('invalid USDA nutrient amount')
    return a


def _observation(row):
    # A missing USDA value (or a value below LOQ) is not measured zero. USDA
    # really does publish negative carbohydrate-by-difference in some meats.
    # Preserve the source amount and its sign; it cannot represent an intake.
    out=dict(row)
    n=out['nutrient']
    if type(n.get('id')) is not int or n['id']<=0 or not n.get('name') or not n.get('unitName'):
        raise ValueError('malformed USDA nutrient definition')
    amount=_amount(out.get('amount'))
    if amount is not None and (float(amount)<0 or
            (float(amount)==0 and any(float(out.get(k) or 0)>0 for k in ('loq','LOQ')))):
        out.update(_sourceAmount=amount, amount=None)
    else:
        out['amount']=amount
    return out


def import_foundation(conn, archive_path, release):
    with zipfile.ZipFile(archive_path) as z, z.open(_member(z,suffix='.json')) as raw:
        items=json.load(raw)['FoundationFoods']
    if not isinstance(items,list) or not items:
        raise ValueError('empty USDA Foundation release')
    for food in items:
        if food.get('dataType')!='Foundation' or not isinstance(food.get('foodNutrients'),list):
            raise ValueError('unexpected Foundation food')
        d={k:food[k] for k in ('fdcId','description','dataType','publicationDate','ndbNumber',
                               'isHistoricalReference','foodCategory','foodPortions') if k in food}
        d['_studioBasis']='100 g'
        d['foodNutrients']=[_observation(r) for r in food['foodNutrients']]
        put_food(conn,d,release)
    return len(items)


def _rows(z,name):
    with z.open(_member(z,name=name+'.csv')) as binary, io.TextIOWrapper(binary,encoding='utf-8-sig',newline='') as stream:
        r=csv.DictReader(stream)
        if not r.fieldnames or len(set(r.fieldnames))!=len(r.fieldnames):
            raise ValueError('invalid USDA CSV header')
        yield from r


def _lookup(z,name,key):
    result={}
    for row in _rows(z,name):
        k=row[key]
        if not k or k in result:
            raise ValueError('blank or duplicate USDA dictionary key')
        result[k]=row
    return result


def import_sr_legacy(conn, archive_path, release):
    with zipfile.ZipFile(archive_path) as z:
        declared={r['Table']:int(r['Number of Records']) for r in _rows(z,'all_downloaded_table_record_counts')}
        counts=Counter()
        nutrients={k:{'id':int(k),'name':r['name'],'unitName':r['unit_name'],'number':r['nutrient_nbr']}
                   for k,r in _lookup(z,'nutrient','id').items()}
        measures=_lookup(z,'measure_unit','id')
        derivs=_lookup(z,'food_nutrient_derivation','id')
        legacy=_lookup(z,'sr_legacy_food','fdc_id')
        categories=_lookup(z,'food_category','id')
        def observed():
            for n in _rows(z,'food_nutrient'):
                counts['food_nutrient']+=1
                item={'id':int(n['id']), 'nutrient':nutrients[n['nutrient_id']], 'amount':n['amount']}
                if n['derivation_id']:
                    d=derivs[n['derivation_id']]
                    item['foodNutrientDerivation']={'id':int(d['id']),'code':d['code'],'description':d['description']}
                if n['data_points']:
                    item['dataPoints']=int(n['data_points'])
                if n['footnote']:
                    item['footnote']=n['footnote']
                yield int(n['fdc_id']),_observation(item)
        def portions():
            for p in _rows(z,'food_portion'):
                counts['food_portion']+=1
                mu=measures[p['measure_unit_id']]
                yield int(p['fdc_id']), {'id':int(p['id']),'amount':_amount(p['amount']),
                    'gramWeight':_amount(p['gram_weight']),'measureUnit':{'id':int(mu['id']),'name':mu['name']},
                    'portionDescription':p['portion_description'],'modifier':p['modifier'],'sequenceNumber':int(p['seq_num'])}
        def groups(iterable):
            # Reject unexpected order (including a repeated separated group); don't silently lose an observation.
            last=0
            for fid,grp in itertools.groupby(iterable,key=lambda row:row[0]):
                if fid<=last:
                    raise ValueError('unexpected order in SR Legacy data')
                last=fid
                yield fid,[rec for _,rec in grp]
        obs=iter(groups(observed())); port=iter(groups(portions()))
        ob=next(obs,None); po=next(port,None); last=0
        for f in _rows(z,'food'):
            key=f['fdc_id']; fid=int(key)
            if f['data_type']!='sr_legacy_food' or fid<=last or (ob and ob[0]<fid) or (po and po[0]<fid):
                raise ValueError('invalid SR Legacy food ordering, type or relationship')
            last=fid
            d={'fdcId':fid,'description':f['description'],'dataType':'SR Legacy','_studioBasis':'100 g',
               'publicationDate':f['publication_date'],'ndbNumber':legacy.pop(key)['NDB_number'],
               'foodCategory':categories[f['food_category_id']],'foodNutrients':[], 'foodPortions':[]}
            if ob and ob[0]==fid:
                d['foodNutrients']=ob[1];ob=next(obs,None)
            if po and po[0]==fid:
                d['foodPortions']=po[1];po=next(port,None)
            put_food(conn,d,release)
            counts['food']+=1
        if ob or po or legacy or not counts['food'] or any(declared[k]!=counts[k] for k in ('food','food_nutrient','food_portion')) or declared['sr_legacy_food']!=counts['food']:
            raise ValueError('incomplete SR Legacy release')
        return counts['food']

