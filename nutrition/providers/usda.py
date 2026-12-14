import json
import os
from threading import Lock
from time import monotonic
from http.client import HTTPException as HttpProtocolError
from urllib.parse import urlencode
from urllib.request import urlopen
from fastapi import HTTPException, Path, Query
from .. import models as m
from ..normalization import normalized_value
from ..engine import decimal, fixed
from ..repository import DomainError
from ..micronutrients import LABELS, USDA_FORMS
from ..usda_quality import preview_food
from .usda_search import search_terms, ranked_results


# Supported vitamin and mineral IDs. Other observations remain in originalValues.
MICRO_IDS = {*USDA_FORMS, 1087, 1089, 1090, 1091, 1092, 1093, 1095, 1098, 1101, 1103,
             1106, 1109, 1114, 1162, 1165, 1166, 1167, 1175, 1177, 1178, 1185}


def food_from_usda(data, source_id, state):
    if (data.get('fdcId') != source_id or not isinstance(data.get('description'), str)
            or not data['description'].strip() or not isinstance(data.get('foodNutrients'), list)):
        raise ValueError('Invalid USDA detail')
    micro_candidates = {}
    observations = []
    candidates = {}
    ids = {1008:'kcal', 2047:'kcal', 2048:'kcal', 1003:'protein',
           1005:'carbs', 1004:'fat', 1079:'fiber', 1258:'saturatedFat', 1235:'addedSugars',
           1063:'sugars', 2000:'sugars'}
    for row in data.get('foodNutrients', []):
        nutrient = row.get('nutrient', {})
        observation = m.NutrientObservation(nutrientId=str(nutrient.get('id', 'unknown')),
            value=row.get('amount'), unit=nutrient.get('unitName', ''), name=nutrient.get('name', ''))
        observations.append(observation)
        nutrient_id = nutrient.get('id')
        target = ids.get(nutrient_id)
        micro_name = USDA_FORMS.get(nutrient_id, observation.name)
        if nutrient_id in MICRO_IDS and observation.value is not None and 0 < len(micro_name) <= 80:
            unit = observation.unit.lower().replace('µ', 'u').replace('μ', 'u')
            if unit in ('mg', 'ug', 'g', 'iu') and (unit == 'iu') == (nutrient_id == 1104):
                micro_candidates.setdefault(micro_name, set()).add(
                    (observation.value, 'IU' if unit == 'iu' else unit))
        if target:
            value = normalized_value(observation.value, observation.unit, target)
            if value is not None:
                candidates.setdefault(nutrient_id, []).append(value)
    # Conflicting duplicate observations cannot silently overwrite one another.
    values = {key:items[0] for key, items in candidates.items() if len(set(items)) == 1}
    nutrients = {target:values[key] for key, target in ids.items() if key in values and target != 'kcal'}
    # Some branded products explicitly report zero only on the serving label.
    # Require a known serving mass and never override a 1079 observation.
    label = data.get('labelNutrients') or {}
    serving = data.get('servingSize')
    if (data.get('dataType') == 'Branded' and isinstance(label, dict)
            and not any(o.nutrientId == '1079' and o.value is not None for o in observations)
            and type(serving) in (float, int) and serving > 0
            and str(data.get('servingSizeUnit')).lower() in ('g', 'grm')):
        fiber = label.get('fiber')
        value = fiber.get('value') if isinstance(fiber, dict) else None
        if type(value) in (float, int) and value == 0:
            nutrients['fiber'] = '0'
    # The legacy and current total-sugar IDs describe the same quantity.
    reported_sugars = {value for key in (1063, 2000) for value in candidates.get(key, [])}
    if len(reported_sugars) > 1:
        nutrients.pop('sugars', None)
    foundation = data.get('dataType') == 'Foundation'
    energy_order = (2048, 2047, 1008) if foundation else (1008, 2048, 2047)
    selected = next((key for key in energy_order if key in values), None)
    methods = {1008:'usda_1008', 2047:'atwater_general', 2048:'atwater_specific'}
    if selected:
        nutrients['kcal'] = values[selected]
    # Branded labels and unknown datasets do not establish fiber inclusion.
    confirmed_total = data.get('dataType') in ('Foundation', 'SR Legacy')
    metadata = m.NutritionData(carbDefinition='total_including_fiber' if confirmed_total else 'unknown',
                              energyMethod=methods.get(selected, 'unknown'), originalValues=observations)
    micros = {}
    for name, readings in micro_candidates.items():
        if len(readings) == 1:
            amount, unit = next(iter(readings))
            stored = decimal(fixed(amount))
            if stored or amount == 0:
                micros[name] = m.Micronutrient(value=stored, unit=unit)
    metadata.usda = m.UsdaSource(description=data['description'], dataType=data.get('dataType') or 'Unknown',
        nutrients=nutrients, carbDefinition=metadata.carbDefinition, energyMethod=metadata.energyMethod)
    return m.Food(name=data['description'][:150], state=state, unit='g',
                  source='USDA FoodData Central · /100 g', sourceId=str(source_id),
                  nutrients=nutrients, micronutrients=micros, nutritionData=metadata)


def fetch_usda(core, path, params, timeout=15):
    key = os.getenv('USDA_API_KEY') or core.ENV.get('USDA_API_KEY')
    if not key:
        raise HTTPException(503, 'USDA nije konfiguriran. Dostupan je ručni unos.')
    url = 'https://api.nal.usda.gov/fdc/v1/' + path + '?' + urlencode({**params, 'api_key': key})
    try:
        with urlopen(url, timeout=timeout) as response:
            return json.loads(response.read(1000000))
    except (HttpProtocolError, OSError, ValueError) as exc:
        raise HTTPException(503, 'USDA trenutačno nije dostupan. Pokušaj ponovno ili nastavi ručno.') from exc

def attach_food_routes(router, core, service, run):
    # Cache only the fixed public staple queries, never user or barcode searches.
    staple_cache = {}
    cache_lock = Lock()

    def supplemental(lookup):
        with cache_lock:
            until, foods = staple_cache.get(lookup, (0, []))
            if until > monotonic():
                return foods
        try:
            page = fetch_usda(core, 'foods/search', {'query': lookup, 'pageSize': 12,
                              'dataType': 'Foundation,SR Legacy'}, timeout=4)
        except HTTPException:
            return []
        foods = page.get('foods') if isinstance(page, dict) else None
        if not isinstance(foods, list):
            return []
        if foods:
            with cache_lock:
                staple_cache[lookup] = (monotonic() + 3600, foods)
        return foods

    def detail(source_id, state):
        data = fetch_usda(core, f'food/{source_id}', {})
        try:
            return food_from_usda(data, source_id, state)
        except (AttributeError, TypeError, ValueError, ArithmeticError) as exc:
            raise DomainError('USDA zapis sadrži neispravne podatke.', 422) from exc

    @router.get('/food-imports/{source_id}/preview')
    def preview(source_id: int = Path(gt=0), quality: bool = False):
        def work():
            result = preview_food(detail(source_id, 'label').model_dump())
            if quality:
                # Match only equivalent forms, using the diary's own vocabulary.
                result['microAliases'] = LABELS
            return result
        return run(work)

    @router.post('/food-imports')
    def import_food(body: m.FoodImport):
        return run(lambda: service.save_food(detail(body.sourceId, body.state).model_dump()))

    @router.get('/food-search')
    def search(q: str = Query(min_length=2, max_length=100), provider: str = 'usda'):
        if provider != 'usda':
            raise HTTPException(503, 'Odabrani izvor nije dostupan.')
        def work():
            term, staple = search_terms(q.strip())
            data = fetch_usda(core, 'foods/search', {'query': term, 'pageSize': 15})
            try:
                if not isinstance(data['foods'], list):
                    raise ValueError()
                extra = supplemental(staple[0]) if staple else []
                return ranked_results(term, data['foods'], extra, staple, MICRO_IDS)
            except (KeyError, TypeError, ValueError) as exc:
                raise HTTPException(502, 'USDA je vratio neispravne rezultate. Pokušaj ponovno.') from exc
        return run(work)
