"""Read the last 90 Garmin Connect calendar days for the private offline preview."""
from __future__ import annotations

import json
import logging
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tmp" / "readiness-private.json"
FACTORS = ("sleepScore", "recoveryTime", "hrv", "acwr", "sleepHistory", "stressHistory")
GRADES = {"VERY_GOOD": "Vrlo dobro", "GOOD": "Dobro", "MODERATE": "Umjereno", "POOR": "Loše"}
CONTEXT = {"AFTER_WAKEUP_RESET": "Buđenje", "AFTER_POST_EXERCISE_RESET": "Nakon aktivnosti",
           "UPDATE_REALTIME_VARIABLES": "Ažuriranje"}
MESSAGES = {
    "LISTEN_TO_YOUR_BODY": "Osluškuj svoje tijelo.",
    "TAKE_IT_EASY": "Uspori ritam.",
    "RECOVERED_AND_READY": "Oporavljen si i spreman.",
    "RECOVERY_IN_PROGRESS": "Oporavak je u tijeku.",
    "WELL_RECOVERED": "Dobro si se oporavio.",
    "GOOD_SLEEP_HISTORY": "Posljednjih noći dobro si spavao.",
    "RESTED_AND_READY": "Odmoran si i spreman.",
    "HIGH_RECOVERY_NEEDS": "Potrebno ti je više oporavka.",
    "GOOD_SLEEP_LAST_NIGHT": "Prošle si noći dobro spavao.",
    "FIND_TIME_TO_RELAX": "Odvoji vrijeme za opuštanje.",
    "WELL_RESTED_AND_RECOVERED": "Dobro si se odmorio i oporavio.",
    "ENERGIZED_BY_GOOD_SLEEP": "Dobar san dao ti je energiju.",
    "ENERGIZING_NAP": "Drijemanje ti je vratilo energiju.",
    "IMPROVED_BY_NAPPING": "Drijemanje je poboljšalo spremnost.",
    "BOOSTED_BY_NAPPING": "Drijemanje je povećalo spremnost.",
    "FOCUS_ON_RECOVERY": "Posveti se oporavku.",
    "FOCUS_ON_SLEEP_PATTERNS": "Obrati pozornost na ritam spavanja.",
    "TIME_TO_RECHARGE": "Vrijeme je za odmor.",
    "FOCUS_ON_ENERGY_LEVELS": "Obrati pozornost na razinu energije.",
    "TIME_TO_SLOW_DOWN": "Vrijeme je za sporiji ritam.",
    "WORKING_HARD": "Ulažeš velik napor.",
    "LET_YOUR_BODY_RECOVER": "Daj tijelu vremena za oporavak.",
    "WELL_RESTED": "Dobro si se odmorio.",
    "FOCUS_ON_SLEEP_QUALITY": "Obrati pozornost na kvalitetu sna.",
    "BOOSTED_BY_LIGHTER_TRAINING": "Lakši trening poboljšao je spremnost.",
}


def number(value, lower=0, upper=None):
    if type(value) is int and value >= lower and (upper is None or value <= upper):
        return value
    return None


def reading(row, local):
    factors = []
    for key in FACTORS:
        grade = GRADES.get(row.get(key + "FactorFeedback"))
        if key == "sleepScore" and row.get("validSleep") is False:
            grade = None
        factors.append({"grade": grade, "percent": number(row.get(key + "FactorPercent"), 0, 100) if grade else None})
    recovery = number(row.get("recoveryTime"))
    # Keep contradictory fields visible. The change phrase can describe an earlier
    # countdown even though this snapshot carries a positive duration.
    conflict = row.get("recoveryTimeChangePhrase") == "REACHED_ZERO" and bool(recovery)
    return {
        "moment": CONTEXT.get(row.get("inputContext"), "Očitanje"),
        "time": local.strftime("%H:%M"),
        "score": number(row.get("score"), 1, 100),
        "recovery": recovery,
        "conflict": conflict,
        "load": number(row.get("acuteLoad")),
        "sleep": number(row.get("sleepScore"), 0, 100) if row.get("validSleep") is not False else None,
        "hrvMs": number(row.get("hrvWeeklyAverage"), 1),
        "message": MESSAGES.get(row.get("feedbackShort")),
        "primary": row.get("primaryActivityTracker") is not False,
        "factors": factors,
    }


def snapshot(rows, captured, length=90):
    start = captured.date() - timedelta(days=length - 1)
    groups = {(start + timedelta(days=i)).isoformat(): [] for i in range(length)}
    for row in rows:
        day = row.get("calendarDate")
        if day not in groups:
            continue
        stamp = datetime.fromisoformat(row["timestamp"])
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        local = datetime.fromisoformat(row["timestampLocal"])
        if local.date().isoformat() != day:
            raise ValueError("Unexpected local date")
        groups[day].append((stamp, reading(row, local)))
    days = []
    for day, entries in groups.items():
        items = [item for _, item in sorted(entries, key=lambda pair: pair[0])]
        days.append({"date": day, "readings": items})
    if not any(item["score"] for day in days for item in day["readings"]):
        raise ValueError("No scores")
    return {"days": days, "syncedAt": captured.isoformat(timespec="seconds")}


def fetch(client, end):
    rows = []
    for offset in (89, 59, 29):
        first = end - timedelta(days=offset)
        last = first + timedelta(days=29)
        batch = client.get_training_readiness_range(first.isoformat(), last.isoformat())
        if not isinstance(batch, list):
            raise ValueError("Unexpected readiness response")
        rows.extend(r for r in batch if first.isoformat() <= r["calendarDate"] <= last.isoformat())
    return rows


def save(archive, target=OUT):
    target.parent.mkdir(exist_ok=True)
    temp = target.with_suffix(".part")
    temp.write_text(json.dumps(archive, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(target)
    days = archive["days"]
    print(days[0]["date"], days[-1]["date"], "days:", sum(bool(d["readings"]) for d in days),
          "readings:", sum(len(d["readings"]) for d in days))


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    sys.path.insert(0, str(ROOT))
    import server
    try:
        captured = datetime.now(server.LOCAL_TZ)
        save(snapshot(fetch(server._get_garmin_connect_client(), captured.date()), captured))
    except Exception as exc:
        sys.exit("Garmin Connect – dohvat nije dovršen. Prethodna arhiva je sačuvana. " + type(exc).__name__)
