"""Read-only evidence for USDA total carbohydrate. Never infer a missing fiber amount."""
from decimal import Decimal
from .engine import KEYS, nutrition_factor, text
from .normalization import comparison

# Public US Nutrition Facts verified 2026-12-13 via USDA FoodData Central food/{fdcId}.
# FDA 21 CFR 101.9(c)(6). FDC 1005 includes fiber. FDC 1079 may be absent.
# Description, 1005, 1079, GTIN, serving, unit and total carbs per serving.
# A name or the word Branded alone does not establish a US label.
_US = {
    '391304': ('ICE CREAM BAR', '36.71', '1.3', '077567132826', '79.0', 'g', '29.0'),
    '453820': ('FETA CHEESE', '3.57', '0.0', '947761442284', '28.0', 'g', '1.0'),
    '454004': ('APPLE', '14.29', '3.2', '867824000001', '154.0', 'g', '22.0'),
    '565809': ('GRANOLA', '46.43', '7.1', '897742002023', '28.0', 'g', '13.0'),
    '1861163': ('EMERALD, ALMONDS & WALNUTS', '17.86', '10.7', '010300554226', '28.0', 'g', '5.0'),
    '1906800': ('PIZZA SAUCE', '7.14', '1.8', '688267125201', '56.0', 'g', '4.0'),
    '1958151': ('LIGHT CREAM', '6.67', '0.0', '078800115972', '15.0', 'ml', '1.0'),
    '2009683': ('STRAWBERRY JAM', '60.0', '6.7', '043717501651', '15.0', 'g', '9.0'),
    '2020713': ('OATS', '67.5', '10.0', '051933144408', '40.0', 'g', '27.0'),
    '2021609': ('SUGAR', '100.0', None, '041493647402', '4.0', 'g', '4.0'),
    '2024759': ('EDEN, MIRIN RICE COOKING WINE', '46.67', '0.0', '024182000481', '15.0', 'ml', '7.0'),
    '2031362': ('PISTACHIO CREAM', '50.0', '7.1', '8015360503216', '28.0', 'g', '14.0'),
    '2034452': ('CHILI POWDER', '0.0', None, '052100090122', '0.5', 'g', '0.0'),
    '2038866': ('GREEK YOGURT', '12.0', '0.7', '894700010441', '150.0', 'g', '18.0'),
    '2073163': ('MIXED NUTS', '20.0', '10.0', '021140022653', '30.0', 'g', '6.0'),
    '2076913': ('VEGETABLE BROTH', '1.25', None, '085239186039', '240.0', 'ml', '3.0'),
    '2077340': ('DONUT STICKS, DONUT', '55.29', '1.2', '072250010412', '85.0', 'g', '47.0'),
    '2102008': ('WHOLE MILK', '5.0', '0.0', '041497097524', '240.0', 'ml', '12.0'),
    '2119916': ('MUSHROOMS', '3.08', '2.3', '876941004274', '130.0', 'g', '4.0'),
    '2120409': ('GINGERBREAD COOKIE', '61.43', '2.9', '762015000436', '70.0', 'g', '43.0'),
    '2120877': ('SALT', '0.0', None, '024600010511', '1.5', 'g', '0.0'),
    '2128017': ('GARLIC BREAD', '45.61', '1.8', '03003401181', '57.0', 'g', '26.0'),
    '2185592': ('PLAIN SKYR ICELANDIC YOGURT SKYR YOGURT, PLAIN SKYR', '2.64', '0.0', '859118002051', '227.0', 'g', '5.99'),
    '2417525': ('SMOKED PAPRIKA SALAMI, SMOKED PAPRIKA', '0.0', '0.0', '780742209502', '28.0', 'g', '0.0'),
    '2440262': ('PENNE', '60.71', '30.4', '655635970022', '56.0', 'g', '34.0'),
    '2464440': ('TOMATO BISQUE, TOMATO', '8.57', '0.4', '840134363578', '245.0', 'g', '21.0'),
    '2470000': ('SALMON', '0.0', '0.0', '898024002502', '106.5', 'g', '0.0'),
    '2489237': ('PROTEIN POWDER', '36.67', '16.7', '791083624039', '30.0', 'g', '11.0'),
    '2490817': ('ENERGY GEL', '79.41', None, '810815020526', '34.0', 'g', '27.0'),
    '2542726': ('BUTTER', '0.0', None, '011153013304', '14.0', 'g', '0.0'),
    '2600036': ('ARBORIO RICE, ARBORIO', '77.78', '0.0', '021130170210', '45.0', 'g', '35.0'),
    '2616781': ('SWEET CHILI SAUCE', '43.59', '2.6', '0076132092404', '39.0', 'g', '17.0'),
    '2657066': ('CLASSIC POLENTA', '80.0', '3.3', '070670009498', '30.0', 'g', '24.0'),
    '2669055': ('TORTILLA CHIPS', '67.86', '3.6', '049705105726', '28.0', 'g', '19.0'),
    '2771033': ('Pringles Crisps BBQ 1.4oz', '60.0', '2.5', '00038000183737', '40.0', 'g', '24.0'),
}


def _matches(data, key, name, amount):
    rows = [r for r in data.get('originalValues') or []
            if str(r.get('nutrientId')) == key and r.get('value') is not None]
    if amount is None:
        return not rows
    return bool(rows) and all(r.get('unit') == 'g' and r.get('name') == name
                              and Decimal(str(r['value'])) == Decimal(str(amount)) for r in rows)


def evidence(food):
    data = food.get('nutritionData') or {}
    usda = data.get('usda') or {}
    if (food.get('source') != 'USDA FoodData Central · /100 g' or not food.get('sourceId')
            or food.get('barcodeLinked') or data.get('openFoodFacts') or data.get('basis') != '100g'
            or data.get('carbDefinition') != 'unknown' or usda.get('carbDefinition') != 'unknown'
            or data.get('state') != 'label' or food.get('state') != 'label'):
        return None
    original = usda.get('nutrients') or {}
    c, f = original.get('carbs'), original.get('fiber')
    if (c is None or not 0 <= Decimal(str(c)) <= 100
            or (f is not None and not 0 <= Decimal(str(f)) <= Decimal(str(c)))
            or not _matches(data, '1005', 'Carbohydrate, by difference', c)
            or not _matches(data, '1079', 'Fiber, total dietary', f)):
        return None
    if usda.get('dataType') == 'Survey (FNDDS)' and str(food['sourceId']).isdecimal():
        return dict(kind='survey')
    record = _US.get(str(food['sourceId']))
    if usda.get('dataType') != 'Branded' or not record:
        return None
    name, carbs, fiber, gtin, serving, unit, total = record
    if (name != usda.get('description') or Decimal(str(c)) != Decimal(carbs)
            or (f is None) != (fiber is None) or (f is not None and Decimal(str(f)) != Decimal(fiber))):
        return None
    return dict(kind='us_label', gtin=gtin, serving=serving, unit=unit, total=total)


def project(food, factor=Decimal(1)):
    """Resolve a food or an already scaled copy. Do not edit the source or a confirmed comparison."""
    if (food.get('comparableNutrients') or {}).get('carbs') is not None or not factor:
        return food
    proof = evidence(food)
    if not proof:
        return food
    data = food['nutritionData']
    values = food['nutrients']
    for key in ('carbs', 'fiber'):
        raw, value = data['usda']['nutrients'].get(key), values.get(key)
        if ((raw is None) != (value is None)
                or raw is not None and abs(Decimal(str(value))-Decimal(str(raw))*factor) > Decimal('1e-18')):
            return food
    # A millilitre serving does not prove a mass in grams.
    if proof.get('unit') == 'ml' or food.get('unit') not in ('g', 'piece'):
        return dict(food, carbEvidence=proof)
    comparable, status = comparison(values, dict(data, carbDefinition='total_including_fiber'))
    return dict(food, carbEvidence=proof, comparableNutrients=comparable, carbComparison=status)


def project_entries(entries, frozen):
    """Update comparison fields of in-memory responses only. Raw quantities and versioned data stay intact."""
    from .fiber import ingredients
    for entry in entries:
        snap = entry['nutrients']
        if (snap.get('photoEstimate') or snap.get('carbs') is None
                or (snap.get('comparableNutrients') or {}).get('carbs') is not None):
            continue
        quantity = Decimal(str(entry['quantity']))
        if snap.get('sourceKind') == 'food':
            source = dict(snap.get('provenance') or {}, unit=entry['unit'], nutrients=snap)
            proof = project(source, nutrition_factor(quantity, source))
            if proof.get('carbComparison') != 'estimated':
                continue
            value = proof['comparableNutrients']['carbs']
        elif snap.get('sourceKind') in ('recipe','portion'):
            parts = ingredients(snap, *frozen)
            if not parts:
                continue
            count, rows = parts
            raw = comparable = Decimal(0)
            changed = False
            value = None
            for food, weight in rows:
                resolved = project(food)
                factor = nutrition_factor(weight, food)
                total = food['nutrients'].get('carbs')
                amount = (resolved.get('comparableNutrients') or {}).get('carbs')
                if factor is None or total is None or amount is None:
                    break
                changed |= resolved is not food
                raw += Decimal(str(total)) * factor
                comparable += Decimal(str(amount)) * factor
            else:
                if changed and abs(raw * quantity / count - Decimal(str(snap['carbs']))) <= Decimal('1e-18'):
                    value = text(comparable * quantity / count)
            if value is None:
                continue
        else:
            continue
        snap['comparableNutrients'] = dict(snap.get('comparableNutrients') or {k:snap.get(k) for k in KEYS}, carbs=value)
        snap['carbComparison'] = 'estimated'
