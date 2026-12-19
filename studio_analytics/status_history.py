"""Private, passive journal: date plus Garmin category only. No own Garmin or SQLite access."""
from datetime import date, timedelta
from pathlib import Path
import json
import threading

_lock = threading.RLock()  # Studio has a single server process.
CODES = frozenset({"PRODUCTIVE", "PEAKING", "MAINTAINING", "RECOVERY", "STRAINED",
                   "UNPRODUCTIVE", "DETRAINING", "OVERREACHING", "NO_STATUS", "PAUSED", "UNKNOWN"})
RETENTION_DAYS = 365


def _code(row):
    feedback, status = row.get("feedback"), row.get("trainingStatus")
    raw = next((v.strip() for v in (feedback, status) if isinstance(v, str) and v.strip()), "")
    if not raw:
        return None if status is None or status == "" else "UNKNOWN"
    token = "_".join(raw.upper().replace("-", " ").split())
    if token == "NO_STATUS" or token.startswith("NO_STATUS_"):
        return "NO_STATUS"
    if token == "TRAINING_STATUS_PAUSED" or token.startswith("TRAINING_STATUS_PAUSED_"):
        return "PAUSED"
    first = token.split("_", 1)[0]
    if first == "RECOVERING":
        return "RECOVERY"
    return first if first in CODES else "UNKNOWN"


def _path(db_path):
    return Path(str(db_path) + "-training-status.json")


def _read(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("days"), dict):
        raise ValueError("Invalid training status journal")
    rows = data["days"]
    if any(not isinstance(key, str) or date.fromisoformat(key).isoformat() != key
           or not isinstance(code, str) or code not in CODES for key, code in rows.items()):
        raise ValueError("Invalid training status observation")
    return rows


def observe(db_path, target, row, today):
    # A fallback from a previous calendar day must not be relabelled as today's measurement.
    if not isinstance(row, dict) or row.get("date") != target.isoformat():
        return
    code = _code(row)
    if code is None or not today - timedelta(days=RETENTION_DAYS - 1) <= target <= today:
        return
    path = _path(db_path)
    with _lock:
        rows = _read(path)
        # Keep at most one year of observed calendar days; do not extend retention on view.
        start = (today - timedelta(days=RETENTION_DAYS - 1)).isoformat()
        kept = {d: c for d, c in rows.items() if start <= d <= today.isoformat()}
        kept[target.isoformat()] = code
        if kept == rows:
            return
        temp = Path(str(path) + ".part")
        temp.write_text(json.dumps({"version": 1, "days": kept}, sort_keys=True, separators=(",", ":")), encoding="utf-8")
        temp.replace(path)


def window(db_path, end, today, days=90):
    if not 1 <= days <= RETENTION_DAYS:
        raise ValueError("Invalid history window")
    start = max(end - timedelta(days=days - 1), today - timedelta(days=RETENTION_DAYS - 1)).isoformat()
    with _lock:
        rows = _read(_path(db_path))
    return [{"date": d, "code": c} for d, c in sorted(rows.items()) if start <= d <= min(end, today).isoformat()]
