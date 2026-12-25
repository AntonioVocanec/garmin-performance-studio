from unittest import TestCase
from garmin_mcp_source import _confirmed_empty

class BodyCompositionBoundedEmptyTests(TestCase):
    def test_exact_canonical_body_ranges_only(self):
        for start,end in [('2026-12-12','2026-12-25'),('2026-01-01','2026-12-25'),('2026-12-25','2026-12-25')]:
            args={'start_date':start,'end_date':end};raw=f'No body composition data found between {start} and {end}'
            result=_confirmed_empty('get_body_composition',args,raw,bound=True,is_error=False)
            self.assertTrue(result['_studioConfirmedEmpty']);self.assertEqual(result['requestedStart'],start)
            for wrong in ('Error retrieving body composition: 429',raw+'.'):
                self.assertIsNone(_confirmed_empty('get_body_composition',args,wrong,bound=True,is_error=False))
            self.assertIsNone(_confirmed_empty('get_body_composition',args,raw,bound=True,is_error=True))
        args={'start_date':'2025-12-25','end_date':'2026-12-25'}
        self.assertIsNone(_confirmed_empty('get_body_composition',args,'No body composition data found between 2025-12-25 and 2026-12-25',bound=True,is_error=False))
