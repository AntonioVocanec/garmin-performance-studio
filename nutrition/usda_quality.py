"""Derived USDA view. Never persist an estimate as a manufacturer's declaration."""
from decimal import Decimal
from .micronutrients import catalogue_reference
from .fiber import _reference as fiber_reference
from .usda_carbs import project
from .normalization import comparison, nutrition_metadata


# Foundation 748278 contains 1085 (NLEA), not 1004 (total lipid).
# Keep that observation distinct. The corresponding 1004 profile is SR 172336.
_CANOLA = dict(kcal='884', protein='0', fat='100', carbs='0', fiber='0', sugars='0')


def resolved_food(food):
    if ((food.get('nutritionData') or {}).get('usda') or {}).get('catalogVersion'):
        # Offline selected record is self-contained: don't fill holes using reference food IDs.
        return food
    if not food.get('barcodeLinked') and (ref := fiber_reference(food, Decimal(100), food.get('unit'))):
        food = dict(food, fiberReference=ref)
    reference = catalogue_reference(food)
    if reference:
        food = dict(food, usdaReference=reference)
    if food.get('sourceId') != '748278' or food.get('barcodeLinked'):
        return project(food)
    data = food.get('nutritionData') or {}
    usda = data.get('usda') or {}
    raw = food.get('nutrients') or {}
    if (food.get('source') != 'USDA FoodData Central · /100 g'
            or (usda.get('dataType'), usda.get('description')) != ('Foundation', 'Oil, canola')
            or data.get('openFoodFacts') or data.get('basis') != '100g'
            or data.get('state') != 'label' or food.get('state') != 'label'
            or food.get('unit') != 'g' or any(raw.get(k) is not None for k in _CANOLA)
            or not any(str(o.get('nutrientId')) == '1085' and o.get('unit') == 'g'
                       and o.get('value') is not None and Decimal(str(o['value'])) == Decimal('94.5')
                       for o in data.get('originalValues') or [])):
        return food
    nutrients = {**raw, **_CANOLA}
    comparable, status = comparison(nutrients, data)
    return dict(food, declaredNutrients=raw, nutrients=nutrients,
                comparableNutrients=comparable, carbComparison=status)


def preview_food(draft):
    resolved = resolved_food(dict(draft, nutritionData=nutrition_metadata(draft)))
    return {**draft, **{k: resolved[k] for k in ('nutrients', 'declaredNutrients', 'usdaReference', 'carbEvidence') if k in resolved}}
