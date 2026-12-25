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

CHECK_INTERVAL = 600
DISPATCH_GAP = 30
SINGLE_READ_GAP = 10
MANUAL_GAP = 60
MAX_JOBS = 32
MAX_STATE = 65536
OUTCOMES = frozenset({'received', 'empty', 'deferred', 'blocked', 'failed'})


@dataclass(frozen=True)
class Outcome:
    state: str
    retry_after: float = 0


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
                 fast_keys=(), pacing_snapshot=None, binding_ready=None, binding_keys=(), idle_tail=None, idle_tail_ready=None):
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
        self.binding_ready=binding_ready
        self.idle_tail=idle_tail
        self.idle_tail_ready=idle_tail_ready
        self.binding_keys=frozenset(binding_keys)
        if not self.binding_keys<=self.jobs.keys():raise ValueError('Unknown binding job')
        self.enabled = bool(enabled and jobs)
        self.available = available
        self.clock, self.monotonic, self.sleep = clock, monotonic, sleep
        self._running = self._pending = False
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
        self._deadlines = {}
        self._published = {}
        self._started = self._revision = time.time_ns()

    def observe(self, keys):
        """Passively prioritize eligible jobs. No admission, wakeup, I/O or new queue."""
        with self._guard:
            if not self.enabled:
                return None
            now = self.monotonic()
            keys = tuple(k for k in keys if k in self.jobs)
            if not keys:
                return None
            if not self._pause_requested:
                # One hint per registered job, shared by every browser. Repeated
                # requests cannot multiply its weight or bypass a retry deadline.
                for rank, key in enumerate(keys):
                    self._interest[key] = (now + CHECK_INTERVAL, rank)
            revision = max(self._published.get(k, self._started) for k in keys)
            wait = 0 if self._running or self._pending else max(0, self._next_local - now)
            return revision, int(wait), self._revision

    def _prioritize(self, due, index, promoted):
        """Only reorder jobs ready by the next dispatch. Leave every third
        slot to the oldest deadline and preserve the original order on ties.
        """
        with self._guard:
            now = self.monotonic()
            interest = {k: rank for k, (until, rank) in self._interest.items() if until > now}
        if not self._binding_ready():
            return 0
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
        if chosen != index:
            due.insert(index, due.pop(chosen))
        return 0 if chosen == oldest else promoted + 1

    def status(self):
        # Passive, privacy-safe. Never does a physical source read.
        with self._guard:
            return dict(enabled=self.enabled, running=self._running, pending=self._pending,
                        state=self.last_state, completedCycles=self.completed_cycles,
                        pauseRequested=self._pause_requested, paused=self._pause_requested and not self._running,
                        registered=len(self.jobs))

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
        if not item or item['dueAt'] <= now:
            return True
        # An explicit refresh may bypass the ordinary TTL, but NEVER a failed,
        # uncertain, held or interrupted request's recorded recovery deadline.
        return manual and item['state'] in ('received', 'empty') and item['manualAfter'] <= now

    def _begin(self, manual):
        now = _seconds(self.clock())
        with _state_lock(self.path):
            state = self._read(now)
            if now < state['nextAt'] and (not manual or now < state['manualAfter']):
                self._write(state)  # persist a clock rebase, if any
                return (), max(0, state['nextAt'] - now), False
            existing = state['jobs']
            due = [j for j in self.jobs.values() if self._due(existing.get(j.key), now, manual)]
            # A package's later readers were also paced in the last cycle, so
            # some 10m deadlines arrive during this cycle rather than exactly
            # at its start. Carry those eligible readers into the same queue
            # and wait for each actual deadline; never admit a failed/held one.
            if not manual:
                for j in self.jobs.values():
                    item = existing.get(j.key)
                    if (j not in due and j.interval == CHECK_INTERVAL and item and
                            item['state'] in ('received', 'empty') and item['dueAt'] <= now + CHECK_INTERVAL):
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
            if (not manual and item and job.interval == CHECK_INTERVAL and
                    item['state'] in ('received', 'empty') and item['dueAt'] <= now + CHECK_INTERVAL):
                return item['dueAt'] - now
            return None
    def _invoke(self, job, manual):
        if not self._available():
            return 'blocked'
        now = _seconds(self.clock())
        with _state_lock(self.path):
            state = self._read(now)
            if not self._due(state['jobs'].get(job.key), now, manual):
                return 'deferred'
            state['jobs'][job.key] = {'dueAt': now + job.retry, 'manualAfter': now + job.retry, 'state': 'admitted'}
            self._write(state)  # admission must survive a process interruption
            try:
                result = job.run()
                if not isinstance(result, Outcome) or result.state not in OUTCOMES:
                    raise ValueError('Invalid refresh outcome')
                wait = _seconds(result.retry_after)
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
            return result.state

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

    def _invoke_paced(self,job,manual):
        # Read the thread-local producer marker on the SAME worker thread.
        before=self._pacing_probe(reset=True)
        result=self._invoke(job,manual)
        return result,before,self._pacing_probe()

    def _complete_pacing(self, job, before, after, result):
        # The default 30s start-to-start gap after a submitted/unknown job
        # remains. Only a stable, clear, same-generation owner, exactly one
        # logical admission and a proven ordinary single-read route qualifies
        # for a conservative 10s *after completion*. No SDK physical HTTP
        # count or Garmin quota is inferred from this logical counter.
        if before is None or result not in ('received','empty','deferred'):
            return
        if after is None or after[:2]!=before[:2]:
            return
        count=after[2]-before[2]
        if count==0 and not after[3]:
            # Guaranteed local-only check/no provider admission; the preceding
            # job's deadline has already elapsed, so no artificial new wait.
            self._next_dispatch=self.monotonic()
        elif count==1 and after[3] and job.key in self.fast_keys and result in ('received','empty'):
            self._next_dispatch=self.monotonic()+SINGLE_READ_GAP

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
                return False
        try:self.idle_tail(deadline)
        except Exception:pass  # ordinary refresh result must remain independent
        return True

    async def cycle(self, reconnect=None):
        with self._guard:
            manual = self._pending
            if (not self.enabled or self._pause_requested or self._running or
                    (not manual and self.monotonic() < self._next_local)):
                return 0
            self._running = True
            self._pending = False
        now = self.monotonic()
        self._next_local = max(self._next_local, now + CHECK_INTERVAL)
        self._next_manual = now + MANUAL_GAP
        count, admitted = 0, False
        try:
            if not self._available() or (reconnect and reconnect.is_set()):
                self.last_state = 'blocked'
                return 0
            due, wait, admitted = await finish_local_thread(self._begin, manual)
            self._next_local = self.monotonic() + min(wait or 1, CHECK_INTERVAL)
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
            promoted = 0
            for index in range(len(due)):
                promoted = self._prioritize(due, index, promoted)
                job = due[index]
                if reconnect is not None and reconnect.is_set():
                    break
                wait = await finish_local_thread(self._deadline_wait, job, manual)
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
                result,before,after = await finish_local_thread(self._invoke_paced, job, manual)
                self._complete_pacing(job,before,after,result)
                self.last_state = result
                # Some confirmed empty reads publish a durable removal.
                # Other empty jobs (e.g. no ECG detail due) publish nothing.
                if result == 'received' or (result == 'empty' and job.key in {'running_hr_zones', 'recent_activity'}):
                    with self._guard:
                        self._revision += 1
                        self._published[job.key] = self._revision
                count += 1
                if result in ('blocked', 'failed') or not self._binding_ready():
                    break
            if (self.idle_tail is not None and admitted and not manual and due and count==len(due)
                    and self.last_state not in ('blocked','failed') and self._binding_ready()
                    and (reconnect is None or not reconnect.is_set())
                    and await finish_local_thread(self._optional_tail_ready)):
                from .mcp_sleep_debt_once import IDLE_MARGIN
                gap=max(0,self._next_dispatch-self.monotonic())
                if self._next_local-self.monotonic()>=IDLE_MARGIN+gap:
                    if gap:
                        if reconnect is None:
                            await self.sleep(gap)
                        else:
                            try:await asyncio.wait_for(reconnect.wait(),timeout=gap)
                            except TimeoutError:pass
                    if (reconnect is None or not reconnect.is_set()) and self._available():
                        if await finish_local_thread(self._optional_tail,self._next_local):
                            self._next_dispatch=max(self._next_dispatch,self.monotonic()+DISPATCH_GAP)
            return count
        except (OSError, ValueError, TypeError, ArithmeticError):
            self.last_state = 'state_unavailable'
            return count
        finally:
            with self._guard:
                self._running = False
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
