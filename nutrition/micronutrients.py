"""Recorded micronutrient totals and coverage."""
from decimal import Decimal
from .engine import nutrition_factor, text
from .usda_micro_references import PROFILES, CATALOG_SOURCES, BRANDED_SIGNATURES

IODINE_NAMES = {'iodine, i', 'iodine', 'jod'}

# Only equivalent names are grouped. IU, RAE, DFE and other forms stay distinct.
LABELS = {
    'zinc': 'Cink', 'copper': 'Bakar', 'selenium': 'Selen', 'manganese': 'Mangan',
    'phosphorus': 'Fosfor', 'fluoride, f': 'Fluorid', 'fluoride': 'Fluorid',
    'molybdenum, mo': 'Molibden', 'molybdenum': 'Molibden', 'chromium': 'Krom', 'chloride': 'Klorid',
    'vitamin b1': 'Vitamin B1 (tiamin)', 'vitamin b2': 'Vitamin B2 (riboflavin)',
    'vitamin b5': 'Vitamin B5 (pantotenska kiselina)', 'pantothenic acid': 'Vitamin B5 (pantotenska kiselina)',
    'pantotenska kiselina': 'Vitamin B5 (pantotenska kiselina)',
    'vitamin b7': 'Vitamin B7 (biotin)', 'biotin': 'Vitamin B7 (biotin)',
    'folic acid': 'Folna kiselina', 'vitamin a (re)': 'Vitamin A (RE)',
    'niacin equivalents': 'Niacinski ekvivalenti',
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
MINERALS = {'Kalcij','Željezo','Magnezij','Fosfor','Kalij','Natrij','Cink','Selen','Bakar','Mangan','Jod','Fluorid','Molibden','Krom','Klorid'}
LABELS.update({name.casefold(): name for name in LABELS.values()})
PREFERRED = ('Željezo','Kalcij','Magnezij','Kalij','Vitamin C','Vitamin B12','Folat (ukupno)','Vitamin A (RAE)')
MASS_TO_UG = {'g': 1000000, 'mg': 1000, 'ug': 1}


# Additional forms supported by the diary. Never infer one form from another.
USDA_FORMS = {
    1099: 'Fluoride, F', 1100: 'Iodine, I', 1102: 'Molybdenum, Mo', 1104: 'Vitamin A, IU',
    1170: 'Pantothenic acid', 1176: 'Biotin', 1186: 'Folic acid', 1190: 'Folate, DFE',
}
_USDA_NAMES = {str(key): name for key, name in USDA_FORMS.items()}


def _reading(source, unit, value):
    name = LABELS.get(' '.join(source.casefold().split()), source.strip())
    group = 'minerals' if name in MINERALS else (
        'vitamins' if name.casefold().startswith(('vitamin ', 'folat', 'folna kiselina', 'niacinski ekvivalenti')) else 'other')
    unit = 'ug' if unit in ('mcg', 'µg', 'μg') else unit
    amount = Decimal(str(value))
    if unit in MASS_TO_UG:
        target = 'ug' if name.startswith(('Vitamin A', 'Vitamin D', 'Vitamin K', 'Vitamin B12',
            'Vitamin B7', 'Folat', 'Folna kiselina', 'Selen', 'Jod', 'Molibden', 'Krom')) else 'mg'
        if unit != target:
            amount = amount * MASS_TO_UG[unit] / MASS_TO_UG[target]
        unit = target
    return name, group, unit, amount


def _usda_observations(data):
    if not data.get('usda') or data.get('basis') != '100g':
        return
    for obs in data.get('originalValues') or []:
        source = _USDA_NAMES.get(str(obs.get('nutrientId')))
        if not source or obs.get('value') is None:
            continue
        unit = str(obs.get('unit')).strip().lower()
        if unit not in ('mg', 'ug', 'µg', 'μg', 'mcg', 'g', 'iu') or (unit == 'iu') != (source == 'Vitamin A, IU'):
            continue
        row = _reading(source, 'IU' if unit == 'iu' else unit, obs['value'])
        if row[3].is_finite() and row[3] >= 0:
            yield row


def declared_micros(micros, data):
    """Expose the same additional USDA fields in the catalogue, in editable units."""
    if not data.get('usda') or data.get('basis') != '100g':
        return micros
    declared = {LABELS.get(n.casefold(), n) for n in micros}
    candidates = {}
    for name, _, unit, amount in _usda_observations(data):
        if name not in declared:
            candidates.setdefault(name, set()).add((unit, amount))
    result = dict(micros)
    for name, values in candidates.items():
        if len(values) != 1 or len(result) >= 50:
            continue
        unit, amount = next(iter(values))
        # Stored declarations have three decimal places. Preserve smaller amounts in µg.
        if amount != round(amount, 3) and unit == 'mg':
            amount, unit = amount * 1000, 'ug'
        if amount == round(amount, 3) and amount < 10**9:
            result[name] = dict(unit=unit, value=text(amount))
    return result


def _matches_label(data, signature):
    # Tiny serving sizes can yield surprising rounded macros. Compare the public
    # observations, including units, without deriving a dose from those macros.
    observations = {}
    for item in data.get('originalValues') or []:
        field = str(item.get('nutrientId'))
        if field in signature:
            unit = {'1008':'kcal', '1093':'mg'}.get(field, 'g')
            if str(item.get('unit')).lower() != unit or item.get('value') is None:
                return False
            if Decimal(str(item['value'])) != Decimal(signature[field]):
                return False
            observations[field] = True
    return observations.keys() == signature.keys()


def catalogue_reference(food):
    base = _profile_reference(food)
    data = food.get('nutritionData') or {}
    accepted = data.get('acceptedReference')
    if not accepted or food.get('barcodeLinked') or (base and base['fdcId'] != accepted['fdcId']):
        return base
    items = list(base['items']) if base else []
    known = {item['name'] for item in items}
    known.update(LABELS.get(' '.join(n.casefold().split()), n) for n in food.get('micronutrients', {}))
    known.update(name for name, *_ in _usda_observations(data))
    for item in accepted['items']:
        if item['name'] != 'Vlakna' and item['name'] not in known:
            items.append(item)
            known.add(item['name'])
    return dict(fdcId=accepted['fdcId'], items=items) if items else None


def _profile_reference(food):
    """Link only audited FDC identities, keeping estimates outside the editable declaration."""
    source = str(food.get('sourceId') or '')
    signature = BRANDED_SIGNATURES.get(source)
    if (source not in CATALOG_SOURCES and not signature) or food.get('barcodeLinked'):
        return None
    data = food.get('nutritionData') or {}
    usda = data.get('usda') or {}
    kind, description, ref, values = PROFILES[source]
    if signature and (kind != 'Branded' or not _matches_label(data, signature)):
        return None
    if (food.get('source') != 'USDA FoodData Central · /100 g'
            or (usda.get('dataType'), usda.get('description')) != (kind, description)
            or data.get('openFoodFacts') or data.get('basis') != '100g' or not data.get('originalValues')
            or food.get('state') != 'label' or data.get('state') != 'label'
            or food.get('unit') not in ('g', 'piece') or nutrition_factor(Decimal(1), food) is None):
        return None
    # A corrected declaration (including zero or an incompatible unit) always wins.
    supplied = {LABELS.get(' '.join(n.casefold().split()), n).casefold() for n in food.get('micronutrients', {})}
    supplied.update(name.casefold() for name, *_ in _usda_observations(data))
    additions = []
    for key, value in values.items():
        name, unit = key.split(':')
        if name not in supplied:
            additions.append(dict(name=LABELS[name], unit=unit, value=value))
    if additions:
        return dict(fdcId=ref, items=additions)
    return None


def food_micros(food, quantity, *, linked=False):
    factor = nutrition_factor(quantity, food)
    if factor is None:
        return []
    readings = {}
    for source, item in food.get('micronutrients', {}).items():
        name, group, unit, amount = _reading(source, item['unit'], item['value'])
        readings.setdefault((name.casefold(), unit), []).append((name, group, amount))
    declared = set(readings)
    for name, group, unit, amount in _usda_observations(food.get('nutritionData') or {}):
        key = (name.casefold(), unit)
        if key not in declared:
            readings.setdefault(key, []).append((name, group, amount))
    # Conflicting aliases do not provide a reliable measurement.
    result = [dict(name=values[0][0], group=values[0][1], unit=unit,
                 value=text(values[0][2]*factor), partial=False)
            for (_, unit), values in readings.items() if len({item[2] for item in values}) == 1]
    if linked and (reference := catalogue_reference(food)):
        for row in reference['items']:
            name, group, unit, amount = _reading(row['name'], row['unit'], row['value'])
            result.append(dict(name=name, group=group, unit=unit, value=text(amount * factor),
                               partial=False, estimated=True, usdaRefs=[reference['fdcId']]))
    return result


RECIPE_DETAIL_IDS = {'1093': ('sodium', 'mg'), '1257': ('transFat', 'g'),
                     '1292': ('monounsaturatedFat', 'g'), '1293': ('polyunsaturatedFat', 'g')}


def recipe_detail_nutrients(food, factor, micros):
    if factor is None:
        return {}
    candidates = {}
    data = food.get('nutritionData') or {}
    original = data.get('originalValues') or []
    # Never substitute a different provider's data. The pinned Norwegian source
    # reports these three fatty-acid totals in g/100 g edible portion.
    norway = data.get('matvaretabellen')
    detail_ids = RECIPE_DETAIL_IDS
    if norway:
        declared_fat = (food.get('nutrients') or {}).get('fat')
        source_fat = (norway.get('nutrients') or {}).get('fat')
        same_fat = (declared_fat is not None and source_fat is not None
                    and Decimal(str(declared_fat)) == Decimal(str(source_fat)))
        detail_ids = {'NO:Trans': ('transFat', 'g'), 'NO:Enumet': ('monounsaturatedFat', 'g'),
                      'NO:Flerum': ('polyunsaturatedFat', 'g')} if same_fat else {}
    for item in original:
        descriptor = detail_ids.get(str(item.get('nutrientId')))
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


def explain_gaps(entry, missing, parts):
    """Describe missing observations separately. References never enter recorded amounts."""
    gaps = []
    for food, quantity, known in parts:
        keys = sorted(missing - known)
        if not keys:
            continue
        data = food.get('nutritionData') or {}
        usda = data.get('usda') or {}
        source = str(food.get('sourceId') or '')
        gap = dict(name=food['name'], missing=keys)
        gaps.append(gap)
        if not usda or not source.isascii() or not source.isdecimal():
            continue
        gap['fdcId'] = source
        profile = PROFILES.get(source)
        if (not profile or (usda.get('dataType'), usda.get('description')) != profile[:2]
                or data.get('basis') != '100g' or quantity <= 0
                or food['unit'] not in ('g', 'piece')
                or any(state == 'cooked' or (state == 'dry' and source not in ('2644283', '2020713'))
                       for state in (food.get('state'), data.get('state')))
                or entry['nutrients'].get('photoEstimate')):
            continue
        factor = nutrition_factor(quantity, food)
        if factor is None or factor <= 0:
            continue
        _, _, ref, values = profile
        estimates = {key: text(Decimal(values[key]) * factor) for key in keys if key in values}
        if estimates:
            gap.update(referenceId=ref, estimates=estimates)
    if not gaps and missing:
        gaps.append(dict(name=entry['name'], missing=sorted(missing)))
    if gaps:
        entry['microGaps'] = gaps


def scale_micros(items, quantity, base):
    return [{**item, 'value':text(Decimal(item['value'])*quantity/base)} for item in items]


def _normalize_snapshot(items):
    """Deduplicate equivalent names only within one immutable food observation."""
    groups = {}
    for item in items:
        name, group, unit, amount = _reading(item['name'], item['unit'], item['value'])
        groups.setdefault((name, group, unit), []).append((amount, item))
    for (name, group, unit), rows in groups.items():
        if len({amount for amount, _ in rows}) > 1:
            # Do not silently add conflicting aliases or discard historical observations.
            for _, item in rows:
                yield item
            continue
        amount, first = rows[0]
        result = {**first, 'name':name, 'group':group, 'unit':unit, 'value':text(amount),
                  'partial':any(row['partial'] for _, row in rows)}
        if any(row.get('estimated') for _, row in rows):
            result['estimated'] = True
        yield result


def identified_micros(items):
    return [{**item, 'key': item['name'].casefold()+':'+item['unit']} for item in _normalize_snapshot(items)]


def combine_micros(parts):
    combined = {}
    for part in parts:
        for item in _normalize_snapshot(part):
            key = (item['name'].casefold(), item['unit'])
            if key not in combined:
                combined[key] = {**item, 'value':Decimal(0), 'covered':0}
            result = combined[key]
            result['value'] += Decimal(item['value'])
            result['covered'] += int(not item['partial'])
            if item.get('estimated'):
                result['estimated'] = True
                if item.get('usdaRefs'):
                    result['usdaRefs'] = sorted(set(result.get('usdaRefs', [])) | set(item['usdaRefs']))
    return [
        {**item, 'value':text(item['value']), 'partial':item['covered'] < len(parts), 'total':len(parts)}
        for item in sorted(combined.values(), key=lambda row: (
            PREFERRED.index(row['name']) if row['name'] in PREFERRED else len(PREFERRED),
            row['name'].casefold(), row['unit']))
    ]
