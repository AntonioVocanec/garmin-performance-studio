"""Retrospective pulse at the observed effort within a single runner's task cohort."""
from datetime import date, timedelta
from statistics import median

from .health import finite
from .run_duel import sensor
from .run_economy import ASCENT_M, HEAD_KMH, POWER_PCT
from .run_patterns import headwind, same_task
from .training import quantile

MIN_PEERS = 5
MIN_CHECKS = 3
# Matching tolerances, not thresholds for physiological effects.
LIMITS = dict(pace=6, ascent=ASCENT_M, temp=4, humidity=10, head=HEAD_KMH, load=30)


def _steady(run):
    return (run['type'] == 'running' and run['plan']['intent'] in ('easy', 'recovery')
            and (finite(run.get('distanceMeters')) or 0) >= 2000)


def _sample(run, load, store):
    duration = finite(run.get('durationSeconds'))
    if not duration or duration < 0:
        return None
    data = store.read(run)
    if sensor(run, data)['status'] != 'ok':
        return None
    km = run['distanceMeters'] / 1000
    gain = finite(run.get('elevationGain'))
    powers = [p for s in data['km'] if 1 <= s['km'] <= int(km)
              and (p := finite(s.get('power'))) is not None and 0 < p <= 2000]
    return dict(day=run['date'], km=km, duration=duration,
                pace=finite(run['paceSecondsPerKm']), pulse=finite(run['avgHeartRate']),
                ascent=gain/km if gain is not None and gain >= 0 else None,
                power=median(powers) if len(powers) >= .9 * int(km) else None,
                temp=finite(data.get('temperature')), humidity=finite(data.get('humidity')),
                head=finite(headwind(data, km)), load=finite(load))


def _similar(target, old):
    # The cohort was matched to the selected run. Recheck distance and duration
    # against each historical test run, which can differ from the selected run.
    if any(not .8 <= old[k] / target[k] <= 1.2 for k in ('km', 'duration')):
        return False
    if target['power'] is not None and old['power'] is not None:
        mean = (target['power'] + old['power']) / 2
        if abs(target['power'] - old['power']) > mean * POWER_PCT / 100:
            return False
    return all(target[k] is None or old[k] is None or abs(target[k]-old[k]) <= limit
               for k, limit in LIMITS.items())


def _estimate(target, history):
    # Resolve duplicate dates relative to this target, never by pulse or by a
    # future run's distance. The same selection rule applies to every fold.
    nearest = {}
    for r in history:
        if r['day'] >= target['day']:
            continue
        old = nearest.get(r['day'])
        if old is None or abs(r['km']-target['km']) < abs(old['km']-target['km']):
            nearest[r['day']] = r
    peers = [r for r in nearest.values() if _similar(target, r)]
    value = median(r['pulse'] for r in peers) if len(peers) >= MIN_PEERS else None
    return value, peers


def expected(run, rows, runs, store, *, validation_loads=None):
    """Walk forward within the screened diagnostic cohort, one observation per date.

    Only previous-day load enters the match. The selected run's pulse and its
    pulse-derived training load are never predictors or validation outcomes.
    """
    result = dict(status='task', actual=None, center=None, low=None, high=None, delta=None,
                  n=0, dates=[], mae=None, checks=[], factors=[])
    if not _steady(run):
        return result
    current = _sample(run, run.get('previousLoad'), store)
    if current is None:
        return dict(result, status='sensor')

    by_id = {str(r['id']): r for r in runs if r['date'] < run['date']}
    history = []
    if validation_loads is None:
        used = set()
        for row in sorted(rows, key=lambda x: (x['day'], str(x['activityId']))):
            key = str(row['activityId'])
            old = by_id.get(key)
            if (not old or key == str(run['id']) or old['date'] != row['day'] or row['day'] in used
                    or row.get('partial') or finite(row.get('pulse')) is None
                    or not _steady(old) or not same_task(run, old)):
                continue
            sample = _sample(old, row.get('load'), store)
            if sample:
                history.append(sample)
                used.add(sample['day'])
    else:
        for old in sorted(by_id.values(), key=lambda r: (r['date'], str(r['id']))):
            if not _steady(old) or old['plan']['intent'] != run['plan']['intent']:
                continue
            yesterday = str(date.fromisoformat(old['date']) - timedelta(days=1))
            sample = _sample(old, validation_loads.get(yesterday, {}).get('load'), store)
            if sample:
                history.append(sample)
    center, peers = _estimate(current, history)
    factors = [k for k in ('duration', 'power', *LIMITS)
               if current[k] is not None and any(r[k] is not None for r in peers)]
    result.update(actual=current['pulse'], n=len(peers), dates=[r['day'] for r in peers],
                  factors=factors)
    if center is None:
        return dict(result, status='history')

    # Do not limit the training folds to current's nearest neighbours. Each
    # historical target independently selects its peers from earlier dates.
    errors = []
    checked = set()
    for i, target in enumerate(history):
        if target['day'] in checked:
            continue
        predicted, references = _estimate(target, history[:i])
        if predicted is None:
            continue
        checked.add(target['day'])
        result['checks'].append(dict(day=target['day'], n=len(references),
                                     through=references[-1]['day'], actual=target['pulse'],
                                     predicted=predicted))
        errors.append(abs(target['pulse'] - predicted))
    if len(errors) < MIN_CHECKS:
        return dict(result, status='validation')

    # Descriptive error band, not guaranteed coverage. Retain at least one bpm
    # of uncertainty even if all archived readings rounded to the same value.
    width = max(1, quantile(errors, .8))
    return dict(result, status='ok', center=center, low=round(center-width, 2),
                high=round(center+width, 2), delta=round(current['pulse']-center, 2),
                mae=round(sum(errors)/len(errors), 2))
