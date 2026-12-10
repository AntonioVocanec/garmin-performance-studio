"""Descriptive personal references on distinct local calendar days."""
from datetime import date, timedelta
from statistics import median
from typing import Iterable, TypedDict

from .health import finite

UNITS = {'hrv': 'ms', 'restingHeartRate': 'bpm', 'sleepSeconds': 's'}
WINDOW = 28
MINIMUM = 7


class PersonalReference(TypedDict):
    metric: str
    date: str
    current: float | None
    unit: str
    windowStart: str
    windowEnd: str
    expectedDays: int
    sampleDays: int
    missingDays: int
    minimumDays: int
    median28d: float | None
    typical: list[float] | None
    delta: float | None
    absoluteDelta: float | None
    relativePercent: float | None
    position: str | None
    sampleStatus: str
    currentStatus: str
    freshness: str
    method: str


def reference(metric: str, day: date, current, readings: Iterable[tuple[str, object]],
              freshness: str = 'unknown') -> PersonalReference:
    start = (day - timedelta(days=WINDOW)).isoformat()
    end = (day - timedelta(days=1)).isoformat()

    def valid(raw):
        n = finite(raw)
        return n if n is not None and (n > 0 or (metric == 'sleepSeconds' and n == 0)) else None

    current = valid(current)
    daily = {}
    for key, raw in readings:
        if not isinstance(key, str) or not start <= key <= end:
            continue
        value = valid(raw)
        if value is not None:
            # Conflicting observations with no revision timestamp are ambiguous.
            daily[key] = value if key not in daily or daily[key] == value else None
    values = sorted(x for x in daily.values() if x is not None)
    count = len(values)
    enough = count >= MINIMUM
    center = median(values) if enough else None
    def quartile(p):
        index = (count - 1) * p
        i = int(index)
        return values[i] + (values[min(i+1,count-1)] - values[i]) * (index-i)
    band = [quartile(.25), quartile(.75)] if enough else None
    delta = current-center if current is not None and center is not None else None
    position = None
    if band and current is not None:
        position = 'below' if current < band[0] else 'above' if current > band[1] else 'within'
    return PersonalReference(metric=metric,date=day.isoformat(),current=current,unit=UNITS[metric],
        windowStart=start,windowEnd=end,expectedDays=WINDOW,sampleDays=count,missingDays=WINDOW-count,
        minimumDays=MINIMUM,median28d=center,typical=band,delta=delta,
        absoluteDelta=abs(delta) if delta is not None else None,
        relativePercent=100*delta/center if center and delta is not None else None,position=position,
        sampleStatus='sufficient' if enough else 'insufficient',
        currentStatus='available' if current is not None else 'unavailable',freshness=freshness,
        method='prior28-median-q7-v1')
