"""Compare Garmin execution, independently of names, measured pace and heart rate."""
from typing import NamedTuple

from .health import finite


class _Part(NamedTuple):
    kind: str
    meters: float | None
    seconds: float | None
    unit: str | None = None
    mode: str | None = None


def _series(data):
    # LocalRuns only retains work when the plan resolves against the measured laps.
    rows = []
    for i, lap in enumerate(data.get('work') or [], 1):
        meters, seconds = finite(lap.get('meters')), finite(lap.get('seconds'))
        if (lap.get('number') != i or lap.get('unit') not in ('DISTANCE', 'TIME')
                or not meters or meters < 0 or not seconds or seconds < 0):
            return []
        kind = 'float' if i in data.get('easy', []) else 'active'
        rows.append(_Part(kind, meters, seconds, lap['unit']))
        if lap.get('rest') is not None:
            rest = finite(lap['rest'])
            if not rest or rest < 0:
                return []
            rows.append(_Part('recovery', None, rest, mode=lap.get('restKind')))
    return rows


def _parts(data):
    # Older blocks mixed plan and execution. Only watch laps had the 'active' role.
    blocks = data.get('actualBlocks')
    if 'actualBlocks' not in data:
        blocks = data.get('blocks') or []
        if not any(b.get('kind') == 'active' for b in blocks):
            blocks = []
    series = _series(data) if data.get('protocol') else []
    if not blocks:
        return series if 'actualBlocks' not in data else []
    rows = []
    previous = None
    for b in blocks:
        start, end = finite(b.get('startMeters')), finite(b.get('endMeters'))
        kind = b.get('kind')
        if (start is None or end is None or not 0 <= start <= end or
                previous is not None and abs(start-previous) > 1):
            return []
        previous = end
        if kind in ('warmup', 'cooldown'):
            continue
        if kind not in ('active', 'fast', 'steady', 'progression', 'easy', 'recovery'):
            return []
        if kind != 'recovery' and end == start:
            return []
        rows.append(_Part('active' if kind == 'fast' else kind, end-start, finite(b.get('seconds'))))
    # A cached interval protocol can survive an unavailable later lookup. Attach
    # units only when the current active measurements still identify those laps.
    if series:
        # A second recovery between sets has no slot in work[i].rest. Keep
        # every watch recovery, identifying active laps independently by order.
        positions = [i for i,p in enumerate(rows) if p.kind != 'recovery']
        work = [p for p in series if p.kind != 'recovery']
        if len(positions) == len(work) and all(
                rows[i].kind == 'active' and round(rows[i].meters, 2) == lap.meters
                and ('actualBlocks' not in data or rows[i].seconds == lap.seconds)
                for i,lap in zip(positions,work)):
            for i,lap in zip(positions,work):
                rows[i] = lap
            if len(rows) == len(series) and all(
                    part.kind == saved.kind and ('actualBlocks' not in data or part.seconds == saved.seconds)
                    for part,saved in zip(rows,series)):
                return series
    return rows


def _format(value, timed):
    if timed:
        return f'{round(value)} s'
    if value < 1000:
        return f'{round(value)} m'
    return f'{value/1000:.2f}'.rstrip('0').rstrip('.').replace('.', ',') + ' km'


def _compare(left, right):
    if not left or not right:
        return None
    # Warmup/cooldown and recovery after the final effort may differ.
    for rows in (left, right):
        while rows and rows[-1].kind == 'recovery':
            rows.pop()
    counts = [sum(p.kind not in ('recovery', 'easy', 'float') for p in rows) for rows in (left, right)]
    if max(counts) < 2:
        return None
    if [p.kind for p in left] != [p.kind for p in right]:
        return False
    labels = []
    incomplete = False
    for a, b in zip(left, right):
        if a.unit and b.unit and a.unit != b.unit:
            return False
        if a.mode and b.mode and a.mode != b.mode:
            return False
        recovery = a.kind == 'recovery'
        timed = 'TIME' in (a.unit, b.unit) or recovery and None not in (a.seconds, b.seconds)
        x, y = (a.seconds, b.seconds) if timed else (a.meters, b.meters)
        if x is None or y is None:
            incomplete = True
            continue
        if abs(x-y) > max(2 if timed else 5, .05*max(x, y)):
            return False
        if a.kind not in ('recovery', 'easy', 'float'):
            labels.append(_format(x, timed))
    if incomplete:
        return None
    if len(set(labels)) == 1:
        return f'{len(labels)} × {labels[0]}'
    if len(labels) > 6:
        return f'Broj usporedivih dionica · {len(labels)}'
    return ' + '.join(labels)


def compare_segments(left_data, right_data):
    """Return a measured summary, False for a conflict, or None without evidence."""
    return _compare(_parts(left_data), _parts(right_data))


def compare_efforts(left_data, right_data):
    """For the same named task only. Retain active floats and omit explicit rests."""
    left = [p for p in _parts(left_data) if p.kind != 'recovery']
    right = [p for p in _parts(right_data) if p.kind != 'recovery']
    return _compare(left, right) or None
