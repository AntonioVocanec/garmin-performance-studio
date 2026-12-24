"""Rank USDA search hits. No values are copied between foods or sent to import."""
import re
import unicodedata
from decimal import Decimal, InvalidOperation
from ..engine import decimal, fixed, text


def fold(value):
    decomposed = unicodedata.normalize('NFD', value.casefold())
    return ' '.join(re.findall(r'[^\W_]+', ''.join(c for c in decomposed if not unicodedata.combining(c))))


# Only a whole, unqualified query can request a second page of staple candidates.
# These are search terms and allowed descriptions, not replacement FDC records.
_STAPLES = [
    ('milk|mlijeko', 'milk', 'milk whole 3.25% milkfat', r'milk (whole|lowfat|reduced fat|nonfat)( .*)?'),
    ('whole milk|punomasno mlijeko', 'whole milk', 'milk whole 3.25% milkfat', r'milk whole( .*)?'),
    ('sugar|granulated sugar|secer|bijeli secer', 'sugar', 'sugars granulated', r'sugars?( granulated)?'),
    ('salt|table salt|sol|kuhinjska sol', 'salt', 'salt table', r'salt( table)?'),
    ('butter|maslac', 'butter', 'butter', r'butter( stick)?( salted| unsalted| without salt)?'),
    ('unsalted butter|neslani maslac', 'unsalted butter', 'butter without salt', r'butter( stick)? (unsalted|without salt)'),
    ('oats|zob|rolled oats|zobene pahuljice|ovsene pahuljice', 'rolled oats', 'cereals oats regular quick dry',
     r'(cereals oats regular and quick not fortified dry|oats whole grain rolled old fashioned|rolled oats|oats raw)'),
    ('egg|eggs|jaja|jaje', 'eggs', 'egg whole raw fresh', r'eggs? (grade a large egg )?whole( raw fresh)?'),
    ('spinach|spinat', 'spinach', 'spinach raw', r'spinach( raw)?'),
    ('carrot|carrots|mrkva', 'carrots', 'carrots raw', r'carrots?( raw)?'),
    ('broccoli|brokula', 'broccoli', 'broccoli raw', r'broccoli( raw)?'),
    ('strawberry|strawberries|jagoda|jagode', 'strawberries', 'strawberries raw', r'strawberries( raw)?'),
    ('potato|potatoes|krumpir', 'potatoes', 'potatoes flesh and skin raw', r'potatoes( flesh and skin raw)?'),
    ('banana|banane|bananas', 'banana', 'bananas raw', r'bananas?( raw)?'),
    ('apple|apples|jabuka|jabuke', 'apple', 'apples raw with skin', r'apples?( raw( with skin.*)?| with skin raw)?'),
    ('greek yogurt|grcki jogurt', 'greek yogurt', 'yogurt greek plain', r'(?:yogh?urt greek|greek yogh?urt) plain(?: lowfat| nonfat| whole milk)?'),
    ('lentils|leca|suha leca|dry lentils', 'lentils', 'lentils raw', r'lentils( raw| dry)?'),
    ('chicken breast|chicken breast raw|raw chicken breast|pileca prsa|sirova pileca prsa',
     'chicken breast raw', 'chicken breast skinless boneless raw',
     r'chicken (broilers? or fryers )?breast (boneless skinless|skinless boneless)( meat only)? raw'),
    ('olive oil|maslinovo ulje', 'olive oil', 'olive oil salad or cooking', r'oil olive( salad or cooking| extra virgin)?'),
    ('black pepper|crni papar', 'black pepper', 'black pepper', r'spices pepper black'),
    ('rice|white rice|riza|bijela riza', 'rice', 'rice white raw', r'rice white .* raw'),
    ('cooked white rice|kuhana bijela riza', 'cooked white rice', 'rice white cooked', r'rice white .* cooked.*'),
    ('wheat flour|psenicno brasno|bijelo brasno', 'wheat flour', 'wheat flour white', r'wheat flour white all purpose.*'),
]
STAPLES = {alias: (term, lookup, re.compile(pattern)) for aliases, term, lookup, pattern in _STAPLES
           for alias in aliases.split('|')}


ENGLISH_TERMS = {term for _, term, _, _ in _STAPLES} | {
    'carrot', 'potato', 'strawberry', 'granulated sugar', 'table salt', 'oats', 'egg', 'bananas', 'apples', 'dry lentils',
    'chicken breast', 'raw chicken breast', 'white rice',
}


def search_terms(query):
    staple = STAPLES.get(fold(query))
    if not staple:
        return query, None
    term, lookup, pattern = staple
    # Keep more specific English search terms as entered.
    return (query if fold(query) in ENGLISH_TERMS else term), (lookup, pattern)


def serving_declares_zero_fiber(record):
    # Zero scales to zero for a finite, positive serving expressed in grams.
    # A missing value or a positive rounded serving value is not a /100 g result.
    from math import isfinite
    serving = record.get('servingSize')
    label = record.get('labelNutrients')
    fiber = label.get('fiber') if isinstance(label, dict) else None
    value = fiber.get('value') if isinstance(fiber, dict) else None
    return (record.get('dataType') == 'Branded' and type(serving) in (float, int)
            and 0 < serving and (type(serving) is int or isfinite(serving))
            and str(record.get('servingSizeUnit')).lower() in ('g', 'grm')
            and type(value) in (float, int) and value == 0)


def exact_core_amount(value, unit, energy=False):
    """Use source precision for comparing readings; never turn a positive trace into zero."""
    unit = unit.strip().lower().replace('\u00b5', 'u').replace('\u03bc', 'u')
    if value is None:
        return None
    if energy:
        return value if unit == 'kcal' else value / Decimal('4.184') if unit == 'kj' else None
    factor = {'g': Decimal(1), 'mg': Decimal('.001'),
              'ug': Decimal('.000001'), 'mcg': Decimal('.000001')}.get(unit)
    return value * factor if factor is not None else None


def editable_core_amount(value):
    # The existing editable declaration stores three decimal places. Keep the
    # publisher's unrounded original observation separately even when unusable.
    if value is None or (0 < value < Decimal('.0005')):
        return None
    return text(decimal(fixed(value)))


def search_energy_per_100g(hit):
    """Use exactly the detail projection's energy precedence, without a detail request."""
    if hit.get('_studioBasis') not in (None, '100 g'):
        return None
    # Branded FDC declarations can be per 100 ml instead of per 100 g.
    # The local catalogue proves mass basis; legacy hits must show mass units.
    if hit.get('dataType') == 'Branded' and hit.get('_studioBasis') != '100 g':
        if str(hit.get('servingSizeUnit') or '').strip().lower() not in ('g','grm','gram','grams'):
            return None
    candidates = {}
    rows = hit.get('foodNutrients')
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):continue
        try:
            nutrient = int(str(row.get('nutrientId')))
            if nutrient not in (1008, 2047, 2048):continue
            value = Decimal(str(row.get('value')))
            if not value.is_finite() or not 0 <= value < 10**12:continue
            value = exact_core_amount(value, str(row.get('unitName')), True)
            if value is not None:candidates.setdefault(nutrient, set()).add(value)
        except (ValueError, InvalidOperation):continue
    order = (2048, 2047, 1008) if hit.get('dataType') == 'Foundation' else (1008, 2048, 2047)
    for key in order:
        readings = candidates.get(key, set())
        if len(readings) == 1:
            amount = editable_core_amount(next(iter(readings)))
            if amount is not None:return amount
    return None


def coverage(hit, micro_ids):
    """Count unique usable observations, including measured zero. Ignore conflicting duplicates."""
    fields = {}
    visible_micro = set()
    core = {1003, 1004, 1005, 1079, 1008, 2047, 2048}
    mass = {'g': 1000000, 'mg': 1000, 'ug': 1, 'mcg': 1}
    rows = hit.get('foodNutrients')
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        try:
            nutrient = int(str(row.get('nutrientId')))
            if nutrient not in micro_ids and nutrient not in core:
                continue
            value = Decimal(str(row.get('value')))
            if not value.is_finite() or not 0 <= value < 10**12:
                continue
            unit = str(row.get('unitName')).lower().strip().replace('µ', 'u').replace('μ', 'u')
            if nutrient in core:
                value = exact_core_amount(value, unit, nutrient in (1008, 2047, 2048))
                if value is None:
                    continue
            else:
                if (nutrient == 1104 and unit != 'iu') or (nutrient != 1104 and unit not in mass):
                    continue
                # A nonzero source amount below the editable precision is not a
                # displayed micronutrient. Equivalent finer original units may
                # still give a usable reading; retain every value for conflicts.
                if editable_core_amount(value) is not None:
                    visible_micro.add(nutrient)
                if unit in mass:
                    value *= mass[unit]
            fields.setdefault(nutrient, set()).add(value)
        except (ValueError, InvalidOperation):
            continue
    known = {key for key, values in fields.items() if len(values) == 1
             and (key not in core or editable_core_amount(next(iter(values))) is not None)}
    macros = len(known & {1003, 1004, 1005}) + bool(known & {1008, 2047, 2048})
    has_fiber = 1079 in known
    if not has_fiber and hit.get('_studioBasis') == '100 g' and serving_declares_zero_fiber(hit):
        # The local declaration can carry a serving label in addition to nutrients.
        # Neither an incompatible unit nor conflicting source amounts may be overridden.
        has_fiber = not any(isinstance(row, dict) and str(row.get('nutrientId')) == '1079'
                            and row.get('value') is not None for row in (rows or []))
    return macros, has_fiber, len(known & visible_micro)


def generic(hit):
    return hit.get('dataType') in ('Foundation', 'SR Legacy', 'Survey (FNDDS)') and not (
        hit.get('gtinUpc') or hit.get('brandName') or hit.get('brandOwner'))


def ranked_results(query, primary, extra, staple, micro_ids):
    term = fold(query)
    code = re.sub(r'[\s-]', '', query)
    barcode = code.isdecimal() and len(code) in (8, 12, 13, 14)
    # Also recognise a plain commodity in the primary page, e.g. "spinach" → "Spinach, raw".
    brand_terms = {word for hit in primary if isinstance(hit, dict)
                   for key in ('brandName', 'brandOwner') for word in fold(str(hit.get(key) or '')).split()}
    simple = term.isalpha() and len(term) >= 3 and term not in brand_terms
    seen, results = set(), []
    for additional, hits in ((False, primary), (True, extra)):
        for hit in hits:
            if not isinstance(hit, dict) or type(hit.get('fdcId')) is not int or hit['fdcId'] <= 0 or not (
                    isinstance(hit.get('description'), str) and hit['description'].strip()):
                if additional:
                    continue
                raise ValueError('Invalid USDA search result')
            if hit['fdcId'] in seen:
                continue
            name = fold(hit['description'])
            match = generic(hit) and (name == term or
                (staple and staple[1].fullmatch(name)) or
                (simple and not staple and name in (term + ' raw', term + 's raw')))
            if additional and not match:
                continue
            macros, fiber, micros = coverage(hit, micro_ids)
            if additional and macros != 4:
                continue
            seen.add(hit['fdcId'])
            gtin = str(hit.get('gtinUpc') or '')
            brand = fold(str(hit.get('brandName') or hit.get('brandOwner') or ''))
            if barcode:
                rank = (int(gtin.isdecimal() and code.zfill(14) == gtin.zfill(14)),)
            elif brand and not staple and term in (brand, brand + ' ' + name, name + ' ' + brand):
                rank = (2,)
            elif match and (staple or simple) and macros == 4:
                rank = (1, fiber, micros)
            else:
                rank = (0,)
            result = dict(sourceId=str(hit['fdcId']), name=hit['description'], dataType=hit.get('dataType'),
                          brand=hit.get('brandName') or hit.get('brandOwner'), nutrients=hit.get('foodNutrients', []),
                          source='USDA FoodData Central', micronutrientCount=micros, hasFiber=fiber, macroCount=macros,
                          kcalPer100g=search_energy_per_100g(hit))
            if gtin.isdecimal():
                result['gtinUpc'] = gtin
            results.append((rank, match, result, (macros, fiber, micros)))
    if not staple and not simple and not barcode:
        # Keep product order and positions. Only compare identically named generic foods.
        slots = [i for i, row in enumerate(results) if row[1]]
        choices = sorted((results[i] for i in slots), key=lambda row: row[3], reverse=True)
        for i, choice in zip(slots, choices):
            results[i] = choice
    results.sort(key=lambda row: row[0], reverse=True)
    return [row[2] for row in results[:15]]
