"""Read-only fiber coverage. Strict nutrients remain the input for carb comparisons."""
from collections import defaultdict
from decimal import Decimal
import json

from .engine import decimal, nutrition_factor, text


def coverage(values, *, estimated=False, divisor=1):
    known = [Decimal(str(v)) for v in values if v is not None]
    amount = text(sum(known) / divisor) if known else None
    return dict(knownSum=amount, covered=len(known), total=len(values),
                partial=bool(known) and len(known) < len(values),
                estimated=estimated and bool(known))


def aggregate(entries, empty=None):
    if not entries:
        return coverage([]) | {'knownSum': empty}
    infos = [entry['fiberInfo'] for entry in entries]
    result = coverage([info['knownSum'] for info in infos],
                      estimated=any(info['estimated'] for info in infos))
    result['incomplete'] = sum(info['partial'] for info in infos)
    result['partial'] |= result['incomplete'] > 0
    return result


def _frozen_data(db, entries):
    versions, batch_ids = set(), set()
    for entry in entries:
        snapshot = entry['nutrients']
        if snapshot.get('fiber') is not None:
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


def _ingredients(snapshot, recipes, batches):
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


def annotate(db, entries):
    """Attach ingredient coverage to response rows only, never to saved snapshots."""
    recipes, batches = _frozen_data(db, entries)
    for entry in entries:
        snapshot = entry['nutrients']
        estimated = bool(snapshot.get('photoEstimate') or snapshot.get('sourceKind') == 'estimate')
        value = snapshot.get('fiber')
        if value is not None:
            entry['fiberInfo'] = coverage([value], estimated=estimated)
            continue
        parts = _ingredients(snapshot, recipes, batches) if entry['unit'] == 'portion' else None
        if not parts:
            reason = 'Nedostaje podatak o vlaknima'
            if snapshot.get('sourceKind') in ('recipe', 'portion'):
                reason = 'Nema pouzdane deklaracije ili količine sastojaka'
            entry['fiberInfo'] = coverage([None]) | {'missing': [dict(name=entry['name'], reason=reason)]}
            continue

        portions, ingredients = parts
        values, missing = [], []
        for food, quantity in ingredients:
            factor = nutrition_factor(quantity, food)
            fiber = food['nutrients'].get('fiber')
            if factor is None or fiber is None:
                reason = 'Nedostaje masa ili osnovica' if factor is None else 'Nedostaje podatak o vlaknima'
                missing.append(dict(name=food['name'], reason=reason, version=food.get('nutritionVersionId')))
                values.append(None)
            else:
                values.append(Decimal(str(fiber)) * factor * Decimal(str(entry['quantity'])))
        info = coverage(values, estimated=estimated, divisor=portions)
        entry['fiberInfo'] = info | {'missing': missing}
