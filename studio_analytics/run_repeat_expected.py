"""Per-repeat references from distinct earlier dates with the same archived plan."""
from statistics import median

from .health import finite
from .run_diagnostics import comparable, tasks
from .run_duel import sensor
from .run_patterns import valid_pair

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
    return tasks(data)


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


def repeat_expected(run, runs, store):
    result = dict(status='missing', dates=[], n=0, rows=[], first=None, direction=None)
    data = store.read(run)
    work = _work(data)
    if not work:
        return result
    if sensor(run, data)['status'] == 'check':
        return dict(result, status='sensor')
    history = {}
    for other in sorted(runs, key=lambda r: (r['date'], str(r['id']))):
        day = other['date']
        if (day >= run['date'] or str(other['id']) == str(run['id'])
                or other['type'] != run['type'] or other['plan']['intent'] != 'intervals'):
            continue
        old = store.read(other)
        if old.get('protocol') != data['protocol'] or sensor(other, old)['status'] == 'check':
            continue
        prior = _work(old)
        if (len(prior) == len(work) and all(a['number'] == b['number'] for a,b in zip(work, prior))):
            history.setdefault(day, []).append(prior)
    result.update(n=len(history), dates=list(history), status='history')
    previous = None
    for i, lap in enumerate(work):
        pulses, drops = [], []
        actual = _pulse(lap)
        mode, seconds, drop = _recovery(lap)
        for candidates in history.values():
            # A second activity on the same day may be the only valid match.
            # Select by pace before comparing pulse, with one vote per day.
            eligible = (prior[i] for prior in candidates if comparable(lap, prior[i])
                        and abs(lap['pace'] - prior[i]['pace']) <= PACE_LIMIT
                        and _pulse(prior[i]) is not None)
            old = min(eligible, key=lambda row: abs(lap['pace'] - row['pace']), default=None)
            if old is None:
                continue
            pulse = _pulse(old)
            pulses.append(pulse)
            old_mode, _, _ = _recovery(old)
            if (mode != old_mode or seconds is None or lap['restKind'] != old.get('restKind')
                    or old.get('restReason') == 'gap' or (finite(old.get('recovery')) or 0) < seconds
                    or abs(lap['recovery'] - old['recovery']) > 5):
                continue
            value = finite(old.get('drop' + str(seconds)))
            if value is not None and abs(value) <= 200:
                drops.append(value)
        pulse = _metric(actual, pulses)
        recovery = _metric(drop if actual is not None else None, drops)
        result['rows'].append(dict(number=lap['number'], mode=mode, seconds=seconds,
                                   pulse=pulse, recovery=recovery))
        direction = None
        if pulse['delta'] is not None:
            result['status'] = 'ok'
            if actual > max(pulses):
                direction = 'higher'
            elif actual < min(pulses):
                direction = 'lower'
        if direction and direction == previous and result['first'] is None:
            result.update(first=work[i-1]['number'], direction=direction)
        previous = direction
    return result
