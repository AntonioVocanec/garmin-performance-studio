"""Bound the wait and concurrency of independent dashboard source reads."""
import asyncio
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from email.utils import parsedate_to_datetime
from math import ceil, isfinite
from time import monotonic, time
from uuid import uuid4
from threading import RLock
from contextvars import copy_context


# Beyond the entire UTC calendar supported by datetime: an unrepresentable
# refusal remains an operator hold, not a short retry or infinity in JSON.
UNBOUNDED_HOLD = 1 << 40


def retry_after_seconds(header, now=None):
    """Parse a source wait without overflowing clocks, including large digit strings."""
    if type(header) in (float, int):
        if header < 0 or (type(header) is float and not isfinite(header)):
            return None
        return UNBOUNDED_HOLD if header >= UNBOUNDED_HOLD else ceil(header)
    if not isinstance(header, str):
        return None
    value = header.strip()
    if value.isascii() and value.isdigit():
        digits = value.lstrip('0') or '0'
        if len(digits) > len(str(UNBOUNDED_HOLD)):
            return UNBOUNDED_HOLD
        return min(UNBOUNDED_HOLD, int(digits))
    try:
        when = parsedate_to_datetime(value)
        if when.tzinfo is None:
            return None
        return max(0, ceil(when.timestamp() - (time() if now is None else now)))
    except (ValueError, TypeError, OverflowError, AttributeError, OSError):
        return None


async def await_local_completion(pending):
    try:
        return await asyncio.shield(pending)
    except asyncio.CancelledError:
        # Even another cancellation cannot terminate the admitted local work.
        # Consume its result/error before leaving with the original cancellation.
        while not pending.done():
            try:await asyncio.shield(pending)
            except asyncio.CancelledError:continue
            except Exception:break
        if not pending.cancelled():pending.exception()
        raise


async def finish_local_thread(function,*args):
    """Drain one admitted local write before its async owner can exit."""
    loop=asyncio.get_running_loop()
    pending=loop.run_in_executor(None,copy_context().run,function,*args)
    return await await_local_completion(pending)


class GarminReadPool:
    def __init__(self, workers=12, capacity=48):
        self.executor = ThreadPoolExecutor(max_workers=workers, thread_name_prefix='garmin-source')
        self.capacity = capacity
        self.lock = RLock()
        self.pending = {}
        self.batches = {}

    def _expire(self, now):
        for token, (deadline, _, _, _) in list(self.batches.items()):
            if deadline <= now:
                del self.batches[token]

    def retain(self, day, batch, *, jobs=None):
        with self.lock:
            now = monotonic()
            self._expire(now)
            if jobs is not None:
                for token, (_, namespace, retained, complete) in self.batches.items():
                    if not complete and namespace == day and retained['force'] == batch['force'] and retained.get('jobs', retained.get('main')) == jobs:
                        return token
            if len(self.batches) >= 8:
                completed = next((token for token, entry in self.batches.items() if entry[3]), None)
                if completed is None:
                    return None
                del self.batches[completed]
            token = uuid4().hex
            self.batches[token] = (now + 60, day, batch, False)
            return token

    def resume(self, day, token):
        with self.lock:
            self._expire(monotonic())
            entry = self.batches.get(token)
            return entry[2] if entry and entry[1] == day else None

    def finish(self, day, token):
        # Finished results can still be replayed until TTL or capacity pressure.
        with self.lock:
            entry = self.batches.get(token)
            if entry and entry[1] == day:
                self.batches[token] = (*entry[:3], True)

    def deferred_jobs(self, jobs, reads):
        """Retry only reads that could not enter the pool."""
        with self.lock:
            for name, future in jobs.items():
                if getattr(future, 'saturated', False):
                    jobs[name] = self.submit(*reads[name])
            return jobs.copy()

    def detail_jobs(self, batch, reads, *, retry=False):
        with self.lock:
            if not batch['details']:
                batch['details'] = {name: self.submit(*args) for name, args in reads.items()}
            elif retry:
                return self.deferred_jobs(batch['details'], reads)
            return batch['details'].copy()

    def submit(self, key, read):
        # A forced reader shares an already admitted source; its bypass applies to new reads.
        with self.lock:
            if key in self.pending:
                return self.pending[key]
            if len(self.pending) >= self.capacity:
                busy = Future()
                busy.saturated = True
                busy.set_result({'ok': False, 'status': 503, '_pending': True, 'message': 'Garminovi izvori trenutačno su zauzeti.'})
                return busy
            future = self.executor.submit(copy_context().run, read)
            self.pending[key] = future

            def release(_):
                with self.lock:
                    self.pending.pop(key, None)

            future.add_done_callback(release)
            return future

    def collect_dashboard(self, jobs, timeout, grace=.6, *, critical=()):
        """Allow a final grace window once the first view or most sources are ready."""
        deadline = monotonic() + max(timeout, 0)
        remaining = set(jobs.values())
        threshold = len(remaining) // 2
        critical = set(critical)
        while len(remaining) > threshold:
            if critical and not (remaining & critical):
                if all(not f.cancelled() and f.exception() is None and f.result().get('ok') for f in critical):
                    break
                # A failed core read must not cut off other potentially useful sources.
                critical.clear()
            budget = deadline - monotonic()
            if budget <= 0:
                break
            _, remaining = wait(remaining, timeout=budget, return_when=FIRST_COMPLETED)
        return self.collect(jobs, min(grace, max(0, deadline - monotonic())))

    def collect(self, jobs, timeout):
        """Completed sources remain usable even when another read is still warming its cache."""
        if not jobs:
            return {}
        done, _ = wait(set(jobs.values()), timeout=max(0, timeout))
        results = {}
        for name, future in jobs.items():
            if future not in done:
                results[name] = {'ok': False, 'status': 504, '_pending': True, 'message': 'Izvor nije odgovorio na vrijeme.'}
            else:
                try:
                    results[name] = future.result()
                except Exception:
                    results[name] = {'ok': False, 'status': 503, 'message': 'Garminov izvor trenutačno nije dostupan.'}
        return results


dashboard_reads = GarminReadPool()
