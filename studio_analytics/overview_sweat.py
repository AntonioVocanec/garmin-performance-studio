"""Garmin Estimated Sweat Loss, in ml. No fluid intake or hydration target."""
import math
from .training import is_sauna_activity


def estimate(row):
    summary = row.get("summaryDTO")
    for item in (row, summary):
        if isinstance(item, dict):
            value = item.get("waterEstimated")
            if type(value) in (float, int) and 0 <= value < 2**53 and math.isfinite(value):
                return value
    return None


def day_sweat(day, rows, detail=None, *, details=None):
    """Use one activity per stable ID, preferring a multisport parent over its laps."""
    items = {}
    parents = {}
    from_detail = set()
    for row in rows:
        if not isinstance(row, dict):
            continue
        stamp = str(row.get("startTimeLocal") or row.get("activityDate") or "")
        if stamp[:10] != day:
            continue
        identity = str(row.get("activityId") or "")
        name = str(row.get("activityName") or "")
        kind = row.get("activityType")
        if isinstance(kind, dict):
            kind = kind.get("typeKey")
        key = identity or (stamp, name, str(kind))
        if row.get("parentId") or row.get("parentActivityId"):
            parents[key] = str(row.get("parentId") or row.get("parentActivityId"))
        amount = estimate(row)
        # A duplicate may cross a pagination boundary. A primary list estimate
        # (including zero) supersedes a detail fallback, never the reverse.
        if key in from_detail and amount is not None:
            items[key]["ml"] = amount
            from_detail.discard(key)
        extra = (details or {}).get(identity, detail)
        if amount is None and identity and isinstance(extra, dict) and str(extra.get("activityId")) == identity:
            amount = estimate(extra)
            if amount is not None and (key not in items or items[key]["ml"] is None):
                from_detail.add(key)
        if key in items and items[key]["ml"] is not None:
            continue
        seconds = row.get("duration")
        if type(seconds) not in (int, float) or not 0 < seconds < 31536000 or not math.isfinite(seconds):
            seconds = None
        temp = row.get("averageTemperature")
        if type(temp) not in (int, float) or not -80 <= temp <= 75:
            temp = None
        sport = str(kind or "").lower()
        pulse = row.get('averageHR')
        if type(pulse) not in (int, float) or not 0 < pulse < 260:
            pulse = None
        indoor = row.get('indoor')
        if type(indoor) is not bool:
            indoor = (True if 'indoor' in sport or 'treadmill' in sport or sport == 'virtual_ride' else
                      False if all(type(row.get(k)) in (int, float) and math.isfinite(row[k])
                                   for k in ('startLatitude', 'startLongitude'))
                      and (row['startLatitude'] or row['startLongitude']) else None)
        items[key] = dict(id=identity, sport=sport, pulse=pulse, seconds=seconds, temp=temp, indoor=indoor,
                          name=name or kind or "Aktivnost", time=stamp[11:16],
                          sauna=is_sauna_activity(name, sport, sport in {
                              'running', 'trail_running', 'track_running', 'treadmill_running'}), ml=amount)
    included = [key for key in items if parents.get(key) not in items or parents.get(key) == key]
    entries = [items[key] for key in included]
    amounts = [entry["ml"] for entry in entries if entry["ml"] is not None]
    return dict(date=day, entries=entries, covered=len(amounts), usedDetail=not from_detail.isdisjoint(included),
                ml=math.floor(math.fsum(amounts)+0.5) if amounts else None)
