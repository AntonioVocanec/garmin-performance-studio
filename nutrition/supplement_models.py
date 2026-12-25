"""Validated inputs for supplement packages, schedules and actual doses."""
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from .models import Input, Meal, Number, Positive

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Id = Annotated[str, Field(pattern=r'^[a-f0-9-]{36}$')]
Unit = Literal['capsule', 'tablet', 'g', 'ml']
IngredientUnit = Literal['g', 'mg', 'ug', 'IU', 'ug RAE', 'ug DFE', '%', 'CFU']
Photo = Annotated[str, Field(max_length=8_000_000)]
Amount = Annotated[Decimal, Field(ge=0, max_digits=18, decimal_places=6, allow_inf_nan=False)]


class Ingredient(Input):
    name: Name
    amount: Amount | None
    unit: IngredientUnit | None

    @model_validator(mode='after')
    def require_unit_for_amount(self):
        if self.amount is not None and self.unit is None:
            raise ValueError('Uz poznatu količinu sastojka navedi jedinicu.')
        return self


class DsldReference(Input):
    labelId: Annotated[str, Field(pattern=r'^[0-9]{1,10}$')]
    release: Annotated[str, Field(pattern=r'^\d{4}-\d{2}-\d{2}$')]


class Declaration(Input):
    name: Name
    brand: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ''
    unit: Unit
    servingSize: Positive
    basis: Literal['serving', 'unit', '100g', '100ml'] = 'serving'
    # Keep historical package fingerprints when neither value was supplied.
    kcal: Amount | None = Field(default=None, exclude_if=lambda value: value is None)
    fat: Amount | None = Field(default=None, exclude_if=lambda value: value is None)
    ingredients: list[Ingredient] = Field(min_length=1, max_length=50)
    dsldRef: DsldReference | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode='after')
    def validate_measurement(self):
        if (self.basis == '100g' and self.unit != 'g') or (self.basis == '100ml' and self.unit != 'ml'):
            raise ValueError('Za osnovicu od 100 g ili 100 ml odaberi istu jedinicu proizvoda.')
        names = [item.name.casefold() for item in self.ingredients]
        if len(set(names)) != len(names):
            raise ValueError('Svaki sastojak unesi jednom.')
        return self


class Package(Input):
    declaration: Declaration
    tracking: bool = False
    quantity: Number = Decimal(0)
    front: Photo | None = None
    label: Photo | None = None


class RevisePackage(Package):
    expectedDeclarationId: Id
    addBottle: bool = False


class ArchiveBottle(Input):
    expectedDeclarationId: Id
    expectedStock: Number | None


class StockChange(Input):
    expectedStock: Number | None = None
    expectedDeclarationId: Id | None = None
    quantity: Number
    mode: Literal['add', 'set', 'enable', 'disable']


class Slot(Input):
    start: date
    weekdays: set[Annotated[int, Field(ge=0, le=6)]] = Field(min_length=1, max_length=7)
    bottleId: Id
    meal: Meal
    quantity: Positive


class AmendSlot(Input):
    day: date
    scope: Literal['today', 'future']
    bottleId: Id | None = None
    quantity: Positive | None = None
    meal: Meal | None = None

    @model_validator(mode='after')
    def validate_change(self):
        if (self.bottleId is None) != (self.quantity is None) or (self.bottleId is None and self.meal is None):
            raise ValueError('Odaberi obrok ili bočicu i potvrdi količinu u njezinoj jedinici.')
        return self


class EndSlot(Input):
    firstDayWithoutDose: date


class PlannedDose(Input):
    day: date
    status: Literal['taken', 'skipped']
    expectedBottleId: Id
    expectedDeclarationId: Id
    expectedMeal: Meal
    expectedQuantity: Positive


class OneOff(Input):
    day: date
    bottleId: Id
    expectedDeclarationId: Id
    meal: Meal
    quantity: Positive


class EditDose(Input):
    quantity: Positive
    expectedRevision: int = Field(ge=1)


class UndoDose(Input):
    expectedRevision: int = Field(ge=1)


class StockPreference(Input):
    ignoreSupplementStockShortages: bool = Field(strict=True)
    expectedVersion: int = Field(ge=0)


class LabelReview(Input):
    front: Photo
    label: Photo
    photoConsent: Literal[True]


class IngredientExplanation(Input):
    name: Name
