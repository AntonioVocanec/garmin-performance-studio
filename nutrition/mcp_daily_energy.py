"""Normalize only the calorie portion of one raw local MCP get_user_summary.

The shared dispatcher owns session identity, error handling, scheduling, and
profile-scoped persistence. This function performs no IO. An energy fragment
is NOT a replacement for the complete multi-purpose daily summary endpoint.
"""
from datetime import date
from math import isfinite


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
