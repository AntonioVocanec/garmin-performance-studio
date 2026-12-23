import unittest
import test_diary_implicit_supplements as fixture

class StockInvalidationTests(unittest.TestCase):
    def setUp(self):
        ref=fixture.ImplicitFoodReopenTests('runTest')
        ref.setUp()
        self.addCleanup(ref.doCleanups)
        self.r=ref

    def test_existing_reverse_result_notifies_only_on_actual_stock_change(self):
        r=self.r
        added=r.entry('plain-entry')
        self.assertNotIn('supplementStockChanged',added)
        r.close()
        undo=r.n.reverse('undo',added['operationId'])
        self.assertIs(undo.get('supplementStockChanged'),True)
        self.assertEqual(r.n.reverse('undo',added['operationId']),undo)
        self.assertEqual(r.state()[1],'9')
        r.close()
        r.s.stock('count',r.b['id'],dict(mode='set',quantity=20))
        after_count=r.entry('reopen-after-count')
        self.assertEqual(r.state(),(False,'20',r.open_doses,1))
        self.assertNotIn('supplementStockChanged',after_count)

    def test_composite_clear_propagates_only_the_completed_transaction(self):
        r=self.r
        first,second=r.entry('one'),r.entry('two')
        r.close()
        expected={first['entryId']:0,second['entryId']:0}
        clear=r.n.clear_meal('clear',r.day,'dinner',expected)
        self.assertIs(clear.get('supplementStockChanged'),True)
        self.assertEqual(r.n.clear_meal('clear',r.day,'dinner',expected),clear)
        self.assertEqual(r.state(),(False,'9',r.open_doses,0))
