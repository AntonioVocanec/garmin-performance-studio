"""A bounded private Chronicle snapshot for Load Focus, never a Garmin client."""
from datetime import date, timedelta
from pathlib import Path
import json
import math
import os

CONTRACT = "garmin-primary-chronic-snapshot-v1"
SOURCE = "garmin-primary-chronic-load-v1"
YEAR_CONTRACT = "garmin-primary-chronic-snapshot-v2"
WINDOW = 28
YEAR_WINDOW = 365
MAX_BYTES = 96_000


def path():
    # A test/service can supply an explicitly isolated store. On Tahor use the
    # logged-in Studio owner's local data folder, not the web or Git root.
    if override := os.environ.get("GARMIN_STUDIO_CHRONIC_SNAPSHOT_PATH"):
        return Path(override)
    private = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share")
    return private / "Garmin Performance Studio" / "Privatni podaci" / "garmin-chronic-load-history.json"


def as_day(value):
    if not isinstance(value, str):
        raise ValueError("Invalid Chronic snapshot date")
    out = date.fromisoformat(value)
    if out.isoformat() != value:
        raise ValueError("Invalid Chronic snapshot date")
    return out


def native_number(value):
    try:
        return type(value) in (float, int) and math.isfinite(value) and 0 <= value <= 1e9
    except OverflowError:
        return False


def validate(data):
    if not isinstance(data, dict) or data.get("contract") not in (CONTRACT, YEAR_CONTRACT):
        raise ValueError("Invalid Chronic snapshot")
    start, end = as_day(data.get("startDate")), as_day(data.get("endDate"))
    window = (end - start).days + 1
    if not (window == WINDOW if data["contract"] == CONTRACT else WINDOW <= window <= YEAR_WINDOW):
        raise ValueError("Invalid Chronic window length")
    observations = data.get("observations")
    if not isinstance(observations, list) or not 1 <= len(observations) <= window:
        raise ValueError("Invalid Chronic observation count")
    rows = {}
    for row in observations:
        if not isinstance(row, dict):
            raise ValueError("Invalid Chronic observation")
        d = as_day(row.get("date"))
        value = row.get("chronicLoad")
        if (not start <= d <= end or d in rows or row.get("sourceDate") != d.isoformat() or
                row.get("source") != SOURCE or row.get("primaryDeviceVerified") is not True or
                not native_number(value)):
            raise ValueError("Invalid Chronic source evidence")
        # No raw Garmin response fields or device ID pass through this boundary.
        rows[d] = {"date": d.isoformat(), "sourceDate": d.isoformat(), "source": SOURCE,
                   "primaryDeviceVerified": True, "chronicLoad": value}
    return start, end, rows


def view(through, today, file=None):
    """Only serve actual observations inside the selected dates; never write."""
    try:
        with (file or path()).open("rb") as f:
            raw = f.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("Chronic snapshot exceeds size limit")
        data = json.loads(raw)
        start, end, rows = validate(data)
        if end > today:
            raise ValueError("Cannot serve future Chronic snapshot")
    except (OSError, ValueError, UnicodeError, OverflowError):
        return {"chronicSnapshot": {"state": "unavailable"}, "chronicObservations": []}
    window = YEAR_WINDOW if data["contract"] == YEAR_CONTRACT else WINDOW
    first = through - timedelta(days=window - 1)
    last = min(through, today)
    return {
        "chronicSnapshot": {"state": "historical_snapshot", "startDate": start.isoformat(),
                            "endDate": end.isoformat(), "confirmedDays": len(rows)},
        "chronicObservations": [rows[d] for d in sorted(rows) if first <= d <= last],
    }

