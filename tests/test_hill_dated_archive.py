import unittest,tempfile,json
from pathlib import Path
from studio_analytics import hill_dated_archive as h

class HillArchive(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory();self.addCleanup(self.t.cleanup)
        self.p=Path(self.t.name)/'synthetic-hill.json'
        self.kw=dict(start='2026-03-01',end='2026-03-28')
    def m(self,rows,**k):
        return h.from_mcp(dict(start_date=k.get('start_date',self.kw['start']),end_date=self.kw['end'],daily_scores=rows),**self.kw)
    def test_only_dated_rows_preserved_null_means_unknown(self):
        rows=self.m([dict(date='2026-03-05',overall=0,strength=None,endurance=13),dict(date='2026-03-08',overall=47,strength=12),dict(date='2026-03-11',overall=50,carried_forward=True),dict(date='2026-03-14'),dict(date='2027-01-01',overall=67)])
        self.assertEqual(len(rows),2)
        self.assertEqual(h.store(self.p,rows),2)
        self.assertEqual(h.store(self.p,rows),0)
        view=h.read_window(self.p,'2026-03-28')
        self.assertEqual(view['scoreDays'],2);self.assertEqual(len(view['days']),365)
        r=next(d for d in view['days'] if d['date']=='2026-03-05')
        self.assertEqual((r['score'],r['strength'],r['endurance'],r['vo2']),(0,None,13,None))
    def test_rejects_mismatched_response_and_invalid_fields(self):
        with self.assertRaises(ValueError):self.m([],start_date='2026-03-02')
        with self.assertRaises(ValueError):h.from_mcp({'weekly_scores':[]},**self.kw)
        for value in (True,101,-1,50.5,float('nan')):
            with self.assertRaises(ValueError):self.m([dict(date='2026-03-04',overall=value)])
    def test_conflicts_preserve_archive(self):
        merge=lambda score:h.store(self.p,self.m([dict(date='2026-03-05',overall=score)]))
        merge(47);old=self.p.read_bytes()
        with self.assertRaises(ValueError):merge(54)
        self.assertEqual(self.p.read_bytes(),old)
    def test_cache_range_no_implicit_device(self):
        from datetime import date,timedelta
        start=date(2026,1,1);rows=[dict(date=str(start+timedelta(days=i)),score=i if i<89 else None) for i in range(90)]
        snap=dict(version=2,start=rows[0]['date'],end=rows[-1]['date'],days=rows)
        observed=h.from_cached_hill(snap);self.assertEqual(len(observed),89)
        self.assertTrue(all(r['scope']=='account' for r in observed))
        with self.assertRaises(ValueError):h.from_cached_hill(dict(snap,days=rows[1:]))
    def test_absence_does_not_create_archive_and_vo2_is_independent(self):
        result=h.read_window(self.p,'2026-03-28',[{'date':'2026-03-01','value':57.2}]);self.assertFalse(self.p.exists())
        self.assertFalse(result['initialized']);self.assertEqual(result['scoreDays'],0)
        self.assertEqual(sum(r['vo2'] is not None for r in result['days']),1)

    def test_bulk_bound_matches_verified_interval(self):
        def read(end):
            return h.from_mcp(dict(start_date='2025-12-20',end_date=end,daily_scores=[]),start='2025-12-20',end=end)
        self.assertEqual(read('2026-09-20'),[])
        with self.assertRaises(ValueError):read('2026-09-21')
