"""Offline search-label regressions against the pinned Matvaretabellen catalogue."""
import unittest
from nutrition.providers import matvaretabellen as n


class NorwayLabelScope(unittest.TestCase):
    def hits(self, query):
        return {r['sourceId'] for r in n.search(query)}

    def test_sugar_free_is_not_without_added_sugar_or_free_of_gluten(self):
        for q in ('sugar free', 'sugar-free', 'bez \u0161e\u0107era', 'without sugar'):
            self.assertEqual(self.hits(q), {'13.065','09.124'}, q)
        self.assertEqual(self.hits('no sugar'),{'05.034'})
        self.assertFalse(self.hits('organic gluten free sugar free'))
        self.assertFalse(self.hits('corn flakes without sugar'))

    def test_precisely_scoped_without_added_sugar(self):
        for q in ('bez dodanog \u0161e\u0107era', 'bez dodanih \u0161e\u0107era',
                  'no added sugar', 'no sugar added', 'without added sugar'):
            hits=self.hits(q)
            self.assertTrue({'05.531','01.280','06.803'} <= hits, q)
            self.assertNotIn('13.065',hits,q)
        self.assertEqual(self.hits('gluten free corn flakes without added sugar'),{'05.531'})
        self.assertEqual(self.hits('mlijeko bez dodanog \u0161e\u0107era'),{'01.280'})
        self.assertEqual(self.hits('dairy vanilla without added sugar'), {'01.315','01.325'})

    def test_added_sugar_cannot_match_no_added_sugar(self):
        for q in ('milk added sugar','milk with added sugar','mlijeko s dodanim \u0161e\u0107erom'):
            self.assertEqual(self.hits(q),{'09.008'},q)
        self.assertFalse(self.hits('chocolate added sugar'))
        self.assertFalse(self.hits('milk with added sugar no added sugar'))

    def test_empty_stays_empty_even_for_compound_restrictions_and_brands(self):
        for q in ('K Plus mlijeko bez dodanih \u0161e\u0107era','mlijeko 3,5% bez dodanog secera',
                  'banana smoothie with added sugar','Nutella bez secera','Lino Lada duo',
                  'unsalted butter 14%','K Plus maslac','K Plus tuna 4006381333931'):
            self.assertFalse(self.hits(q),q)
        self.assertEqual(self.hits('mlijeko 1% lactose free'),{'01.215'})
        self.assertEqual(self.hits('raw chicken fillet'),{'03.205'})

    def test_existing_primary_regressions_and_real_nutrient_semantics(self):
        for q,first in [('mlijeko 0,10%','01.237'),('kuhana bijela ri\u017ea','05.289'),
                        ('kuhano jaje','02.026'),('med','09.003'),('sol','12.022')]:
            self.assertEqual(n.search(q)[0]['sourceId'],first,q)
        # Native labels and original composition stay intact; the search must
        # not derive source claims by equating zero added sugar with zero sugar.
        from decimal import Decimal
        for key,sugars in [('05.531','0.3'),('01.280','4.5'),('06.803','8.4')]:
            f=n.draft(key)
            self.assertEqual((f.nutrients.sugars,f.nutrients.addedSugars),(Decimal(sugars),Decimal(0)))
            self.assertEqual((f.unit,f.gramsPerUnit,f.nutritionData.basis),('g',None,'100g'))
            self.assertEqual((f.nutritionData.matvaretabellen.foodId,f.nutritionData.matvaretabellen.release),(key,'2026'))


    def test_unapproved_snapshot_does_not_replace_pinned_catalog(self):
        import gzip
        from tempfile import TemporaryDirectory
        from pathlib import Path
        from unittest.mock import patch
        with TemporaryDirectory() as td:
            p=Path(td)
            (p/'foods.en.json.gz').write_bytes(gzip.compress(b'{"locale":"en","foods":[]}'))
            with patch.object(n,'DATA',p):
                with self.assertRaisesRegex(n.DomainError,'Lokalna tablica'):
                    n._document('foods')
        self.assertEqual(len(n.catalogue()[0]),2121)
