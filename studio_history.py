"""Bounded local UTC-hour rollups for the existing single-process diagnostics writer."""
from bisect import bisect_left
from datetime import datetime, timezone
from math import ceil
import json
from threading import Lock
from time import time

BOUNDS = (1, 5, 10, 25, 50, 100, 200, 300, 500, 750, 1000, 2000, 5000, 10000)
COUNTERS = {'source cache hit', 'source cache miss', 'source cooldown hit', 'source fetch',
            'source 429', 'source stale fallback', 'health archive', 'health write lock', 'health sql', 'database backup', 'dashboard six sources complete',
            'dashboard incomplete', 'outbound HTTP'}
SLOTS = 169


def empty(hour):
    return dict(hour=hour, minutes=0, metrics={}, slow=[], workerPeak={})


def combine(dest, src):
    dest['minutes'] |= src['minutes']
    for key, peak in src['workerPeak'].items():
        dest['workerPeak'][key] = max(dest['workerPeak'].get(key, 0), peak)
    for name, row in src['metrics'].items():
        old = dest['metrics'].setdefault(name, [0, 0, 0, 0, [0]*(len(BOUNDS)+1)])
        for i in range(3):
            old[i] += row[i]
        old[3] = max(old[3], row[3])
        for i, count in enumerate(row[4]):
            old[4][i] += count
    dest['slow'] = (dest['slow'] + src['slow'])[-32:]


class HourlyHistory:
    def __init__(self, clock=time):
        self.clock = clock
        self.pending = {}
        self.lock = Lock()
        self.writer = Lock()

    def bucket(self, now):
        hour = int(now)//3600
        if hour not in self.pending and len(self.pending) >= SLOTS:
            del self.pending[min(self.pending)]
        return self.pending.setdefault(hour, empty(hour))

    def observe(self, label, ms, error, slow):
        category = 'api' if label.startswith('api ') else label
        if category != 'api' and not category.startswith('sqlite ') and category not in COUNTERS:
            return
        now = self.clock()
        with self.lock:
            bucket = self.bucket(now)
            row = bucket['metrics'].setdefault(category, [0, 0, 0, 0, [0]*(len(BOUNDS)+1)])
            row[0] += 1
            row[1] += int(error)
            row[2] += int(slow)
            row[3] = max(row[3], ms)
            row[4][bisect_left(BOUNDS, ms)] += 1
            if slow or error:
                bucket['slow'].append([int(now), label, ms, error])
                del bucket['slow'][:-32]

    def flush(self, directory, workers):
        with self.writer:
            directory.mkdir(exist_ok=True)
            now = self.clock()
            with self.lock:
                bucket = self.bucket(now)
                bucket['minutes'] |= 1 << (int(now)//60 % 60)
                for k, v in workers.items():
                    bucket['workerPeak'][k] = max(v, bucket['workerPeak'].get(k, 0))
                pending, self.pending = self.pending, {}
            try:
                for hour in sorted(tuple(pending)):
                    path = directory/f'{hour % SLOTS:03}.json'
                    prior = json.loads(path.read_bytes()) if path.exists() else empty(hour)
                    if prior['hour'] != hour:
                        prior = empty(hour)
                    combine(prior, pending[hour])
                    temp = path.with_suffix('.tmp')
                    temp.write_text(json.dumps(prior, separators=(',', ':')), encoding='utf8')
                    temp.replace(path)
                    del pending[hour]
            finally:
                with self.lock:
                    for hour, bucket in pending.items():
                        if hour in self.pending:
                            combine(bucket, self.pending[hour])
                        self.pending[hour] = bucket


def review(directory, hours, now=None):
    hour = int(time() if now is None else now)//3600
    total = empty(hour)
    minutes = 0
    rows = sorted((json.loads(p.read_bytes()) for p in directory.glob('*.json')), key=lambda r:r['hour'])
    for bucket in rows:
        if hour-hours < bucket['hour'] <= hour:
            minutes += bucket['minutes'].bit_count()
            combine(total, bucket)
    metrics = {}
    for name, (count, errors, slow, peak, hist) in total['metrics'].items():
        def percentile(q):
            target = ceil(count*q)
            for i, n in enumerate(hist):
                target -= n
                if target <= 0:
                    return min(peak, BOUNDS[i]) if i < len(BOUNDS) else peak
        metrics[name] = dict(count=count, errors=errors, slow=slow, maxMs=peak,
                             p50UpperMs=percentile(.5), p95UpperMs=percentile(.95))
    def ratio(a, b, inclusive=False):
        first = metrics.get(a, {}).get('count', 0)
        denominator = metrics.get(b, {}).get('count', 0) + (first if inclusive else 0)
        return first / denominator if denominator else None
    return dict(hours=hours, startUTC=datetime.fromtimestamp((hour-hours+1)*3600, timezone.utc).isoformat(),
                sampledMinutes=minutes, metrics=metrics, workerPeak=total['workerPeak'],
                source429PerFetch=ratio('source 429','source fetch'),
                completeShare=ratio('dashboard six sources complete','dashboard incomplete',True),
                cacheHitRate=ratio('source cache hit','source cache miss',True), recentSlow=total['slow'])


if __name__ == '__main__':
    import argparse
    from pathlib import Path
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    parser.add_argument('--hours', type=int, choices=(24,168), default=24)
    args = parser.parse_args()
    print(json.dumps(review(args.directory,args.hours), indent=2))
