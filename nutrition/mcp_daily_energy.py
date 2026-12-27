"""Normalize only the calorie portion of one raw local MCP get_user_summary.

The shared dispatcher owns session identity, error handling, scheduling, and
profile-scoped persistence. This function performs no IO. An energy fragment
is NOT a replacement for the complete multi-purpose daily summary endpoint.
"""
from datetime import date, timedelta
from math import isfinite
from statistics import median


def energy_sum_matches(rest, active, total):
    """Allow source rounding, but never combine unrelated energy totals."""
    return (all(type(v) in (float, int) and 0 <= v <= 100000 and isfinite(v)
                for v in (rest, active, total)) and rest > 0
            and abs(rest + active - total) <= max(2, total * .01))


def prior_rest_unreliable(rest, day, candidates, zone):
    """An abrupt drop flags a recheck. Never use a reference as a calorie target."""
    from studio_analytics.daily_source_archive import _instant
    if not rest or rest <= 0:
        return True
    reference = []
    for offset in range(1, min(8, day.toordinal())):
        previous = day - timedelta(days=offset)
        entry = candidates.get(str(previous), {}).get('mcp', {}).get('restingCalories')
        if (entry and entry['value'] > 0
                and _instant(entry['requestedAt']).astimezone(zone).date() > previous):
            reference.append(entry['value'])
    return len(reference) >= 3 and rest < median(reference) / 2


def _profile_id(value):
    if type(value) is int and value > 0:
        return str(value)
    if type(value) is str and value.isascii() and value.isdigit() and value[0] != "0":
        return value
    return None


def energy_fragment(raw, requested: date, archive_owner):
    """None means no acceptable observation, never zero or permission to retry."""
    owner = _profile_id(archive_owner)
    if not owner or type(requested) is not date or not isinstance(raw, dict):
        return None
    if raw.get("calendarDate") != requested.isoformat():
        return None
    # Require positive identity from the observation as well as an independently
    # verified archive owner. A profile seen in one earlier session isn't enough.
    ids = [raw[key] for key in ("userProfilePK", "userProfilePk", "userProfileId", "ownerId")
           if key in raw]
    if not ids or any(_profile_id(other) != owner for other in ids):
        return None
    observed = {}
    for field, dest in (("activeKilocalories", "burnedActive"),
                        ("bmrKilocalories", "burnedResting"),
                        ("totalKilocalories", "burnedTotal")):
        n = raw.get(field)
        if type(n) in (float, int) and n >= 0:
            try:
                if isfinite(n):
                    observed[dest] = n
            except OverflowError:
                pass
    return {"calendarDate": requested.isoformat(), "calories": observed} if observed else None
