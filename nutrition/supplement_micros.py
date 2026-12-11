"""Supplement parts of the existing diary micronutrient calculation."""
from decimal import Decimal
import re
from .engine import text
from .micronutrients import MINERALS, LABELS, MASS_TO_UG, combine_micros, food_micros, identified_micros

CANONICAL = {name.casefold(): name for name in LABELS.values()}
FORM_UNITS = {'ug RAE': 'Vitamin A (RAE)', 'ug DFE': 'Folat (DFE)'}


SUPPLEMENT_NAMES = {
    'zinc': 'Cink', 'copper': 'Bakar', 'selenium': 'Selen', 'manganese': 'Mangan',
    'vitamin d3': 'Vitamin D (D2 + D3)', 'vitamin d2': 'Vitamin D (D2 + D3)',
    'vitamin d3 (as cholecalciferol)': 'Vitamin D (D2 + D3)',
    'vitamin k2': 'Vitamin K2', 'vitamin k2 (mk-7)': 'Vitamin K2 (MK-7)',
    'vitamin k2 (as menaquinone-7)': 'Vitamin K2 (MK-7)',
    'vitamin k2 (as menaquinone-7) (mk-7)': 'Vitamin K2 (MK-7)',
}


def nutrient_name(folded):
    if folded in SUPPLEMENT_NAMES:
        return SUPPLEMENT_NAMES[folded]
    element = re.fullmatch(r'(.+) \(as [^()]+\)', folded)
    base = element[1] if element else folded
    canonical = LABELS.get(base) or CANONICAL.get(base) or SUPPLEMENT_NAMES.get(base)
    return canonical if not element or canonical in MINERALS else None


def supplement_micros(ingredients):
    result = []
    for item in ingredients:
        name, unit, value = item['name'], item['unit'], item['amount']
        folded = ' '.join(name.casefold().split())
        canonical = nutrient_name(folded)
        unit = 'ug' if unit in ('mcg', 'µg', 'μg') else unit
        if unit is None and value is None and canonical and canonical not in ('Vitamin A (IU)', 'Vitamin A (RAE)', 'Folat (DFE)'):
            # Preserve the unknown contribution in the ordinary mass series.
            unit = 'mg'
        if unit in FORM_UNITS:
            explicit = FORM_UNITS[unit]
            allowed = {'ug RAE': 'vitamin a', 'ug DFE': 'folat'}[unit]
            if canonical != explicit and folded != allowed:
                continue
            canonical, unit = explicit, 'ug'
        # Explicit canonical names keep incompatible forms separate. Never
        # infer elemental mass from a compound or convert IU into mass.
        if not canonical or (unit not in MASS_TO_UG and unit != 'IU'):
            continue
        if unit == 'IU' and canonical != 'Vitamin A (IU)':
            continue
        if canonical == 'Vitamin A (IU)' and unit != 'IU':
            continue
        normalized = food_micros({'unit': 'g', 'micronutrients': {
            canonical: {'value': value if value is not None else '0', 'unit': unit}}}, Decimal(100))[0]
        normalized['ingredientName'] = name
        if value is None:
            normalized.update(value=None, partial=True)
            normalized['key'] = normalized['name'].casefold() + ':' + normalized['unit']
            result.append(normalized)
        else:
            result.extend(identified_micros([normalized]))
    return result


def diary_micros(food_parts, supplements):
    totals = identified_micros(combine_micros(food_parts))
    if not any(item['status'] == 'taken' for item in supplements):
        return totals
    food_values = {row['key']: row['value'] for row in totals}
    values = {row['key']: row for row in totals}
    contributions = {}
    for item in supplements:
        if item['status'] != 'taken':
            continue
        for reading in supplement_micros(item['ingredients']):
            key = reading['key']
            contributions.setdefault(key, []).append({
                'id': item['id'], 'meal': item['meal'], 'value': reading['value'],
                'ingredientName': reading['ingredientName'],
                'name': item['bottle']['declaration']['name']})
            if key not in values:
                values[key] = {**reading, 'value': '0', 'covered': 0, 'total': len(food_parts), 'partial': False}
    for key, row in values.items():
        food = food_values.get(key)
        parts = contributions.get(key, [])
        known = [Decimal(p['value']) for p in parts if p['value'] is not None]
        unknown = any(p['value'] is None for p in parts)
        supplement = sum(known, Decimal(0))
        row['sources'] = {'food': food, 'supplements': text(supplement) if known else None,
                          'supplementUnknown': unknown, 'products': parts}
        row['unknownAmount'] = food is None and not known
        row['value'] = text(Decimal(food or 0) + supplement)
        row['partial'] = row['partial'] or unknown or (food is None and bool(food_parts))
    return list(values.values())
