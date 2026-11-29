"""Recorded micronutrient totals and coverage."""
from decimal import Decimal
from .engine import grams, text

# Only equivalent names are grouped. IU, RAE, DFE and other forms stay distinct.
LABELS = {
    'calcium, ca': 'Kalcij', 'calcium': 'Kalcij', 'iron, fe': 'Željezo', 'iron': 'Željezo',
    'magnesium, mg': 'Magnezij', 'magnesium': 'Magnezij', 'phosphorus, p': 'Fosfor',
    'potassium, k': 'Kalij', 'potassium': 'Kalij', 'sodium, na': 'Natrij',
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
MINERALS = {'Kalcij','Željezo','Magnezij','Fosfor','Kalij','Natrij','Cink','Selen','Bakar','Mangan'}
PREFERRED = ('Željezo','Kalcij','Magnezij','Kalij','Vitamin C','Vitamin B12','Folat (ukupno)','Vitamin A (RAE)')
MASS_TO_UG = {'g': 1000000, 'mg': 1000, 'ug': 1}


def food_micros(food, quantity):
    mass = grams(quantity, food)
    if mass is None:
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
            unit = 'ug' if name.startswith(('Vitamin A', 'Vitamin D', 'Vitamin K', 'Vitamin B12', 'Folat', 'Selen')) else 'mg'
            amount /= MASS_TO_UG[unit]
        key = (name.casefold(), unit)
        readings.setdefault(key, []).append((name, group, amount))
    # Conflicting aliases do not provide a reliable measurement.
    return [dict(name=values[0][0], group=values[0][1], unit=unit,
                 value=text(values[0][2]*mass/100), partial=False)
            for (_, unit), values in readings.items() if len({item[2] for item in values}) == 1]


def scale_micros(items, quantity, base):
    return [{**item, 'value':text(Decimal(item['value'])*quantity/base)} for item in items]


def identified_micros(items):
    return [{**item, 'key':item['name'].casefold()+':'+item['unit']} for item in items]


def combine_micros(parts):
    combined = {}
    for part in parts:
        for item in part:
            key = (item['name'].casefold(), item['unit'])
            if key not in combined:
                combined[key] = {**item, 'value':Decimal(0), 'covered':0}
            result = combined[key]
            result['value'] += Decimal(item['value'])
            result['covered'] += int(not item['partial'])
    return [
        {**item, 'value':text(item['value']), 'partial':item['covered'] < len(parts), 'total':len(parts)}
        for item in sorted(combined.values(), key=lambda row: (
            PREFERRED.index(row['name']) if row['name'] in PREFERRED else len(PREFERRED),
            row['name'].casefold(), row['unit']))
    ]
