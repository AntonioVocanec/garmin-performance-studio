"""Explicit local export. Never invoked by the dashboard or by the demo build."""
import json
import logging
from datetime import datetime, timedelta
from pathlib import Path
import subprocess

import server


def main():
    logging.disable(logging.CRITICAL)
    target = server.iso_today()
    start = target - timedelta(days=364)
    try:
        api = server._get_garmin_connect_client()
        rows = api.get_running_economy_range(start.isoformat(), target.isoformat(), aggregation="daily")
    except Exception:
        raise SystemExit("Neuspješan dohvat Running Economy iz Garmin Connecta.") from None
    data = server._normalize_running_economy(rows, target)
    if not data:
        raise SystemExit("Nema procjena u zadnjih 365 dana. Prethodna datoteka ostaje sačuvana.")
    snapshot = {
        "target": target.isoformat(),
        "pulled": datetime.now(server.LOCAL_TZ).isoformat(timespec="minutes"),
        "points": data["history"],
    }
    subprocess.run(
        ["node", "scripts/build-economy-preview.mjs", "--personal"],
        cwd=Path(__file__).resolve().parents[1],
        input=json.dumps(snapshot).encode("utf-8"),
        check=True,
    )


if __name__ == "__main__":
    main()
