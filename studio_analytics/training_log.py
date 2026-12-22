"""Read the searchable training year without Garmin requests or writes."""
from datetime import timedelta

from .acute_snapshot import read_older_acute
from .health import finite
from .training import read_activities


_FIELDS = ("date", "id", "name", "type", "isRun", "isSauna", "startedAt",
           "distanceMeters", "durationSeconds", "trainingLoad", "avgHeartRate",
           "paceSecondsPerKm", "elevationGain")


def _measured_load(snapshot, day):
    # The published snapshot is replaced as a whole by the normal background job.
    # Do not call read(), which can schedule a refresh when another tool opens.
    start, end = str(day - timedelta(days=89)), str(day)
    for row in (snapshot or {}).get("days", []):
        if not start <= row["date"] <= end:
            continue
        readings = [r for r in row["readings"] if r.get("primary") and
                    (load := finite(r.get("load"))) is not None and load >= 0]
        if readings:
            last = readings[-1]
            if all(r["load"] == last["load"] for r in readings if r.get("time") == last.get("time")):
                yield {"date": row["date"], "acuteLoad": finite(last["load"])}


def training_log(db, day, snapshot=None, *, calendar_goal_start=False):
    start = day - timedelta(days=364)
    activities = [{key: item.get(key) for key in _FIELDS}
                  for item in read_activities(db, start, day)]
    activities.sort(key=lambda a: (a["date"], a["startedAt"] or "", str(a["id"])), reverse=True)
    coverage = {key: bool(complete) for key, complete in db.execute(
        """SELECT activity_date, complete FROM analytics_activity_coverage
           WHERE activity_date BETWEEN ? AND ?""", (str(start), str(day)))}
    # Existing recent primary-device readings have precedence. The private
    # archive contributes Acute only, never Chronic, Ratio or readiness.
    history = read_older_acute(start, day)
    history.update((row["date"], row) for row in _measured_load(snapshot, day))
    result = dict(ok=True, date=str(day), activities=activities, coverage=coverage,
                  history=[history[key] for key in sorted(history)])
    # The searchable list also includes older days. Keep analytics on the original window.
    oldest = db.execute("SELECT MIN(activity_date) FROM activities").fetchone()[0]
    if oldest and oldest < str(start):
        older = [{key: item.get(key) for key in _FIELDS}
                 for item in read_activities(db, oldest, start - timedelta(days=1))]
        result["olderActivities"] = sorted(older, key=lambda a: (a["date"], a["startedAt"] or "", str(a["id"])),
                                           reverse=True)
    # Keep every rolling-series field on its original 365-day window. Only annual
    # goals need one extra calendar day, only on day 366 of a leap year.
    jan1 = day.replace(month=1, day=1)
    if calendar_goal_start and (day - jan1).days == 365:
        row = db.execute("SELECT complete FROM analytics_activity_coverage WHERE activity_date = ?",
                         (str(jan1),)).fetchone()
        result["calendarGoalStart"] = {
            "date": str(jan1), "verified": bool(row and row[0]),
            "activities": [{key: item.get(key) for key in _FIELDS}
                           for item in read_activities(db, jan1, jan1)]
        }
    return result
