"""Read-only, dated Garmin native Acute Load history; not a readiness source."""
from datetime import date
import json
import math
import os
from pathlib import Path

SOURCE = "garmin-native-primary-readiness-range"
MAX_BYTES = 64_000


def archive_path():
    if override := os.environ.get("GARMIN_STUDIO_ACUTE_SNAPSHOT_PATH"):
        return Path(override)
    private = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".local" / "share")
    return private / "Garmin Performance Studio" / "Privatni podaci" / "garmin-acute-load-history.json"


def _date(value):
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Noncanonical date")
    return parsed


def read_older_acute(start, end):
    """Invalid or absent input is unknown, never zero; no writes or upstream calls."""
    try:
        with archive_path().open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            return {}
        doc = json.loads(raw)
        if not isinstance(doc, dict) or type(doc.get("schema")) is not int or doc["schema"] != 1 or doc.get("source") != SOURCE:
            return {}
        lo, hi = _date(doc["start"]), _date(doc["end"])
        rows = doc["days"]
        count = (hi - lo).days + 1
        if not isinstance(rows, list) or not 1 <= count <= 365 or len(rows) != count:
            return {}
        seen, result = set(), {}
        for row in rows:
            key = _date(row["date"])
            value = row["acuteLoad"]
            if key in seen or not lo <= key <= hi:
                return {}
            seen.add(key)
            if value is None:
                continue
            if type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1e9:
                return {}
            if start <= key <= end:
                result[str(key)] = {"date": str(key), "acuteLoad": value}
        return result
    except (OSError, ValueError, TypeError, KeyError, OverflowError):
        return {}
