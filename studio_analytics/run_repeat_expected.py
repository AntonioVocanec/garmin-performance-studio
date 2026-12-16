"""Exact plan and supporting cross-plan references with one vote per earlier date."""
from statistics import median

from .health import finite
from .run_diagnostics import comparable, tasks
from .run_duel import sensor
from .run_patterns import valid_pair
from .run_interval_session import session

MIN_DATES = 3
PACE_LIMIT = 6


def _work(data):
    # A protocol hash is written only once the archive has matched the plan.
    work = data.get('work') or []
    if not data.get('protocol') or len(work) < 2:
        return []
    for i, lap in enumerate(work, 1):
        if (lap.get('number') != i or not lap.get('unit')
                or any((finite(lap.get(k)) or 0) <= 0 for k in ('planned', 'target', 'seconds', 'pace'))):
            return []
    result = tasks(data)
    for lap in result:
        if lap.get('floatSeconds') and lap['number'] < len(work):
            lap['floatAfter'] = work[lap['number']]
    return result


def _pulse(lap):
    pulse = finite(lap.get('pulse'))
    if .9 <= (finite(lap.get('pulseCoverage')) or 0) <= 1 and valid_pair(lap.get('pace'), pulse):
        return pulse
    return None


def _recovery(lap):
    # Fixed checkpoints keep the drop comparable despite small timing errors.
    duration = finite(lap.get('recovery'))
    mode = 'float' if lap.get('floatSeconds') else 'rest' if lap.get('rest') else 'none'
    if (mode == 'none' or lap.get('restKind') not in ('active', 'still')
            or lap.get('restReason') == 'gap' or duration is None or duration < 30):
        return mode, None, None
    seconds = 60 if duration >= 60 else 30
    drop = finite(lap.get('drop' + str(seconds)))
    return mode, seconds, drop if drop is not None and abs(drop) <= 200 else None


def _metric(actual, values):
    center = median(values) if len(values) >= MIN_DATES else None
    delta = round(actual - center, 2) if actual is not None and center is not None else None
    return dict(actual=actual, n=len(values), center=center, delta=delta)


def _matching_float(a, b):
    # A jog and a faster steady section of equal duration are different recoveries.
    left, right = a.get('floatAfter'), b.get('floatAfter')
    return (left is not None and right is not None
            and left['unit']==right['unit'] and left['planned']==right['planned']
            and not left.get('rest') and not right.get('rest')
            and abs(left['target'] - right['target']) <= 5
            and abs(left['pace'] - right['pace']) <= PACE_LIMIT)


def _other_prefix(work, prior):
    """Match only the common opening efforts, never realign a later rep after a mismatch."""
    for i, (lap, old) in enumerate(zip(work, prior)):
        if not comparable(lap, old) or abs(lap['pace'] - old['pace']) > PACE_LIMIT:
            break
        if i:
            left, right = work[i-1], prior[i-1]
            if (lap['mode'] == 'mixed' or left.get('restReason') == 'gap'
                    or right.get('restReason') == 'gap'
                    or lap['mode'] == 'float' and not _matching_float(left, right)):
                break
        yield old


def _drop(lap, old, mode, seconds, other):
    if seconds is None or old.get('restKind') != lap.get('restKind'):
        return None
    old_mode, _, _ = _recovery(old)
    if (mode != old_mode or old.get('restReason') == 'gap'
            or (finite(old.get('recovery')) or 0) < seconds
            or abs(lap['recovery'] - old['recovery']) > 5
            or other and mode == 'float' and not _matching_float(lap, old)):
        return None
    value = finite(old.get('drop' + str(seconds)))
    return value if value is not None and abs(value) <= 200 else None


def _append(result, lap, matches, previous, *, broader=False):
    mode, seconds, drop = _recovery(lap)
    actual = _pulse(lap)
    pulses, drops, extra, extra_drops = [], [], [], []
    for day, (old, other) in matches.items():
        pulses.append(_pulse(old))
        if other:
            extra.append(day)
        value = _drop(lap, old, mode, seconds, other)
        if value is not None:
            drops.append(value)
            if other:
                extra_drops.append(day)
    pulse = _metric(actual, pulses)
    row = dict(number=lap['number'], mode=mode, seconds=seconds, pulse=pulse,
               recovery=_metric(drop if actual is not None else None, drops))
    if broader:
        row.update(otherDates=sorted(extra), recoveryOtherDates=sorted(extra_drops))
    result['rows'].append(row)
    direction = None
    if pulse['delta'] is not None and (not broader or extra):
        result['status'] = 'ok'
        if actual > max(pulses):
            direction = 'higher'
        elif actual < min(pulses):
            direction = 'lower'
    if direction and direction == previous and result['first'] is None:
        result.update(first=result['rows'][-2]['number'], direction=direction)
    return direction


def repeat_expected(run, runs, store):
    result = dict(status='missing', dates=[], n=0, rows=[], first=None, direction=None, broader=None, session=None)
    data = store.read(run)
    work = _work(data)
    if not work:
        return result
    if sensor(run, data)['status'] == 'check':
        return dict(result, status='sensor')
    result['session'] = session(work,data.get('steps'))
    strict_dates = set()
    exact, extra = [{} for _ in work], [{} for _ in work]
    for other in sorted(runs, key=lambda r: (r['date'], str(r['id']))):
        day = other['date']
        if (day >= run['date'] or str(other['id']) == str(run['id'])
                or other['type'] != run['type'] or other['plan']['intent'] != 'intervals'):
            continue
        old = store.read(other)
        prior = _work(old)
        if not prior or sensor(other, old)['status'] == 'check':
            continue
        different = old['protocol'] != data['protocol']
        if different:
            candidates = _other_prefix(work, prior)
        else:
            if len(prior) != len(work) or any(a['number'] != b['number'] for a,b in zip(work, prior)):
                continue
            strict_dates.add(day)
            candidates = prior
        for i, candidate in enumerate(candidates):
            lap = work[i]
            gap = abs(lap['pace'] - candidate['pace'])
            if gap > PACE_LIMIT or not comparable(lap, candidate) or _pulse(candidate) is None:
                continue
            # Within a tier, choose by pace before inspecting the magnitude of the pulse.
            bucket = extra[i] if different else exact[i]
            if day not in bucket or gap < abs(lap['pace'] - bucket[day][0]['pace']):
                bucket[day] = (candidate, different)

    result.update(n=len(strict_dates), dates=sorted(strict_dates), status='history')
    broader = dict(status='history', rows=[], first=None, direction=None)
    dates = set()
    previous = previous_broad = None
    for i, lap in enumerate(work):
        previous = _append(result, lap, exact[i], previous)
        # Exact observations always win, even when another effort was closer in pace.
        combined = extra[i] | exact[i]
        dates.update(combined)
        previous_broad = _append(broader, lap, combined, previous_broad, broader=True)
    if any(row['otherDates'] for row in broader['rows']):
        result['broader'] = dict(broader, dates=sorted(dates), n=len(dates))
    return result
