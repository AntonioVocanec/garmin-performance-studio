"""Descriptive differences on paired kilometres, in the archive's native units."""
from math import isclose
from statistics import median

MIN_PAIRS = 3
MIN_HALF_COVERAGE = .60
# Descriptive thresholds for sustained differences and changes in half medians.
GAP_BPM = 4
TREND_BPM = 3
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


def _trend(change):
    if change is None:
        return 'unknown'
    early, late = change['earlyDelta'], change['lateDelta']
    if early * late < 0 and min(abs(early), abs(late)) >= GAP_BPM:
        return 'reversed'
    width = abs(late) - abs(early)
    if abs(width) < TREND_BPM and not isclose(abs(width), TREND_BPM, rel_tol=1e-12):
        return 'similar'
    return 'wider' if width > 0 else 'narrower'


def _timing(rows, common_km, change):
    """First observed sustained gap, not an estimate of physiological onset.

    Rows are in ordinal-km order and already screened for equal pace, stops
    and sensor problems. A hole can hide the actual first qualifying km.
    The separate half medians do not require a continuous trace.
    """
    result = dict(status='unknown', firstKm=None, lastKm=None, direction=None, delta=None,
                  minimumBpm=GAP_BPM, minimumKm=MIN_PAIRS, trend=_trend(change), trendBpm=TREND_BPM)
    if len(rows) < MIN_PAIRS:
        return result
    series = []
    for km, row in enumerate(rows, 1):
        if row['km'] != km:
            break
        delta = row['first']['pulse'] - row['second']['pulse']
        small = abs(delta) < GAP_BPM and not isclose(abs(delta), GAP_BPM, rel_tol=1e-12)
        if small or (series and delta * series[-1] < 0):
            if len(series) >= MIN_PAIRS:
                break
            series.clear()
        if not small:
            series.append(delta)
            if len(series) >= MIN_PAIRS:
                start = km - len(series) + 1
                result.update(status='start' if start == 1 else 'later', firstKm=start,
                              lastKm=km, direction='lower' if delta < 0 else 'higher')
    if result['firstKm'] is not None:
        result['delta'] = round(median(series), 4)
    elif len(rows) == common_km:
        result['status'] = 'none'
    return result


def _observed(rows):
    # First sustained stretch anywhere in the record. Never bridge a missing km.
    from itertools import groupby
    def direction(row):
        delta = row['first']['pulse']-row['second']['pulse']
        return 0 if abs(delta)+1e-10<GAP_BPM else 1 if delta>0 else -1
    for _,chunk in groupby(enumerate(rows),key=lambda p:(p[1]['km']-p[0],direction(p[1]))):
        group = [r for _,r in chunk]
        if len(group)>=MIN_PAIRS and direction(group[0]):
            return dict(firstKm=group[0]['km'],lastKm=group[-1]['km'],delta=_paired(group,'pulse')['delta'])
    return None


def economy(comparison):
    """Use only the validated, pace-matched rows returned by run_duel.compare_splits."""
    rows = [row for row in comparison['km'] if row['comparable']]
    metrics = {key: _paired(rows, key) for key in METRICS}
    steps = stages(rows)
    strict = steps[-1]
    change = _change(rows, comparison['commonKm'])
    timing = _timing(rows, comparison['commonKm'], change)
    return dict(matched=len(rows), minimum=MIN_PAIRS, metrics=metrics, stages=steps,
                strict=dict(n=strict['n'], pulseDelta=strict['delta'], powerPct=POWER_PCT,
                            ascentM=ASCENT_M, headKmh=HEAD_KMH),
                change=change, timing=timing, observed=_observed(rows) if timing['status']=='unknown' else None)
