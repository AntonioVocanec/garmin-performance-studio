from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from studio_analytics import vo2_dated_archive as a

class Archive(unittest.TestCase):
    def setUp(self):
        self.tmp=TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.p=Path(self.tmp.name)/'synthetic.json'
        self.kw=dict(start='2026-03-01',end='2026-03-28')
        self.mk=lambda d,v,**rest: dict(generic=dict(calendarDate=d,vo2MaxPreciseValue=v,**rest))
    def native(self,*rows):
        return a.from_native(list(rows),requested_sport='running',aggregation='daily',**self.kw)
    def mcp(self,*rows):
        return a.from_mcp(dict(start_date=self.kw['start'],end_date=self.kw['end'],sport='running',trend=list(rows)),**self.kw)
    def test_native_keeps_actual_dates_not_cycling_future_or_carry(self):
        r=self.native(self.mk('2026-03-02',58.3,vo2MaxValue=58),self.mk('2026-03-06',58.3,vo2MaxValue=58),self.mk('2026-03-03',66,carried_forward=True),self.mk('2026-02-28',90),self.mk('2026-03-31',74),self.mk('2026-03-08',87,sport='cycling'),{'cycling':{'calendarDate':'2026-03-07','vo2MaxValue':74}})
        self.assertEqual([(i['date'],i['value'],i['watchValue']) for i in r],[('2026-03-02',58.3,58),('2026-03-06',58.3,58)])
        self.assertTrue(all(i['scope']=='account-sport' and i['sourceDate']==i['date'] for i in r))
    def test_rejects_bad_request_bounds_sport_and_shape(self):
        for bad in [dict(requested_sport='cycling',aggregation='daily'),dict(requested_sport='running',aggregation='weekly')]:
            with self.assertRaises(ValueError): a.from_native([],**self.kw,**bad)
        with self.assertRaises(ValueError): a.from_native([],start='2025-01-01',end='2026-03-01',requested_sport='running',aggregation='daily')
        with self.assertRaises(ValueError):a.from_mcp({'sport':'running','trend':[]},**self.kw)
    def test_mcp_keeps_only_uncarried_running_get_max_metrics(self):
        p={'date':'2026-03-02','source':'get_max_metrics','vo2_max':56}
        rows=self.mcp(p,dict(p,date='2026-03-03',carried_forward=True),dict(p,date='2026-03-04',source='get_training_status'),dict(p,date='2026-03-05',source_date='2026-02-01'),dict(p,date='2026-03-06',sport='cycling'))
        self.assertEqual(len(rows),1);self.assertEqual(rows[0]['date'],p['date'])
        self.assertNotIn('device',rows[0]);self.assertIsNone(rows[0]['watchValue'])
    def test_empty_missing_and_calendar_window(self):
        self.assertEqual(a.read_window(self.p,'2026-03-29',7,today='2026-03-28')['dataDays'],0)
        self.assertFalse(self.p.exists())
        self.assertEqual(a.store(self.p,self.native(self.mk('2026-03-21',56),self.mk('2026-03-22',56.25),self.mk('2026-03-28',57))),3)
        v=a.read_window(self.p,'2026-03-28',7,today='2026-03-28')
        self.assertEqual(v['windowStart'],'2026-03-22');self.assertEqual(v['dataDays'],2)
        self.assertEqual([r['value'] for r in v['history']],[56.25,None,None,None,None,None,57])
    def test_refuses_conflicts_and_corruption_idempotently(self):
        x=self.native(self.mk('2026-03-22',56.25,vo2MaxValue=56));a.store(self.p,x)
        old=self.p.read_bytes();self.assertEqual(a.store(self.p,x),0)
        with self.assertRaises(ValueError): a.store(self.p,self.native(self.mk('2026-03-22',57)))
        self.assertEqual(self.p.read_bytes(),old)
        self.p.write_text('{}')
        with self.assertRaises(ValueError):a.store(self.p,x)
        self.assertEqual(self.p.read_text(),'{}')
    def test_literal_zero_boolean_infinity_and_missing_invalid(self):
        for raw in [0,None,False,-1,125,float('nan'),float('inf')]:
            self.assertEqual(self.native(self.mk('2026-03-25',raw)),[])
    def test_365_requires_five_disjoint_chunks_and_no_overlap(self):
        self.assertEqual(list(a.chunks('2025-12-20','2026-12-19')),
            [('2025-12-20','2026-03-19'),('2026-03-20','2026-06-17'),('2026-06-18','2026-09-15'),('2026-09-16','2026-12-14'),('2026-12-15','2026-12-19')])
    def test_mcp_and_native_preserve_watch_and_no_unknown_fields(self):
        p={'date':'2026-03-22','source':'get_max_metrics','vo2_max':56.25}
        a.store(self.p,self.mcp(p));x=self.native(self.mk('2026-03-22',56.25,vo2MaxValue=56))
        self.assertEqual(a.store(self.p,x),1)
        self.assertEqual(a.store(self.p,self.mcp(p)),0)
        self.assertEqual(a.read_window(self.p,'2026-03-28',7,today='2026-03-28')['watchValue'],56)


    def test_existing_hill_cache_import_is_native_date_verified_without_devices(self):
        from datetime import date,timedelta
        start=date(2026,1,1);rows=[dict(date=str(start+timedelta(days=i)),vo2=58.25 if i==12 else None) for i in range(90)]
        snap=dict(version=2,start=rows[0]['date'],end=rows[-1]['date'],issues=[],days=rows)
        observed=a.from_cached_hill(snap);self.assertEqual(len(observed),1)
        self.assertEqual(observed[0]['sourceDate'],rows[12]['date']);self.assertIsNone(observed[0]['watchValue'])
        with self.assertRaises(ValueError):a.from_cached_hill(dict(snap,issues=['VO2 max']))
        with self.assertRaises(ValueError):a.from_cached_hill(dict(snap,days=rows[::-1]))
