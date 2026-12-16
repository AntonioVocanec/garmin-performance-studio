"""Anonymous joins for the private readiness export. All sources share one read transaction."""
from datetime import date, timedelta
from collections import Counter

from nutrition.service import NutritionService
from studio_analytics.health import finite
from studio_analytics.recovery_context import recovery_history
from studio_analytics.run_structure import _intent
from studio_analytics.running import classify, measured

DAY = timedelta(days=1)


def diary(food):
    # Use the recorded total, including the diary's original carbohydrate definition.
    # This never adds the EU-comparable total or any unrealised planned meals.
    result = {"date": food["date"], "complete": food["complete"], "entries": food["entryCount"]}
    for key in ("carbs", "kcal", "protein", "fat"):
        metric = food["metrics"][key]
        if key == "carbs":
            metric = metric["recorded"]
        full = result["entries"] and metric["covered"] == result["entries"]
        result[key] = finite(metric["value"]) if full else None
    result["estimated"] = bool(food["estimates"])
    return result


def night_metric(row, name):
    item = row["metrics"][name]
    value = finite(item["reference"]["current"])
    return value if value and value > 0 and not item["retained"] else None


def earlier_matches(anchor, candidates):
    # One observation per earlier date. Neither another run that day nor a future
    # run can serve as a control. Use the same physical tolerances as Run Analysis.
    matches = {"pace": [], "pulse": []}
    if anchor["intent"] == "undecided" or anchor["type"] != "running":
        return matches
    eligible = [r for r in candidates if r["intent"] == anchor["intent"] and r["date"] < anchor["date"]]
    counts = Counter(r["date"] for r in eligible)
    for row, pace_error, pulse_error in classify(anchor, eligible, window=89):
        if counts[row["date"]] != 1:
            continue
        if pace_error is None:
            matches["pace"].append(row["index"])
        if pulse_error is None:
            matches["pulse"].append(row["index"])
    return matches


def attach(db, archive, projected, captured):
    today = captured.date()
    days = archive["days"]
    first = date.fromisoformat(days[0]["date"])
    service = NutritionService(None, lambda: today)
    foods = {f["date"]: diary(f) for f in service.trend_days(db, first-DAY, today-DAY, recorded_only=True)}
    nights = recovery_history(db, today, len(days), today, captured)["rows"]
    scores = dict(db.execute("""SELECT observation_date,value FROM health_observations
        WHERE metric='sleepScore' AND observation_date BETWEEN ? AND ?""", (str(first),str(today))))
    effort = {str(ident): finite(rpe) for ident, rpe in db.execute("""
        SELECT a.activity_id,coalesce(v.watch_rpe,v.manual_rpe,r.rpe)
        FROM activities a LEFT JOIN activity_reviews v USING(activity_id)
        LEFT JOIN activity_rpe r USING(activity_id)
        WHERE a.is_run=1 AND a.activity_date BETWEEN ? AND ?""", (str(first),str(today)))}
    history = []
    for day, context, night in zip(days, projected, nights, strict=True):
        key = day["date"]
        if key != context["date"] or key != night["date"]:
            raise ValueError("Research date misalignment")
        prior = str(date.fromisoformat(key) - DAY)
        wake = next((r for r in day["readings"] if r["moment"] == "Buđenje"), None)
        score = wake and wake.get("sleep")
        mismatch = score is not None and scores.get(key) is not None and scores[key] != score
        runs = []
        work = day["work"]
        for index, activity in enumerate(context["activities"]):
            if not activity["isRun"]:
                continue
            plan = next((p for p in work["plans"] if p["activity"] == index
                         and p["match"] in ("report", "confirmed")), None)
            intent = _intent(plan["title"]) if plan else "undecided"
            anchor = dict(activity, date=key, intent=intent, index=len(history))
            actual = work["activities"][index]
            before = actual["before"]
            lag = None
            if before is not None and actual["start"]:
                def minutes(t):
                    return int(t[:2])*60 + int(t[3:5])
                lag = minutes(actual["start"]) - minutes(day["readings"][before]["time"])
            entry = dict(activity=index, intent=intent, pace=measured(anchor, "paceSecondsPerKm"),
                         pulse=measured(anchor, "avgHeartRate"), elevation=measured(anchor, "elevationGain"),
                         power=measured(anchor, "averagePower"), rpe=effort.get(activity["id"]),
                         load=measured(anchor, "trainingLoad"), lag=lag,
                         references=earlier_matches(anchor, history))
            runs.append(entry)
            history.append(anchor)
        day["study"] = dict(food=foods[prior], sleepSeconds=night_metric(night, "sleepSeconds"),
                            sleepMismatch=mismatch, hrv=night_metric(night, "hrv"), runs=runs)
