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


def _included(row, key):
    a, b = row['first'][key], row['second'][key]
    if a is None or b is None or (key == 'power' and min(a, b) <= 0):
        return None
    if key == 'power':
        return _within(a, b, (a+b)/2 * POWER_PCT / 100)
    return _within(a, b, ASCENT_M if key == 'ascent' else HEAD_KMH)


def stages(rows):
    """Nested descriptive subsets. A change in the median is not a factor effect."""
    result = [dict(key='pace', missing=0, excluded=0, **_paired(rows, 'pulse'))]
    for key in ('power', 'ascent', 'head'):
        checks = [(_included(row,key),row) for row in rows]
        rows = [row for ok,row in checks if ok]
        result.append(dict(key=key, missing=sum(ok is None for ok,_ in checks),
                           excluded=sum(ok is False for ok,_ in checks), **_paired(rows,'pulse')))
    return result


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
    steps = stages(rows)
    strict = steps[-1]
    return dict(matched=len(rows), minimum=MIN_PAIRS, metrics=metrics, stages=steps,
                strict=dict(n=strict['n'], pulseDelta=strict['delta'], powerPct=POWER_PCT,
                            ascentM=ASCENT_M, headKmh=HEAD_KMH),
                change=_change(rows, comparison['commonKm']))
