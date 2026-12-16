"""Build the private Runna + readiness dataset without touching the live database."""
from __future__ import annotations

import logging
import os
import re
import sqlite3
import sys
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path

from scripts.readiness_snapshot import ROOT, fetch, save, snapshot
from studio_analytics.overview_week import read_week

OUT = ROOT / "tmp/readiness-intelligence.json"
SPORT = {
    "running": "Trčanje", "walking": "Hodanje", "indoor_cardio": "Kardio",
    "virtual_ride": "Virtualna vožnja", "cycling": "Biciklizam", "road_biking": "Cestovni biciklizam",
    "indoor_cycling": "Sobni bicikl", "meditation": "Meditacija", "breathwork": "Vježbe disanja",
}
# Interpret explicit feedback tags only. No regression or synthetic score.
HINTS = (
    ("HRV_LOW", "Nizak HRV"),
    ("HRV_UNBALANCED", "Neuravnotežen HRV"),
    ("WORKOUT_COMPLETED", "Završena aktivnost"),
    ("SLEEP_HISTORY_NEG", "Nepovoljna povijest sna"),
    ("SLEEP_HISTORY_POS", "Povoljna povijest sna"),
    ("STRESS_HISTORY_NEG", "Nepovoljna povijest stresa"),
    ("ACWR_NEG", "Nepovoljan omjer opterećenja"),
    ("ACWR_POS", "Povoljan omjer opterećenja"),
    ("NAP", "Drijemanje"),
    ("SS_POOR", "Loš san"),
    ("SS_GOOD", "Dobar san"),
    ("SS_HIGHEST", "Odličan san"),
)


def clean(text):
    text = re.sub(r"(?:\w+://|www\.)\S+|\S+@\S+", "", str(text or ""), flags=re.I)
    return re.split(r"📲|View in the Runna app|♻|📊", text, maxsplit=1)[0].strip()[:3000]


def local_time(value, tz):
    if not value or len(value) < 16:
        return None
    stamp = datetime.fromisoformat(value)
    if stamp.tzinfo:
        return stamp.astimezone(tz).replace(tzinfo=None)
    return stamp


def timeline(activities, readings, tz):
    """Match only a unique post-activity event within three minutes of the finish."""
    ends = []
    items = []
    for a in activities:
        start = local_time(a["date"], tz)
        elapsed = a["elapsedSeconds"]
        finish = start + timedelta(seconds=elapsed) if start and elapsed and elapsed > 0 else None
        candidates = [i for i, (stamp, after) in enumerate(readings)
                      if after and finish and -1 <= (stamp - finish).total_seconds() <= 180]
        ends.append(candidates)
        before = [i for i, (stamp, _) in enumerate(readings) if start and stamp < start]
        items.append({
            "sport": "Trčanje" if a["isRun"] else SPORT.get(a["type"], "Aktivnost"),
            "start": start.strftime("%H:%M") if start else None,
            "end": finish.strftime("%H:%M") if finish else None,
            "distance": a["distanceMeters"] if a["isRun"] else None,
            "duration": a["durationSeconds"],
            "before": before[-1] if before else None,
            "after": None,
        })
    for item, candidates in zip(items, ends):
        if len(candidates) == 1 and sum(candidates[0] in group for group in ends) == 1:
            item["after"] = candidates[0]
    return items


def plan_item(p, activities, future=False):
    link = p["link"]
    state = link["state"]
    index = None
    if future:
        state = "upcoming"
    elif state in ("confirmed", "matched"):
        index = next((i for i, a in enumerate(activities)
                      if a["id"] == link["activityId"] and a["isRun"]), None)
        if index is None:
            state = "needsReview"
        elif state == "matched":
            state = "report" if link.get("basis") == "report" else "distance"
    return {
        "title": clean(p["title"]), "km": p.get("distanceKm"),
        "instructions": clean(p.get("description")),
        "reconstructed": p.get("planSource") == "completedInstructions",
        "changed": bool(p.get("changed")), "match": state, "activity": index,
    }


def enrich(db, rows, captured, *, research=False):
    archive = snapshot(rows, captured)
    today = captured.date()
    projected = [day for offset in range(-89, 14, 7)
                 for day in read_week(db, today + timedelta(days=offset), today, captured)["days"]][:103]
    for day, context in zip(archive["days"], projected[:90], strict=True):
        if day["date"] != context["date"]:
            raise ValueError("Mismatched calendar date")
        raw = sorted((row for row in rows if row["calendarDate"] == day["date"]),
                     key=lambda row: datetime.fromisoformat(row["timestamp"]))
        times = []
        for reading, original in zip(day["readings"], raw, strict=True):
            tag = original.get("feedbackLong") or ""
            reading["hints"] = [label for key, label in HINTS if "_" + key + "_" in "_" + tag + "_"]
            times.append((datetime.fromisoformat(original["timestampLocal"]).replace(tzinfo=None),
                          original.get("inputContext") == "AFTER_POST_EXERCISE_RESET"))
        activities = context["activities"]
        plans = [plan_item(p, activities) for p in context["plans"]]
        plans.sort(key=lambda plan: plan["activity"] is None)
        day["work"] = dict(plans=plans, activities=timeline(activities, times, captured.tzinfo),
                           planCoverage=context["planCoverage"], activityCoverage=context["activityCoverage"])
    stamp = db.execute("SELECT fetched_at FROM overview_plan_coverage WHERE day=?", (str(today),)).fetchone()
    archive["runna"] = {
        "fetchedAt": stamp[0] if stamp else None,
        "upcoming": [dict(plan_item(p, [], True), date=d["date"], coverage=d["planCoverage"])
                     for d in projected[90:] for p in d["plans"]],
    }
    if research:
        from scripts.readiness_research import attach
        attach(db, archive, projected[:90], captured)
    return archive


def build(path, client, captured, *, research=False):
    rows = fetch(client, captured.date())
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        return enrich(db, rows, captured, research=research)


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    import server
    path = Path(os.environ.get("GARMIN_DASHBOARD_DB_PATH") or
                Path.home() / "Documents/ChatGPT/Garmin Performance Studio/garmin-dashboard.sqlite3")
    try:
        if not path.is_file():
            raise FileNotFoundError
        research = "--research" in sys.argv
        data = build(path, server._get_garmin_connect_client(), datetime.now(server.LOCAL_TZ), research=research)
        save(data, ROOT / "tmp/readiness-research.json" if research else OUT)
    except Exception as exc:
        sys.exit("Dohvat Garmin i Runna podataka nije dovršen. Prethodna arhiva je sačuvana. " + type(exc).__name__)
