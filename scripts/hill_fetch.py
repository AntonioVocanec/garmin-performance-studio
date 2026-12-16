"""One-way Garmin Connect read for the private offline Hill Score preview."""
from collections import Counter
from datetime import date, timedelta
import json
import logging
import os
from pathlib import Path
import sys
import time

from garminconnect import Garmin

CACHE = Path(__file__).resolve().parents[1] / "tmp" / "hill-private"
if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from studio_analytics.hill_data import activities, readings, samples


def save(path, data):
    tmp = path.with_suffix(".part")
    tmp.write_text(json.dumps(data, allow_nan=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def collect(api, end):
    start = (date.fromisoformat(end) - timedelta(days=89)).isoformat()
    raw = api.get_hill_score(start, end)
    metrics = api.get_max_metrics_range(start, end, aggregation="daily", sport="running")
    days = readings(raw, metrics, start, end)
    sessions = activities(api.get_activities_by_date(start, end), start, end)
    save(CACHE/"index.json", dict(start=start, end=end, days=days, activities=[v for _, v in sessions]))
    print(sum(d["score"] is not None for d in days), "score days,", sum(d["vo2"] is not None for d in days), "VO2 days,", Counter(v["kind"] for _, v in sessions), flush=True)
    for i, (key, session) in enumerate(sessions, 1):
        path = CACHE/session["file"]
        if not path.exists():
            time.sleep(.65)
            try:
                rows = samples(api.get_activity_details(key, maxchart=10000, maxpoly=1))
                if rows:
                    save(path, rows)
            except Exception as e:
                print(i, type(e).__name__, flush=True)
                if any(code in str(e) for code in ("429", "401", "403", "427")) or "TooMany" in type(e).__name__:
                    break
        if i % 10 == 0 or i == len(sessions):
            print("Profiles", i, "/", len(sessions), flush=True)


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    CACHE.mkdir(parents=True, exist_ok=True)
    client = Garmin()
    client.login(tokenstore=os.getenv("GARMIN_CONNECT_TOKEN_PATH") or str(Path.home()/".garminconnect"))
    collect(client, date.fromisoformat(sys.argv[1]).isoformat())
