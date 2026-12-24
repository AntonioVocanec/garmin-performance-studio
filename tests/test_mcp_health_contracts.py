"""Synthetic exact health fields; no provider call or production writes."""
from datetime import date
from unittest import TestCase
from studio_analytics import mcp_health_contracts as contracts
from studio_analytics import daily_source_api as adapter
from hashlib import sha256

DAY='2025-10-26'
OWNER=('0'*64,sha256(b'301').hexdigest())

class StrictHealthContractTests(TestCase):
    def baseline(self, **kw):
        return {'calendarDate':DAY,'userProfileId':301,**kw}

    def test_explicit_summary_units_and_no_alias(self):
        row=adapter.mcp_summary_row(self.baseline(hydration={'consumedInMl':0,'goalInMl':2300},
            respiration={'avgValue':13.5},avgWakingRespirationValue=18),DAY,OWNER)
        self.assertEqual(row['hydration'],{'consumedInMl':0,'goalInMl':2300})
        self.assertEqual(row['respiration'],{'avgValue':13.5})
        row=adapter.mcp_summary_row(self.baseline(avgWakingRespirationValue=18,
            hydrationMl=2000,goalInMl=2000),DAY,OWNER)
        self.assertNotIn('hydration',row); self.assertNotIn('respiration',row)

    def test_unverified_owner_date_nested_date_and_non_numeric(self):
        for raw in ({**self.baseline(),'calendarDate':'2025-10-25'},
                    {**self.baseline(),'userProfileId':302}):
            with self.assertRaises(ValueError):
                adapter.mcp_summary_row(raw,DAY,OWNER)
        row=adapter.mcp_summary_row(self.baseline(hydration={'calendarDate':'2025-10-25',
            'consumedInMl':1000,'goalInMl':2000},respiration={'avgValue':True}),DAY,OWNER)
        self.assertNotIn('hydration',row); self.assertNotIn('respiration',row)
        self.assertEqual(contracts.summary_health({'hydration':{'consumedInMl':100}},DAY),{})

    def test_nested_explicit_other_owner_refuses_only_affected_fields(self):
        row=adapter.mcp_summary_row(self.baseline(hydration={'userProfileId':302,'consumedInMl':1000},
            respiration={'userProfileId':301,'avgValue':13}),DAY,OWNER)
        self.assertNotIn('hydration',row); self.assertEqual(row['respiration'],{'avgValue':13})
        self.assertEqual(contracts.raw_hrv_fields({'hrvSummary':{'calendarDate':DAY,'weeklyAvg':50,
            'userProfilePK':302}},DAY,OWNER),{})

    def test_stress_explicit_duration_zero_and_invalid(self):
        self.assertEqual(contracts.stress_duration(self.baseline(restStressDuration=0),DAY),0)
        self.assertEqual(contracts.stress_duration(self.baseline(restStressDuration=950),DAY),950)
        for invalid in (-1,999999,float('nan'),True,'100',None):
            self.assertIsNone(contracts.stress_duration(self.baseline(restStressDuration=invalid),DAY))
        self.assertIsNone(contracts.stress_duration(self.baseline(stressValuesArray=[[1,4]],restStressCount=15),DAY))
        self.assertIsNone(contracts.stress_duration({'restStressDuration':20},DAY))

    def test_hrv_source_date_not_requested_date_or_sleep_alias(self):
        self.assertEqual(contracts.raw_hrv_fields({'date':DAY,'weekly_avg_hrv_ms':53},DAY),{})
        for raw in ({'hrvSummary':{'weeklyAvg':53}}, {'hrvSummary':{'calendarDate':'2025-10-25','weeklyAvg':53}},
                    {'calendarDate':'2025-10-25','hrvSummary':{'calendarDate':DAY,'weeklyAvg':53}}):
            self.assertEqual(contracts.raw_hrv_fields(raw,DAY),{})
        self.assertEqual(contracts.raw_hrv_fields({'hrvSummary':{'calendarDate':DAY,'weeklyAvg':53,
            'lastNightAvg':59}},DAY),{'hrvWeeklyAvg':53,'hrvLastNight':59})
        self.assertEqual(contracts.raw_hrv_fields({'hrvSummary':{'calendarDate':DAY,'weeklyAvg':0,
            'lastNightAvg':True}},DAY),{})
