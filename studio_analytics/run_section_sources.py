"""Bounded read-only acquisition of Garmin tracks, exclusive to explicit section requests."""
import re
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from time import monotonic

from .run_conditions import _valid_source

BATCH = 5
TTL = 300
CAPACITY = 96
OUTDOOR = ('running', 'trail_running', 'track_running')


def eligible(anchor, r, end_m, allow_unknown):
    if r['type'] != anchor['type']:
        return 'subtype'
    if r['distanceMeters'] is None or r['distanceMeters'] + 1e-8 < end_m:
        return 'sectionShort'
    if 'undecided' in (r['intent'], anchor['intent']):
        if not allow_unknown:
            return 'unknownPurpose'
    elif r['intent'] != anchor['intent']:
        return 'purpose'
    if not re.fullmatch(r'[1-9][0-9]{0,19}', r['id']):
        return 'sectionMissing'
    return None


def priority(r):
    # No selection by pace, heart rate or by the magnitude of the carbohydrate intake.
    food = r['food'][0]
    complete = food['complete'] and food['entries'] and food['carbs'] is not None and not food['estimated']
    return r['intent'] == 'undecided', not complete


class SectionReader:
    """Keep the reduced track briefly in this server process. Never return it to a client."""

    def __init__(self, read, paths):
        self.read = read
        self.paths = paths
        self.cache = OrderedDict()
        self.lock = Lock()

    @staticmethod
    def key(run):
        return tuple(run.get(k) for k in ('id', 'type', 'date', 'distanceMeters', 'durationSeconds'))

    def cached(self, run):
        with self.lock:
            now = monotonic()
            while self.cache and next(iter(self.cache.values()))[0] <= now:
                self.cache.popitem(last=False)
            entry = self.cache.get(self.key(run))
            return entry[1] if entry else None

    def _source(self, path, params):
        try:
            response = self.read(path, params)
        except (OSError, ValueError, OverflowError):
            return {}
        return _valid_source(response) if isinstance(response, dict) else {}

    def _fetch(self, run):
        from .run_sections import prepare_source

        paths = self.paths(run['id'])
        summary = self._source(*paths['summary'])
        if not summary or str(summary.get('activityId')) != run['id']:
            return None
        path, params = paths['chart']
        chart = self._source(path, params)
        if not chart or str(chart.get('activityId')) != run['id']:
            return None
        result = prepare_source(run, summary, chart)
        if chart.get('detailsAvailable') is not False and sum(x.meters for x in result['legs']) < .95*run['distanceMeters']:
            geo = self._source(path, {**params, 'maxPolylineSize': 1200})
            if geo:
                result = prepare_source(run, summary, chart, geo)
        return result

    def load(self, run):
        found = self.cached(run)
        if found and found['legs']:
            return found
        result = self._fetch(run)
        # Remember a failed attempt when displaying a different batch. A click
        # requesting this batch again retries only failed or expired sources.
        if not result or not result['legs']:
            result = {'legs': ()}
        with self.lock:
            key = self.key(run)
            now = monotonic()
            previous = self.cache.get(key)
            if not result['legs'] and previous and previous[0] > now and previous[1]['legs']:
                return previous[1]
            self.cache.pop(key, None)
            self.cache[key] = now + TTL, result
            while len(self.cache) > CAPACITY:
                self.cache.popitem(last=False)
        return result

    def compare(self, report, offset, length, batch, unknown):
        from .run_sections import compare_sections, section_window

        anchor = report['anchor']
        if anchor['type'] not in OUTDOOR:
            raise ValueError('sectionIndoor')
        offset, length = section_window(report, offset, length)
        prior = [r for r in report['candidates'] if r['date'] < report['day'] and r['id'] != anchor['id']]
        reasons = {r['id']: eligible(anchor, r, offset+length, unknown) for r in prior}
        ordered = sorted((r for r in prior if not reasons[r['id']]), key=priority)
        if batch < 0 or (batch and batch*BATCH >= len(ordered)):
            raise ValueError('sectionBatch')
        sources = {anchor['id']: self.load(anchor)}
        # A trace may exist without a trustworthy pulse or ascent. Validate
        # this exact interval before triggering a single prior-run request.
        check = compare_sections(None, dict(report, candidates=[]), offset, length, sources=sources)
        if check['anchor']['reason']:
            result = compare_sections(None, report, offset, length, sources=sources)
            retry = batch if result['anchor']['reason'] == 'sectionMissing' else None
            result['section'].update(batch=batch, nextBatch=None, retryBatch=retry, eligibleRuns=len(ordered),
                                     loadedRuns=0, batchSize=BATCH, pendingRuns=len(ordered), failedRuns=0,
                                     partial=True, allowUnknown=unknown)
            return result
        selected = ordered[batch*BATCH:(batch+1)*BATCH]
        if selected:
            # A click requests at most five new prior activities.
            with ThreadPoolExecutor(max_workers=2) as pool:
                for r, source in zip(selected, pool.map(self.load, selected)):
                    sources[r['id']] = source
        for r in ordered:
            if r['id'] not in sources:
                previous = self.cached(r)
                if previous:
                    sources[r['id']] = previous
        result = compare_sections(None, report, offset, length, sources=sources)
        for row in result['candidates']:
            key = row['id']
            if reasons[key]:
                row['reason'] = reasons[key]
            elif key not in sources:
                row['reason'] = 'sectionPending'
        pending = [i//BATCH for i,r in enumerate(ordered) if r['id'] not in sources]
        failed = [i//BATCH for i,r in enumerate(ordered)
                  if r['id'] in sources and not sources[r['id']]['legs']]
        # After a changed filter or cache expiry, pending work can also lie
        # before the current page. Cycle forward without skipping earlier runs.
        def following(batches):
            return next((n for n in batches if n > batch), batches[0] if batches else None)

        result['section'].update(batch=batch, nextBatch=following(pending), retryBatch=following(failed),
                                 eligibleRuns=len(ordered), batchSize=BATCH, allowUnknown=unknown,
                                 loadedRuns=len(ordered)-len(pending)-len(failed),
                                 pendingRuns=len(pending), failedRuns=len(failed),
                                 partial=result['section']['measuredRuns'] < len(ordered))
        return result
