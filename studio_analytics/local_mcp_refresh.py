"""One server-side refresh cadence owned by the existing local MCP lifecycle.
The periodic and explicit user requests use the same registered source queue.
A browser read is not a provider request. Each registered reader must enforce
provider holds, owner lease, exact-date contracts and durable local publication.
"""
from __future__ import annotations

import asyncio
from contextlib import contextmanager
from dataclasses import dataclass
import json
import math
import os
from pathlib import Path
import re
import tempfile
import threading
import time
from typing import Callable

from garmin_reads import finish_local_thread, UNBOUNDED_HOLD
from .period_archive_retention import _plain
from . import mcp_refresh_evidence as evidence
from .mcp_refresh_evidence import Observation

CHECK_INTERVAL = 600
DISPATCH_GAP = 30
SINGLE_READ_GAP = 4
MANUAL_GAP = 60
MAX_JOBS = 32
MAX_STATE = 65536
OUTCOMES = frozenset({'received', 'empty', 'deferred', 'blocked', 'failed'})
EVENT_JOBS = {
    'sleep': ('readiness_scores','hrv_raw','stress_battery','health_status','pulse_ox'),
    'activity': ('recent_activity','training_status_load','readiness_scores','vo2max','running_economy',
                 'running_tolerance','hill_score','endurance_score','profile_race','profile_records'),
    'weight': ('profile_body','running_economy','fitness_age'),
    'ecg': ('ecg_waveform',),
}


@dataclass(frozen=True)
class Outcome:
    state: str
    retry_after: float = 0
    evidence: Observation | None = None
    # A mixed job may positively identify a pinned single-read branch.
    # Never inferred from one MCP call alone (some SDK tools fan out).
    single_read: bool = False


@dataclass(frozen=True)
class RefreshJob:
    key: str
    interval: float
    run: Callable[[], Outcome]
    retry: float = 1800
    manual_interval: float = MANUAL_GAP


def _seconds(n):
    if type(n) not in (int, float) or not math.isfinite(n) or not 0 <= n <= UNBOUNDED_HOLD * 2:
        raise ValueError('Invalid refresh timing')
    return n


def _valid_key(key):
    return type(key) is str and bool(re.fullmatch(r'[a-z][a-z0-9_-]{0,47}', key))


@contextmanager
def _state_lock(path):
    path = _plain(path.with_name(path.name + '.lock'))
    descriptor = os.open(path, os.O_CREAT | os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0), 0o600)
    try:
        if os.name == 'nt':
            import msvcrt
            msvcrt.locking(descriptor, msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(descriptor)


class ServerRefresh:
    """No new process/long-lived worker beyond existing MCP serve ownership.
    No catch-up batch after downtime. All due families drain serially; an
    overlong cycle may finish after the next nominal 10-minute checkpoint,
    never concurrently. Local due state is durable before dispatch.
    """
    def __init__(self, path, jobs=(), *, enabled=False, available=lambda: False,
                 clock=time.time, monotonic=time.monotonic, sleep=asyncio.sleep, initial_delay=CHECK_INTERVAL,
                 fast_keys=(), pacing_snapshot=None, binding_ready=None, binding_keys=(), idle_tail=None, idle_tail_ready=None,
                 transport_snapshot=None, watch=None):
        self.path = _plain(Path(path))
        jobs = tuple(jobs)
        if (len(jobs) > MAX_JOBS or len({j.key for j in jobs}) != len(jobs) or
                any(not _valid_key(j.key) or _seconds(j.interval) < CHECK_INTERVAL or
                    _seconds(j.retry) < CHECK_INTERVAL or _seconds(j.manual_interval) < MANUAL_GAP
                    for j in jobs)):
            raise ValueError('Invalid refresh registry')
        self.jobs = {j.key: j for j in jobs}
        self.fast_keys=frozenset(fast_keys)
        if not self.fast_keys<=self.jobs.keys():raise ValueError('Unknown paced job')
        self.pacing_snapshot=pacing_snapshot
        self.transport_snapshot=transport_snapshot
        self.binding_ready=binding_ready
        self.watch=watch
        self.idle_tail=idle_tail
        self.idle_tail_ready=idle_tail_ready
        self.binding_keys=frozenset(binding_keys)
        if not self.binding_keys<=self.jobs.keys():raise ValueError('Unknown binding job')
        self.enabled = bool(enabled and jobs)
        self.available = available
        self.clock, self.monotonic, self.sleep = clock, monotonic, sleep
        self._running = self._pending = False
        # Process-local observation only: not a queue, admission input, or durable state.
        self._active_progress = None
        self._pause_requested = False
        # Initial production restart verification/rollback must precede any
        # automatic admission. An explicit user request may start earlier.
        self._next_local = self.monotonic() + _seconds(initial_delay)
        self._next_manual = self._next_dispatch = 0.
        self._guard = threading.Lock()
        self._loop = self._event = None
        self.last_state = 'idle' if self.enabled else 'disabled'
        self.completed_cycles = 0
        self._interest = {}
        self._event_interest = {}
        self._activity_ids = {}
        self._deadlines = {}
        self._evidence_path = self.path.with_name(self.path.stem+'-observations-v1.json')
        self._evidence_keys = frozenset(self.jobs)
        self._evidence, self._evidence_available = evidence.load(self._evidence_path,self._evidence_keys)
        # Atomic durable ledger can be passively inspected at cold start;
        # only _begin/_invoke write, and the snapshot is never admission input.
        try:
            self._ledger_jobs={k:dict(v) for k,v in self._read(_seconds(self.clock()))['jobs'].items() if k in self.jobs}
        except (OSError,ValueError,TypeError,ArithmeticError):self._ledger_jobs={}
        self._trace = []
        self._published = {}
        self._started = self._revision = time.time_ns()

    def observe(self, keys, *, hint=True, activity_id=None, revision_only=()):
        """Passively prioritize eligible jobs. No admission, wakeup, I/O or new queue."""
        with self._guard:
            if not self.enabled:
                return None
            now = self.monotonic()
            keys = tuple(k for k in keys if k in self.jobs)
            watched = keys + tuple(k for k in revision_only if k in self.jobs)
            if not watched:
                return None
            if hint and not self._pause_requested:
                # One hint per registered job, shared by every browser. Repeated
                # requests cannot multiply its weight or bypass a retry deadline.
                for rank, key in enumerate(keys):
                    self._interest[key] = (now + CHECK_INTERVAL, rank)
                if ('recent_activity' in keys and type(activity_id) is str and
                        re.fullmatch(r'[1-9][0-9]{0,19}',activity_id)):
                    # No persistence or diagnostics of client-supplied IDs.
                    self._activity_ids={k:v for k,v in self._activity_ids.items() if v>now}
                    self._activity_ids[activity_id]=now+CHECK_INTERVAL
                    if len(self._activity_ids)>8:
                        oldest=min(self._activity_ids,key=self._activity_ids.get)
                        self._activity_ids.pop(oldest,None)
            # Include local dependencies in the same atomic stamp. They never
            # influence the interest queue, priority or the next eligible time.
            revision = max(self._published.get(k, self._started) for k in watched)
            wait = 0 if self._running or self._pending else max(0, self._next_local - now)
            return revision, int(wait), self._revision

    def activity_interest(self):
        """Bounded, process-local advisory IDs, validated again by archive job."""
        with self._guard:
            now=self.monotonic()
            if self._pause_requested:return ()
            return tuple(k for k,v in sorted(self._activity_ids.items(),key=lambda x:-x[1]) if v>now)

    def _remember_event(self, event):
        if event not in EVENT_JOBS:return
        with self._guard:
            now=self.monotonic()
            for rank,key in enumerate(EVENT_JOBS[event]):
                if key in self.jobs:self._event_interest[key]=(now+CHECK_INTERVAL,rank)

    def _prioritize(self, due, index, promoted):
        """Only reorder jobs ready by the next dispatch. Leave every third
        slot to the oldest deadline and preserve the original order on ties.
        """
        with self._guard:
            now = self.monotonic()
            interest = {k: (1,rank) for k, (until, rank) in self._interest.items() if until > now}
            # New source-confirmed events outrank ordinary work, not the user
            # interest or the every-third oldest eligible slot. Never change dueAt.
            for key,(until,rank) in self._event_interest.items():
                if until>now and key not in interest:interest[key]=(2,rank)
        if not self._binding_ready():
            return 0
        if self.watch:
            # First after the normal cold-start owner proof. The actual
            # protected ledger is still checked immediately before admission.
            for i in range(index, len(due)):
                if due[i].key == 'device_upload':
                    due.insert(index, due.pop(i))
                    return promoted
        ready = self.clock() + max(0, self._next_dispatch - now)
        waiting = {due[i].key: i for i in range(index, len(due))
                   if self._deadlines.get(due[i].key, 0) <= ready}
        # A retry can make the detail older than its list. Pass its slot to
        # the prerequisite only if both are ready. Never wait for a future
        # prerequisite or promote a failed reader across a retry deadline.
        prerequisites = {'ecg_waveform': 'ecg_listing', 'prior_summary': 'daily_summary'}
        oldest = index
        eligible = []
        for key in waiting:
            i = waiting[key]
            if key in prerequisites and prerequisites[key] in waiting:
                i = waiting[prerequisites[key]]
            if waiting[key] == index:
                oldest = i
            if promoted < 2 and key in interest:
                eligible.append((interest[key], i))
        chosen = min(eligible)[1] if eligible else oldest
        if self.watch and due[chosen].key == 'prior_summary':
            # This cycle's sleep should be visible before yesterday is tested.
            chosen = next((i for i in range(index,len(due)) if due[i].key=='sleep'),chosen)
        if self.watch and self.watch.checked and 'recent_activity' in waiting:
            # A new run can precede the device timestamp. Prefer its catalogue
            # when ready, without making other readers wait for its deadline.
            chosen = waiting['recent_activity']
        if chosen != index:
            due.insert(index, due.pop(chosen))
        return 0 if chosen == oldest else promoted + 1

    def status(self):
        # Passive, privacy-safe. Never does a physical source read.
        with self._guard:
            # Compact summary for the frequent local UI status read. Do not copy
            # the diagnostics history or expose job names, paths, or raw data.
            cycles = self._evidence['cycles']
            latest = cycles[-1] if cycles else None
            summary = {k: latest.get(k) for k in ('startedAt','finishedAt','complete','eligible')} if latest else None
            return dict(enabled=self.enabled, running=self._running, pending=self._pending,
                        state=self.last_state, completedCycles=self.completed_cycles,
                        pauseRequested=self._pause_requested, paused=self._pause_requested and not self._running,
                        registered=len(self.jobs),
                        activeCycle=dict(self._active_progress) if self._active_progress is not None else None,
                        nextScheduledAt=self.clock()+max(0,self._next_local-self.monotonic()),
                        lastCycle=summary)

    def diagnostics(self):
        """Read-only bounded evidence; no Garmin, file I/O, queue or ID output."""
        with self._guard:
            state=json.loads(json.dumps(self._evidence))
            now=self.clock()
            for key in self.jobs:
                observed=state['jobs'].setdefault(key,{})
                ledger=self._ledger_jobs.get(key)
                if ledger:
                    observed.update(state=ledger['state'],nextAllowedAt=ledger['dueAt'],manualAfter=ledger['manualAfter'])
                due=observed.get('nextAllowedAt')
                observed['due']=due is not None and due<=now and observed.get('state')!='admitted'
                data_at=observed.get('measurementAt')
                observed['measurementAgeSeconds']=max(0,int(now-evidence.datetime.fromisoformat(data_at).timestamp())) if data_at else None
                observed['confirmationUnknown']=observed.get('state')=='admitted'
            state['available']=self._evidence_available
            state['nextScheduledAt']=now+max(0,self._next_local-self.monotonic())
            state['externalHttpRequests']=None # no observation of SDK physical HTTP
            return state

    def _wake_locked(self):
        if self._loop and self._event:
            try:
                self._loop.call_soon_threadsafe(self._event.set)
            except RuntimeError:
                pass

    def request_pause(self):
        """Internal maintenance admission gate. An admitted cycle drains; nothing
        in the durable due ledger, provider guard, or manual queue is reset.
        The caller must wait for status()['paused'] before maintenance and
        restore the prior flag in finally. This is not a stop for other owners.
        """
        with self._guard:
            self._pause_requested = True
            self._wake_locked()
            return not self._running

    def resume(self):
        """Resume the existing owned session without creating another cycle."""
        with self._guard:
            self._pause_requested = False
            self._wake_locked()

    def request_refresh(self):
        """Explicit manual action only, never called by navigation or GETs.
        Threads may race; all callers share a single pending request.
        """
        with self._guard:
            if self._pause_requested:
                return False
        if self.enabled and not self._available():
            with self._guard:
                if not self._pause_requested:
                    self.last_state = "blocked"
            return False
        with self._guard:
            if (not self.enabled or self._pause_requested or self._running or self._pending or
                    self.monotonic() < self._next_manual):
                return False
            self._pending = True
            self._wake_locked()
            return True

    def _read(self, now):
        try:
            with _plain(self.path).open('rb') as f:
                raw = f.read(MAX_STATE + 1)
        except FileNotFoundError:
            return {'schema': 1, 'savedAt': now, 'nextAt': now, 'manualAfter': now, 'jobs': {}}
        if len(raw) > MAX_STATE:
            raise ValueError('Refresh state too large')
        state = json.loads(raw)
        if (not isinstance(state, dict) or set(state) != {'schema', 'savedAt', 'nextAt', 'manualAfter', 'jobs'} or
                state['schema'] != 1 or not isinstance(state['jobs'], dict) or len(state['jobs']) > MAX_JOBS * 2):
            raise ValueError('Invalid refresh state')
        saved = _seconds(state['savedAt'])
        _seconds(state['nextAt']); _seconds(state['manualAfter'])
        for k, item in state['jobs'].items():
            if (not _valid_key(k) or not isinstance(item, dict) or set(item) != {'dueAt', 'manualAfter', 'state'} or
                    item['state'] not in OUTCOMES | {'admitted'}):
                raise ValueError('Invalid refresh job state')
            _seconds(item['dueAt']); _seconds(item['manualAfter'])
        self._rebase(state, now, saved)
        return state

    @staticmethod
    def _rebase(state, now, previous):
        if now < previous:
            # Preserve the saved relative waits after backward clock corrections.
            for k in ('nextAt', 'manualAfter'):
                state[k] = now + max(0, state[k] - previous)
            for item in state['jobs'].values():
                for k in ('dueAt', 'manualAfter'):
                    item[k] = now + max(0, item[k] - previous)
        state['savedAt'] = now

    def _write(self, state):
        data = json.dumps(state, allow_nan=False, sort_keys=True, separators=(',', ':')).encode()
        if len(data) > MAX_STATE:
            raise ValueError('Refresh state too large')
        fd, name = tempfile.mkstemp(prefix=self.path.name+'.', suffix='.part', dir=self.path.parent)
        try:
            with os.fdopen(fd, 'wb') as out:
                out.write(data); out.flush(); os.fsync(out.fileno())
            os.replace(name, _plain(self.path))
        finally:
            Path(name).unlink(missing_ok=True)

    @staticmethod
    def _due(item, now, manual):
        # An interrupted admission is ambiguous even if a later cold owner
        # happens to see a clear provider guard. No elapsed time or manual
        # refresh proves that the previous provider operation did not happen.
        if item and item['state']=='admitted':
            return False
        if not item or item['dueAt'] <= now:
            return True
        # An explicit refresh may bypass the ordinary TTL, but NEVER a failed,
        # uncertain, held or interrupted request's recorded recovery deadline.
        return manual and item['state'] in ('received', 'empty') and item['manualAfter'] <= now

    @staticmethod
    def _ordinary_window(job,item,now):
        # A partial lap / FIT projection can leave a completed catalogue
        # with a deferred detail. Queue the next catalogue in its usual
        # cycle, still waiting for the actual persisted job deadline.
        # Per-detail retryAt and provider holds remain independent.
        if (job.key=='recent_activity' and job.interval==job.retry==CHECK_INTERVAL
                and item and item['state']=='deferred'):
            return item['dueAt']<=now+CHECK_INTERVAL
        # Carry *ordinary* 600-second deadlines from the paced previous cycle,
        # not explicitly lengthened adaptive successful-read windows. The v1
        # ledger's actual due/manual deadline difference proves which is which.
        # A long adaptive sleep window must not stall an earlier cycle until
        # its deadline, and this exception never applies to error states.
        return (job.interval==CHECK_INTERVAL and item and item['state'] in ('received','empty')
                and item['dueAt']<=now+CHECK_INTERVAL
                and item['dueAt']-item['manualAfter']<=max(0,job.interval-job.manual_interval)+1e-6)

    def _begin(self, manual):
        now = _seconds(self.clock())
        with _state_lock(self.path):
            state = self._read(now)
            if now < state['nextAt'] and (not manual or now < state['manualAfter']):
                self._write(state)  # persist a clock rebase, if any
                return (), max(0, state['nextAt'] - now), False
            existing = state['jobs']
            with self._guard:self._ledger_jobs={k:dict(v) for k,v in existing.items() if k in self.jobs}
            due = [j for j in self.jobs.values() if self._due(existing.get(j.key), now, manual)]
            # A package's later readers were also paced in the last cycle, so
            # some 10m deadlines arrive during this cycle rather than exactly
            # at its start. Carry those eligible readers into the same queue
            # and wait for each actual deadline; never admit a failed/held one.
            if not manual:
                for j in self.jobs.values():
                    item = existing.get(j.key)
                    if j not in due and self._ordinary_window(j,item,now):
                        due.append(j)
            due.sort(key=lambda j: (existing.get(j.key, {}).get('dueAt', 0), j.key))
            self._deadlines = {j.key: existing.get(j.key, {}).get('dueAt', 0) for j in due}
            state['nextAt'] = now + CHECK_INTERVAL
            state['manualAfter'] = now + MANUAL_GAP
            self._write(state)
            return due, CHECK_INTERVAL, True

    def _available(self):
        try:
            return bool(self.available())
        except Exception:
            return False

    def _deadline_wait(self, job, manual):
        now = _seconds(self.clock())
        with _state_lock(self.path):
            item = self._read(now)['jobs'].get(job.key)
            if self._due(item, now, manual):
                return 0
            if not manual and self._ordinary_window(job,item,now):
                return item['dueAt'] - now
            return None
    def _invoke(self, job, manual):
        if not self._available():
            return Outcome('blocked'),None,None
        now = _seconds(self.clock())
        with _state_lock(self.path):
            state = self._read(now)
            if not self._due(state['jobs'].get(job.key), now, manual):
                return Outcome('deferred'),None,None
            state['jobs'][job.key] = {'dueAt': now + job.retry, 'manualAfter': now + job.retry, 'state': 'admitted'}
            self._write(state)  # admission must survive a process interruption
            with self._guard:self._ledger_jobs[job.key]=dict(state['jobs'][job.key])
            try:
                result = job.run()
                if not isinstance(result, Outcome) or result.state not in OUTCOMES:
                    raise ValueError('Invalid refresh outcome')
                wait = _seconds(result.retry_after)
                # Telemetry cannot turn an already committed valid observation
                # into a failed fetch/retry solely because its metadata is bad.
                if result.evidence is not None:
                    try:
                        if not isinstance(result.evidence,Observation):raise ValueError('Invalid evidence')
                        result.evidence.as_dict()
                    except (ValueError,TypeError,ArithmeticError):
                        result=Outcome(result.state,result.retry_after)
                if result.state not in ('received', 'empty'):
                    wait = max(wait, job.retry)
                else:
                    wait = max(wait, job.interval)
            except Exception:
                # No payload logs, no alternate transport. The central durable
                # guard owns source refusal semantics across all callers.
                result, wait = Outcome('failed'), job.retry
            finished = _seconds(self.clock())
            self._rebase(state, finished, now)
            manual_wait = job.manual_interval if result.state in ('received', 'empty') else wait
            state['jobs'][job.key] = {'dueAt': finished + wait, 'manualAfter': finished + manual_wait,
                                      'state': result.state}
            self._write(state)
            with self._guard:self._ledger_jobs[job.key]=dict(state['jobs'][job.key])
            return result,now,finished

    def _pacing_probe(self,reset=False):
        # Local process counters only: never query the Garmin provider. An
        # unavailable/changed binding or unproven transport keeps old pacing.
        if self.pacing_snapshot is None:
            return None
        try:
            value=self.pacing_snapshot(reset)
            if (not isinstance(value,tuple) or len(value)!=4 or
                    type(value[0]) is not int or value[0]<0 or value[1] is None or
                    type(value[2]) is not int or value[2]<0 or type(value[3]) is not bool):
                return None
            return value
        except Exception:
            return None

    def _transport_probe(self):
        # Optional actual session-local invocation/response-byte counters.
        # Failure or concurrent/reset counter produces unknown, never 0.
        if self.transport_snapshot is None:return None
        try:
            value=self.transport_snapshot()
            if (not isinstance(value,tuple) or len(value)!=3 or value[0] is None or
                any(type(x) is not int or x<0 for x in value[1:])):return None
            return value
        except Exception:return None

    @staticmethod
    def _delta(before,after,index):
        if before is None or after is None or before[:index]!=after[:index]:return None
        count=after[index]-before[index]
        return count if 0<=count<2**53 else None

    def _invoke_paced(self,job,manual):
        # Read the thread-local producer marker on the SAME worker thread.
        before=self._pacing_probe(reset=True)
        transport=self._transport_probe()
        result,started,finished=self._invoke(job,manual)
        post_transport=self._transport_probe()
        calls=self._delta(transport,post_transport,1)
        response_bytes=None if calls is None else post_transport[2]-transport[2]
        if response_bytes is not None and not 0<=response_bytes<2**53:response_bytes=None
        return result,before,self._pacing_probe(),started,finished,calls,response_bytes

    def _complete_pacing(self, job, before, after, outcome):
        # The default 30s start-to-start gap after a submitted/unknown job
        # remains. Only a stable, clear, same-generation owner, exactly one
        # logical admission and a proven ordinary single-read route qualifies
        # for a 4s gap *after completion*. No SDK physical HTTP
        # count or Garmin quota is inferred from this logical counter.
        result=outcome.state
        if before is None or result not in ('received','empty','deferred'):
            return
        if after is None or after[:2]!=before[:2]:
            return
        count=after[2]-before[2]
        if job.key=='recent_activity' and count>1:
            # A multi-stage activity can outlast the initial dispatch gap.
            # Do not let the next job start on top of its final source read.
            self._next_dispatch=max(self._next_dispatch,self.monotonic()+DISPATCH_GAP)
            return
        if count==0 and not after[3]:
            # Guaranteed local-only check/no provider admission; the preceding
            # job's deadline has already elapsed, so no artificial new wait.
            self._next_dispatch=self.monotonic()
        elif (count==1 and after[3] and result in ('received','empty') and
              (job.key in self.fast_keys or
               outcome.single_read is True and job.key in ('recent_activity','endurance_score'))):
            self._next_dispatch=self.monotonic()+SINGLE_READ_GAP

    def _record_job(self,job,result,before,after,started,finished,calls,response_bytes,elapsed,wait):
        observed=result.evidence.as_dict() if result.evidence is not None else Observation().as_dict()
        # A deferred page/detail can have committed valid partial measurements
        # while more work remains. Publish that evidence, not a successful job.
        # Blocked/failed results must never update retained observation claims.
        if result.state in ('blocked','failed'):
            observed=Observation().as_dict()
        verified_partial=(result.state=='deferred' and observed['changed'] is True
                          and observed['coverage']=='partial')
        reservations=self._delta(before,after,2)
        duration=max(0,int(elapsed*1000))
        with self._guard:
            previous=self._evidence['jobs'].setdefault(job.key,{})
            coverage_transition=observed['coverage']!='unknown' and previous.get('coverage')!=observed['coverage']
            ledger=self._ledger_jobs.get(job.key)
            previous.update(state=result.state,lastChanged=observed['changed'],
                durationMs=duration,waitMs=wait,reservedLogicalAttempts=reservations,
                mcpToolCalls=calls,responseBytes=response_bytes,records=observed['records'])
            if ledger:previous.update(nextAllowedAt=ledger['dueAt'],manualAfter=ledger['manualAfter'])
            if started is not None:previous['lastAttemptAt']=evidence.utc_at(started)
            if finished is not None and result.state in ('received','empty'):
                previous['lastSuccessfulJobAt']=evidence.utc_at(finished)
            # The two kinds of timestamps are distinct, and unknown observations
            # cannot overwrite older evidence of a valid local measurement.
            if observed['fetchedAt'] is not None and (result.state in ('received','empty') or verified_partial):
                previous['lastSuccessfulFetchAt']=observed['fetchedAt']
            if observed['changed'] is True and finished is not None and (result.state in ('received','empty') or verified_partial):
                previous['lastChangeAt']=evidence.utc_at(finished)
            if observed['sourceDay'] is not None:
                if previous.get('sourceDay')!=observed['sourceDay']:
                    previous['measurementAt']=observed['measurementAt']
                previous['sourceDay']=observed['sourceDay']
            if observed['measurementAt'] is not None:previous['measurementAt']=observed['measurementAt']
            if observed['coverage']!='unknown' or 'coverage' not in previous:
                previous['coverage']=observed['coverage']
            self._trace.append(dict(key=job.key,state=result.state,changed=observed['changed'],
                coverage=observed['coverage'],durationMs=duration,waitMs=wait,
                reservedLogicalAttempts=reservations,mcpToolCalls=calls,responseBytes=response_bytes,
                records=observed['records']))
        if observed['changed'] is True and observed['event'] is not None and (result.state=='received' or verified_partial):
            self._remember_event(observed['event'])
        # Existing callers without explicit change evidence retain legacy
        # publication behavior. A verified no-change result need not reload UI.
        if (observed['changed'] is True or coverage_transition or (observed['changed'] is None and
                (result.state=='received' or (result.state=='empty' and job.key in {'running_hr_zones','recent_activity'})))):
            if result.state in ('received','empty') or verified_partial:
                self._publish((job.key,),activity_changed=job.key=='recent_activity' and observed['changed'] is True)

    def _publish(self,keys,*,activity_changed=False):
        with self._guard:
            keys=tuple(k for k in keys if k in self.jobs)
            if keys:
                self._revision+=1
                for key in keys:self._published[key]=self._revision
                if activity_changed and self._active_progress is not None:
                    # Existing passive progress GET, no ID and no new timer.
                    self._active_progress['activityRevision']=str(self._revision)

    def _finish_cycle_evidence(self,started,monotonic_start,manual,eligible,count,tail,admitted):
        if not admitted:return
        try:
            with self._guard:
                trace=list(self._trace)
                cases={state:sum(row['state']==state for row in trace) for state in OUTCOMES}
                reserved=[row['reservedLogicalAttempts'] for row in trace if row['reservedLogicalAttempts'] is not None]
                calls=[row['mcpToolCalls'] for row in trace if row['mcpToolCalls'] is not None]
                sizes=[row['responseBytes'] for row in trace if row['responseBytes'] is not None]
                summary=dict(startedAt=evidence.utc_at(started),finishedAt=evidence.utc_at(self.clock()),
                    durationMs=max(0,int((self.monotonic()-monotonic_start)*1000)),
                    remainingSeconds=max(0,int(self._next_local-self.monotonic())),
                    manual=manual,complete=count==eligible and self.last_state not in ('blocked','failed','state_unavailable','interrupted'),
                    registered=len(self.jobs),eligible=eligible,skipped=max(0,eligible-count),
                    oldestDueAt=min((v for v in self._deadlines.values() if v>0),default=None),
                    unchanged=sum(row['changed'] is False for row in trace),
                    incomplete=sum(row['coverage'] in ('partial','provisional','missing') for row in trace),
                    reservedLogicalAttempts=sum(reserved)+tail.get('reservations',0) if len(reserved)==len(trace) and (not tail or tail.get('reservations') is not None) else None,
                    knownReservationJobs=len(reserved),mcpToolCalls=sum(calls)+tail.get('calls',0) if len(calls)==len(trace) and (not tail or tail.get('calls') is not None) else None,
                    responseBytes=sum(sizes)+tail.get('bytes',0) if len(sizes)==len(trace) and (not tail or tail.get('bytes') is not None) else None,externalHttpRequests=None,
                    historyFound=tail.get('found'),historyFilled=tail.get('filled'),tailState=tail.get('state'),
                    tailInvoked=bool(tail),tailDurationMs=tail.get('durationMs'),tailReservedLogicalAttempts=tail.get('reservations'),
                    tailMcpToolCalls=tail.get('calls'),tailResponseBytes=tail.get('bytes'),
                    state=self.last_state,jobs=trace,**cases)
                cycles=self._evidence['cycles'];cycles.append(summary)
                del cycles[:-evidence.MAX_CYCLES]
                # Copy a bounded sanitized state. No file path or payload is
                # exposed to the UI. Diagnostic IO failure never changes dueAt.
                copy=json.loads(json.dumps(self._evidence))
            evidence.save(self._evidence_path,copy,self._evidence_keys)
            with self._guard:self._evidence_available=True
        except (OSError,ValueError,TypeError,ArithmeticError,KeyError):
            with self._guard:self._evidence_available=False

    def _binding_ready(self):
        if self.binding_ready is None:
            return True
        try:
            return bool(self.binding_ready())
        except Exception:
            return False

    def _optional_tail_ready(self):
        try:return bool(self.idle_tail_ready and self.idle_tail_ready())
        except Exception:return False

    def _optional_tail(self,deadline):
        # Admit no optional history once maintenance is requested. The same
        # lock linearizes this admission with pause; a previously admitted tail
        # remains part of the current draining cycle.
        with self._guard:
            if self._pause_requested:
                return False,{}
        before=self._pacing_probe();transport=self._transport_probe();began=self.monotonic()
        report={}
        try:
            receipt=self.idle_tail(deadline)
            if isinstance(receipt,dict) and receipt.get('state') in OUTCOMES:
                state=receipt['state'];keys=receipt.get('publishedKeys',())
                # Tail callbacks supply keys only for confirmed local commits,
                # including valid partial pages whose continuation is deferred.
                if state in ('received','empty','deferred') and isinstance(keys,(tuple,list)):
                    self._publish(tuple(k for k in keys if type(k) is str))
                report=dict(state=state,found=evidence._integer(receipt.get('found')),filled=evidence._integer(receipt.get('filled')))
        except Exception:report={'state':'failed'}  # ordinary refresh result remains independent
        after=self._pacing_probe();post_transport=self._transport_probe()
        calls=self._delta(transport,post_transport,1)
        size=None if calls is None else post_transport[2]-transport[2]
        if size is not None and not 0<=size<2**53:size=None
        report.update(reservations=self._delta(before,after,2),calls=calls,bytes=size,
                      durationMs=max(0,int((self.monotonic()-began)*1000)))
        return True,report

    async def cycle(self, reconnect=None):
        with self._guard:
            manual = self._pending
            if (not self.enabled or self._pause_requested or self._running or
                    (not manual and self.monotonic() < self._next_local)):
                return 0
            self._running = True
            self._pending = False
            self._active_progress = dict(eligible=None, processed=0)
        now = self.monotonic()
        started = self.clock()
        self._trace=[]
        eligible=0
        tail={}
        self._next_local = max(self._next_local, now + CHECK_INTERVAL)
        self._next_manual = now + MANUAL_GAP
        count, admitted = 0, False
        try:
            if not self._available() or (reconnect and reconnect.is_set()):
                self.last_state = 'blocked'
                return 0
            due, wait, admitted = await finish_local_thread(self._begin, manual)
            self._next_local = self.monotonic() + min(wait or 1, CHECK_INTERVAL)
            eligible=len(due)
            with self._guard:
                self._active_progress['eligible'] = eligible
            if admitted and not due:
                self.last_state = "deferred"
            if due and not self._binding_ready():
                # Cold generation: a due ordinary daily reader establishes the
                # verified profile through the existing binding path first.
                # Prefer today's summary so its binding response is reused.
                # Never advance a blocked/failed job's durable deadline.
                first = next((j for j in due if j.key == 'daily_summary' and j.key in self.binding_keys), None)
                if first is None:
                    first = next((j for j in due if j.key in self.binding_keys), None)
                if first is None:
                    self.last_state = 'deferred'
                    return 0
                due = [first] + [j for j in due if j is not first]
            if self.watch:
                self.watch.start_cycle()
            promoted = index = 0
            wake = set()
            skipped = []
            while index < len(due):
                promoted = self._prioritize(due, index, promoted)
                job = due[index]
                index += 1
                if reconnect is not None and reconnect.is_set():
                    break
                if self.watch and not manual and self.watch.skip(job.key,self.clock(),self._ledger_jobs.get(job.key,{})):
                    # Do not advance the ledger, publish a change or claim a fetch.
                    skipped.append(job)
                    eligible -= 1
                    with self._guard:self._active_progress['eligible'] = eligible
                    continue
                early = manual or job.key in wake
                wait = await finish_local_thread(self._deadline_wait, job, early)
                if wait is None:
                    continue
                gap = max(wait, self._next_dispatch - self.monotonic())
                if gap > 0:
                    if reconnect is None:
                        await self.sleep(gap)
                    else:
                        try:
                            await asyncio.wait_for(reconnect.wait(), timeout=gap)
                            break
                        except TimeoutError:
                            pass
                if reconnect is not None and reconnect.is_set():
                    break
                self._next_dispatch = self.monotonic() + DISPATCH_GAP
                if not self._binding_ready() and job.key not in self.binding_keys:
                    self.last_state = 'blocked'
                    break
                begin=self.monotonic()
                wait_ms=max(0,int((self.clock()-max(started,self._deadlines.get(job.key,0)))*1000))
                result,before,after,attempt,finished,calls,response_bytes = await finish_local_thread(self._invoke_paced, job, early)
                self._complete_pacing(job,before,after,result)
                self.last_state = result.state
                self._record_job(job,result,before,after,attempt,finished,calls,response_bytes,
                                 self.monotonic()-begin,wait_ms)
                if self.watch:
                    # Measure quiet windows from the admitted cycle. Counting
                    # from the last paced reader can cost another whole cycle.
                    self.watch.completed(job.key,result,started if finished is not None else None)
                    activity = (job.key == 'recent_activity' and result.evidence
                                and result.evidence.event == 'activity')
                    if ((job.key == 'device_upload' or activity) and self.watch.valid()
                            and not self.watch.unchanged and not manual):
                        # The catalogue was not ready when these were skipped.
                        # No earlier provider request was made for these jobs.
                        if skipped:
                            due[index:index] = skipped
                            eligible += len(skipped)
                            skipped.clear()
                        # A positive upload can shorten a successful adaptive
                        # window (sleep). Never shorten a retry or a daily limit.
                        for item in self.jobs.values():
                            prior = self._ledger_jobs.get(item.key)
                            if (item not in due and item.interval == CHECK_INTERVAL and prior
                                    and prior['state'] in ('received','empty')
                                    and prior['manualAfter'] <= self.clock()):
                                wake.add(item.key)
                                due.append(item)
                                eligible += 1
                        with self._guard:self._active_progress['eligible'] = eligible
                count += 1
                # Count only a recorded outcome, never elapsed pacing or skipped work.
                with self._guard:
                    self._active_progress['processed'] = count
                if result.state in ('blocked', 'failed') or not self._binding_ready():
                    break
            if (self.idle_tail is not None and admitted and not manual and count==eligible
                    and self.last_state not in ('blocked','failed') and self._binding_ready()
                    and (reconnect is None or not reconnect.is_set())
                    and not any(item['state'] in ('admitted','blocked','failed') for item in self._ledger_jobs.values())):
                from .mcp_sleep_debt_once import IDLE_MARGIN
                gap=max(0,self._next_dispatch-self.monotonic())
                if (self._next_local-self.monotonic()>=IDLE_MARGIN+gap and
                        await finish_local_thread(self._optional_tail_ready)):
                    # Local recovery-plan scans also consume the deadline.
                    if self._next_local-self.monotonic()<IDLE_MARGIN+gap:return count
                    if gap:
                        if reconnect is None:
                            await self.sleep(gap)
                        else:
                            try:await asyncio.wait_for(reconnect.wait(),timeout=gap)
                            except TimeoutError:pass
                    if (reconnect is None or not reconnect.is_set()) and self._available():
                        ran,tail=await finish_local_thread(self._optional_tail,self._next_local)
                        if ran:
                            self._next_dispatch=max(self._next_dispatch,self.monotonic()+DISPATCH_GAP)
            return count
        except asyncio.CancelledError:
            self.last_state='interrupted'
            raise
        except (OSError, ValueError, TypeError, ArithmeticError):
            self.last_state = 'state_unavailable'
            return count
        finally:
            try:
                if admitted:await finish_local_thread(self._finish_cycle_evidence,started,now,manual,eligible,count,tail,admitted)
            finally:
                with self._guard:
                    self._running = False
                    self._active_progress = None
                    if admitted:
                        self.completed_cycles += 1

    async def serve_until(self, reconnect):
        """Called by GarminMcp.serve while its already-owned session is active."""
        if not self.enabled:
            await reconnect.wait()
            return
        loop = asyncio.get_running_loop()
        event = asyncio.Event()
        with self._guard:
            self._loop, self._event = loop, event
        try:
            while not reconnect.is_set():
                event.clear()
                await self.cycle(reconnect)
                if reconnect.is_set():
                    break
                with self._guard:
                    paused = self._pause_requested
                # Sleep until explicit resume/reconnect; do not spin against an
                # elapsed ten-minute deadline during maintenance.
                remaining = None if paused else max(.01, self._next_local - self.monotonic())
                wakes = [asyncio.create_task(reconnect.wait()), asyncio.create_task(event.wait())]
                try:
                    await asyncio.wait(wakes, timeout=remaining, return_when=asyncio.FIRST_COMPLETED)
                finally:
                    for wake in wakes:
                        wake.cancel()
                    await asyncio.gather(*wakes, return_exceptions=True)
        finally:
            with self._guard:
                self._loop = self._event = None
