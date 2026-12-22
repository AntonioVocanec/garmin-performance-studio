import sqlite3
import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import patch
from types import SimpleNamespace

from pydantic import ValidationError

from nutrition.migrations import MIGRATIONS
from nutrition.repository import DomainError
from nutrition.service import NutritionService
from nutrition.supplement_ai import Transcription, review_label
from nutrition.supplement_models import Declaration, Package
from nutrition.supplements import SupplementService, daily_supplements, supplement_macros, taken_for_trends


def label(**values):
    return dict(name='QA', brand='', unit='capsule', servingSize='2', basis='serving',
                ingredients=[dict(name='Omega-3', amount='100', unit='mg')]) | values


class SupplementMacros(unittest.TestCase):
    def test_old_declaration_and_optional_decimal_bounds(self):
        old = label()
        original = Declaration(**old).model_dump()
        self.assertNotIn('kcal', original)
        self.assertEqual(original, Declaration(**old, kcal=None, fat=None).model_dump())
        self.assertEqual('0', Declaration(**old, fat='0').model_dump(mode='json')['fat'])
        for value in ('-1', 'Infinity', '1.0000001', '1000000000000'):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                Declaration(**old, kcal=value)

    def test_confirmed_doses_only_known_zero_no_inference_or_double_count(self):
        def dose(status, **values):
            return dict(status=status, quantity='1', bottle={'declaration': label(**values)},
                        ingredients=[dict(name='Fat', amount='4', unit='g')])

        items = [dose('planned', fat='1'), dose('skipped', kcal='9'),
                 dose('voided', fat='1'), dose('taken')]
        self.assertEqual(supplement_macros(items), {})
        items.append(dose('taken', kcal=None, fat='0'))
        self.assertEqual(supplement_macros(items), {'fat': Decimal('0')})
        items.extend([dose('taken', kcal='0.000001', fat='2'), dose('taken', kcal='0.000001')])
        self.assertEqual(supplement_macros(items), {'kcal': Decimal('0.000001'), 'fat': Decimal('1')})

    def test_all_bases(self):
        for basis, unit, fat in [('serving', 'capsule', '3.75'), ('unit', 'tablet', '7.5'),
                                 ('100g', 'g', '0.075'), ('100ml', 'ml', '0.075')]:
            with self.subTest(basis=basis):
                item = dict(status='taken', quantity='1.5', bottle={'declaration':
                            label(unit=unit, basis=basis, fat='5', kcal='0')})
                self.assertEqual(supplement_macros([item]), {'fat': Decimal(fat), 'kcal': Decimal(0)})

    def test_frozen_declaration_matches_trends_after_edit_and_undo(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        with db:
            db.execute('PRAGMA foreign_keys=ON')
            for migration in MIGRATIONS.values():
                migration(db)
        day = date(2026, 12, 21)
        service = SupplementService(NutritionService(lambda: db, lambda: day))
        old = Package(declaration=label()).model_dump()
        saved = service.save_package('legacy', old, {})
        replay = Package(declaration=label(fat=None, kcal=None)).model_dump()
        self.assertEqual(service.save_package('legacy', replay, {}), saved)
        data = Package(declaration=label(kcal='12', fat='1.5')).model_dump()
        with self.assertRaises(DomainError):
            service.save_package('legacy', data, {})
        bottle = service.save_package('create', data, {'label': b'qa'})['bottle']
        body = dict(day=day, bottleId=bottle['id'], meal='lunch', quantity='1',
                    expectedDeclarationId=bottle['declarationId'])
        dose = service.log('dose', body)['dose']
        self.assertEqual(service.log('dose', body)['dose'], dose)
        edit = Package(declaration=label(kcal='16', fat='1.5')).model_dump()
        updated = service.save_package('edit', dict(edit, expectedDeclarationId=bottle['declarationId']),
                                       {}, bottle['id'])['bottle']
        self.assertFalse(updated['hasLabel'])

        def check(expected):
            self.assertEqual(supplement_macros(daily_supplements(db, day)), expected)
            self.assertEqual(supplement_macros(taken_for_trends(db, str(day), str(day)).get(str(day), [])), expected)

        check({'kcal': Decimal('6'), 'fat': Decimal('0.75')})
        changed = service.change_dose('more', dose['id'], dict(quantity='2', expectedRevision=dose['revision']))
        check({'kcal': Decimal('12'), 'fat': Decimal('1.5')})
        service.change_dose('undo', dose['id'], dict(expectedRevision=changed['dose']['revision']))
        check({})

    def test_ai_requires_consistent_explicit_values_for_same_basis(self):
        schema = Transcription.model_json_schema()
        self.assertEqual(set(schema['required']), set(schema['properties']))
        initial = Transcription(**label(kcal='10,5', fat='0'), needsReview=[])
        core = SimpleNamespace(OPENAI_API_KEY='qa', ENV={})
        for changes, expected in [({}, ('10.5', '0')), ({'kcal': '10'}, (None, '0')),
                                  ({'unit': None}, (None, None)),
                                  ({'basis': 'unit'}, (None, None)), ({'servingSize': '3'}, (None, None)),
                                  ({'fat': None}, ('10.5', None)), ({'fat': '<1'}, ('10.5', None)),
                                  (None, (None, None))]:
            second = (DomainError('QA') if changes is None else
                      Transcription(**(label(kcal='10.5', fat='0') | changes), needsReview=[]))
            with self.subTest(changes=changes), \
                    patch('nutrition.supplement_ai.model_photo', side_effect=lambda image: image), \
                    patch('nutrition.supplement_ai.budgeted_analysis', side_effect=lambda *args: args[-1]()), \
                    patch('nutrition.supplement_ai.request_image', side_effect=[initial, second]):
                response = review_label(core, None, 'qa', b'a', b'b')
                draft = response['draft']
                self.assertEqual((draft['kcal'], draft['fat']), expected)
                self.assertEqual(bool(draft['needsReview']), None in expected)
