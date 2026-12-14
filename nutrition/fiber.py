"""Read-only fiber coverage. Strict nutrients remain the input for carb comparisons."""
from collections import defaultdict
from decimal import Decimal
import json

from .engine import decimal, nutrition_factor, text
from .normalization import normalized_value


def coverage(values, *, estimated=False, divisor=1):
    known = [Decimal(str(v)) for v in values if v is not None]
    amount = text(sum(known) / divisor) if known else None
    return dict(knownSum=amount, covered=len(known), total=len(values),
                partial=bool(known) and len(known) < len(values),
                estimated=estimated and bool(known))


def _with_references(info, gaps):
    """Add only audited gaps, leaving strict coverage and comparison inputs intact."""
    refs = [gap['reference'] for gap in gaps if 'reference' in gap]
    if refs:
        known = Decimal(info['knownSum']) if info['knownSum'] is not None else Decimal(0)
        info['withReferences'] = text(known + sum(Decimal(ref['fiber']) for ref in refs))
        if len(refs) < len(gaps):
            info['referencesPartial'] = True
    return info


def aggregate(entries, empty=None):
    if not entries:
        return coverage([]) | {'knownSum': empty}
    infos = [entry['fiberInfo'] for entry in entries]
    result = coverage([info['knownSum'] for info in infos],
                      estimated=any(info['estimated'] for info in infos))
    result['incomplete'] = sum(info['partial'] for info in infos)
    result['partial'] |= result['incomplete'] > 0
    return _with_references(result, [gap for info in infos for gap in info.get('missing', [])])


def meal_totals(entries):
    groups = defaultdict(list)
    for entry in entries:
        groups[entry['meal']].append(entry)
    return {key: aggregate(group) for key, group in groups.items()}


def frozen_data(db, entries, *, include_macros=False):
    versions, batch_ids = set(), set()
    for entry in entries:
        snapshot = entry['nutrients']
        if not include_macros and snapshot.get('fiber') is not None:
            continue
        version, batch = _ids(snapshot)
        if version:
            versions.add(version)
        if batch:
            batch_ids.add(batch)
    recipes = defaultdict(dict)
    batches = {}
    if versions:
        for version, count, position, quantity, snapshot in db.execute("""
            SELECT i.version_id,json_extract(v.data_json,'$.portions'),i.position,
                   i.quantity,i.food_snapshot_json
            FROM nutrition_recipe_ingredients i JOIN nutrition_recipe_versions v ON v.id=i.version_id
            WHERE i.version_id IN (SELECT value FROM json_each(?)) ORDER BY i.position
        """, (json.dumps(sorted(versions)),)):
            recipes[version][position] = (json.loads(snapshot), decimal(quantity), count)
    if batch_ids:
        for key, version, count, ingredients in db.execute("""
            SELECT id,recipe_version_id,portions,json_extract(snapshot_json,'$.ingredients')
            FROM nutrition_prep_batches WHERE id IN (SELECT value FROM json_each(?))
        """, (json.dumps(sorted(batch_ids)),)):
            batches[key] = (version, decimal(count), json.loads(ingredients or '[]'))
    return recipes, batches


def _ids(snapshot):
    source = snapshot.get('provenance') or {}
    kind = snapshot.get('sourceKind')
    if kind == 'recipe':
        return source.get('recipeVersionId') or snapshot.get('sourceId'), None
    if kind == 'portion':
        return source.get('recipeVersionId'), source.get('batchId')
    return None, None


def ingredients(snapshot, recipes, batches):
    version, batch = _ids(snapshot)
    recipe = recipes.get(version)
    if not recipe:
        return None
    if snapshot['sourceKind'] == 'portion':
        if batch not in batches:
            return None
        batch_version, count, ingredients = batches[batch]
        if batch_version != version or not count or not ingredients:
            return None
        parts = []
        for ingredient in ingredients:
            row = recipe.get(ingredient.get('position'))
            if not row or row[0]['id'] != ingredient.get('foodId') or ingredient.get('quantity') is None:
                return None
            parts.append((row[0], Decimal(str(ingredient['quantity']))))
        return count, parts

    count = next(iter(recipe.values()))[2]
    if not count or Decimal(str(count)) <= 0:
        return None
    return Decimal(str(count)), [(food, quantity) for food, quantity, _ in recipe.values()]


def declared(nutrients, metadata):
    """Recover a missing field only from the same frozen USDA record."""
    value = nutrients.get('fiber')
    if value is not None:
        return value
    source = metadata.get('usda')
    if not source or metadata.get('basis') != '100g':
        return None
    observations = [x for x in metadata.get('originalValues') or []
                    if str(x.get('nutrientId')) == '1079' and x.get('value') is not None]
    values = {normalized_value(x['value'], x.get('unit', ''), 'fiber') for x in observations}
    original = (source.get('nutrients') or {}).get('fiber')
    if original is not None:
        values.add(normalized_value(original, 'g', 'fiber'))
    return next(iter(values)) if len(values) == 1 else None


# FoodData Central, verified 2026-12-13. Exact ID, description and data type
# -> generic SR Legacy comparison, nutrient 1079 in g/100 g. Estimates only.
_FIBER_REFERENCES = {
    '746784': ('Sugars, granulated', 169655, '0'),
    '333281': ('Tomatoes, canned, red, ripe, diced', 170051, '1.9'),
    '2644283': ('Lentils, dry', 172420, '10.7'),
    '2346388': ('Lettuce, iceberg, raw', 169248, '1.2'),
    '2646170': ('Chicken, breast, boneless, skinless, raw', 171077, '0'),
}

_BRANDED_REFERENCES = {
    '2021609': ('SUGAR', 169655, '0'),
    '2120877': ('SALT', 173468, '0'),
    '2542726': ('BUTTER', 173430, '0'),
    '2493482': ('GARLIC POWDER', 171325, '9'),
    '2076913': ('VEGETABLE BROTH', 171583, '0'),
}


def _reference(food, quantity, unit):
    data = food.get('nutritionData') or {}
    source = data.get('usda') or {}
    refs = {'Foundation': _FIBER_REFERENCES, 'Branded': _BRANDED_REFERENCES}
    ref = refs.get(source.get('dataType'), {}).get(str(food.get('sourceId')))
    accepted = data.get('acceptedReference')
    if not ref and accepted and not food.get('barcodeLinked') and data.get('state') == 'label':
        row = next((x for x in accepted['items'] if x['name'] == 'Vlakna' and x['unit'] == 'g'), None)
        if row:
            ref = source.get('description'), accepted['fdcId'], row['value']
    if (not ref or (food.get('nutrients') or {}).get('fiber') is not None
            or source.get('description') != ref[0] or unit != 'g'
            or food.get('state') == 'cooked' or data.get('state') == 'cooked'
            or ('dry' in (food.get('state'), data.get('state')) and ref[0] != 'Lentils, dry')
            or data.get('basis') != '100g' or quantity <= 0
            or (source.get('nutrients') or {}).get('fiber') is not None
            or any(str(x.get('nutrientId')) == '1079' and x.get('value') is not None
                   for x in data.get('originalValues') or [])):
        return None
    return dict(fdcId=ref[1], per100g=ref[2], grams=text(quantity),
                fiber=text(Decimal(ref[2]) * quantity / 100))


def recipe_references(foods, quantities, parts, portions):
    """Only estimate when every gap has an audited match."""
    refs = []
    for food, quantity, part in zip(foods, quantities, parts, strict=True):
        if part['fiber'] is not None:
            continue
        ref = _reference(food, quantity / portions, food['unit'])
        if ref is None:
            return {}
        refs.append(dict(ref, name=food['name']))
    if not refs:
        return {}
    known = sum((Decimal(part['fiber']) for part in parts if part['fiber'] is not None), Decimal(0))
    projected = known / portions + sum(Decimal(ref['fiber']) for ref in refs)
    return dict(withReferences=text(projected), references=refs)


def _missing(name, reason, reference=None, **extra):
    item = dict(name=name, reason=reason, **extra)
    if reference is not None:
        item['reference'] = reference
    return item


def annotate(db, entries, *, references=False, frozen=None):
    """Attach ingredient coverage to response rows only, never to saved snapshots."""
    recipes, batches = frozen or frozen_data(db, entries)
    for entry in entries:
        snapshot = entry['nutrients']
        estimated = bool(snapshot.get('photoEstimate') or snapshot.get('sourceKind') == 'estimate')
        value = snapshot.get('fiber')
        if (snapshot.get('provenance') or {}).get('macroReference'):
            estimated = True
        if entry['unit']=='portion' and value is not None:
            components = ingredients(snapshot, recipes, batches)
            if components and any(f.get('declaredNutrients') for f, _ in components[1]):
                estimated = True
        if value is None and snapshot.get('sourceKind') == 'food' and not estimated and entry['unit'] == 'g':
            source = snapshot.get('provenance') or {}
            per100 = declared({}, source.get('nutritionData') or {})
            if per100 is not None:
                value = text(Decimal(str(per100)) * Decimal(str(entry['quantity'])) / 100)
        if value is not None:
            entry['fiberInfo'] = coverage([value], estimated=estimated)
            continue
        parts = ingredients(snapshot, recipes, batches) if entry['unit'] == 'portion' else None
        if not parts:
            reason = 'Nedostaje podatak o vlaknima'
            if snapshot.get('sourceKind') in ('recipe', 'portion'):
                reason = 'Nema pouzdane deklaracije ili količine sastojaka'
            ref = None
            if references and snapshot.get('sourceKind') == 'food' and not estimated:
                ref = _reference(snapshot.get('provenance') or {}, Decimal(str(entry['quantity'])), entry['unit'])
            missing = [_missing(entry['name'], reason, ref)]
            entry['fiberInfo'] = _with_references(coverage([None]), missing) | {'missing': missing}
            continue

        portions, components = parts
        values, missing = [], []
        for food, quantity in components:
            factor = nutrition_factor(quantity, food)
            fiber = declared(food['nutrients'], food.get('nutritionData') or {})
            if factor is None or fiber is None:
                reason = 'Nedostaje masa ili osnovica' if factor is None else 'Nedostaje podatak o vlaknima'
                ref = None
                if references and not estimated and factor is not None:
                    consumed = quantity * Decimal(str(entry['quantity'])) / portions
                    ref = _reference(food, consumed, food['unit'])
                missing.append(_missing(food['name'], reason, ref, version=food.get('nutritionVersionId')))
                values.append(None)
            else:
                values.append(Decimal(str(fiber)) * factor * Decimal(str(entry['quantity'])))
        estimated = estimated or any(f.get('declaredNutrients') for f, _ in components)
        info = coverage(values, estimated=estimated, divisor=portions)
        entry['fiberInfo'] = _with_references(info, missing) | {'missing': missing}
