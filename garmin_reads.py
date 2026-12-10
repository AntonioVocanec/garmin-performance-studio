"""Bound the wait and concurrency of independent dashboard source reads."""
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from time import monotonic
from threading import RLock
from contextvars import copy_context


class GarminReadPool:
    def __init__(self, workers=12, capacity=48):
        self.executor = ThreadPoolExecutor(max_workers=workers, thread_name_prefix='garmin-source')
        self.capacity = capacity
        self.lock = RLock()
        self.pending = {}

    def submit(self, key, read):
        with self.lock:
            if key in self.pending:
                return self.pending[key]
            if len(self.pending) >= self.capacity:
                busy = Future()
                busy.set_result({'ok': False, 'status': 503, 'message': 'Garminovi izvori trenutačno su zauzeti.'})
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
                results[name] = {'ok': False, 'status': 504, 'message': 'Izvor nije odgovorio na vrijeme.'}
            else:
                try:
                    results[name] = future.result()
                except Exception:
                    results[name] = {'ok': False, 'status': 503, 'message': 'Garminov izvor trenutačno nije dostupan.'}
        return results


dashboard_reads = GarminReadPool()
