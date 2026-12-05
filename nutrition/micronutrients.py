"""Recorded micronutrient totals and coverage."""
from decimal import Decimal
from .engine import nutrition_factor, text

IODINE_NAMES = {'iodine, i', 'iodine', 'jod'}

# Only equivalent names are grouped. IU, RAE, DFE and other forms stay distinct.
LABELS = {
    **dict.fromkeys(IODINE_NAMES, 'Jod'),
    'calcium, ca': 'Kalcij', 'calcium': 'Kalcij', 'iron, fe': 'Željezo', 'iron': 'Željezo',
    'magnesium, mg': 'Magnezij', 'magnesium': 'Magnezij', 'phosphorus, p': 'Fosfor',
    'potassium, k': 'Kalij', 'potassium': 'Kalij', 'sodium, na': 'Natrij', 'sodium': 'Natrij', 'natrij': 'Natrij',
    'zinc, zn': 'Cink', 'selenium, se': 'Selen', 'copper, cu': 'Bakar', 'manganese, mn': 'Mangan',
    'vitamin a, rae': 'Vitamin A (RAE)', 'vitamin a, iu': 'Vitamin A (IU)',
    'vitamin c, total ascorbic acid': 'Vitamin C', 'vitamin c': 'Vitamin C',
    'vitamin d (d2 + d3)': 'Vitamin D (D2 + D3)',
    'vitamin e (alpha-tocopherol)': 'Vitamin E (alfa-tokoferol)',
    'vitamin k (phylloquinone)': 'Vitamin K1 (filokinon)',
    'thiamin': 'Vitamin B1 (tiamin)', 'riboflavin': 'Vitamin B2 (riboflavin)',
    'niacin': 'Vitamin B3 (niacin)', 'vitamin b-6': 'Vitamin B6', 'vitamin b6': 'Vitamin B6',
    'folate, total': 'Folat (ukupno)', 'folate, dfe': 'Folat (DFE)',
    'vitamin b-12': 'Vitamin B12', 'vitamin b12': 'Vitamin B12',
}
MINERALS = {'Kalcij','Željezo','Magnezij','Fosfor','Kalij','Natrij','Cink','Selen','Bakar','Mangan','Jod'}
PREFERRED = ('Željezo','Kalcij','Magnezij','Kalij','Vitamin C','Vitamin B12','Folat (ukupno)','Vitamin A (RAE)')
MASS_TO_UG = {'g': 1000000, 'mg': 1000, 'ug': 1}


def food_micros(food, quantity):
    factor = nutrition_factor(quantity, food)
    if factor is None:
        return []
    readings = {}
    for source_name, reading in food.get('micronutrients', {}).items():
        normalized = ' '.join(source_name.casefold().split())
        name = LABELS.get(normalized, source_name.strip())
        group = 'vitamins' if name.casefold().startswith(('vitamin ', 'folat')) else (
            'minerals' if name.capitalize() in MINERALS else 'other')
        unit = reading['unit']
        amount = Decimal(reading['value'])
        if unit in MASS_TO_UG:
            amount *= MASS_TO_UG[unit]
            unit = 'ug' if name.startswith(('Vitamin A', 'Vitamin D', 'Vitamin K', 'Vitamin B12', 'Folat', 'Selen', 'Jod')) else 'mg'
            amount /= MASS_TO_UG[unit]
        key = (name.casefold(), unit)
        readings.setdefault(key, []).append((name, group, amount))
    # Conflicting aliases do not provide a reliable measurement.
    return [dict(name=values[0][0], group=values[0][1], unit=unit,
                 value=text(values[0][2]*factor), partial=False)
            for (_, unit), values in readings.items() if len({item[2] for item in values}) == 1]


RECIPE_DETAIL_IDS = {'1093': ('sodium', 'mg'), '1257': ('transFat', 'g'),
                     '1292': ('monounsaturatedFat', 'g'), '1293': ('polyunsaturatedFat', 'g')}


def recipe_detail_nutrients(food, factor, micros):
    if factor is None:
        return {}
    candidates = {}
    original = (food.get('nutritionData') or {}).get('originalValues') or []
    for item in original:
        descriptor = RECIPE_DETAIL_IDS.get(str(item.get('nutrientId')))
        unit = str(item.get('unit', '')).strip().lower().replace('µ', 'u').replace('μ', 'u')
        if not descriptor or unit not in MASS_TO_UG or item.get('value') is None:
            continue
        key, target_unit = descriptor
        amount = Decimal(str(item['value']))
        if amount.is_finite() and amount >= 0:
            converted = amount * MASS_TO_UG[unit] / MASS_TO_UG[target_unit]
            candidates.setdefault(key, set()).add(converted * factor)
    sodium = next((item for item in micros if item['name'] == 'Natrij' and item['unit'] == 'mg'), None)
    if sodium is not None:
        candidates['sodium'] = {Decimal(sodium['value'])}
    return {key: next(iter(values)) for key, values in candidates.items() if len(values) == 1}


def scale_micros(items, quantity, base):
    return [{**item, 'value':text(Decimal(item['value'])*quantity/base)} for item in items]


def _normalize_iodine(items):
    """Read historical iodine aliases without updating stored snapshots."""
    iodine = {}
    for item in items:
        if ' '.join(item['name'].casefold().split()) not in IODINE_NAMES:
            yield item
            continue
        unit = item['unit']
        if unit not in MASS_TO_UG:
            yield {**item, 'name': 'Jod', 'group': 'minerals'}
            continue
        amount = Decimal(item['value']) * MASS_TO_UG[unit]
        iodine.setdefault(amount, []).append(item)
    # Equivalent labels within one snapshot can describe the same measurement.
    # Keep conflicting historical observations visible under their original names.
    if len(iodine) > 1:
        for readings in iodine.values():
            yield from readings
    elif iodine:
        amount, readings = next(iter(iodine.items()))
        yield {**readings[0], 'name': 'Jod', 'group': 'minerals', 'unit': 'ug',
               'value': text(amount), 'partial': any(item['partial'] for item in readings)}


def identified_micros(items):
    return [{**item, 'key': item['name'].casefold()+':'+item['unit']} for item in _normalize_iodine(items)]


def combine_micros(parts):
    combined = {}
    for part in parts:
        for item in _normalize_iodine(part):
            key = (item['name'].casefold(), item['unit'])
            if key not in combined:
                combined[key] = {**item, 'value':Decimal(0), 'covered':0}
            result = combined[key]
            result['value'] += Decimal(item['value'])
            result['covered'] += int(not item['partial'])
            if item.get('estimated'):
                result['estimated'] = True
    return [
        {**item, 'value':text(item['value']), 'partial':item['covered'] < len(parts), 'total':len(parts)}
        for item in sorted(combined.values(), key=lambda row: (
            PREFERRED.index(row['name']) if row['name'] in PREFERRED else len(PREFERRED),
            row['name'].casefold(), row['unit']))
    ]
