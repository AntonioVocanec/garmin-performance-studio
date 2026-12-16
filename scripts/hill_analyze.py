"""Local ascent estimates, separate from the measured Garmin scores."""
import json
from pathlib import Path
import sys

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from studio_analytics.hill_data import analyze

CACHE = Path(__file__).resolve().parents[1] / "tmp" / "hill-private"


def snapshot():
    data = json.loads((CACHE/"index.json").read_text())
    out = []
    for session in data["activities"]:
        path = CACHE/session["file"]
        out.append(analyze(session, json.loads(path.read_text()) if path.exists() else []))
    data["activities"] = out
    return data


if __name__ == "__main__":
    result = snapshot()
    (CACHE/"summary.json").write_text(json.dumps(result, allow_nan=False, separators=(",",":")), encoding="utf-8")
    print("Profiles with coverage:", sum(bool(a["covered"]) for a in result["activities"]))
