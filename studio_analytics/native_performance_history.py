"""Private, read-only verified Garmin daily performance snapshot.

The configured sidecar is outside the checkout/web root. It is staged offline from
exact calendar-dated Garmin SDK daily range rows, not generated from activities.
Neither loading a view nor using another range makes any requests to Garmin.
"""
from datetime import date, timedelta
from hashlib import sha256
import json
import math
import os
from pathlib import Path
from typing import Literal

from fastapi import HTTPException, Request, Response

from .summary_goals import _origin_guard

SOURCE = "garmin-connect-sdk-0.3.20-daily"
PERIOD = 365
MAX_BYTES = 192_000
TYPES = {
    "endurance": frozenset({"score"}),
    "tolerance": frozenset({"acuteImpactLoad", "acuteTolerance", "acuteDistance"}),
}
KEYS = {"version", "source", "scope", "through", "metrics"}
PRIVATE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}


def exact_day(value) -> date | None:
    if type(value) is not str:
        return None
    try:
        day = date.fromisoformat(value)
        return day if day.isoformat() == value else None
    except ValueError:
        return None


def measure(value):
    """JSON numeric type, finite, nonnegative; don't coerce False, None, or text."""
    if type(value) is int:
        return value if 0 <= value <= 1_000_000_000 else None
    if type(value) is float and math.isfinite(value) and 0 <= value <= 1_000_000_000:
        return value
    return None


def tolerance_km(value):
    n = measure(value)
    return None if n is None else n / 1000


def normalized_endurance_days(raw, through, count=28):
    """Garmin daily /stats map key is the measurement date; prefer no row to groupMax."""
    rows = raw.get("groupMap") if isinstance(raw, dict) else None
    if not isinstance(rows, dict):
        return []
    start = through - timedelta(days=count - 1)
    output = []
    for key, row in rows.items():
        day = exact_day(key)
        if day is None or not start <= day <= through or not isinstance(row, dict):
            continue
        if any(row.get(k) is not None and row[k] != key
               for k in ("calendarDate", "groupStartDate", "groupEndDate")):
            continue
        n = measure(row.get("groupAverage"))
        if n is not None:
            output.append({"date": key, "score": n})
    return sorted(output, key=lambda row: row["date"])


def normalized_tolerance_days(raw, through, count=28, *, native_units=False):
    """Retain Garmin meter-based fields, explicit zero and exact real day; reject conflicts."""
    if not isinstance(raw, list):
        return []
    start = through - timedelta(days=count - 1)
    output, conflicts = {}, set()
    for row in raw:
        if not isinstance(row, dict):
            continue
        key = row.get("calendarDate")
        day = exact_day(key)
        if day is None or not start <= day <= through or key in conflicts:
            continue
        native = ({k: measure(row.get(k)) for k in TYPES["tolerance"]} if native_units else
                  {f"{k}Km": tolerance_km(row.get(k)) for k in TYPES["tolerance"]})
        if not any(n is not None for n in native.values()):
            continue
        phrase = row.get("runningToleranceFeedBackPhrase")
        value = {"date": key, **native, "feedback": phrase if isinstance(phrase, str) else None}
        if key in output and value != output[key]:
            conflicts.add(key)
            output.pop(key)
        else:
            output[key] = value
    return [output[k] for k in sorted(output)]


def _unique(items):
    output = {}
    for key, value in items:
        if key in output:
            raise ValueError("Duplicate performance snapshot entry")
        output[key] = value
    return output


def decode_snapshot(raw):
    value = json.loads(raw, object_pairs_hook=_unique)
    if (not isinstance(value, dict) or set(value) != KEYS or type(value["version"]) is not int
            or value["version"] != 1 or value["source"] != SOURCE or value["scope"] != "garmin-account"):
        raise ValueError("Unrecognized performance snapshot")
    through = exact_day(value["through"])
    if through is None or through <= date.min + timedelta(days=PERIOD):
        raise ValueError("Invalid snapshot window")
    earliest = through - timedelta(days=PERIOD - 1)
    metrics = value["metrics"]
    if not isinstance(metrics, dict) or set(metrics) != set(TYPES):
        raise ValueError("Unknown performance metrics")
    for metric, days in metrics.items():
        if not isinstance(days, dict) or len(days) > PERIOD:
            raise ValueError("Invalid performance day collection")
        for day, measures in days.items():
            parsed = exact_day(day)
            if (parsed is None or not earliest <= parsed <= through or not isinstance(measures, dict)
                    or not measures or not set(measures) <= TYPES[metric]
                    or any(measure(v) is None for v in measures.values())):
                raise ValueError("Invalid performance observation")
    return value


def read_snapshot(configured, *, checkout):
    if not configured:
        return None, None
    p = Path(configured)
    if not p.is_absolute() or p.is_symlink() or p.resolve().is_relative_to(Path(checkout).resolve()):
        raise ValueError("Performance snapshot must be an absolute private file outside the checkout")
    try:
        with p.open("rb") as f:
            data = f.read(MAX_BYTES + 1)
    except FileNotFoundError:
        return None, None
    if len(data) > MAX_BYTES:
        raise ValueError("Performance snapshot exceeds size limit")
    return decode_snapshot(data), sha256(data).hexdigest()


def load_snapshot(configured, *, checkout):
    return read_snapshot(configured, checkout=checkout)[0]


def window(snapshot, metric, day):
    if day <= date.min + timedelta(days=PERIOD):
        raise ValueError("Invalid date")
    from_day = (day - timedelta(days=PERIOD - 1)).isoformat()
    end = day.isoformat()
    rows = []
    for on, values in sorted((snapshot["metrics"][metric] if snapshot else {}).items()):
        if not from_day <= on <= end:
            continue
        if metric == "endurance":
            row = {"score": values["score"]}
        else:
            row = {f"{k}Km": tolerance_km(values[k]) for k in TYPES[metric] if k in values}
        rows.append({"date": on, **row})
    return {"ok": True, "metric": metric, "day": end, "from": from_day,
            "source": SOURCE, "scope": "garmin-account",
            "snapshotThrough": snapshot["through"] if snapshot else None, "rows": rows}


def register_native_performance_history(router, core):
    @router.get("/native-performance-history")
    def native_performance_history(
        metric: Literal["endurance", "tolerance"], day: date, request: Request, response: Response,
    ):
        for k, v in PRIVATE.items():
            response.headers[k] = v
        _origin_guard(request, writing=False)
        if day > core.iso_today() or day <= date.min + timedelta(days=PERIOD):
            raise HTTPException(422, "Odaberi valjani datum.", headers=PRIVATE)
        setting = "GARMIN_STUDIO_NATIVE_PERFORMANCE_HISTORY_PATH"
        configured = os.environ.get(setting) or getattr(core, "ENV", {}).get(setting)
        try:
            from . import mcp_rich_passive as local
            guarded = metric in ("tolerance", "endurance") and local.enabled(core)
            if guarded:
                client,owner=local.context(core)
                if owner is None:
                    return {**window(None,metric,day),"legacySource":None,"scopeAvailable":False,"mcpReportedKm":None,"mcpReportedScore":None}
            snapshot, stamp = read_snapshot(configured, checkout=core.ROOT)
            if snapshot and exact_day(snapshot["through"]) > core.iso_today():
                raise ValueError("Future snapshot")
            from .native_performance_observations import with_observations
            try:
                snapshot = with_observations(core, snapshot, stamp, metric)
            except (OSError, ValueError, UnicodeError, RuntimeError):
                # A misconfigured/damaged optional journal cannot hide the sealed seed.
                pass
            result = window(snapshot, metric, day)
            if guarded:
                if metric == "tolerance":
                    reported=local.tolerance_reported(core,day)
                else:
                    from . import mcp_endurance
                    reported = mcp_endurance.read_reported(core, day, owner, client.current_scope)
                if local.verified_scope(core,client)!=owner:
                    return {**window(None,metric,day),"legacySource":None,"scopeAvailable":False,"mcpReportedKm":None,"mcpReportedScore":None}
                result.update(legacySource="legacy-local" if result["rows"] else None,
                              scopeAvailable=True,**({"mcpReportedKm":reported} if metric=="tolerance" else {"mcpReportedScore":reported}))
            return result
        except (OSError, ValueError, UnicodeError):
            raise HTTPException(503, "Arhiva Garminove povijesti nije dostupna.", headers=PRIVATE) from None

