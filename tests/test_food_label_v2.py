"""Regression coverage for photo-only label interpretation, before any catalogue write."""
import unittest
from unittest.mock import patch

from nutrition.label_scan import LabelDraft, LabelValues, request_label
from nutrition.normalization import comparison
from nutrition.repository import DomainError


def scan(*, product=None, beverage=None, packaging=None, basis='100g', definition='eu_available', line=None, energy=None, micros=(),
         salt=None, sodium=None, **values):
    draft = LabelDraft(productName=product, beverage=beverage, packaging=packaging,
        basis=basis, carbDefinition=definition, addedSugarsLine=line, energyLine=energy,
        nutrients=dict.fromkeys(LabelValues.model_fields) | values,
        saltGrams=salt and salt[0], saltLine=salt and salt[1],
        sodiumMg=sodium and sodium[0], sodiumLine=sodium and sodium[1],
        micronutrients=[dict(name=k, unit=u, value=v) for k, u, v in micros], note=None,
    )
    with patch('nutrition.label_scan.request_image', return_value=draft):
        return request_label('test', 'test', b'')


class LabelReviewTests(unittest.TestCase):
    def test_product_hint_fallback_does_not_infer_values(self):
        draft = LabelDraft(productName=None, beverage=None, packaging=None, basis='100g',
            carbDefinition='unknown', addedSugarsLine=None, energyLine='60 kcal',
            saltLine=None, sodiumLine=None, nutrients=dict.fromkeys(LabelValues.model_fields) | {'kcal':60},
            saltGrams=None, sodiumMg=None, micronutrients=[], note=None)
        with patch('nutrition.label_scan.request_image', return_value=draft):
            result = request_label('test', 'test', b'', 'Grčki jogurt')
        self.assertEqual(result['productName'], 'Grčki jogurt')
        self.assertEqual(result['nutrients']['kcal'], 60)
        self.assertIsNone(result['nutrients']['protein'])
        self.assertNotIn('labelIcon', result)

    def test_milk_does_not_turn_total_into_added(self):
        for fiber, grams in [(None, 4.5), (0, 4.8)]:
            for line in (None, 'od kojih šećeri 4,5 g', 'Total Sugars 4.5g',
                         'No added sugars 4.5 g', 'Dodani šećeri <4,5 g', 'Added Sugars 4.5%',
                         'Dodani šećeri 1 g', 'Dodani šećeri 4,5 g / 11 g'):
                with self.subTest(line=line, fiber=fiber):
                    label = scan(basis='100ml', carbs=grams, fiber=fiber, sugars=grams,
                                 addedSugars=grams, line=line, kcal=56, energy='236 kJ / 56 kcal')
                    self.assertEqual(label['basis'], '100ml')
                    self.assertEqual(label['nutrients']['sugars'], grams)
                    self.assertIsNone(label['nutrients']['addedSugars'])
                    self.assertEqual(label['nutrients']['fiber'], fiber)
                    self.assertEqual(label['nutrients']['kcal'], 56)
                    self.assertEqual(list(label['warnings']), ['addedSugars'])
                    self.assertEqual(comparison(label['nutrients'], label)[1], 'exact')

    def test_explicit_zero_equal_and_less(self):
        for grams, line in [(0, 'Dodani šećeri 0 g'), (2.5, 'od kojih dodani šećeri 2,5 g'),
                            (5, 'Includes 5g Added Sugars 10%')]:
            label = scan(carbs=5, sugars=5, addedSugars=grams, line=line)
            self.assertEqual(label['nutrients']['addedSugars'], grams)
            self.assertEqual(label['warnings'], {})
            self.assertEqual(label['addedSugarsLine'], line)
        self.assertFalse(scan(carbs=0, fiber=0)['warnings'])

    def test_us_portion_checks_before_scaling_and_fiber_is_removed_once(self):
        label = scan(basis={'quantity':40,'unit':'g'}, definition='total_including_fiber',
                     carbs=24, fiber=4, addedSugars=7, sugars=10, line='Includes 7g Added Sugars 14%',
                     energy='Calories 160', kcal=160, sodium=(120, 'Sodium 120mg 5%'))
        self.assertEqual(label['column']['addedSugars'], 7)
        n = label['nutrients']
        self.assertEqual((n['carbs'], n['fiber'], n['sugars'], n['addedSugars'], n['kcal']),
                         (60, 10, 25, 17.5, 400))
        self.assertEqual(comparison(n,label)[0]['carbs'], '50')
        self.assertEqual(label['micronutrients'], {'Natrij':{'unit':'mg','value':300}})

    def test_conflicts_isolate_failed_fields(self):
        label = scan(carbs=4, sugars=5, addedSugars=6, line='Dodani šećeri 6 g',
                     fat=1, saturatedFat=2, fiber=12, protein=3)
        self.assertEqual(set(label['warnings']), {'sugars','addedSugars','saturatedFat'})
        for key in label['warnings']:
            self.assertIsNone(label['nutrients'][key])
        self.assertEqual(label['nutrients']['fiber'], 12)
        self.assertEqual(label['nutrients']['protein'], 3)
        label = scan(definition='total_including_fiber', carbs=4, fiber=12)
        self.assertIsNone(label['nutrients']['fiber'])
        self.assertEqual(comparison(label['nutrients'],label)[1], 'unavailable')
        self.assertIsNone(scan(carbs=10,sugars=2,addedSugars=4,line='Added sugars 4g')['nutrients']['addedSugars'])

    def test_units_forms_and_conflicts(self):
        label = scan(kcal=250, energy='250 kJ', salt=(0.12,'Sol 0,12 g'),
                     sodium=(48,'Sol 0,12 g'), micros=[
                         ('Sodium','mg',48),('K','mg',1),('Potassium','mg',222),('Vitamin K','ug',10),
                         ('Vitamin A (RE)','ug',20),('Vitamin A (RAE)','ug',25),
                         ('Vitamin D2','IU',80),('Vitamin D3','ug',1),('Folic acid','ug',4),
                         ('Folat (DFE)','ug',5),('Calcium','mg',30),('Kalcij','mg',12)])
        self.assertIsNone(label['nutrients']['kcal'])
        m = label['micronutrients']
        self.assertEqual(set(m), {'Sol','Kalij','Vitamin K','Vitamin A (RE)','Vitamin A (RAE)',
                                  'Vitamin D2','Vitamin D3','Folna kiselina','Folat (DFE)'})
        self.assertEqual(m['Vitamin D2'], {'value':80,'unit':'IU'})
        self.assertEqual(m['Kalij']['value'], 222)
        self.assertEqual(m['Sol']['value'], 0.12)
        self.assertIn('micro:kalcij', label['warnings'])

    def test_reject_undetermined_basis_and_no_usable_reading(self):
        with self.assertRaises(DomainError):
            scan(basis=None, carbs=5)
        with self.assertRaises(DomainError):
            scan(kcal=250,energy='250 kJ',addedSugars=5)
        self.assertIsNone(scan(fat=0, protein=0.0001)['nutrients']['protein'])


class BeverageLabelTests(unittest.TestCase):
    def test_icon_requires_beverage_evidence_and_brand(self):
        for product, beverage, container, expected in [
            ('Monster Energy Ultra', 'energy_drink', 'can', 'monster'),
            ('MONSTER Mango Loco', 'energy_drink', None, 'monster'),
            ('Cookie Monster', None, None, None),
            ('Tuna', None, 'can', None),
            ('Monsterish', 'energy_drink', None, 'energycan'),
            (None, 'energy_drink', 'can', 'energycan'),
            (None, 'other', 'can', 'drinkcan'),
            (None, 'soft_drink', 'bottle', 'soda'),
            (None, None, None, None),
        ]:
            with self.subTest(product=product, beverage=beverage):
                result = scan(product=product, beverage=beverage, packaging=container,
                              basis='100ml', carbs=0, fiber=None)
                self.assertEqual(result.get('labelIcon'), expected)
                self.assertEqual(result.get('productName'), product)
                self.assertEqual(result['nutrients']['carbs'], 0)
                self.assertIsNone(result['nutrients']['fiber'])
