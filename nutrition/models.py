from pydantic_core import PydanticCustomError
from .ai_preferences import BASE_LABELS, CATALOG as AI_PREFERENCES, validate_preferences
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, HttpUrl, field_validator, model_validator

Number = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=3, allow_inf_nan=False)]
Positive = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=3, allow_inf_nan=False)]
Money = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=4, allow_inf_nan=False)]
Meal = Literal['breakfast', 'morning_snack', 'lunch', 'snack', 'dinner', 'evening_snack']
RecipeCategory = Literal[Meal, 'dessert']
OPTIONAL_MEALS = frozenset({'morning_snack', 'evening_snack'})
Location = Literal['pantry', 'fridge', 'freezer']


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid')


class Nutrients(Input):
    kcal: Number | None = None
    protein: Number | None = None
    carbs: Number | None = None
    fat: Number | None = None
    fiber: Number | None = None
    sugars: Number | None = None
    addedSugars: Number | None = None
    saturatedFat: Number | None = None


class NutrientObservation(Input):
    nutrientId: str = Field(min_length=1, max_length=100)
    value: Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=9, allow_inf_nan=False)] | None
    unit: str = Field(max_length=30)
    name: str = Field(default='', max_length=200)


class WeightGoal(Input):
    targetKg: Annotated[Number, Field(ge=1, le=999)]


class UsdaSource(Input):
    catalogRelease: str | None = Field(default=None, min_length=1,max_length=256, exclude_if=lambda v:v is None)
    catalogVersion: str | None = Field(default=None,min_length=1,max_length=128, exclude_if=lambda v:v is None)
    brand: str | None = Field(default=None,max_length=512, exclude_if=lambda v:v is None)
    marketCountry: str | None = Field(default=None,max_length=256, exclude_if=lambda v:v is None)
    gtinUpc: str | None = Field(default=None,max_length=64, exclude_if=lambda v:v is None)
    description: str = Field(min_length=1, max_length=1000)
    dataType: str = Field(min_length=1, max_length=100)
    nutrients: Nutrients
    carbDefinition: str
    energyMethod: str


class MatvaretabellenSource(Input):
    description: str = Field(min_length=1, max_length=1000)
    foodId: str = Field(pattern=r'^\d{2}\.\d{3}$')
    release: str = Field(pattern=r'^20\d{2}$')
    url: str = Field(pattern=r'^https://www\.matvaretabellen\.no/en/[^\s]+$', max_length=300)
    nutrients: Nutrients
    modified: bool = False


class OpenFoodFactsSource(Input):
    code: str = Field(pattern=r'^[0-9]{8,14}$')
    name: str = Field(max_length=150)
    brand: str = Field(max_length=150)


class NutritionData(Input):
    usda: UsdaSource | None = None
    matvaretabellen: MatvaretabellenSource | None = Field(default=None, exclude_if=lambda value: value is None)
    openFoodFacts: OpenFoodFactsSource | None = None
    schemaVersion: Literal[1] = 1
    basis: Literal['100g', '100ml'] = '100g'
    preferredQuantityUnit: Literal['g', 'piece'] | None = None
    carbDefinition: Literal['eu_available', 'total_including_fiber', 'unknown'] = 'unknown'
    energyMethod: Literal['declared', 'usda_1008', 'atwater_general', 'atwater_specific', 'unknown'] = 'unknown'
    originalValues: list[NutrientObservation] = Field(default_factory=list, max_length=500)


class SportsRule(Input):
    trainingLabel: str = Field(min_length=1,max_length=150)
    durationMinutes: int = Field(ge=1,le=1440)
    extraCalories: Number
    extraCarbs: Number


class MealSetting(Input):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    enabled: bool


class MealTargets(Input):
    mode: Literal['percent', 'kcal']
    amounts: dict[Meal, Annotated[int, Field(strict=True, ge=0, le=999999999)]]


class DiaryStockPreference(Input):
    ignoreDiaryStockShortages: bool = Field(strict=True)
    expectedVersion: int = Field(ge=0)


class MealSettingsUpdate(Input):
    meals: dict[Meal, MealSetting]
    targets: MealTargets | None = None
    expectedVersion: int = Field(ge=0)

    @model_validator(mode='after')
    def validate_meals(self):
        standard_meals = {'breakfast', 'lunch', 'snack', 'dinner'}
        if set(self.meals) not in (standard_meals, standard_meals | OPTIONAL_MEALS):
            raise ValueError('Postavke moraju sadržavati četiri osnovna obroka, uz oba dodatna mjesta ako se koriste.')
        if not any(meal.enabled for meal in self.meals.values()):
            raise ValueError('Ostavi barem jedan obrok uključen.')
        names = [meal.name.casefold() for meal in self.meals.values() if meal.enabled]
        if len(set(names)) != len(names):
            raise ValueError('Svaki obrok mora imati različit naziv.')
        if self.targets is not None:
            if self.targets.amounts.keys() != self.meals.keys():
                raise ValueError('Unesi ciljeve za sva mjesta u postavkama.')
            if self.targets.mode == 'percent':
                if any(value > 100 for value in self.targets.amounts.values()):
                    raise ValueError('Postotak obroka mora biti od 0 do 100.')
                total = sum(self.targets.amounts[key] for key, meal in self.meals.items() if meal.enabled)
                if total != 100:
                    raise ValueError('Zbroj uključenih obroka mora biti 100 %.')
        return self


class MacroShares(Input):
    carbs: Number = Field(le=100)
    protein: Number = Field(le=100)
    fat: Number = Field(le=100)

    @model_validator(mode='after')
    def check_total(self):
        if self.carbs + self.protein + self.fat != 100:
            raise ValueError('Postoci makronutrijenata moraju dati 100 %.')
        return self


class Profile(Input):
    macroShares: MacroShares | None = None
    micronutrientGoals: dict[Annotated[str, Field(pattern=r'^[a-z][a-z0-9-]{0,39}$')], Positive] = Field(default_factory=dict, max_length=27)
    calorieGoalMode: Literal['manual', 'garmin'] = 'manual'
    calorieAdjustment: int = Field(0, strict=True, ge=-1000, le=1000, multiple_of=10)
    calories: Positive | None = None
    protein: Number | None = None
    carbs: Number | None = None
    fat: Number | None = None
    fiber: Positive | None = None
    sugars: Positive | None = None
    addedSugars: Positive | None = None
    saturatedFat: Positive | None = None
    restrictions: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=30)
    allergens: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=30)
    excludedFoods: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=30)
    methods: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=20)
    preferFrozen: bool = False
    mealsPerDay: int | None = Field(None, ge=1, le=12)
    prepPortions: int | None = Field(None, ge=1, le=100)
    prepDays: Literal[3, 5, 7] | None = None
    effectiveDate: date
    expectedVersion: int = Field(0, ge=0)
    aiDailyRequests: int = Field(0, ge=0, le=100)
    aiDailyTokens: int = Field(0, ge=0, le=1000000)
    sportsRules: list[SportsRule] = Field(default_factory=list,max_length=30)


class Food(Input):
    fieldOrigins: dict[str, Literal['manual','scan','usda']] | None = Field(default=None, max_length=60)
    labelIcon: Literal['monster','energycan','drinkcan','soda','drink','water','juice','milk','tea','coffee'] | None = None
    labelPhoto: str | None = Field(None, min_length=1, max_length=1398104, repr=False)
    name: str = Field(min_length=1, max_length=150)
    state: Literal['raw', 'cooked', 'dry', 'label'] = 'label'
    unit: Literal['g', 'ml', 'piece'] = 'g'
    gramsPerUnit: Positive | None = None
    minimumQuantity: Number = Decimal(0)
    allergens: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=30)
    allergensKnown: bool = False
    dietaryTags: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=30)
    micronutrients: dict[Annotated[str, Field(min_length=1,max_length=80)], 'Micronutrient'] = Field(default_factory=dict,max_length=50)
    nutrients: Nutrients = Field(default_factory=Nutrients)
    source: str = Field(min_length=1, max_length=300)
    sourceId: str | None = Field(None, max_length=150)
    expectedVersion: int = Field(1, ge=1)
    nutritionData: NutritionData | None = None

    @model_validator(mode='after')
    def check_usda_basis(self):
        if self.nutritionData and self.nutritionData.preferredQuantityUnit is not None:
            if self.unit != 'piece' or self.nutritionData.basis != '100g' or not self.gramsPerUnit:
                raise ValueError('Za odabir komada ili grama potrebna je potvrdena masa komada.')
        if self.nutritionData and self.nutritionData.matvaretabellen:
            ref = self.nutritionData.matvaretabellen
            if (self.nutritionData.usda or self.nutritionData.openFoodFacts or self.labelPhoto
                or self.nutritionData.basis != '100g' or self.sourceId != ref.foodId
                or self.source != f'Matvaretabellen {ref.release} – /100 g'):
                raise ValueError('Matvaretabellen zapis zahtijeva jedan pripadajuci izvor na 100 g.')
            if self.unit != 'g' and not self.gramsPerUnit:
                raise ValueError('Za ovaj izvor upisi potvrdenu masu po inventarnoj jedinici.')
        if self.nutritionData and self.nutritionData.basis == '100ml':
            if self.unit != 'ml' or self.nutritionData.usda:
                raise ValueError('Deklaracija na 100 ml zahtijeva inventarnu jedinicu ml i volumenski izvor.')
        if self.nutritionData and self.nutritionData.usda:
            if not self.sourceId or not self.sourceId.isdecimal() or not self.source.startswith('USDA FoodData Central'):
                raise ValueError('Nedostaje valjan identifikator USDA izvora.')
            if self.unit != 'g' and not self.gramsPerUnit:
                raise ValueError('Za USDA unos upiši potvrđenu masu po inventarnoj jedinici.')
        return self


class BarcodeLink(Input):
    foodId: str = Field(min_length=1, max_length=150)


class Receipt(Input):
    foodId: str
    quantity: Positive
    location: Location
    cost: Money | None = None
    receivedOn: date | None = None


class LotChange(Input):
    lotId: str
    quantity: Number
    expectedVersion: int = Field(ge=1)
    reason: str = Field(min_length=1, max_length=300)
    location: Location | None = None


class Ingredient(Input):
    expectedFoodVersion: int | None = Field(default=None, strict=True, ge=1, exclude_if=lambda value: value is None)
    foodId: str
    quantityInputUnit: Literal['g'] | None = Field(default=None, exclude_if=lambda value: value is None)
    nameEn: str | None = Field(default=None, max_length=150)
    nameHr: str | None = Field(default=None, max_length=150)
    quantity: Positive
    optional: bool = False


class RecipeNutritionPreview(Input):
    draftId: str | None = Field(default=None, max_length=80)
    portions: Positive
    ingredients: list[Ingredient] = Field(min_length=1, max_length=100)


RECIPE_DETAIL_FIELDS = ('author', 'website', 'iconId', 'stepIngredients', 'stepMinutes', 'aiReviewNotes', 'portionMode', 'cookedMassGrams', 'portionMassGrams')


RECIPE_NAME_MAX = 150


class Recipe(Input):
    portionMode: Literal['count','mass','ai'] | None = None
    cookedMassGrams: Positive | None = None
    portionMassGrams: Positive | None = None

    @model_validator(mode='after')
    def validate_portion_mass(self):
        if self.portionMode == 'mass':
            if self.cookedMassGrams is None or self.portionMassGrams is None:
                raise ValueError('Unesi masu gotovog jela i jedne porcije.')
            if self.portionMassGrams > self.cookedMassGrams:
                raise ValueError('Masa porcije ne moze biti veca od mase gotovog jela.')
            calculated = (self.cookedMassGrams / self.portionMassGrams).quantize(Decimal('0.001'), rounding=ROUND_HALF_UP)
            if calculated != self.portions:
                raise ValueError('Broj porcija ne odgovara omjeru mase gotovog jela i porcije.')
        elif self.cookedMassGrams is not None or self.portionMassGrams is not None:
            raise ValueError('Mase su dostupne samo za porcioniranje prema masi.')
        return self

    aiReviewNotes: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1500)] | None = None
    author: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)] | None = None
    website: str | None = Field(default=None, max_length=2083)
    iconId: str | None = Field(default=None, max_length=40, pattern=r'^[a-z][a-z0-9-]*$')

    @field_validator('website')
    @classmethod
    def validate_website(cls, value):
        if value is None:
            return None
        url = HttpUrl(value.strip())
        if url.username is not None or url.password is not None:
            raise ValueError('Poveznica na recept ne smije sadržavati podatke za prijavu.')
        return str(url)

    stepMinutes: list[Annotated[int, Field(strict=True, ge=1, le=999)] | None] | None = Field(default=None, max_length=100)
    stepIngredients: list[list[Annotated[int, Field(ge=1, le=100)]]] | None = Field(default=None, max_length=100)

    @model_validator(mode='after')
    def validate_guide_references(self):
        if self.stepMinutes is not None and len(self.stepMinutes) != len(self.steps):
            raise ValueError('Trajanja moraju odgovarati koracima kuhanja.')
        if self.stepIngredients is not None and (
            len(self.stepIngredients) != len(self.steps)
            or any(len(refs) > 100 or len(refs) != len(set(refs)) or any(ref > len(self.ingredients) for ref in refs)
                   for refs in self.stepIngredients)
        ):
            raise ValueError('Koraci kuhanja sadrže neispravne poveznice na sastojke.')
        return self

    def version_data(self):
        omitted_details = set(RECIPE_DETAIL_FIELDS) - self.model_fields_set
        return self.model_dump(exclude=omitted_details)

    name: str = Field(min_length=1, max_length=RECIPE_NAME_MAX)
    portions: Positive
    minutes: int | None = Field(default=None, ge=0, le=2880)
    method: Literal['instant_pot', 'one_pot', 'oven', 'air_fryer', 'other'] = 'other'
    category: RecipeCategory = 'lunch'
    ingredients: list[Ingredient] = Field(min_length=1, max_length=100)
    steps: list[Annotated[str, Field(min_length=1, max_length=2000)]] = Field(default_factory=list, max_length=100)
    tags: list[Annotated[str, Field(max_length=100)]] = Field(default_factory=list, max_length=30)
    expectedVersion: int = Field(1, ge=1)


class RecipeUpdate(Recipe):
    variantOf: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)] | None = None

    def version_data(self):
        data = super().version_data()
        if 'variantOf' not in self.model_fields_set:
            data.pop('variantOf')
        return data


class RecipeCreate(RecipeUpdate):
    foodVersions: dict[str, Annotated[int, Field(strict=True, ge=1)]] | None = Field(
        default=None, max_length=100, exclude_if=lambda value: value is None)

    @model_validator(mode='after')
    def check_food_versions(self):
        if 'foodVersions' in self.model_fields_set and (
            not self.variantOf or self.foodVersions is None
            or self.foodVersions.keys() != {item.foodId for item in self.ingredients}
        ):
            raise ValueError('Verzije namirnica moraju odgovarati svim sastojcima varijante.')
        return self


class ArchiveFood(Input):
    expectedVersion: int = Field(strict=True, ge=1)


class ArchiveVariant(Input):
    expectedVersion: int = Field(strict=True, ge=1)


class RecipeReviewUpdate(Recipe):
    # Transient positions of AI replacements, including manually selected declarations.
    substitutionPositions: list[Annotated[int, Field(strict=True, ge=1, le=100)]] = Field(
        default_factory=list, max_length=100, exclude=True)

    @model_validator(mode='after')
    def validate_substitutions(self):
        if any(position > len(self.ingredients) for position in self.substitutionPositions):
            raise ValueError('Zamjena mora upućivati na sastojak recepta.')
        return self


class RecipeReviewConfirm(RecipeReviewUpdate):
    draftId: Annotated[str, StringConstraints(min_length=1, max_length=150)] = Field(exclude=True)
    confirmed: Literal[True] = Field(exclude=True)


class Scale(Input):
    portions: Positive | None = None
    byInventory: bool = False
    checkStock: bool | None = None
    asOf: date


class Cook(Input):
    recipeVersionId: str
    portions: Positive
    cookedMass: Positive | None = None
    location: Location
    asOf: date
    scheduleId: str | None = None
    optionalIngredientPositions: list[Annotated[int, Field(strict=True, ge=0, le=99)]] | None = Field(None, max_length=100)
    previewToken: str | None = Field(None, pattern=r'^[a-f0-9]{64}$')


class PrepSchedule(Input):
    plannedDate: date
    recipeVersionId: str
    portions: Positive


class Log(Input):
    expectedFoodVersion: int | None = Field(default=None, strict=True, ge=1, exclude_if=lambda value: value is None)
    date: date
    meal: Meal
    kind: Literal['food', 'recipe', 'portion']
    sourceId: str
    quantity: Positive
    quantityInputUnit: Literal['g'] | None = Field(default=None, exclude_if=lambda value: value is None)
    consumeInventory: bool = True
    allowShortage: bool = False


class RepeatMealItem(Input):
    entryId: str = Field(min_length=1, max_length=150)
    quantity: Positive


class RepeatMeal(Input):
    date: date
    meal: Meal
    sourceDate: date
    entries: list[RepeatMealItem] = Field(min_length=1)
    excludedEntryIds: list[Annotated[str, Field(min_length=1, max_length=150)]] = Field(
        default_factory=list, exclude_if=lambda ids: not ids)
    allowShortage: bool = False


class LogQuantity(Input):
    quantity: Positive
    allowShortage: bool = False


class PhotoCatalogueEntry(Input):
    kind: Literal['food']
    foodId: str = Field(min_length=1, max_length=150)
    unit: Literal['g', 'ml', 'piece']
    quantity: Positive
    expectedVersion: int = Field(ge=1)
    consumeInventory: bool = False


class PhotoMicronutrient(Input):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    unit: Literal['mg', 'ug']
    value: Annotated[Number, Field(le=100000)]


class PhotoEstimateEntry(Input):
    kind: Literal['estimate']
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
    quantity: Positive
    kcal: Annotated[Number, Field(le=10000)]
    protein: Annotated[Number, Field(le=5000)] | None = None
    carbs: Annotated[Number, Field(le=5000)] | None = None
    fat: Annotated[Number, Field(le=5000)] | None = None
    fiber: Annotated[Number, Field(le=5000)] | None = None
    micronutrients: list[PhotoMicronutrient] = Field(default_factory=list, max_length=27)

    @model_validator(mode='after')
    def plausible_estimate(self):
        for value in (self.protein, self.carbs, self.fat, self.fiber):
            if value is not None and value > self.quantity:
                raise ValueError('Procijenjeni makronutrijent ne može težiti više od porcije.')
        names = [item.name.casefold() for item in self.micronutrients]
        if len(set(names)) != len(names):
            raise ValueError('Ponovljeni mikronutrijent u procjeni.')
        for item in self.micronutrients:
            if item.value > self.quantity * (1000 if item.unit == 'mg' else 1000000):
                raise ValueError('Procijenjeni mikronutrijent ne može težiti više od porcije.')
        return self



class PhotoLog(Input):
    date: date
    meal: Meal
    entries: list[Annotated[PhotoCatalogueEntry | PhotoEstimateEntry, Field(discriminator='kind')]] = Field(min_length=1, max_length=20)
    allowShortage: bool = False


class PlanConsumption(Input):
    expectedVersion: int = Field(ge=1)
    allowShortage: bool = False


class Day(Input):
    complete: bool
    # Only a client displaying the current schedule can confirm doses with the day.
    supplementPlan: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$')


class Plan(Input):
    date: date
    meal: Meal
    recipeVersionId: str
    portions: Positive
    expectedVersion: int = Field(1, ge=1)
    status: Literal['planned','prepared','consumed','skipped'] = 'planned'


class ConsumptionShoppingItem(Input):
    foodId: str = Field(min_length=1, max_length=80)
    quantity: Positive


class ConsumptionShopping(Input):
    end: date
    items: list[ConsumptionShoppingItem] = Field(min_length=1, max_length=100)

    @model_validator(mode='after')
    def distinct_foods(self):
        if len({item.foodId for item in self.items}) != len(self.items):
            raise ValueError('Svaku namirnicu odaberi samo jednom.')
        return self


class ShoppingBuild(Input):
    start: date
    end: date
    name: str = Field('Tjedna kupovina', min_length=1, max_length=100)


class ShoppingCreate(ShoppingBuild):
    previewToken: str | None = Field(None, pattern=r'^[a-f0-9]{64}$')


class ShoppingEdit(Input):
    quantity: Number
    packageSize: Positive | None = None
    checked: bool = False
    expectedVersion: int = Field(ge=1)


class ShoppingManual(Input):
    foodId: str
    quantity: Positive
    packageSize: Positive | None = None


class Purchase(Input):
    itemId: str
    quantity: Positive
    location: Location
    cost: Money | None = None
    expectedVersion: int = Field(ge=1)
    receivedOn: date | None = None


class AIPreview(Input):
    lotIds: list[str] = Field(min_length=1, max_length=20)


class FoodImport(Input):
    sourceId: int = Field(gt=0)
    state: Literal['raw','cooked','dry','label']
    confirmed: Literal[True]


class AITastes(Input):
    items: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]] = Field(max_length=16)

    @field_validator('items')
    @classmethod
    def distinct(cls, values):
        if len({s.casefold() for s in values}) != len(values):
            raise ValueError('Svaku preferenciju navedi samo jednom.')
        return values


class AITasteEdit(AITastes):
    revision: int = Field(strict=True, ge=0)


class AIRecipeBases(Input):
    use: list[str] = Field(max_length=2)
    avoid: list[str] = Field(max_length=len(BASE_LABELS))

    @model_validator(mode='after')
    def validate_choices(self):
        ids = self.use + self.avoid
        if not ids or len(set(ids)) != len(ids) or not set(ids) <= BASE_LABELS.keys():
            raise ValueError('Odaberi različite osnove s popisa.')
        return self


class AIChatContext(AITastes):
    threadId: str | None = Field(default=None, min_length=1, max_length=64)
    lastRequestId: str | None = Field(default=None, min_length=1, max_length=64)
    includeRecipe: bool = Field(default=False, strict=True)
    bases: AIRecipeBases | None = None

    @model_validator(mode='after')
    def validate_thread(self):
        if bool(self.threadId) != bool(self.lastRequestId) or (self.includeRecipe and not self.threadId):
            raise ValueError('Odaberi razgovor iz povijesti.')
        if self.includeRecipe and self.bases:
            raise ValueError('Osnove se biraju samo za novo jelo.')
        return self


class AICreativeBrief(Input):
    chat: AIChatContext | None = Field(default=None, exclude_if=lambda value: value is None)
    portions: Positive | None = None
    portionMode: Literal['count','mass','ai'] | None = Field(default=None, exclude_if=lambda value: value is None)
    cookedMassGrams: Positive | None = Field(default=None, exclude_if=lambda value: value is None)
    portionMassGrams: Positive | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode='after')
    def validate_portions(self):
        if (self.portionMode != 'ai') != (self.portions is not None):
            raise ValueError('Odaberi zadani broj porcija ili AI prijedlog.')
        if self.portionMode == 'mass':
            if self.cookedMassGrams is None or self.portionMassGrams is None or self.portionMassGrams > self.cookedMassGrams:
                raise ValueError('Provjeri masu gotovog jela i mase porcije.')
            if (self.cookedMassGrams / self.portionMassGrams).quantize(Decimal('0.001'), rounding=ROUND_HALF_UP) != self.portions:
                raise ValueError('Broj porcija ne odgovara zadanim masama.')
        elif self.cookedMassGrams is not None or self.portionMassGrams is not None:
            raise ValueError('Mase su dostupne samo za porcioniranje prema masi.')
        return self
    kcalPerPortion: int | None = Field(default=None, gt=0, le=10000)
    maxMinutes: int | None = Field(default=None, ge=0, le=2880)
    budget: Money | None = None
    method: Literal['instant_pot', 'one_pot', 'oven', 'air_fryer', 'other'] | None = None
    category: RecipeCategory
    tags: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]] = Field(default_factory=list, max_length=30)
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1500)] = ''
    preferences: list[str] = Field(default_factory=list, max_length=35)
    stockOnly: Literal[True] | None = None

    @field_validator('preferences')
    @classmethod
    def validate_quick_preferences(cls, values):
        return validate_preferences(values)

    @model_validator(mode='after')
    def require_compatible_method(self):
        if 'no-cook' in self.preferences and self.method in AI_PREFERENCES['heatingMethods']:
            raise ValueError('Odabir bez kuhanja nije spojiv s odabranim načinom pripreme.')
        return self


class AIGenerate(Input):
    previewId: str
    confirmation: Literal[True]


class AIIngredient(Input):
    name: str = Field(min_length=1, max_length=150)
    quantity: Positive


class AIStep(Input):
    action: Literal['chop', 'mix', 'blend', 'heat', 'cook', 'bake', 'cool', 'serve']
    # One-based positions in this proposal's ingredient list, never database IDs.
    ingredientRefs: list[Annotated[int, Field(strict=True, ge=1, le=20)]] = Field(min_length=1, max_length=20)


class AIProposal(Input):
    portions: Positive
    minutes: int = Field(ge=0, le=2880)
    ingredients: list[AIIngredient] = Field(min_length=1, max_length=20)
    steps: list[AIStep] = Field(min_length=1, max_length=15)

    @model_validator(mode='after')
    def check_step_references(self):
        declared = set(range(1, len(self.ingredients) + 1))
        referenced = {ref for step in self.steps for ref in step.ingredientRefs}
        if referenced - declared:
            raise PydanticCustomError('unknown_ref', 'Nepostojeći sastojak {ref}.', {'ref':min(referenced-declared)})
        if declared - referenced:
            raise PydanticCustomError('unused_ref', 'Neiskorišten sastojak {ref}.', {'ref':min(declared-referenced)})
        return self


class AIOutput(Input):
    recipes: list[AIProposal] = Field(min_length=2, max_length=3)


class AICreativeIngredient(AIIngredient):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
    searchName: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    stockRef: Annotated[int, Field(strict=True, gt=0)] | None = None
    unit: Literal['g', 'ml', 'piece']
    state: Literal['raw', 'dry', 'cooked', 'label']


class AICreativeStep(AIStep):
    durationMinutes: int | None = Field(default=None, strict=True, ge=1, le=999)
    instruction: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class AICreativeProposal(AIProposal):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
    method: Literal['instant_pot', 'one_pot', 'oven', 'air_fryer', 'other']
    category: RecipeCategory
    tags: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]] = Field(max_length=30)
    iconId: str = Field(max_length=40, pattern=r'^[a-z][a-z0-9-]*$')
    ingredients: list[AICreativeIngredient] = Field(min_length=1, max_length=20)
    steps: list[AICreativeStep] = Field(min_length=1, max_length=15)


class AIManualRecipeStep(Input):
    durationMinutes: int | None = Field(default=None, strict=True, ge=1, le=999)
    instruction: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    ingredientRefs: list[Annotated[int, Field(strict=True, ge=1, le=100)]] = Field(max_length=100)


class AIManualRecipeReview(Input):
    steps: list[AIManualRecipeStep] = Field(min_length=1, max_length=40)


class AIRecipeNoteCheck(Input):
    quote: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1500)]
    status: Literal['fulfilled','unfulfilled','uncertain']
    stepRefs: list[Annotated[int, Field(strict=True, ge=1, le=40)]] = Field(max_length=40)
    evidence: Annotated[str, StringConstraints(max_length=1000)]
    reason: Annotated[str, StringConstraints(max_length=500)]


class AIManualRecipeReviewWithNotes(AIManualRecipeReview):
    noteChecks: list[AIRecipeNoteCheck] = Field(max_length=40)


class AICreativeOutput(Input):
    recipes: list[AICreativeProposal] = Field(min_length=1, max_length=1)


class AISubstitutionIngredient(AICreativeIngredient):
    foodId: str | None = Field(default=None, max_length=150)


class AISubstitutionRecipe(Input):
    name: str = Field(max_length=150)
    portions: Positive
    method: Literal['instant_pot', 'one_pot', 'oven', 'air_fryer', 'other']
    tags: list[Annotated[str, Field(max_length=100)]] = Field(max_length=30)
    ingredients: list[AISubstitutionIngredient] = Field(min_length=1, max_length=100)
    steps: list[Annotated[str, Field(min_length=1, max_length=2000)]] = Field(max_length=100)


class AISubstitutionRequest(Input):
    confirmation: Literal[True]
    ingredientIndex: Annotated[int, Field(strict=True, ge=0, le=99)]
    recipe: AISubstitutionRecipe
    notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ''

    @model_validator(mode='after')
    def require_ingredient(self):
        if self.ingredientIndex >= len(self.recipe.ingredients):
            raise ValueError('Odaberi sastojak koji postoji u receptu.')
        return self


class AISavedRecipeSubstitutionRequest(AISubstitutionRequest):
    expectedVersion: int = Field(strict=True, ge=1)


class AISubstitutionStep(Input):
    durationMinutes: int | None = Field(default=None, strict=True, ge=1, le=999)
    position: Annotated[int, Field(strict=True, ge=1, le=100)]
    instruction: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class AISubstitutionOption(Input):
    replacements: list[AICreativeIngredient] = Field(max_length=4)
    ratio: str | None = Field(max_length=100)
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]
    stepUpdates: list[AISubstitutionStep] = Field(max_length=15)


class AISubstitutionOutput(Input):
    options: list[AISubstitutionOption] = Field(max_length=3)


class UsdaReferenceItem(BaseModel):
    name: str
    unit: str
    value: str


class UsdaReference(BaseModel):
    fdcId: int
    items: list[UsdaReferenceItem]


class PlannerNutrition(BaseModel):
    nutrients: dict[str, str | None]
    macroInfo: dict
    fiberInfo: dict


class FoodResponse(BaseModel):
    plannerNutrition: PlannerNutrition | None = Field(default=None, exclude_if=lambda value: value is None)
    fiberReference: dict | None = Field(default=None, exclude_if=lambda value: value is None)
    barcodeLinked: bool = Field(default=False, exclude_if=lambda value: not value)
    carbEvidence: dict[str, str] | None = Field(default=None, exclude_if=lambda value: value is None)
    declaredNutrients: Nutrients | None = Field(default=None, exclude_if=lambda value: value is None)
    usdaReference: UsdaReference | None = Field(default=None, exclude_if=lambda value: value is None)
    id: str
    name: str
    state: str
    unit: str
    version: int
    gramsPerUnit: Decimal | None
    minimumQuantity: Decimal
    allergens: list[str]
    allergensKnown: bool
    dietaryTags: list[str]
    nutrients: Nutrients
    source: str | None
    sourceId: str | None
    nutritionVersionId: str | None
    retrievedAt: str | None = None
    micronutrients: dict[str, 'Micronutrient'] = Field(default_factory=dict)
    nutritionData: dict
    comparableNutrients: 'CalculatedNutrients'
    carbComparison: str


class CalculatedNutrients(BaseModel):
    kcal: Decimal | None = None
    protein: Decimal | None = None
    carbs: Decimal | None = None
    fat: Decimal | None = None
    fiber: Decimal | None = None
    sugars: Decimal | None = None
    addedSugars: Decimal | None = None
    saturatedFat: Decimal | None = None


class IngredientSource(BaseModel):
    foodId: str
    foodVersion: int
    nutritionVersionId: str | None
    source: str | None
    sourceId: str | None
    state: str
    nutritionData: dict = Field(default_factory=dict)


class RecipeResponse(BaseModel):
    portionMode: Literal['count','mass','ai'] | None = None
    cookedMassGrams: Decimal | None = None
    portionMassGrams: Decimal | None = None
    variantSourceName: str | None = Field(default=None, exclude_if=lambda value: value is None)
    variantOf: str | None = Field(default=None, exclude_if=lambda value: value is None)
    aiReviewNotes: str | None = None
    author: str | None = None
    website: str | None = None
    iconId: str | None = None
    id: str
    versionId: str
    version: int
    name: str
    portions: Decimal
    minutes: int | None = None
    method: str
    category: str
    ingredients: list[Ingredient]
    steps: list[str]
    tags: list[str]
    nutrients: CalculatedNutrients
    perPortion: CalculatedNutrients
    nutritionPerPortion: dict
    cookingIngredients: list[dict]
    stepIngredients: list[list[int]] | None = None
    stepMinutes: list[int | None] | None = None
    cost: Decimal | None
    costPerPortion: Decimal | None
    nutritionComplete: bool
    priceSources: list[dict[str,str]] = Field(default_factory=list)
    ingredientSources: list[IngredientSource] = Field(default_factory=list)
    comparableNutrients: CalculatedNutrients
    perPortionComparable: CalculatedNutrients
    carbComparison: str


class LotResponse(BaseModel):
    id: str
    food_id: str | None
    batch_id: str | None
    name: str
    quantity: Decimal
    unit: str
    location: str
    version: int
    cost: Decimal | None
    receivedOn: str | None = None
    availableQuantity: Decimal = Decimal(0)
    dateKnown: bool = False
    recipeId: str | None = None


class Micronutrient(Input):
    value: Number
    unit: Literal['mg','ug','g','IU']


Food.model_rebuild()
FoodResponse.model_rebuild()
