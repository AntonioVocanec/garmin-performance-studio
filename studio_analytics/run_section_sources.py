"""Bounded read-only acquisition of Garmin tracks, exclusive to explicit section requests."""
import re
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
from concurrent.futures import Future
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
    if 'undecided' in (r.get('intent') or 'undecided', anchor.get('intent') or 'undecided'):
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
    return (r.get('intent') or 'undecided') == 'undecided', not complete


def connect_chart(core, key, params):
    """Read the chart from the existing Connect session for this analysis only."""
    def fetch():
        if not core._external_reads.acquire(timeout=core.DASHBOARD_SOURCE_BUDGET):
            return dict(ok=False, status=503)
        try:
            api = core._get_garmin_connect_client()
            return dict(ok=True, data=api.get_activity_details(
                key, maxchart=params['maxChartSize'], maxpoly=params['maxPolylineSize']))
        except Exception as exc:
            core._native_limit(exc)
            return dict(ok=False, status=503)
        finally:
            core._external_reads.release()
    return core.cached_call(f"run-connect-chart:{key}:{params['maxChartSize']}:{params['maxPolylineSize']}", fetch)


class SectionReader:
    """Keep the reduced track briefly in this server process. Never return it to a client."""

    def __init__(self, read, paths, connect=None):
        self.read = read
        self.paths = paths
        self.connect = connect
        self.cache = OrderedDict()
        self.lock = Lock()
        self.inflight = {}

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

    def _source(self, path, params, issues=None, chart_id=None):
        try:
            response = self.read(path, params)
            if (chart_id and self.connect and isinstance(response, dict)
                    and not response.get('ok') and response.get('status') == 404):
                response = self.connect(chart_id, params)
        except (OSError, ValueError, OverflowError):
            return {}
        if issues is not None and isinstance(response,dict) and response.get('status')==429:
            issues.append('limited')
        return _valid_source(response) if isinstance(response, dict) else {}

    def _fetch(self, run):
        from .run_sections import prepare_source

        paths = self.paths(run['id'])
        issues=[]
        summary = self._source(*paths['summary'],issues=issues)
        if not summary or str(summary.get('activityId')) != run['id']:
            return {'legs':(), 'limited':bool(issues)}
        path, params = paths['chart']
        chart = self._source(path, params, issues, run['id'])
        if not chart or str(chart.get('activityId')) != run['id']:
            return {'legs':(), 'limited':bool(issues)}
        result = prepare_source(run, summary, chart)
        if chart.get('detailsAvailable') is not False and sum(x.meters for x in result['legs']) < .95*run['distanceMeters']:
            geo = self._source(path, {**params, 'maxPolylineSize': 1200}, issues, run['id'])
            if geo:
                result = prepare_source(run, summary, chart, geo)
        if issues:
            result['limited']=True
        elif getattr(self,'local',None):
            self.local.track(run,result,chart)
            if result['legs'] and getattr(self.local,'folder',None):
                from .run_wind_cache import WindHistory
                result['_windHistory'] = WindHistory(self.local,run)
        return result

    def load(self, run):
        found = self.cached(run)
        if found and found['legs']:
            return found
        key = self.key(run)
        with self.lock:
            pending = self.inflight.get(key)
            if pending is None:
                self.inflight[key] = future = Future()
        if pending is not None:
            return pending.result()
        try:
            result = self._load_once(run)
            future.set_result(result)
            return result
        except BaseException as exc:
            future.set_exception(exc)
            raise
        finally:
            with self.lock:
                self.inflight.pop(key, None)

    def _load_once(self, run):
        found = self.cached(run)
        if found and found['legs']:
            return found
        result = self._fetch(run)
        # Remember a failed attempt when displaying a different batch. A click
        # requesting this batch again retries only failed or expired sources.
        if not result or not result['legs']:
            result = {'legs': (), 'limited':bool(result and result.get('limited'))}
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

    def compare(self, report, offset, length, batch, unknown, *, future=False, match_roles=True,
                _context=None, weather=False):
        from .run_sections import compare_sections, section_window
        from .run_structure import enrich

        anchor = report['anchor']
        if anchor['type'] not in OUTDOOR:
            raise ValueError('sectionIndoor')
        offset, length = section_window(report, offset, length)
        if future:
            unknown = False
        prior = [r for r in report['candidates'] if r['id'] != anchor['id']
                 and (r['date'] > report['day'] if future else r['date'] < report['day'])]
        if future:
            prior.sort(key=lambda r:r['date'])
            report = dict(report, candidates=prior)
        reasons = {r['id']: eligible(anchor, r, offset+length, unknown) for r in prior}
        # Keep a stable batch order when loading additional block information.
        # Role conflicts are assessed after the relevant five traces are loaded.
        ordered = [r for r in prior if not reasons[r['id']]]
        if not future:
            ordered.sort(key=priority)
        if type(batch) is not int or batch < 0 or (batch and batch*BATCH >= len(ordered)):
            raise ValueError('sectionBatch')
        if future and not ordered:
            # A saved comparison with no compatible later date needs no Garmin
            # request, including for the anchor. Never substitute whole-run pace.
            result = compare_sections(None, report, offset, length, future=True)
            result['anchor']['reason'] = ('unknownPurpose' if (anchor.get('intent') or 'undecided')=='undecided'
                                          else 'sectionPending')
            for row in result['candidates']:
                row['reason'] = reasons[row['id']]
            result['section'].update(batch=0, nextBatch=None, retryBatch=None, eligibleRuns=0,
                                     loadedRuns=0, batchSize=BATCH, pendingRuns=0, failedRuns=0,
                                     partial=False, allowUnknown=False)
            return result
        preview = _context is not None and _context.get('preview')
        acquisition = monotonic()
        reused={r['id'] for r in ordered if (self.cached(r) or {}).get('legs')} if _context is not None else set()
        sources = {anchor['id']: self.load(anchor)}
        if sources[anchor['id']]['legs']:
            anchor = enrich(anchor, self, cached_only=bool(preview))
            report = dict(report, anchor=anchor)
        if _context is not None:
            # Private calculation input for progression, never part of a response.
            _context.update(anchorMs=round((monotonic()-acquisition)*1000),sources=sources, batches={r['id']:i//BATCH for i,r in enumerate(ordered)})
        # A trace may exist without a trustworthy pulse or ascent. Validate
        # this exact interval before triggering a single prior-run request.
        check = compare_sections(None, dict(report, candidates=[]), offset, length, sources=sources)
        if check['anchor']['reason']:
            result = compare_sections(None, report, offset, length, sources=sources, future=future)
            retry = batch if result['anchor']['reason'] == 'sectionMissing' else None
            result['section'].update(batch=batch, nextBatch=None, retryBatch=retry, eligibleRuns=len(ordered),
                                     loadedRuns=0, batchSize=BATCH, pendingRuns=len(ordered), failedRuns=0,
                                     partial=True, allowUnknown=unknown)
            if _context is not None:
                result['section'].update(requestedRuns=0, reusedRuns=0,
                    limitedRuns=int(bool(sources[anchor['id']].get('limited'))))
            return result
        prior_start = monotonic()
        selected = [] if preview else ordered[batch*BATCH:(batch+1)*BATCH]
        # On first open, acquire at most one pair of uncached traces. Keep the
        # original page numbering so the user can finish that same page.
        if _context and _context.get('quick'):
            selected = [r for r in selected if not self.cached(r)][:2]
        enriched = {}
        if selected:
            # Keep both the track and its optional workout lookup within
            # the same two-worker limit, for at most five activity IDs.
            def load_row(row):
                source = self.load(row)
                return (enrich(row, self) if source['legs'] else row), source

            with ThreadPoolExecutor(max_workers=2) as pool:
                for r, source in pool.map(load_row, selected):
                    sources[r['id']] = source
                    enriched[r['id']] = r
        if _context is not None:
            _context['historyMs']=round((monotonic()-prior_start)*1000)
        for r in ordered:
            if r['id'] not in sources:
                previous = self.cached(r)
                if previous:
                    sources[r['id']] = previous
                    if previous['legs']:
                        enriched[r['id']] = enrich(r, self, cached_only=True)
        candidates = [enriched.get(r['id'], r) for r in prior]
        result = compare_sections(None, dict(report, candidates=candidates), offset, length,
                                  sources=sources, future=future, match_roles=match_roles)
        for row in result['candidates']:
            key = row['id']
            if reasons[key]:
                row['reason'] = reasons[key]
            elif key not in sources:
                row['reason'] = 'sectionPending'
        if weather:
            from .run_section_weather import attach
            attach(result,sources,{anchor['id'],*(r['id'] for r in selected)})
        pending = [i//BATCH for i,r in enumerate(ordered) if r['id'] not in sources]
        failed = [i//BATCH for i,r in enumerate(ordered)
                  if r['id'] in sources and not sources[r['id']]['legs']]
        # After a changed filter or cache expiry, pending work can also lie
        # before the current page. Cycle forward without skipping earlier runs.
        def following(batches):
            return next((n for n in batches if n > batch), batches[0] if batches else None)

        if _context is not None:
            result['section'].update(reusedRuns=sum(bool(sources.get(key,{}).get('legs')) for key in reused),
                limitedRuns=sum(bool(src.get('limited')) for src in sources.values()),
                requestedRuns=sum(r['id'] not in reused for r in selected))
        result['section'].update(batch=batch, nextBatch=batch if batch in pending else following(pending), retryBatch=following(failed),
                                 eligibleRuns=len(ordered), batchSize=BATCH, allowUnknown=unknown,
                                 loadedRuns=len(ordered)-len(pending)-len(failed),
                                 pendingRuns=len(pending), failedRuns=len(failed),
                                 partial=result['section']['measuredRuns'] < len(ordered))
        return result
