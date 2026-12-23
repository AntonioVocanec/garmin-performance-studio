"""Synthetic periodic max-metrics results; no network, profiles or private storage."""
from datetime import date
from hashlib import sha256
import unittest
from unittest.mock import patch
from studio_analytics.hill_sync import fetch_snapshot


class MetricOutcome(unittest.TestCase):
    day = date(2026, 3, 10)

    def fetch(self, response, at, previous=None, session="same"):
        def native(name,*args,**kwargs):
            if name=='get_hill_score':
                self.assertIs(kwargs.pop("_with_profile"),True)
                return dict(userProfilePK='synthetic',hillScoreDTOList=[dict(calendarDate=str(self.day),overallScore=20)]),sha256(b"synthetic").hexdigest()
            if name=='get_max_metrics_range':
                if isinstance(response,Exception): raise response
                self.assertIs(kwargs.pop("_with_profile"),True)
                return response,sha256(b"synthetic").hexdigest() if session=="same" else None
            if name=='get_activities_by_date':
                self.assertIs(kwargs.pop("_with_profile"),True)
                return [],sha256(b"synthetic").hexdigest()
            self.fail(name)
        with patch('studio_analytics.hill_sync.time.time',return_value=at):
            return fetch_snapshot(native,self.day,previous,lambda:None,lambda *_:None)

    def test_explicit_empty_is_a_successful_check_but_never_a_reading(self):
        old=self.fetch([dict(generic=dict(calendarDate='2026-03-09',vo2MaxValue=51))],1000)
        got=self.fetch([],2000,old)
        self.assertEqual((got['vo2LastAttempt'],got['vo2LastSuccess'],got['vo2Outcome']),(2000,2000,'empty'))
        self.assertIsNone(got['days'][-1]['vo2'])
        self.assertEqual(got['days'][-2]['vo2'],51)
        from studio_analytics import vo2_dated_archive as archive
        self.assertIn('VO\u2082 max',got['issues'])  # Actual producer label.
        with self.assertRaises(ValueError): archive.from_cached_hill(got)

    def test_failed_or_unrecognized_reply_keeps_last_success_not_attempt(self):
        old=self.fetch([dict(generic=dict(calendarDate=str(self.day),vo2MaxValue=51))],1000)
        for problem in (TimeoutError(),{},[None]):
            got=self.fetch(problem,2000,old)
            self.assertEqual((got['vo2LastAttempt'],got['vo2LastSuccess'],got['vo2Outcome']),(2000,1000,'unavailable'))
            self.assertIsNone(got['vo2Checked'])  # Not reusable as a successful dated read.
            self.assertEqual(got['days'][-1]['vo2'],51)

    def test_last_success_not_borrowed_from_snapshot_of_another_account(self):
        got=self.fetch([],2000)
        old=dict(got, account='f'*64, vo2LastSuccess=2000)
        gone=self.fetch(TimeoutError(),3000,old)
        self.assertIsNone(gone['vo2LastSuccess'])

    def test_empty_without_verified_session_is_not_attributed_to_any_profile(self):
        got=self.fetch([],2000,session=None)
        self.assertEqual(got['vo2Outcome'],'unavailable')
        self.assertIsNone(got['vo2LastSuccess'])
