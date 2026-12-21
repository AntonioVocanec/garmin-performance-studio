"""Streaming Branded FDC JSON importer. No HTTP, no live database, no gram/volume guessing."""
from __future__ import annotations

import io
import json
import math
import re
import zipfile
from collections import Counter
from pathlib import Path


class BrandedInvalid(ValueError):
    """The staged snapshot is not a complete supported Branded archive."""


class _Reader:
    def __init__(self, stream, chunk, max_record):
        self.stream, self.chunk, self.max_record = stream, chunk, max_record
        self.buf, self.pos, self.eof = '', 0, False
        self.decoder = json.JSONDecoder(parse_constant=self.bad_constant)

    @staticmethod
    def bad_constant(value):
        raise BrandedInvalid('non-JSON constant: '+value)

    def more(self):
        self.buf, self.pos = self.buf[self.pos:], 0
        data = self.stream.read(self.chunk)
        if not data:
            self.eof = True
        else:
            self.buf += data
        return bool(data)

    def peek(self):
        while True:
            while self.pos < len(self.buf):
                c = self.buf[self.pos]
                if c not in ' \t\r\n':
                    return c
                self.pos += 1
            if self.eof or not self.more():
                return None

    def take(self, char):
        if self.peek() != char:
            raise BrandedInvalid('invalid JSON container; expected '+char)
        self.pos += 1

    def value(self):
        if self.peek() is None:
            raise BrandedInvalid('unexpected end of branded payload')
        while True:
            try:
                value, end = self.decoder.raw_decode(self.buf, self.pos)
            except json.JSONDecodeError:
                if len(self.buf)-self.pos > self.max_record or self.eof or not self.more():
                    raise BrandedInvalid('invalid, truncated or oversized record') from None
                continue
            if end-self.pos > self.max_record:
                raise BrandedInvalid('oversized branded record')
            self.pos = end
            return value


def iter_branded_objects(text_stream, *, chunk=256*1024, max_record=4*1024*1024):
    """Parse exactly one {"BrandedFoods":[...]} payload. Empty/truncated input is not publishable."""
    if not 1 <= chunk <= 4*1024*1024 or not 1 <= max_record <= 16*1024*1024:
        raise ValueError('invalid reader limits')
    rd = _Reader(text_stream, chunk, max_record)
    rd.take('{')
    if rd.value() != 'BrandedFoods':
        raise BrandedInvalid('expected BrandedFoods')
    rd.take(':')
    rd.take('[')
    if rd.peek() == ']':
        raise BrandedInvalid('empty BrandedFoods')
    while True:
        if rd.peek() != '{':
            raise BrandedInvalid('expected food object')
        yield rd.value()
        if rd.peek() == ']':
            break
        rd.take(',')
    rd.take(']')
    rd.take('}')
    if rd.peek() is not None:
        raise BrandedInvalid('unexpected trailing content')


def nutrient_basis(unit):
    """GBFPD standardized basis follows submitted measure; never substitute density or a serving."""
    u = unit.strip().casefold() if isinstance(unit, str) else ''
    return ({'g':'100 g','grm':'100 g','ml':'100 ml','mlt':'100 ml'}).get(u, 'unknown')


_FIELDS = ('fdcId', 'dataType', 'description', 'brandOwner', 'brandName', 'subbrandName',
           'gtinUpc', 'marketCountry', 'brandedFoodCategory', 'ingredients', 'servingSize',
           'servingSizeUnit', 'householdServingFullText', 'labelNutrients', 'dataSource',
           'publicationDate', 'modifiedDate', 'availableDate', 'discontinuedDate')
_NDEF = ('id','name','unitName','number')


def compact_food(row):
    """Preserve native FDC identity/brand/country, nullable nutrient amounts, label units and qualifiers."""
    if row.get('dataType') != 'Branded' or type(row.get('fdcId')) != int or row['fdcId'] <= 0:
        raise BrandedInvalid('invalid Branded identity')
    if not isinstance(row.get('description'), str) or not row['description'].strip():
        raise BrandedInvalid('invalid Branded description')
    if not isinstance(row.get('foodNutrients'), list):
        raise BrandedInvalid('missing Branded observations')
    out = {k:row[k] for k in _FIELDS if k in row}
    out['_studioBasis'] = nutrient_basis(row.get('servingSizeUnit'))
    out['foodNutrients'] = []
    bounded_fiber = False
    for item in row['foodNutrients']:
        if not isinstance(item, dict) or not isinstance(item.get('nutrient'), dict):
            raise BrandedInvalid('invalid Branded nutrient')
        n = item['nutrient']
        if type(n.get('id')) != int or not isinstance(n.get('unitName'), str):
            raise BrandedInvalid('invalid Branded nutrient identity')
        amount = item.get('amount')  # absence is not zero
        if amount is not None and (type(amount) not in (int,float) or not math.isfinite(amount)):
            raise BrandedInvalid('invalid Branded nutrient amount')
        obs = {'nutrient': {k:n[k] for k in _NDEF if k in n}, 'amount':amount}
        # Keep source qualifiers where supplied. Never coerce LT/LOQ to numeric data here.
        for k in ('loq','min','max','median','dataPoints'):
            if k in item:
                obs[k] = item[k]
        deriv = item.get('foodNutrientDerivation')
        if isinstance(deriv, dict) and 'code' in deriv:
            obs['foodNutrientDerivation'] = {'code':deriv['code']}
        # USDA standardized numerical bounds must not appear in an exact-amount input field.
        # Keep source quantity, code and comparator separately for inspection. No substitution by zero.
        code = str((deriv or {}).get('code','')) if isinstance(deriv, dict) else ''
        method = str((deriv or {}).get('description','')).lower() if isinstance(deriv, dict) else ''
        reason = ('less_than' if code in ('LCGL','LCSL') or 'less than' in method else
                  'greater_than' if code in ('LCGG','LCSG') or 'greater than' in method else
                  'below_quantification_limit' if item.get('loq') is not None
                     and (amount is None or amount <= item['loq']) else
                  'negative_source_value' if amount is not None and amount < 0 else None)
        if reason:
            obs['_sourceAmount'] = amount
            obs['_sourceQualifier'] = reason
            obs['amount'] = None
            if n['id'] == 1079:
                bounded_fiber = True
        out['foodNutrients'].append(obs)
    if bounded_fiber and isinstance(out.get('labelNutrients'), dict) and 'fiber' in out['labelNutrients']:
        # Legacy projector falls back to zero fiber from a serving label. A bound is not exact zero.
        label = out['labelNutrients'].copy()
        out['_sourceBoundedLabelFiber'] = label.pop('fiber')
        out['labelNutrients'] = label
    # No foodPortions fabricated for a household measure (cup, bag, 2 pieces...).
    return out


_MAX_ZIP = 1024**3
_MAX_INFLATED = 12 * 1024**3


def iter_branded_zip(path, *, expected_release=None):
    """No extraction; standard ZipExtFile performs CRC validation when exhausted. Consume to EOF before publish."""
    path = Path(path)
    if path.stat().st_size > _MAX_ZIP:
        raise BrandedInvalid('Branded download exceeds size limit')
    with zipfile.ZipFile(path) as z:
        members = z.infolist()
        if len(members) != 1:
            raise BrandedInvalid('expected exactly one Branded JSON member')
        m = members[0]
        match = re.fullmatch(r'FoodData_Central_branded_food_json_(\d{4}-\d{2}-\d{2})\.json', m.filename)
        if not match or (expected_release is not None and match[1] != expected_release):
            raise BrandedInvalid('unexpected Branded archive name/release')
        if m.flag_bits & 1 or m.compress_type not in (zipfile.ZIP_DEFLATED, zipfile.ZIP_STORED) or not 0 < m.file_size <= _MAX_INFLATED:
            raise BrandedInvalid('unsupported Branded archive encoding or size')
        with z.open(m) as raw, io.TextIOWrapper(raw, encoding='utf-8-sig', errors='strict', newline='') as text:
            for record in iter_branded_objects(text):
                yield compact_food(record)


def import_branded(conn, path, release, *, writer=None):
    """Insert into caller's NEW unpublished generation. Roll back/delete staged file if any record/CRC fails."""
    if writer is None:
        from .usda_local_store import put_food as writer
    countries = Counter()
    bases = Counter()
    n = 0
    for food in iter_branded_zip(path, expected_release=release):
        writer(conn, food, release)
        n += 1
        countries[food.get('marketCountry') or 'unknown'] += 1
        bases[food['_studioBasis']] += 1
    return {'records': n, 'markets':dict(countries), 'basis':dict(bases)}

