"""Repair the local activity archive from an already completed Garmin Hill list.

No networking, scheduling or credential access. Closed recent days only.
The single existing Hill writer invokes this at most once per scheduled read.
"""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import json
import math
import re

from .health import store_activities

WINDOW = 35
SOURCE = "garmin-connect/hill-activity-list"
_IDENT = re.compile(r"[1-9][0-9]{0,19}\Z")
_LOCAL = re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?\Z")
_ZERO = {"datesRecovered": 0, "loadsRecovered": 0, "stillMissingDates": 0,
         "stillMissingLoads": 0, "source": SOURCE, "state": "not_verified"}


def measured(value):
    return (type(value) in (int, float) and math.isfinite(value) and value >= 0)


def _time(when):
    try:
        dt = datetime.fromisoformat(when)
        return dt.astimezone(timezone.utc) if dt.tzinfo else None
    except (TypeError, ValueError, OverflowError):
        return None


def _native_load(raw):
    values = [raw[key] for key in ("activityTrainingLoad", "trainingLoad")
              if key in raw and raw[key] is not None]
    if values and all(measured(v) and v == values[0] for v in values):
        return values[0]


def _index(core, records, start, end):
    # A globally empty payload could be an authorization/upstream problem.
    # Require at least one well-formed record in the bounded requested list.
    if not isinstance(records, list) or not records or len(records) > 4000:
        return None
    rows, seen, extents = defaultdict(dict), set(), set()
    for raw in records:
        if not isinstance(raw, dict):
            return None
        identity = str(raw.get("activityId", ""))
        local = raw.get("startTimeLocal")
        if not _IDENT.fullmatch(identity) or identity in seen or not isinstance(local, str) or not _LOCAL.fullmatch(local):
            return None
        try:
            day = datetime.fromisoformat(local).date()
        except ValueError:
            return None
        if not start <= day <= end:
            return None
        seen.add(identity)
        extents.add(day)
        if day == end or day < end - timedelta(days=WINDOW):
            continue
        row = core.normalize_activity_item(raw)
        if (str(row.get("id")) != identity or row.get("date") != local or
                not isinstance(row.get("type"), str) or not row["type"].strip() or
                type(row.get("isRun")) is not bool):
            return None
        row["trainingLoad"] = _native_load(raw)
        rows[day.isoformat()][identity] = row
    return rows, min(extents), max(extents)


def _read_local(db, first, last):
    rows = db.execute("""
        SELECT a.activity_date, a.activity_id, a.is_run, a.training_load,
               s.data_json, s.fetched_at
        FROM activities a LEFT JOIN analytics_activity_snapshots s
          ON a.activity_id=s.activity_id
        WHERE a.activity_date BETWEEN ? AND ?
    """, (str(first), str(last)))
    known = defaultdict(dict)
    for day, identity, is_run, load, snapshot, stamp in rows:
        known[day][identity] = (is_run, load, snapshot, stamp)
    coverage = dict((day, (complete, fetched)) for day, complete, fetched in db.execute("""
        SELECT activity_date, complete, fetched_at FROM analytics_activity_coverage
        WHERE activity_date BETWEEN ? AND ?
    """, (str(first), str(last))))
    return known, coverage


def _load_proof(row, iso, stamp):
    return dict(source=SOURCE, date=iso, observedAt=stamp, value=row["trainingLoad"])


def _restore_load(db, identity, iso, present, old, when, stamp):
    was_run, value, snapshot, observed = old
    if not was_run or not present["isRun"] or measured(value) or not measured(present["trainingLoad"]):
        return False
    old_stamp = _time(observed)
    if observed and (not old_stamp or old_stamp >= when):
        return False
    try:
        payload = json.loads(snapshot) if snapshot else dict(present)
    except (TypeError, ValueError):
        return False
    if not isinstance(payload, dict) or str(payload.get("id")) != identity or str(payload.get("date", ""))[:10] != iso:
        return False
    payload["trainingLoad"] = present["trainingLoad"]
    payload["_studioRecoveredLoad"] = _load_proof(present, iso, stamp)
    db.execute("UPDATE activities SET training_load=? WHERE activity_id=? AND activity_date=?",
               (present["trainingLoad"], identity, iso))
    if snapshot:
        # Keep the older snapshot timestamp for all unrelated measurements.
        db.execute("UPDATE analytics_activity_snapshots SET data_json=? WHERE activity_id=?",
                   (json.dumps(payload, ensure_ascii=False), identity))
    else:
        db.execute("INSERT INTO analytics_activity_snapshots VALUES(?,?,?)",
                   (identity, json.dumps(payload, ensure_ascii=False), stamp))
    return True


def repair_from_existing_hill(core, records, start, end, read_started):
    """Borrow no new requests; make only provably safe existing-archive repairs."""
    if (type(start) is not date or type(end) is not date or end != core.iso_today() or
            not WINDOW <= (end-start).days < 90 or not isinstance(read_started, datetime) or
            read_started.tzinfo is None):
        return dict(_ZERO)
    when = read_started.astimezone(timezone.utc).replace(microsecond=0)
    if abs((datetime.now(timezone.utc)-when).total_seconds()) > 1800:
        return dict(_ZERO)
    indexed = _index(core, records, start, end)
    if indexed is None:
        return dict(_ZERO)
    indexed, earliest, latest = indexed
    stamp = when.isoformat(timespec="seconds")
    first, last = end - timedelta(days=WINDOW), end - timedelta(days=1)
    dates = [(first + timedelta(days=i)).isoformat() for i in range(WINDOW)]
    with core.archive_connection() as db:
        known, coverage = _read_local(db, first, last)
        # Match an actual same-date Garmin activity across the Hill and
        # Dashboard archives before treating either as the same account.
        if not any(set(known[day]) & set(indexed.get(day, {})) for day in dates):
            return dict(_ZERO, state="identity_unverified")
        gaps = {day for day in dates if coverage.get(day, (0, None))[0] != 1}
        missing = {day for day in dates if any(p[0] and not measured(p[1]) for p in known[day].values())}
        result = dict(_ZERO, state="validated", stillMissingDates=len(gaps),
                      stillMissingLoads=sum(p[0] and not measured(p[1]) for day in dates for p in known[day].values()))
        if not gaps and not missing:
            return result
        # The existing archive_connection serializes in-process writes. SQLite
        # then covers all native-load, new activity and coverage changes together.
        db.execute("BEGIN IMMEDIATE")
        known, coverage = _read_local(db, first, last)
        if not any(set(known[day]) & set(indexed.get(day, {})) for day in dates):
            return dict(_ZERO, state="identity_unverified")
        initial_gaps = {day for day in dates if coverage.get(day, (0, None))[0] != 1}
        for day in dates:
            received, old_day = indexed.get(day, {}), known[day]
            original_complete, original_stamp = coverage.get(day, (0, None))
            newer = _time(original_stamp)
            for identity in old_day.keys() & received.keys():
                if _restore_load(db, identity, day, received[identity], old_day[identity], when, stamp):
                    result["loadsRecovered"] += 1
            if original_complete or (original_stamp and (not newer or newer >= when)):
                continue
            # An omission/conflicting identity might be deletion, a date
            # correction or truncation. Never remove/replace that local record.
            calendar_day = date.fromisoformat(day)
            if not old_day.keys() <= received.keys() or (not received and not earliest < calendar_day < latest):
                continue
            new = []
            for identity in sorted(received.keys() - old_day.keys()):
                if db.execute("SELECT 1 FROM activities WHERE activity_id=?", (identity,)).fetchone():
                    break
                row = dict(received[identity], _studioRecoveredActivity={"source": SOURCE, "observedAt": stamp})
                if measured(row["trainingLoad"]):
                    row["_studioRecoveredLoad"] = _load_proof(row, day, stamp)
                new.append(row)
            else:
                if new:
                    core.persist_activities(new, connection=db)
                store_activities(core, new, {"ok": True, "freshness": "fresh", "_fetchedAt": stamp},
                                 calendar_day, calendar_day, connection=db)
        left, final = _read_local(db, first, last)
        result["datesRecovered"] = sum(final.get(day, (0, None))[0] == 1 for day in initial_gaps)
        result["stillMissingDates"] = sum(not final.get(day, (0, None))[0] for day in dates)
        result["stillMissingLoads"] = sum(p[0] and not measured(p[1]) for day in dates for p in left[day].values())
        return result

