import json
import os
from threading import BoundedSemaphore, Event, Lock, Thread
from time import monotonic
from http.client import HTTPException as HttpProtocolError
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen
from fastapi import HTTPException, Path, Query
from .. import models as m
from ..engine import decimal, fixed
from ..repository import DomainError
from ..micronutrients import LABELS, USDA_FORMS
from ..usda_quality import preview_food
from .usda_search import search_terms, ranked_results, serving_declares_zero_fiber, exact_core_amount, editable_core_amount
from . import matvaretabellen


# Supported vitamin and mineral IDs. Other observations remain in originalValues.
MICRO_IDS = {*USDA_FORMS, 1087, 1089, 1090, 1091, 1092, 1093, 1095, 1098, 1101, 1103,
             1106, 1109, 1114, 1162, 1165, 1166, 1167, 1175, 1177, 1178, 1185}


def food_from_usda(data, source_id, state):
    if (data.get('fdcId') != source_id or not isinstance(data.get('description'), str)
            or not data['description'].strip() or not isinstance(data.get('foodNutrients'), list)):
        raise ValueError('Invalid USDA detail')
    micro_candidates, micro_names = {}, {}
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
            unit = observation.unit.strip().lower().replace('\u00b5', 'u').replace('\u03bc', 'u')
            if unit == 'mcg':
                unit = 'ug'
            if unit in ('mg', 'ug', 'g', 'iu') and (unit == 'iu') == (nutrient_id == 1104):
                names, readings = micro_candidates.setdefault(nutrient_id, ({}, set()))
                names[micro_name] = None
                micro_names.setdefault(micro_name, set()).add(nutrient_id)
                readings.add((observation.value, 'IU' if unit == 'iu' else unit))
        if target:
            value = exact_core_amount(observation.value, observation.unit, target == 'kcal')
            if value is not None:
                candidates.setdefault(nutrient_id, []).append(value)
    # Conflicting duplicate observations cannot silently overwrite one another.
    values = {key:stored for key, items in candidates.items() if len(set(items)) == 1
              and (stored := editable_core_amount(items[0])) is not None}
    nutrients = {target:values[key] for key, target in ids.items() if key in values and target != 'kcal'}
    # Some branded products explicitly report zero only on the serving label.
    # Require a known serving mass and never override a 1079 observation.
    if (serving_declares_zero_fiber(data)
            and not any(o.nutrientId == '1079' and o.value is not None for o in observations)):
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
    for names, readings in micro_candidates.values():
        # A source ID identifies the measurement even if two rows spell the name differently.
        # Conversely, identical label text cannot merge different nutrient IDs.
        if any(len(micro_names[name]) != 1 for name in names):
            continue
        name = next(iter(names))
        if len(readings) == 1:
            amount, unit = next(iter(readings))
        else:
            # Compare mass observations for the same source ID without rounding.
            # IU is not a mass unit. Never select one of two disagreeing readings.
            mass = {'ug': 1, 'mg': 1000, 'g': 1000000}
            if (not all(u in mass for _, u in readings) or
                    len({a * mass[u] for a, u in readings}) != 1):
                continue
            # Keep an original unit and amount; do not manufacture a new observation.
            amount, unit = min(readings, key=lambda x: mass[x[1]])
        stored = decimal(fixed(amount))
        if stored or amount == 0:
            micros[name] = m.Micronutrient(value=stored, unit=unit)
    metadata.usda = m.UsdaSource(description=data['description'], dataType=data.get('dataType') or 'Unknown',
        nutrients=nutrients, carbDefinition=metadata.carbDefinition, energyMethod=metadata.energyMethod)
    return m.Food(name=data['description'][:150], state=state, unit='g',
                  source='USDA FoodData Central · /100 g', sourceId=str(source_id),
                  nutrients=nutrients, micronutrients=micros, nutritionData=metadata)


# Only automatic search uses this in-memory gate; never stores keys, queries or foods.
_AUTO_WAIT = 2.0
_AUTO_COOLDOWN = 30.0


class AutoSearchGate:
    def __init__(self):
        self.lock = Lock()
        self.slots = BoundedSemaphore(3)
        self.until = 0.0
        self.probing = False
        self.epoch = 0

    def begin(self):
        with self.lock:
            if self.until > monotonic() or self.probing:
                return None
            self.probing = self.until != 0
            return self.epoch

    def finish(self, epoch, outage):
        with self.lock:
            if epoch != self.epoch:
                return  # An older parallel success must not erase a newer outage.
            if outage:
                self.epoch += 1
                self.until = monotonic() + _AUTO_COOLDOWN
            else:
                self.until = 0.0
            self.probing = False

    def bounded(self, work, seconds):
        # Socket timeouts alone reset at each read. Bound the caller's whole wait
        # and cap still-finishing requests if the upstream keeps a connection open.
        until = monotonic() + seconds
        if not self.slots.acquire(timeout=seconds):
            raise HTTPException(503, 'Pretraga izvora nije dostupna.')
        done = Event()
        result = []
        def execute():
            try:
                result.append((True, work()))
            except Exception as exc:
                result.append((False, exc))
            finally:
                self.slots.release()
                done.set()
        try:
            Thread(target=execute, daemon=True).start()
        except RuntimeError as exc:
            self.slots.release()
            raise HTTPException(503, 'Pretraga izvora nije dostupna.') from exc
        if not done.wait(max(0, until - monotonic())) or not result:
            raise HTTPException(503, 'Pretraga izvora nije dostupna.')
        ok, value = result[0]
        if not ok:
            raise value
        return value


def fetch_usda(core, path, params, timeout=15, *, automatic=False):
    key = os.getenv('USDA_API_KEY') or core.ENV.get('USDA_API_KEY')
    if not key:
        raise HTTPException(503, 'USDA nije konfiguriran. Dostupan je ručni unos.')
    url = 'https://api.nal.usda.gov/fdc/v1/' + path + '?' + urlencode({**params, 'api_key': key})
    try:
        with urlopen(url, timeout=timeout) as response:
            return json.loads(response.read(1000000))
    except HTTPError as exc:
        # Legacy USDA-only API retains its public status contract. Automatic
        # search distinguishes a specific field validation error from a generic
        # gateway 400 observed even on USDA's documented example. Never expose
        # provider URLs (contain API key), response bodies or query text.
        try:
            if automatic and exc.code == 422:
                raise HTTPException(422, 'Upit nije prihvacen. Promijeni naziv namirnice.') from None
            if automatic and exc.code == 400:
                # A disconnect while examining the provider error is an outage too.
                try:
                    raw = exc.read(4096)
                except (HttpProtocolError, OSError):
                    raw = b''
                try:
                    error = json.loads(raw) if raw else {}
                except (ValueError, UnicodeError):
                    error = {}
                if isinstance(error, dict):
                    issues = error.get('fieldErrors') or error.get('errors') or error.get('violations')
                    nested = error.get('error')
                    if isinstance(nested, dict):
                        issues = issues or nested.get('fieldErrors') or nested.get('errors')
                else:
                    issues = None
                # Only a problem with the user's query is correctable in this form.
                # Generic error lists and upstream-owned parameters (e.g. pageSize)
                # cannot be fixed by renaming the food: keep the archive available.
                def is_query_field(issue):
                    if not isinstance(issue, dict):
                        return False
                    field = (issue.get('field') or issue.get('fieldName') or
                             issue.get('propertyPath') or issue.get('path') or issue.get('loc'))
                    if isinstance(field, (tuple, list)) and field:
                        field = field[-1]
                    return (isinstance(field, str) and
                            field.rsplit('/', 1)[-1].rsplit('.', 1)[-1] in ('query', 'q'))

                if isinstance(issues, dict):
                    specific = is_query_field(issues) or (bool(issues) and set(issues) <= {'query', 'q'})
                else:
                    specific = (isinstance(issues, list) and bool(issues) and
                                all(is_query_field(issue) for issue in issues))
                if specific:
                    raise HTTPException(422, 'Upit nije prihvacen. Promijeni naziv namirnice.') from None
        finally:
            exc.close()
        raise HTTPException(503, 'USDA trenutacno nije dostupan.') from None
    except (HttpProtocolError, OSError, ValueError) as exc:
        raise HTTPException(503, 'USDA trenutačno nije dostupan. Pokušaj ponovno ili nastavi ručno.') from exc

def attach_food_routes(router, core, service, run):
    # Cache only the fixed public staple queries, never user or barcode searches.
    staple_cache = {}
    cache_lock = Lock()

    def supplemental(lookup, timeout=4):
        with cache_lock:
            until, foods = staple_cache.get(lookup, (0, []))
            if until > monotonic():
                return foods
        try:
            page = fetch_usda(core, 'foods/search', {'query': lookup, 'pageSize': 12,
                              'dataType': 'Foundation,SR Legacy'}, timeout=timeout)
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

    @router.get('/food-imports/matvaretabellen/{source_id}/preview')
    def matvaretabellen_preview(source_id: str = Path(pattern=r'^\d{2}\.\d{3}$')):
        return run(lambda: {**matvaretabellen.draft(source_id).model_dump(mode='json'),
                            'provider': matvaretabellen.PROVIDER, 'release': matvaretabellen.RELEASE})

    @router.get('/food-search')
    def search(q: str = Query(min_length=2, max_length=100), provider: str = 'usda'):
        if provider not in ('usda','auto'):
            raise HTTPException(503, 'Odabrani izvor nije dostupan.')
        term, staple = search_terms(q.strip())
        if len(q.strip())<2 or not any(c.isalnum() for c in q) or any(ord(c)<32 for c in q):
            raise HTTPException(422,'Upit treba imati od 2 do 100 znakova.')
        if provider == 'auto':
            from .usda_manual_local import search as local_search
            def work():
                hits=local_search(core,q.strip(),MICRO_IDS)
                norway=[h['sourceId'] for h in hits if h.get('provider')==matvaretabellen.PROVIDER]
                if norway:
                    energy=matvaretabellen.search_energy_per_100g(norway)
                    return [{**h,'kcalPer100g':energy.get(h['sourceId'])} if h.get('provider')==matvaretabellen.PROVIDER else h for h in hits]
                return hits
            return run(work)
        # Unrelated explicit legacy integrations keep their original, USDA-only behavior.
        def work():
            data=fetch_usda(core,'foods/search',{'query':term,'pageSize':15})
            try:
                if not isinstance(data, dict) or not isinstance(data.get('foods'), list):
                    raise ValueError('Malformed provider page')
                return ranked_results(term,data['foods'],supplemental(staple[0]) if staple else [],staple,MICRO_IDS)
            except (KeyError,TypeError,ValueError) as exc:
                raise HTTPException(502,'USDA je vratio neispravne rezultate. Pokusaj ponovno.') from exc
        return run(work)

    @router.get('/food-imports/local-usda/{source_id}/preview')
    def local_preview(source_id: int = Path(gt=0), release: str = Query(min_length=1,max_length=128)):
        from .usda_manual_local import preview as local_preview
        return run(lambda:local_preview(core,source_id,release,food_from_usda))
