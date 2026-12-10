"""Supplement parts of the existing diary micronutrient calculation."""
from decimal import Decimal
from .engine import text
from .micronutrients import LABELS, MASS_TO_UG, combine_micros, food_micros, identified_micros

CANONICAL = {name.casefold(): name for name in LABELS.values()}
FORM_UNITS = {'ug RAE': 'Vitamin A (RAE)', 'ug DFE': 'Folat (DFE)'}


def supplement_micros(ingredients):
    result = []
    for item in ingredients:
        name, unit, value = item['name'], item['unit'], item['amount']
        folded = ' '.join(name.casefold().split())
        canonical = LABELS.get(folded) or CANONICAL.get(folded)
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
        if value is None:
            normalized.update(value=None, partial=True)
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
