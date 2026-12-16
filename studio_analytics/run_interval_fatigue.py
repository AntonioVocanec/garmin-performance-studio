"""Descriptive changes over equivalent intervals. No physiological attribution."""
from statistics import median


def _change(values):
    """Compare equal halves, excluding the centre of an odd series."""
    n = len(values) // 2
    # Match the displayed precision so a rendered gap of 5.0 is inside tolerance.
    return round(median(values[-n:]) - median(values[:n]), 1)


def _spacing(group, rows, indices, easy):
    """Match each intervening step. Never bridge another work task or a set break."""
    gaps = set()
    for left, right in zip(group, group[1:]):
        i = indices[left['number'] - 1]
        j = indices[right['number'] - 1]
        if j == i + 1:
            gaps.add(('continuous',))
            continue
        if j != i + 2:
            return False
        step = rows[i + 1]
        if step['kind'] == 'active':
            if left['number'] + 1 not in easy:
                return False
        elif step['kind'] != 'recovery':
            return False
        if not step.get('planned') or left.get('restKind') not in ('active', 'still'):
            return False
        gaps.add((step['kind'], step.get('unit'), step['planned'], step.get('target'), left['restKind']))
    return len(gaps) == 1


def _recovery(group):
    # Exclude the last lap, which may lead directly into a cooldown or a new task.
    rests = group[:-1]
    if len(rests) >= 4:
        for tick in (60, 30):
            values = [r.get('drop' + str(tick)) for r in rests]
            if None not in values:
                n = len(values) // 2
                first, last = median(values[:n]), median(values[-n:])
                return tick, last - first, first, last
    return None, None, None, None


def _describe(pace, pulse):
    if pace > 5:
        if pulse is not None and pulse > 5:
            return 'slowerHigher'
        if pulse is not None and pulse < -5:
            return 'slowerLower'
        return 'slower'
    if pace < -5:
        return 'faster'
    return 'stableHigher' if pulse is not None and pulse > 5 else 'steady'


def interval_fatigue(group, rows, indices, easy):
    """Group is one assigned task. Numbers refer to the full ordered lap list."""
    result = dict(state='short', pace=None, pulse=None, change=None, fade=None,
                  fastStart=False, strongFinish=False, drop=None, dropFirst=None, dropLast=None,
                  checkpoint=None, hrQuality=False)
    if len(group) < 4:
        return result
    target = group[0].get('target')
    if not target or any(lap['seconds'] < 20 or lap['meters'] < 50 or not (60 <= lap['pace'] <= 1800)
                         for lap in group):
        return dict(result, state='quality')
    if any(lap['number'] in easy for lap in group) or not _spacing(group, rows, indices, easy):
        return dict(result, state='mixed')
    # A timer pause can hide unplanned rest and invalidate even the pace comparison.
    section = rows[indices[group[0]['number'] - 1]:indices[group[-1]['number'] - 1] + 1]
    if (any('_from' in r and abs(r['_to'] - r['_from'] - r['seconds']) > 2 for r in section)
            or any('_to' in a and '_from' in b and abs(b['_from'] - a['_to']) > 2
                   for a, b in zip(section, section[1:]))):
        return dict(result, state='quality')
    hr_ok = all((r['pulseCoverage'] or 0) >= .8 and r['pulse'] is not None and 40 <= r['pulse'] <= 240
                for r in group)
    pulse = _change([r['pulse'] for r in group]) if hr_ok else None
    if hr_ok:
        checkpoint, drop, first, last = _recovery(group)
        result.update(checkpoint=checkpoint, drop=drop, dropFirst=first, dropLast=last)
    values = [r['pace'] for r in group]
    pace = _change(values)
    # A lone slow lap or a mid-set dip followed by a rebound is not a sustained fade.
    baseline = median(values[:2])
    start = len(group)
    while start > 2 and round(values[start - 1] - baseline, 1) > 5:
        start -= 1
    fade = group[start]['number'] if len(group) - start >= 2 else None
    result.update(state='ready', pace=pace, pulse=pulse, hrQuality=hr_ok,
                  change=_describe(pace, pulse), fade=fade,
                  fastStart=round(target - max(values[:2]), 1) > 5,
                  strongFinish=round(median(values[:-2]) - max(values[-2:]), 1) > 5)
    return result
