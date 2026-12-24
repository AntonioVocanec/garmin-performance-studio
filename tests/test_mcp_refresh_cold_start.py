import json
from datetime import date
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from test_mcp_refresh_scheduler import Clock
from studio_analytics.local_mcp_refresh import RefreshJob, Outcome
from studio_analytics.mcp_refresh_jobs import create
from pathlib import Path
from tempfile import TemporaryDirectory

class ColdStart(IsolatedAsyncioTestCase):
    def setUp(self):
        tmp=TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.clock=Clock(); self.calls=[]; self.owner=('archive','profile'); self.proven=None; self.hold=None
        self.core=SimpleNamespace(ARCHIVE_PATH=Path(tmp.name)/'synthetic.sqlite',iso_today=lambda:date(2026,12,24))
        self.mcp=SimpleNamespace(session=object(),tools=set(),current_scope=lambda:self.owner,current_producer=lambda:self.proven,guard=SimpleNamespace(blocked=lambda:self.hold))
        self.result='received'
        self.jobs=(RefreshJob('hill_score',600,self.hill),RefreshJob('daily_summary',600,self.summary),RefreshJob('heart_rate',600,self.heart))
        self.service=create(self.core,self.mcp,enabled=True,jobs=self.jobs)
        self.service.clock=lambda:self.clock.wall;self.service.monotonic=lambda:self.clock.mono;self.service.sleep=self.clock.sleep;self.service._next_local=0
    def hill(self):
        self.calls.append('hill_score');return Outcome('received' if self.proven==self.owner else 'blocked')
    def summary(self):
        self.calls.append('daily_summary')
        if self.result=='received':self.proven=self.owner
        return Outcome(self.result)
    def heart(self):
        self.calls.append('heart_rate');self.proven=self.owner;return Outcome('received')
    def seed(self,**kwargs):
        now=self.clock.wall
        states={'hill_score':('received',-120),'daily_summary':('received',-30),'heart_rate':('received',-10)};states.update(kwargs)
        self.service.path.write_text(json.dumps(dict(schema=1,savedAt=now-300,nextAt=now-1,manualAfter=now-1,jobs={k:dict(state=state,dueAt=now+offset,manualAfter=now+offset) for k,(state,offset) in states.items()})))
    async def test_cold_restart_overdue_hill_must_not_starve_daily(self):
        self.seed();self.assertEqual(await self.service.cycle(),3);self.assertEqual(self.calls,['daily_summary','hill_score','heart_rate'])
    async def test_warm_order_unchanged(self):
        self.seed();self.proven=self.owner;self.assertEqual(await self.service.cycle(),3);self.assertEqual(self.calls,['hill_score','daily_summary','heart_rate'])
    async def test_summary_retry_deadline_honored_other_daily_can_bind(self):
        self.seed(daily_summary=('blocked',900));self.assertEqual(await self.service.cycle(),2);self.assertEqual(self.calls,['heart_rate','hill_score'])
        self.assertEqual(json.loads(self.service.path.read_text())['jobs']['daily_summary']['state'],'blocked')
    async def test_unverified_optional_only_waits_not_marked_blocked(self):
        self.seed(daily_summary=('blocked',900),heart_rate=('failed',900));self.assertEqual(await self.service.cycle(),0);self.assertEqual(self.calls,[])
        self.assertEqual(json.loads(self.service.path.read_text())['jobs']['hill_score']['state'],'received')
    async def test_failed_identity_stops_all_other_reads(self):
        self.seed();self.result='blocked';self.assertEqual(await self.service.cycle(),1);self.assertEqual(self.calls,['daily_summary'])
    async def test_deferred_unverified_stops_before_hill(self):
        self.seed();self.result='deferred';self.assertEqual(await self.service.cycle(),1);self.assertEqual(self.calls,['daily_summary'])
    async def test_real_hold_blocks_without_any_dispatch(self):
        self.seed();self.hold=7200;self.assertEqual(await self.service.cycle(),0);self.assertEqual(self.calls,[])
