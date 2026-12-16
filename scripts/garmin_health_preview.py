"""Read the last 56 Garmin Health Status summaries using the existing local session."""
from __future__ import annotations

import json
import logging
import os
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from garmin_health_status import normalize, read_week


def fetch(api, through: date):
    result = []
    for age in reversed(range(0, 56, 7)):
        result.extend(read_week(api, through - timedelta(days=age)))
        if age:
            time.sleep(0.35)
    return result


def main():
    import subprocess
    from garminconnect import Garmin

    logging.disable(logging.CRITICAL)
    store = os.getenv("GARMIN_CONNECT_TOKEN_PATH") or str(Path.home() / ".garminconnect")
    if not (Path(store).expanduser() / "garmin_tokens.json").is_file():
        sys.exit("Nema spremljene lokalne Garmin Connect sesije.")
    try:
        api = Garmin()
        api.login(tokenstore=store)
        today = datetime.now(ZoneInfo("Europe/Zagreb")).date()
        timeline = normalize(fetch(api, today))
    except Exception as error:
        # Never echo HTTP responses, session details or private measurements.
        sys.exit(f"Dohvat ili provjera Garmin Health Statusa nije uspjela ({type(error).__name__}).")
    root = Path(__file__).resolve().parents[1]
    run = subprocess.run(["node", "scripts/build-health-preview.mjs", "--personal"],
                         cwd=root, input=json.dumps(timeline, allow_nan=False).encode())
    return run.returncode


if __name__ == "__main__":
    sys.exit(main())
