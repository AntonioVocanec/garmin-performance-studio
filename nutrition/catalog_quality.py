"""On-demand catalogue review. A reference never becomes a label value."""
import json
from collections import Counter
from datetime import timedelta
from decimal import Decimal
from threading import Lock
from time import monotonic

from fastapi import Header
from pydantic import Field

from . import fiber, models
from .micronutrients import LABELS, catalogue_reference, food_micros
from .normalization import normalized_value
from .providers.usda import fetch_usda, food_from_usda
from .repository import DomainError, digest, dumps, now, uid
from .usda_micro_references import PROFILES


def recent_usage(db, today):
    first = today - timedelta(days=29)
    entries = [dict(nutrients=json.loads(raw)) for raw, in db.execute(
        'SELECT snapshot_json FROM nutrition_food_log_entries '
        'WHERE entry_date BETWEEN ? AND ? AND voided=0 AND quantity>0', (str(first), str(today)))]
    frozen = fiber.frozen_data(db, entries, include_macros=True)
    counts = Counter()
    for entry in entries:
        snap = entry['nutrients']
        if snap.get('sourceKind') == 'food' and snap.get('sourceId'):
            counts[snap['sourceId']] += 1
        elif parts := fiber.ingredients(snap, *frozen):
            counts.update({f['id'] for f, qty in parts[1] if f.get('id') and qty > 0})
    return dict(first=str(first), last=str(today), counts=dict(counts))


# Preparation and variety checked against the public SR descriptions, 2026-12-14.
# The other half of each pair (Foundation ID, description and SR ID) is in PROFILES.
AUDITED = {168894: 'Wheat flour, white, all-purpose, enriched, bleached',
 169248: 'Lettuce, iceberg (includes crisphead types), raw',
 169291: 'Squash, summer, zucchini, includes skin, raw',
 169655: 'Sugars, granulated',
 169703: "Rice, brown, long-grain, raw (Includes foods for USDA's Food Distribution Program)",
 170051: 'Tomatoes, red, ripe, canned, packed in tomato juice',
 170187: 'Nuts, walnuts, english',
 170459: "Tomato products, canned, paste, without salt added (Includes foods for USDA's Food "
         'Distribution Program)',
 170460: 'Tomato products, canned, puree, without salt added',
 171077: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw',
 171287: 'Egg, whole, raw, fresh',
 172183: 'Egg, white, raw, fresh',
 172420: 'Lentils, raw'}
GENERIC = ('Foundation', 'SR Legacy')
SOURCE = 'USDA FoodData Central · /100 g'


def profile(data):
    src = data.get('usda') or {}
    n = src.get('nutrients') or {}
    water = {normalized_value(o['value'], o['unit'], 'water') for o in data.get('originalValues') or []
             if str(o.get('nutrientId')) == '1051' and o.get('value') is not None}
    values = {k: n.get(k) for k in ('protein', 'fat', 'carbs')}
    values['water'] = next(iter(water)) if len(water) == 1 else None
    if any(v is None or not 0 <= Decimal(str(v)) <= 100 for v in values.values()):
        return None
    return {k: str(v) for k, v in values.items()}


def original(food):
    data = food.get('nutritionData') or {}
    src = data.get('usda') or {}
    if (food.get('source') != SOURCE or not str(food.get('sourceId')).isdigit()
            or food.get('barcodeLinked') or food.get('declaredNutrients') or data.get('openFoodFacts')
            or data.get('labelPhotoVersion') or data.get('basis') != '100g'
            or food.get('unit') != 'g' or food.get('state') != 'label' or data.get('state') != 'label'
            or src.get('dataType') not in GENERIC or not src.get('description')
            or data.get('carbDefinition') != 'total_including_fiber'
            or data['carbDefinition'] != src.get('carbDefinition')):
        return None
    values = profile(data)
    if not values or any(food['nutrients'].get(k) is None or Decimal(values[k]) != Decimal(str(food['nutrients'][k]))
                         for k in ('protein', 'fat', 'carbs')):
        return None
    return values


def compare(food, candidate):
    data = food['nutritionData']
    src = data['usda']
    base = original(food)
    partner = candidate['nutritionData']
    target = partner['usda']
    alt = profile(partner)
    ref = int(candidate['sourceId'])
    if (not base or not alt or ref == int(food['sourceId']) or target['dataType'] not in GENERIC
            or partner['basis'] != '100g' or target['carbDefinition'] != src['carbDefinition']):
        return None
    if ref in AUDITED:
        if (PROFILES.get(food['sourceId'], ())[:3] != (src['dataType'], src['description'], ref)
                or target['description'] != AUDITED[ref] or target['dataType'] != 'SR Legacy'):
            return None
    elif target['description'].strip().casefold() != src['description'].strip().casefold():
        return None
    # Conservative product guardrails in g/100 g, not clinical or statutory limits.
    for key in base:
        tolerance = {'water': 3, 'fat': 1, 'protein': 2, 'carbs': 2}[key]
        if abs(Decimal(base[key]) - Decimal(alt[key])) > tolerance:
            return None
    additions = []
    existing = fiber._reference(food, Decimal(100), 'g')
    amount = candidate['nutrients'].get('fiber')
    if (not existing and amount is not None and 0 <= Decimal(amount) <= Decimal(base['carbs'])
            and Decimal(amount) <= Decimal(alt['carbs']) and food['nutrients'].get('fiber') is None
            and src['nutrients'].get('fiber') is None
            and not any(str(o.get('nutrientId')) == '1079' and o.get('value') is not None
                        for o in data.get('originalValues') or [])):
        additions.append(dict(name='Vlakna', unit='g', value=str(amount)))
    prior = catalogue_reference(food)
    if prior and prior['fdcId'] != ref:
        return None
    known = {item['name'] for item in food_micros(food, Decimal(100), linked=True)}
    known.update(LABELS.get(' '.join(n.casefold().split()), n) for n in food['micronutrients'])
    extra = food_micros(candidate, Decimal(100))
    unique = Counter(item['name'] for item in extra)
    for item in extra:
        if (unique[item['name']] == 1 and item['name'] not in known and item['name'].casefold() in LABELS
                and item['group'] in ('minerals', 'vitamins')):
            additions.append({k: item[k] for k in ('name', 'unit', 'value')})
    return dict(fdcId=ref, description=target['description'], source=base, target=alt, items=additions,
                existingFiber=existing, checkedAt=now())


def alternatives(core, food):
    if not original(food):
        raise DomainError('Za usporedbu treba izvorni generički sastav na 100 g s vodom i makronutrijentima.', 422)
    src = food['nutritionData']['usda']
    pair = PROFILES.get(food['sourceId'])
    if pair and pair[2] in AUDITED:
        ids = [pair[2]]
    else:
        # Query only the public FDC description fetched by ID, never local catalogue text.
        public = fetch_usda(core, 'food/'+food['sourceId'], {})
        if (not isinstance(public, dict) or str(public.get('fdcId')) != food['sourceId']
                or public.get('dataType') != src['dataType'] or public.get('description') != src['description']):
            return None
        response = fetch_usda(core, 'foods/search', {'query': public['description'], 'pageSize': 20,
                                                    'dataType': 'Foundation,SR Legacy'})
        if not isinstance(response, dict) or not isinstance(response.get('foods'), list):
            raise DomainError('USDA nije vratio popis namirnica.', 502)
        ids = [row['fdcId'] for row in response.get('foods') or [] if isinstance(row, dict)
               and row.get('dataType') in GENERIC and isinstance(row.get('fdcId'), int)
               and str(row['fdcId']) != food['sourceId']
               and str(row.get('description')).strip().casefold() == src['description'].strip().casefold()]
    choices = []
    for ref in list(dict.fromkeys(ids))[:2]:
        raw = fetch_usda(core, 'food/'+str(ref), {})
        try:
            draft = food_from_usda(raw, ref, 'label').model_dump()
            match = compare(food, draft)
        except (ValueError, TypeError, ArithmeticError, AttributeError, KeyError) as exc:
            raise DomainError('USDA nije vratio provjerljiv sastav.', 502) from exc
        if match:
            choices.append(match)
    return max(choices, key=lambda x: len(x['items']), default=None)


class Decision(models.Input):
    version: int = Field(ge=1)
    token: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$')
    remove: bool = False


def save_reference(service, db, food_id, decision, offer):
    food = service.food(db, food_id)
    meta = dict(food['nutritionData'])
    if decision.version != food['version']:
        raise DomainError('Namirnica se promijenila. Ponovi provjeru.')
    if decision.remove:
        if not meta.pop('acceptedReference', None) or decision.token:
            raise DomainError('Nema prihvaćene dopune za uklanjanje.')
    else:
        if (not original(food) or not offer or not offer['items'] or meta.get('acceptedReference')
                or decision.token != digest([food_id, food['nutritionVersionId'], offer])):
            raise DomainError('Prijedlog više ne vrijedi. Ponovi provjeru.')
        meta['acceptedReference'] = offer
    # Copy raw rows verbatim. Derived nutrients must never enter the declaration.
    version = uid()
    db.execute('UPDATE nutrition_foods SET version=version+1 WHERE id=?', (food_id,))
    db.execute('INSERT INTO nutrition_nutrition_versions (id,food_id,source,source_id,retrieved_at,metadata_json) '
               'SELECT ?,food_id,source,source_id,retrieved_at,? FROM nutrition_nutrition_versions WHERE id=?',
               (version, dumps(meta), food['nutritionVersionId']))
    db.execute('INSERT INTO nutrition_nutrient_values SELECT ?,nutrient,value,unit '
               'FROM nutrition_nutrient_values WHERE version_id=?', (version, food['nutritionVersionId']))
    return {'version': food['version']+1}


def attach(router, service, core, read, run):
    offers = {}
    lock = Lock()

    @router.get('/catalog-quality/usage')
    def usage():
        return read(lambda db: recent_usage(db, service.today()))

    @router.get('/foods/{food_id}/reference')
    def preview(food_id: str):
        def work():
            with service.connection() as db:
                food = service.food(db, food_id)
            offer = alternatives(core, food)
            if not offer:
                return {'offer': None}
            token = digest([food_id, food['nutritionVersionId'], offer])
            with lock:
                if len(offers) >= 64:
                    offers.pop(next(iter(offers)))
                offers[token] = (monotonic()+900, offer)
            return dict(offer=offer, token=token, version=food['version'])
        return run(work)

    @router.post('/foods/{food_id}/reference')
    def accept(food_id: str, body: Decision, idempotency_key: str = Header(alias='Idempotency-Key')):
        def write(db, _op):
            with lock:
                expiry, offer = offers.get(body.token, (0, None))
            return save_reference(service, db, food_id, body, offer if monotonic() < expiry else None)
        return run(lambda: service.repo.operation('catalog_reference', idempotency_key,
                                                   [food_id, body.model_dump()], write))


def retain_origins(data, meta, old):
    """Preserve unchanged field attribution and never present estimates as raw input."""
    before = (old or {}).get('nutritionData') or {}
    previous = before.get('fieldOrigins') or {}
    hints = data.get('fieldOrigins') or {}
    origins = {}
    def values(item):
        raw = item.get('declaredNutrients') or item.get('nutrients') or {}
        result = {k: (Decimal(str(v)), 'kcal' if k == 'kcal' else 'g') for k,v in raw.items() if v is not None}
        result.update({'micro:'+n: (Decimal(str(m['value'])), m['unit'])
                       for n,m in (item.get('micronutrients') or {}).items()})
        return result
    prior = values(old or {})
    fields = values(data)
    for key, current in fields.items():
        hint = hints.get(key)
        if hint == 'scan' and data.get('labelPhoto'):
            origins[key] = 'scan'
        elif hint == 'usda' and meta.get('usda') and not data.get('labelPhoto'):
            origins[key] = 'usda'
        elif key in prior and prior[key] == current:
            if key in previous:
                origins[key] = previous[key]
            elif data.get('labelPhoto'):
                origins[key] = 'retained'
        elif old or hint == 'manual':
            origins[key] = 'manual'
    if origins:
        meta['fieldOrigins'] = origins
    accepted = before.get('acceptedReference')
    if (accepted and not old.get('barcodeLinked') and old['sourceId'] == data.get('sourceId')
            and old['source'] == data['source'] and old['name'] == data['name'].strip()
            and all(before.get(k) == meta.get(k) for k in ('basis','state','carbDefinition'))
            and (before.get('usda') or {}).get('description') == (meta.get('usda') or {}).get('description')
            and not data.get('labelPhoto') and not meta.get('openFoodFacts')
            and all(prior.get(k) == fields.get(k) for k in ('fat','carbs','protein'))
            and profile(before) == profile(meta)
            and (meta.get('usda') or {}).get('dataType') in GENERIC):
        supplied = {LABELS.get(' '.join(n.casefold().split()), n) for n in data.get('micronutrients', {})}
        if 'fiber' in fields:
            supplied.add('Vlakna')
        remaining = [row for row in accepted['items'] if row['name'] not in supplied]
        if remaining:
            meta['acceptedReference'] = dict(accepted, items=remaining)
