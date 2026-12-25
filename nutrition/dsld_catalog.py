"""Local, read-only NIH Dietary Supplement Label Database search and draft projection."""
from contextlib import contextmanager, closing
from decimal import Decimal, InvalidOperation
import os
from pathlib import Path
import re
import sqlite3
from .repository import DomainError

RELEASE='2026-01-16'
SOURCE_SHA='058ce9867ad13c66d51a56fdaaa2015747cea2c27f55aaa6631e9d5e831fb05a'
UNITS={'g':'g','gram(s)':'g','mg':'mg','mcg':'ug','ug':'ug','iu':'IU','mcg rae':'ug RAE','mcg dfe':'ug DFE','%':'%','cfu':'CFU'}


def catalogue_path(core):
    explicit=getattr(core,'ENV',{}).get('DSLD_CATALOG_PATH') or os.getenv('DSLD_CATALOG_PATH')
    if explicit:return Path(explicit).expanduser().resolve()
    base=os.getenv('LOCALAPPDATA')
    if not base:raise DomainError('Lokalna NIH baza nije dostupna.',503)
    return Path(base)/'Garmin Performance Studio'/'Privatni podaci'/'dsld-catalog'/f'{RELEASE}-csv'/'dsld-index.sqlite3'


@contextmanager
def connect(core):
    path=catalogue_path(core)
    if not path.is_file() or path.is_symlink() or (hasattr(path,'is_junction') and path.is_junction()):
        raise DomainError('Lokalna NIH baza nije dostupna. Unesi deklaraciju rucno ili AI-jem.',503)
    try:
        with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as db:
            db.row_factory=sqlite3.Row
            db.execute('PRAGMA query_only=ON')
            meta=dict(db.execute('SELECT key,value FROM metadata'))
            if meta.get('schema')!='1' or meta.get('release')!=RELEASE or meta.get('source_sha256')!=SOURCE_SHA:
                raise DomainError('Verzija NIH baze nije potvrdena.',503)
            yield db
    except sqlite3.Error as e:raise DomainError('Lokalna NIH baza nije dostupna.',503) from e


def public(row):
    return dict(id=str(row['id']),name=row['name'],brand=row['brand'],barcode=row['barcode'],market=row['market'],
                updated=row['updated'],serving=row['serving'],form=row['form'],contents=row['contents'],release=RELEASE)


def search(core,q):
    q=q.strip()
    with connect(core) as db:
        code=re.sub(r'[\s-]+','',q)
        if re.fullmatch(r'(?:[0-9]{8}|[0-9]{12,14})',code):
            variants={code}|{code.lstrip('0').zfill(n) for n in (8,12,13,14) if len(code.lstrip('0'))<=n}
            rows=db.execute('SELECT * FROM products WHERE barcode IN ('+','.join('?' for _ in variants)+") ORDER BY (market='On Market') DESC, updated DESC,id DESC LIMIT 40",tuple(variants))
        else:
            terms=re.findall(r'[^\W_]+',q,flags=re.UNICODE)[:8]
            if not terms:return []
            expr=' AND '.join('"'+v+'"*' for v in terms)
            rows=db.execute("SELECT p.* FROM search s JOIN products p ON p.id=s.rowid WHERE search MATCH ? ORDER BY (market='On Market') DESC,bm25(search),updated DESC,id DESC LIMIT 40",(expr,))
        return [public(r) for r in rows]


def number(value,places=6):
    value=value.strip()
    if not re.fullmatch(r'[0-9]+(?:\.[0-9]+)?',value):return None
    try:d=Decimal(value)
    except InvalidOperation:return None
    if not d.is_finite() or d<0 or d>=10**12 or d.as_tuple().exponent < -places:return None
    return format(d,'f')


def serving_key(value):
    # Only the optional exact bracketed serving descriptor is stripped; no inferred grams.
    return ' '.join(re.sub(r'\s*\[[^\[\]]+\]$','',value.strip()).casefold().split())


def serving_measure(value):
    m=re.fullmatch(r'([0-9]+(?:\.[0-9]+)?) (capsule\(s\)|capsule|tablet\(s\)|tablet|softgel\(s\)|softgel|gram\(s\)|gram|g|milliliter\(s\)|ml)',serving_key(value))
    if not m:return '', ''
    size=number(m[1],3)
    if size is None or Decimal(size)<=0 or Decimal(size)>=10**9:return '', ''
    unit=('capsule' if m[2].startswith(('capsule','softgel')) else 'tablet' if m[2].startswith('tablet') else 'g' if m[2].startswith(('gram','g')) else 'ml')
    return unit,size


def preview(core, label_id):
    with connect(core) as db:
        row=db.execute('SELECT * FROM products WHERE id=?',(label_id,)).fetchone()
        if row is None:raise DomainError('NIH deklaracija nije pronadena.',404)
        raw=[dict(r) for r in db.execute('SELECT serving,name,amount,unit,dv,category FROM facts WHERE id=? ORDER BY rowid',(label_id,))]
    product=public(row)
    unit,size=serving_measure(row['serving'])
    warnings=[]
    if not unit: warnings.append('Jedinica ili velicina porcije trazi rucnu potvrdu.')
    groups={serving_key(r['serving']) for r in raw}
    target=serving_key(row['serving'])
    selected=[r for r in raw if serving_key(r['serving'])==target] if target else []
    if not selected:
        warnings.append('Nema jednoznacno uparenog stupca porcije. Koristi AI ili rucni unos.')
        return dict(product=product,facts=raw,draft=None,warnings=warnings)
    if len(groups)>1:warnings.append('Deklaracija ima vise porcija; odabrana je samo porcija iz sazetka proizvoda.')
    values={}; macros={}; conflicts=set()
    for r in selected:
        name=' '.join(r['name'].split()); folded=name.casefold(); amount=number(r['amount']); declared=r['unit'].strip().casefold()
        if not name:continue
        if folded in ('calories','energy') and declared in ('calorie(s)','{calories}','calories','kcal','kcal(s)'):
            key='kcal'
        elif folded=='total fat' and declared in ('g','gram(s)'):key='fat'
        else:key=None
        if key:
            if key in macros and macros[key]!=amount:conflicts.add(key)
            macros[key]=amount;continue
        if folded in ('energy','calories','total fat'):
            warnings.append(name+': nepoznata ili nepodrzana jedinica.');continue
        mapped=UNITS.get(declared)
        if amount is not None and mapped is None:warnings.append(name+': provjeri izvornu jedinicu '+r['unit']+'.')
        candidate=dict(name=name,amount=amount if mapped else None,unit=mapped)
        if folded in values and values[folded]!=candidate:
            conflicts.add(folded)
        else:values.setdefault(folded,candidate)
    for key in conflicts:
        if key in macros:macros[key]=None
        if key in values:values[key]['amount']=None;values[key]['unit']=None
        warnings.append('Visestruka ocitanja: '+key+'. Provjeri deklaraciju.')
    ingredients=list(values.values())
    if not 1<=len(ingredients)<=50 or any(len(i['name'])>120 for i in ingredients) or len(row['name'])>120 or len(row['brand'])>120:
        warnings.append('Deklaracija nije potpuno kompatibilna s lokalnim obrascem; koristi AI ili rucni unos.')
        draft=None
    else:
        draft=dict(name=row['name'],brand=row['brand'],unit=unit,servingSize=size,basis='serving',ingredients=ingredients,
                   kcal=macros.get('kcal'),fat=macros.get('fat'),dsldRef=dict(labelId=str(label_id),release=RELEASE))
    return dict(product=product,facts=raw,draft=draft,warnings=list(dict.fromkeys(warnings)))
