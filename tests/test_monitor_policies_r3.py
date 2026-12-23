"""Synthetic local status at midnight, profile configuration vs a dated measurement."""
from datetime import datetime, timezone
from unittest import TestCase
from unittest.mock import patch
import studio_diagnostics as diag
import server
import test_freshness as fixtures

class NonDailyFreshness(TestCase):
    def test_hr_zones_use_their_source_lifetime_not_calendar_midnight(self):
        fixture=fixtures.FreshnessTests(); fixture.setUp(); self.addCleanup(fixture.doCleanups)
        fixture.core._source_ttl=server._source_ttl
        class Clock(datetime):
            value=datetime(2026,12,23,0,0,1,tzinfo=timezone.utc)
            @classmethod
            def now(cls,tz=None):return cls.value.astimezone(tz)
        stamp='2026-12-22T23:59:59+00:00'
        with patch.object(diag,'datetime',Clock):
            diag.observe_sources({s:dict(ok=True,count=1,fetchedAt=stamp) for s in ('heartRateZones','steps')},1)
            initial=diag.freshness(fixture.core,fixture.state)
            self.assertEqual(initial['heartRateZones']['state'],'ok')
            self.assertEqual(initial['steps']['state'],'stale')
            Clock.value=datetime(2026,12,23,0,59,59,tzinfo=timezone.utc)
            expired=diag.freshness(fixture.core,fixture.state)
            self.assertEqual(expired['heartRateZones']['state'],'stale')
            self.assertEqual(expired['heartRateZones']['lastSuccess'],stamp)
