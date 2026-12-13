"""Read-only macro amounts for nutrition views. Never replace strict or raw snapshots."""
from collections import defaultdict
from decimal import Decimal

from . import fiber, usda_carbs
from .engine import LABEL_KEYS, nutrition_factor, text
from .normalization import comparison

KEYS = ('protein', 'carbs', 'fat', *LABEL_KEYS)


def _amount(value, *, partial=False, estimated=False, reported=False):
    row = {'value': text(value) if value is not None else None}
    if partial:
        row['partial'] = True
    if estimated:
        row['estimated'] = True
    if reported:
        row['reported'] = True
    return row


def _carbs(raw, comparable, status, metadata, grams_fiber):
    """Select the basis once per ingredient, before any grouping or scaling."""
    if raw is None:
        return _amount(None)
    if comparable is not None:
        return _amount(comparable, estimated=status == 'estimated')
    # A missing definition is never evidence that a label includes fiber.
    normalized, kind = comparison(dict(carbs=raw, fiber=grams_fiber), metadata)
    if normalized['carbs'] is not None:
        return _amount(normalized['carbs'], estimated=kind == 'estimated')
    return _amount(raw, reported=True)


def aggregate(parts, divisor=1):
    if not parts:
        return {}
    totals = {}
    for key in KEYS:
        rows = [part[key] for part in parts]
        values = [Decimal(r['value']) for r in rows if r['value'] is not None]
        totals[key] = _amount(sum(values) / divisor if values else None,
            partial=bool(values) and (len(values) != len(rows) or any(r.get('partial') for r in rows)),
            estimated=any(r.get('estimated') for r in rows),
            reported=any(r.get('reported') for r in rows))
    return totals


def recipe(ingredients, portions, quantity=Decimal(1)):
    """Use frozen ingredient weights, including only ingredients in the actual batch."""
    parts = []
    for food, weight in ingredients:
        food = usda_carbs.project(food)
        factor = nutrition_factor(weight, food)
        if factor is None:
            parts.append({key: _amount(None) for key in KEYS})
            continue
        data = food.get('nutritionData') or {}
        values = food['nutrients']
        known = fiber.declared(values, data)
        if known is None and data.get('carbDefinition') == 'total_including_fiber':
            ref = fiber._reference(food, weight, food['unit'])
            if ref:
                known = ref['per100g']
        part = {key: _amount(values.get(key)) for key in KEYS}
        part['carbs'] = _carbs(values.get('carbs'), (food.get('comparableNutrients') or {}).get('carbs'),
                               food.get('carbComparison'), data, known)
        for key, row in part.items():
            if food.get('declaredNutrients') and food['declaredNutrients'].get(key) is None and row['value'] is not None:
                row['estimated'] = True
            if row['value'] is not None:
                row['value'] = text(Decimal(row['value']) * factor * quantity)
        parts.append(part)
    return aggregate(parts, portions)


def annotate(db, entries, *, frozen=None):
    frozen = frozen or fiber.frozen_data(db, entries, include_macros=True)
    fiber.annotate(db, entries, references=True, frozen=frozen)
    for entry in entries:
        snap = entry['nutrients']
        kind = snap.get('sourceKind')
        photo = bool(snap.get('photoEstimate') or kind == 'estimate')
        info = {key: _amount(snap.get(key), estimated=photo and snap.get(key) is not None) for key in KEYS}
        source = snap.get('provenance') or {}
        data = source.get('nutritionData') if kind == 'food' else None
        known = entry['fiberInfo']
        info['carbs'] = _carbs(snap.get('carbs'), (snap.get('comparableNutrients') or {}).get('carbs'),
                               snap.get('carbComparison'), data, known.get('withReferences', known['knownSum']))
        if photo and info['carbs']['value'] is not None:
            info['carbs']['estimated'] = True
        if source.get('macroReference'):
            for key in ('protein', 'fat', 'carbs', 'sugars'):
                if info[key]['value'] is not None:
                    info[key]['estimated'] = True
        parts = fiber.ingredients(snap, *frozen) if entry['unit'] == 'portion' else None
        if parts and not photo:
            count, ingredients = parts
            projected = recipe(ingredients, count, Decimal(str(entry['quantity'])))
            for key, row in projected.items():
                # Complete snapshot values win. Only reconstruct missing sums or mixed definitions.
                if info[key]['value'] is None or (info[key].get('reported') and
                        row['value'] is not None and not row.get('partial')):
                    info[key] = row
                elif row.get('estimated') and any(f.get('declaredNutrients') for f, _ in ingredients):
                    info[key]['estimated'] = True
        entry['macroInfo'] = info


def diary_totals(entries):
    # Empty recorded totals must override any planned amounts in the diary view.
    groups = defaultdict(list)
    for entry in entries:
        groups[entry['meal']].append(entry['macroInfo'])
    return dict(macroInfo=aggregate([e['macroInfo'] for e in entries]),
                mealMacros={key: aggregate(parts) for key, parts in groups.items()})
