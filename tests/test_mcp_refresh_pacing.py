import asyncio
import json
from pathlib import Path
import tempfile
from threading import RLock,local
from types import SimpleNamespace
import unittest

from studio_analytics.local_mcp_refresh import ServerRefresh, RefreshJob, Outcome, CHECK_INTERVAL
from studio_analytics.mcp_refresh_jobs import FAST_SINGLE_READS, PROFILE_SINGLE_READS, COMPANION_SINGLE_READS, _pacing_snapshot

KEYS=sorted(FAST_SINGLE_READS|{'recent_activity','vo2max'})
class Clock:
    def __init__(self):self.wall=1800000000.;self.mono=0.
    def advance(self,seconds):self.wall+=seconds;self.mono+=seconds
    async def sleep(self,seconds):self.advance(seconds);await asyncio.sleep(0)

class Pace(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.root=Path(d.name);self.clock=Clock();self.calls=[]
        self.generation=1;self.owner=('a'*64,'b'*64);self.total=0;self.clear=True
        self.local=local();self.mode={}
    def snapshot(self,reset=False):
        if reset:self.local.mark=False
        if not self.clear or not self.owner:return None
        return self.generation,self.owner,self.total,getattr(self.local,'mark',False)
    def job(self,key):
        def run():
            self.calls.append((key,self.clock.mono))
            mode=self.mode.get(key,'ordinary')
            if mode=='noop':
                return Outcome('empty')
            self.clock.advance(1.)
            self.total+=2 if mode=='fanout' else 1
            self.local.mark=(mode!='unattributed')
            if mode=='new_owner':self.owner=('a'*64,'c'*64)
            if mode=='new_gen':self.generation+=1
            if mode=='429':
                self.clear=False
                from garmin_mcp_source import SourceLimited
                raise SourceLimited()
            if mode=='blocked':
                self.clear=False;return Outcome('blocked',7200)
            if mode=='cold':self.owner=('a'*64,'b'*64)
            if mode=='deferred':return Outcome('deferred')
            return Outcome('received',single_read=key in ('recent_activity','endurance_score') and mode=='ordinary')
        # Preserve actual constraints on the activity manual interval and zones.
        return RefreshJob(key,21600 if key=='running_hr_zones' else 600,run,
                         retry=600 if key=='recent_activity' else 1800,
                         manual_interval=337.5 if key=='recent_activity' else 60)
    def service(self,keys=KEYS,*,fast=True,name='state',initial=0,available=None):
        return ServerRefresh(self.root/(name+'.json'),tuple(self.job(x) for x in keys),enabled=True,
            available=available or (lambda:self.clear),
            clock=lambda:self.clock.wall,monotonic=lambda:self.clock.mono,sleep=self.clock.sleep,
            initial_delay=initial,fast_keys=set(keys)&(FAST_SINGLE_READS|PROFILE_SINGLE_READS|COMPANION_SINGLE_READS) if fast else (),
            pacing_snapshot=self.snapshot if fast else None)
    def reset_clock(self):
        self.clock=Clock();self.calls=[];self.total=0
    async def test_full_warm_baseline_and_candidate_same_calls(self):
        self.assertEqual(len(KEYS),14)
        base=self.service(fast=False,name='base')
        self.assertEqual(await base.cycle(),14)
        baseline=self.clock.mono;baseline_calls=[k for k,t in self.calls]
        self.assertEqual(baseline,391);self.assertEqual(self.total,14)
        self.reset_clock();fast=self.service(name='candidate')
        self.assertEqual(await fast.cycle(),14)
        self.assertEqual([k for k,t in self.calls],baseline_calls);self.assertEqual(self.total,14)
        duration=self.clock.mono
        self.assertEqual(duration,91)
        for (k,t),(_,next_t) in zip(self.calls,self.calls[1:]):
            self.assertEqual(next_t-t,5 if k in FAST_SINGLE_READS or k=='recent_activity' else 30)
        print(f"SIMULATED all 14, each one-second runtime: before {baseline:.0f}s, after {duration:.0f}s, 14 logical admissions both")
    async def test_cold_binding_retains_default_then_fast(self):
        self.owner=None;self.mode['daily_summary']='cold'
        fast=self.service()
        self.assertEqual(await fast.cycle(),14)
        self.assertEqual(self.calls[1][1],30)
        self.assertEqual(self.clock.mono,116)
        print("SIMULATED 14 including first unbound profile stage: 116s")
    async def test_noop_does_not_count_or_delay_another_provider(self):
        self.mode.update(prior_summary='noop',recent_activity='noop')
        fast=self.service()
        self.assertEqual(await fast.cycle(),14);self.assertEqual(self.total,12)
        i=KEYS.index('prior_summary');self.assertEqual(self.calls[i][1],self.calls[i+1][1])
        i=KEYS.index('recent_activity');self.assertEqual(self.calls[i][1],self.calls[i+1][1])
        self.assertEqual(self.clock.mono,81)
        print("SIMULATED 14 slots, 12 actual admissions (prior already final; activity no slot): 81s")
    async def test_only_confirmed_catalogue_daily_endurance_and_pinned_profile_reads_are_fast(self):
        simple=PROFILE_SINGLE_READS|COMPANION_SINGLE_READS|{'recent_activity','endurance_score'}
        for key in sorted(simple|{'profile_records','profile_race','training_status_load','vo2max'}):
            with self.subTest(key=key):
                self.reset_clock()
                job=self.service([key,'zz_after'],name=key)
                self.assertEqual(await job.cycle(),2)
                self.assertEqual(self.calls[1][1],5 if key in simple else 30)
        for key in ('recent_activity','endurance_score'):
            self.reset_clock()
            self.mode[key]='legacy'
            job=self.service([key,'zz_after'],name='legacy-'+key)
            self.assertEqual(await job.cycle(),2)
            self.assertEqual(self.calls[1][1],30)
    async def test_unattributed_marker_fanout_deferred_and_generation_use_default(self):
        keys=['daily_summary','heart_rate']
        for mode in ('fanout','unattributed','new_gen','new_owner','deferred'):
            with self.subTest(mode=mode):
                self.reset_clock();self.mode['daily_summary']=mode
                fast=self.service(keys,name=mode)
                self.assertEqual(await fast.cycle(),2)
                self.assertEqual(self.calls[1][1],30)
    async def test_429_or_blocked_holds_and_no_manual_bypass(self):
        keys=['daily_summary','heart_rate']
        for mode in ('429','blocked'):
            self.reset_clock();self.clear=True;self.mode['daily_summary']=mode
            fast=self.service(keys,name=mode)
            self.assertEqual(await fast.cycle(),1)
            self.assertEqual(self.total,1)
            self.assertFalse(fast.request_refresh())
            self.clock.advance(600)
            self.assertEqual(await fast.cycle(),0)
            restart=self.service(keys,name=mode,initial=0)
            self.assertEqual(await restart.cycle(),0)
            self.assertEqual(len(self.calls),1)
    async def test_reconnect_after_first_guard_preserves_spacing_and_no_more_calls(self):
        reconnect=asyncio.Event();keys=['daily_summary','heart_rate']
        original=self.job
        def factory(k):
            j=original(k)
            if k=='daily_summary':
                def run():
                    result=j.run();reconnect.set();return result
                return RefreshJob(k,600,run)
            return j
        self.job=factory
        fast=self.service(keys)
        self.assertEqual(await fast.cycle(reconnect),1)
        self.assertEqual(self.total,1)
    async def test_manual_reset_and_restart_same_durable_schema(self):
        keys=['daily_summary','heart_rate','recent_activity','vo2max','weight']
        base=self.service(keys,fast=False)
        self.assertEqual(await base.cycle(),5)
        preserved=json.loads((self.root/'state.json').read_text())
        self.assertEqual(set(preserved),{'schema','savedAt','nextAt','manualAfter','jobs'})
        self.clock.advance(420-self.clock.mono)
        fast=self.service(keys,initial=600)
        self.assertEqual(await fast.cycle(),0)
        self.assertTrue(fast.request_refresh());self.assertFalse(fast.request_refresh())
        self.assertEqual(await fast.cycle(),5)
        self.assertEqual(self.calls[5][1],420)
        self.clock.advance(600-self.clock.mono)
        self.assertEqual(await fast.cycle(),0) # old timer cancelled
        self.clock.advance(1020-self.clock.mono)
        self.assertEqual(await fast.cycle(),5)
        # New package admitted at 1020; the existing completion-based
        # per-source TTL requires its first one-second job's due time 1021.
        self.assertEqual(self.calls[10][1],1021)
        back=self.service(keys,fast=False,initial=600)
        self.assertEqual(await back.cycle(),0) # startup quiet preserved on rollback
        new=json.loads((self.root/'state.json').read_text())
        self.assertEqual(set(new),set(preserved))
        for job in new['jobs'].values():self.assertEqual(set(job),{'state','dueAt','manualAfter'})
    async def test_noop_and_ordinary_success_do_not_shorten_failed_or_interrupted(self):
        keys=['daily_summary','heart_rate']
        self.mode['daily_summary']='deferred'
        fast=self.service(keys)
        self.assertEqual(await fast.cycle(),2)
        self.assertEqual(self.calls[1][1],30)
        state=json.loads((self.root/'state.json').read_text())
        state['jobs']['daily_summary']['state']='admitted'
        (self.root/'state.json').write_text(json.dumps(state))
        self.clock.advance(420-self.clock.mono)
        self.assertTrue(fast.request_refresh())
        self.assertEqual(await fast.cycle(),1)
        self.assertEqual([k for k,t in self.calls].count('daily_summary'),1)


class Snapshot(unittest.TestCase):
    def test_pacing_snapshot_local_marker_reset_generation_guard(self):
        from garmin_mcp_source import GarminMcp,ProviderGuard
        m=GarminMcp();owner=('a'*64,'b'*64)
        m._expected=lambda:owner;m.session=object();m.ratio_generation=1
        m._owner=(m.session,m.ratio_generation,owner)
        m.guard=ProviderGuard()
        m._local.marker=(1,owner)
        self.assertEqual(_pacing_snapshot(m), (1,owner,0,True))
        self.assertEqual(_pacing_snapshot(m,True), (1,owner,0,False))
        m.guard.phase='rate_limited'
        self.assertIsNone(_pacing_snapshot(m))
        m.guard.phase='clear';m.ratio_generation=2
        self.assertIsNone(_pacing_snapshot(m))
