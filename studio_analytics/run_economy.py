"""Descriptive differences on paired kilometres, in the archive's native units."""
from math import isclose
from statistics import median

MIN_PAIRS = 3
MIN_HALF_COVERAGE = .60
METRICS = ('pace', 'pulse', 'power', 'cadence', 'strideLength', 'groundContactTime')
# These are comparison tolerances, not cutoffs for a physiological effect.
POWER_PCT = 5
ASCENT_M = 3
HEAD_KMH = 3


def _paired(rows, key):
    differences = []
    for row in rows:
        a, b = row['first'][key], row['second'][key]
        if a is not None and b is not None:
            differences.append(a - b)
    n = len(differences)
    return dict(n=n, delta=round(median(differences), 4) if n >= MIN_PAIRS else None)


def _within(a, b, limit):
    # Decimal boundary readings such as 4.4 - 1.4 must still qualify at 3 m.
    difference = abs(a - b)
    return difference <= limit or isclose(difference, limit, rel_tol=1e-12)


def _similar_load(row):
    a, b = row['first'], row['second']
    if any(side[k] is None for side in (a, b) for k in ('power', 'ascent', 'head')):
        return False
    # Use the pair mean so swapping activities cannot change membership.
    mean_power = (a['power'] + b['power']) / 2
    return (min(a['power'], b['power']) > 0
            and _within(a['power'], b['power'], mean_power * POWER_PCT / 100)
            and _within(a['ascent'], b['ascent'], ASCENT_M)
            and _within(a['head'], b['head'], HEAD_KMH))


def _change(rows, common_km):
    """Split the common distance before filtering gaps, omitting an odd centre."""
    half = common_km // 2
    if half < MIN_PAIRS:
        return None
    early = _paired((r for r in rows if r['km'] <= half), 'pulse')
    late = _paired((r for r in rows if r['km'] > common_km - half), 'pulse')
    if min(early['n'], late['n']) < max(MIN_PAIRS, half * MIN_HALF_COVERAGE):
        return None
    return dict(earlyDelta=early['delta'], lateDelta=late['delta'],
                earlyN=early['n'], lateN=late['n'])


def economy(comparison):
    """Use only the validated, pace-matched rows returned by run_duel.compare_splits."""
    rows = [row for row in comparison['km'] if row['comparable']]
    metrics = {key: _paired(rows, key) for key in METRICS}
    strict = _paired((row for row in rows if _similar_load(row)), 'pulse')
    return dict(matched=len(rows), minimum=MIN_PAIRS, metrics=metrics,
                strict=dict(n=strict['n'], pulseDelta=strict['delta'], powerPct=POWER_PCT,
                            ascentM=ASCENT_M, headKmh=HEAD_KMH),
                change=_change(rows, comparison['commonKm']))
