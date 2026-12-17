"""Distance-aligned running progression against a single fixed set of dates.

Each explicit request can acquire one five-run batch. Only a separate wind
opt-in allows model lookups, using the existing coarse area and UTC-day reader.
No coordinates or individual physiological measurements of prior runs leave
this module. A missing tail never changes the reference set mid-chart.
"""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from statistics import median
from time import perf_counter

from . import run_weather
from .run_conditions import MIN_COVERAGE, _project
from .run_section_sources import OUTDOOR
from .run_sections import MIN_LENGTH, compare_sections, leg_range, plan_blocks
from .running import PACE_SECONDS, PULSE_BPM, measured

MIN_PLOT = 200
_KEYS = ('pulse', 'pace', 'movingPace', 'ascent', 'head', 'coverage', 'pulseCoverage', 'stoppedSeconds')


def _kind(blocks, start, end):
    observed, kinds = 0., set()
    for left, right, kind in blocks:
        overlap = min(end, right)-max(start, left)
        if overlap > 1e-8:
            observed += overlap
            kinds.add(kind)
    if observed+1e-8 < end-start:
        return 'distance'
    return next(iter(kinds)) if len(kinds)==1 else 'mixed'


def _ranges(total, step, blocks):
    """Keep the original boundaries and report even a very short remainder."""
    if step != 'plan':
        return [(start, min(total,start+step), start+step > total+1e-8)
                for start in range(0, int(total)+1, step) if start+1e-8 < total]
    if not blocks:
        raise ValueError('sectionPlan')
    spans = []
    cursor = 0.
    for start, end, _ in blocks:
        if start >= total:
            break
        if start > cursor+1e-8:
            spans.append((cursor, start, False))
        spans.append((start, min(total,end), end > total+1e-8))
        cursor = min(total,end)
    if not spans:
        raise ValueError('sectionPlan')
    if total > cursor+1e-8:
        spans.append((cursor, total, True))
    return spans


def _projected_wind(source, *, weather=None, retry=False):
    """Only this helper initiates a weather read, once per selected track."""
    legs = source.get('legs')
    if not legs or source.get('start') is None or source.get('end') is None:
        return ()
    mid = legs[len(legs)//2]
    try:
        from .run_wind_cache import history
        hours = history(source,mid,retry=retry)
    except (OSError, ValueError, OverflowError):
        return ()
    if not hours:
        return ()
    if weather is not None:
        from .run_conditions import _weather
        weather.update(_weather(hours,source['start'],source['end']) or {})
    lengths = defaultdict(float)
    return tuple(v[0] if (v := _project(leg, hours, lengths)) is not None else None for leg in legs)


def _wind_series(source, spans):
    """Distance weighting uses the intersection with each window, including cuts."""
    wind = source.get('_progressionWind')
    if wind is None:
        return None
    result = []
    for start, end, _ in spans:
        covered = total = 0.
        if wind and end-start >= MIN_PLOT:
            left, right = leg_range(source['legs'], start, end)
            for leg, head in zip(source['legs'][left:right], wind[left:right]):
                if head is None:
                    continue
                overlap = min(leg.offset+leg.meters,end)-max(start,leg.offset)
                if overlap > 0:
                    covered += overlap
                    total += overlap*head
        result.append(total/covered if covered+1e-8 >= MIN_COVERAGE*(end-start) else None)
    return result


def _weather(info, context, anchor_id, cohort, spans, wind):
    info.update(windLoadedRuns=0, windNextBatch=None, windRetryBatch=None)
    if not wind:
        return {}
    sources, batches = context['sources'], context['batches']
    keys = [anchor_id, *cohort]
    # A shorter valid reference may end before a remainder or the final quarter.
    # Such a tail cannot be recovered by asking the weather service again.
    observed = [(i,end) for i,(start,end,_) in enumerate(spans) if end-start >= MIN_PLOT]
    def complete(key):
        total = cohort[key]['totalMeters'] if key in cohort else spans[-1][1]
        return series[key] is not None and all(series[key][i] is not None
                                                for i,end in observed if end <= total+1e-8)

    series = {key:_wind_series(sources[key], spans) for key in keys}
    todo = [key for key in keys if (key==anchor_id or batches[key]==info['batch'])
            and sources[key]['legs'] and not complete(key)]
    if todo:
        def load(source):
            # A requested batch can already contain a failed or incomplete attempt.
            return _projected_wind(source, retry='_progressionWind' in source)

        with ThreadPoolExecutor(max_workers=2) as pool:
            for key, values in zip(todo, pool.map(load, (sources[k] for k in todo))):
                # The reduced source lives only for the reader's bounded TTL.
                sources[key]['_progressionWind'] = values
                series[key] = _wind_series(sources[key], spans)
    pending = sorted({batches[k] for k in cohort if series[k] is None})
    failed = sorted({batches[k] for k in cohort if series[k] is not None and not complete(k)})
    info['windLoadedRuns'] = sum(complete(key) for key in cohort)
    if pending:
        info['windNextBatch'] = pending[0]
    if failed:
        info['windRetryBatch'] = next((b for b in failed if b>info['batch']), failed[0])
    elif sources[anchor_id]['legs'] and not complete(anchor_id):
        info['windRetryBatch'] = info['batch']
    return {key:values for key,values in series.items() if values is not None}


def _values(row, series, index):
    if not row:
        return dict.fromkeys(_KEYS)
    section = row['section']
    return dict(pulse=row['avgHeartRate'], pace=row['paceSecondsPerKm'],
                movingPace=section['movingPace'], ascent=row['elevationGain'],
                head=series[row['id']][index] if row['id'] in series else None,
                coverage=section['coverage'], pulseCoverage=section['pulseCoverage'],
                stoppedSeconds=section['stoppedSeconds'])


def _reject(row, same_route, profile, unknown):
    if row['reason'] and not (unknown and row['reason']=='unknownPurpose'):
        return row['reason']
    if same_route and row['section']['sameRoute'] is not True:
        return 'sectionRoute'
    if profile and row['section']['similarProfile'] is not True:
        return 'sectionProfile'
    return None


def _window(span, blocks, result, cohort, series, index, same_route, profile, unknown):
    start, end, tail = span
    anchor = result['anchor'] if result else None
    rows = [r for r in result['candidates'] if r['id'] in cohort] if result else []
    current = _values(anchor, series, index)
    reference = dict.fromkeys(_KEYS)
    reason = anchor['reason'] if anchor else 'sectionTail'
    if not reason and not cohort:
        reason = 'noReferences'
    if not reason:
        reason = next((r for row in rows if (r := _reject(row, same_route, profile, unknown))), None)
        if not reason and len(rows) != len(cohort):
            reason = 'sectionMissing'
    values = [_values(r, series, index) for r in rows]
    if not reason:
        for key in _KEYS:
            numbers = [v[key] for v in values if v[key] is not None]
            if len(numbers)==len(cohort):
                reference[key] = median(numbers)
    delta = {k:current[k]-reference[k] if current[k] is not None and reference[k] is not None
             else None for k in _KEYS}
    roles = [r['section']['roleConfirmed'] for r in rows]
    confirmed = False if False in roles else True if roles and all(roles) else None
    return dict(startMeters=start, endMeters=end, kind=_kind(blocks,start,end), tail=tail,
                current=current, reference=reference, delta=delta, reason=reason,
                sameRouteRuns=sum(r['section']['sameRoute'] is True for r in rows),
                similarProfileRuns=sum(r['section']['similarProfile'] is True for r in rows),
                roleConfirmed=confirmed, windDays=sum(v['head'] is not None for v in values))


def _departure(windows, reliable):
    """First distance with two consecutive departures at comparable effort/speed."""
    result = {'pulse':None, 'pace':None}
    if not reliable:
        return result
    previous = dict(result)
    for window in windows:
        delta = window['delta']
        usable = (not window['tail'] and not window['reason'] and window['roleConfirmed'] is not False
                  and all(delta[k] is not None for k in ('pulse','pace','movingPace')))
        for key in result:
            if not usable:
                departed = False
            elif key=='pulse':
                departed = (delta['pulse'] >= 3 and abs(delta['pace']) <= PACE_SECONDS
                            and abs(delta['movingPace']) <= PACE_SECONDS)
            else:
                departed = (delta['pace'] >= 5 and delta['movingPace'] >= 5
                            and abs(delta['pulse']) <= PULSE_BPM)
            if departed and previous[key] is not None and result[key] is None:
                result[key] = previous[key]
            previous[key] = window['startMeters'] if departed else None
    return result


def progression(sections, report, step=1000, batch=0, unknown=False, wind=False,
                same_route=False, profile=False, match_roles=True, preview=False, quick=False):
    """Acquire one explicit batch, then compute every interval from that snapshot."""
    from .run_structure import enrich

    started=perf_counter()
    if preview:
        wind=False
    anchor = report['anchor']
    if anchor['type'] not in OUTDOOR:
        raise ValueError('sectionIndoor')
    total = measured(anchor, 'distanceMeters')
    if total is None or total < MIN_LENGTH or total > 500000:
        raise ValueError('sectionRange')
    if step in ('1000','2000','5000'):
        step = int(step)
    if step != 'plan' and (type(step) is not int or step not in (1000,2000,5000)):
        raise ValueError('sectionStep')
    if type(batch) is not int or batch < 0:
        raise ValueError('sectionBatch')
    if step=='plan':
        anchor = enrich(anchor, sections)
        report = dict(report, anchor=anchor)
    spans = _ranges(total, step, plan_blocks(anchor))
    covered = max((end for start,end,tail in spans if not tail), default=total)
    core = [i for i,(start,end,tail) in enumerate(spans) if not tail and end-start >= MIN_PLOT]
    if not core and len(spans)==1:
        core = [0]
    if not core:
        raise ValueError('sectionPlan')
    context = dict(preview=preview,quick=quick and not batch and not wind and not preview)
    initial = sections.compare(report, 0, max(covered, MIN_LENGTH), batch, unknown,
                               match_roles=match_roles, _context=context)
    acquired=perf_counter()
    info = initial['section']
    # Restore the actual total lengths before cutting new windows. Only the
    # preceding aggregate was clipped; all other source measurements are reused.
    def original(row):
        return dict(row, distanceMeters=row['section']['totalMeters'])

    anchor = original(initial['anchor'])
    blocks = plan_blocks(anchor)
    eligible, exclusions = [], Counter()
    for row in initial['candidates']:
        reason = _reject(row, False, False, unknown)
        if reason:
            exclusions[reason] += 1
        else:
            eligible.append(original(row))
    data = dict(report, anchor=anchor, candidates=eligible)
    spans.append((total*.75,total,False))
    results = [compare_sections(None, data, start, end-start, sources=context['sources'],
                                match_roles=match_roles, _minimum=MIN_PLOT)
               if end-start >= MIN_PLOT else None for start,end,_ in spans]
    cohort, dates = {}, set()
    for i, row in enumerate(eligible):
        reason = next((r for n in core if (r := _reject(results[n]['candidates'][i],
                                                        same_route,profile,unknown))), None)
        if not reason and row['date'] in dates:
            reason = 'duplicateDate'
        if reason:
            exclusions[reason] += 1
            continue
        dates.add(row['date'])
        cohort[row['id']] = dict(id=row['id'], date=row['date'], totalMeters=row['distanceMeters'])
    before_weather=perf_counter()
    series = _weather(info, context, anchor['id'], cohort, spans, wind)
    if wind and getattr(sections,'local',None):
        for run in [report['anchor'],*report.get('candidates',[])]:
            source=context['sources'].get(run['id'],{})
            if source.get('_progressionWind'):
                try:
                    sections.local.wind(run,source,source['_progressionWind'])
                except (OSError,ValueError,TypeError,KeyError):
                    pass  # Optional archive writes must not block interactive analysis.
    weather_time=perf_counter()-before_weather
    windows = [_window(span, blocks, results[i], cohort, series, i, same_route, profile, unknown)
               for i,span in enumerate(spans)]
    last = windows.pop()
    from .run_baseline import personal_ranges
    validation = (personal_ranges(results, windows, cohort, info['partial'])
                  if step==1000 and not preview and not unknown else None)
    from .run_insights import recurrence
    drift = (recurrence(results,windows,anchor,cohort,series)
             if step==1000 and not preview and not unknown and total>=10000
             and anchor.get('intent') in ('easy','long','tempo','recovery') else None)
    reliable = not preview and len(dates)>=3 and not unknown and not info['partial']
    timing=dict(anchorMs=context.get('anchorMs'),historyMs=context.get('historyMs'),
                weatherMs=round(weather_time*1000),sourceMs=round((acquired-started+weather_time)*1000),
                calculationMs=round((perf_counter()-acquired-weather_time)*1000))
    return dict(preview=preview,timing=timing,ok=True, day=report['day'], days=report['days'], activityId=anchor['id'],
                step=step, totalMeters=total, wind=wind, section=info, matchRoles=match_roles,
                relevant=[r['id'] for r in initial['candidates'] if r['date']<anchor['date']
                          and ((r['reason']=='unknownPurpose' and r['intent']=='undecided') or
                               (r.get('planStatus')=='inferred' and r['intent']==anchor['intent']
                                and r['type']==anchor['type'] and (r['section']['totalMeters'] or 0)>=covered))],
                planAvailable=bool(blocks), cohort=list(cohort.values()), windows=windows,
                excluded=[dict(reason=reason,count=count) for reason,count in exclusions.most_common()],
                finalQuarter=last, validation=validation, drift=drift, firstDeparture=_departure(windows, reliable))
