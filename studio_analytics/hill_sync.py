"""One background Garmin reader per Studio instance. The UI never waits on the network."""
import asyncio
from datetime import date, datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
import threading
import time

from .hill_data import activities, analyze, readings, samples

INTERVAL = 30 * 60
RETRY = 5 * 60
MIN_MANUAL = 60


def valid_cache(d):
    if not isinstance(d, dict) or d.get("version") != 2 or not isinstance(d.get("profiles"), dict):
        return False
    start = date.fromisoformat(d["start"])
    if (not datetime.fromisoformat(d["updated"]).tzinfo or not isinstance(d["issues"], list)
            or len(d["days"]) != 90 or (start+timedelta(days=89)).isoformat() != d["end"]):
        return False
    for i, row in enumerate(d["days"]):
        if row["date"] != (start+timedelta(days=i)).isoformat():
            return False
        if any(row[k] is not None and type(row[k]) not in (int, float)
               for k in ("score", "strength", "endurance", "vo2")):
            return False
    for entry in d["profiles"].values():
        s = entry["summary"]
        if (not isinstance(entry["metadata"], dict) or s["kind"] not in ("run","walk","hike")
                or not d["start"] <= s["date"] <= d["end"] or not isinstance(s["profile"],list)
                or not isinstance(s["climbs"], list) or not 0 <= s["covered"] <= s["distance"]):
            return False
        for climb in s["climbs"]:
            if not isinstance(climb["bins"],list) or not all(len(b)==3 for b in climb["bins"]):
                return False
    return True


def fetch_snapshot(call, today, previous, pause, progress):
    start, end = (today - timedelta(days=89)).isoformat(), today.isoformat()
    raw = call("get_hill_score", start, end)
    if not isinstance(raw, dict) or not raw.get("hillScoreDTOList"):
        raise ValueError("Hill Score unavailable")
    owner = raw.get("userProfilePK") or next((r.get("userProfilePK") for r in raw["hillScoreDTOList"]
                                              if isinstance(r, dict) and r.get("userProfilePK")), None)
    account = sha256(str(owner).encode()).hexdigest() if owner else None
    old = previous if account and previous and previous.get("account") == account else {}
    issues = []
    try:
        metrics = call("get_max_metrics_range", start, end, aggregation="daily", sport="running")
        if not isinstance(metrics, list) or not metrics:
            raise ValueError("VO2 unavailable")
    except Exception:
        metrics = []
        issues.append("VO₂ max")
    days = readings(raw, metrics, start, end)
    if not any(d["vo2"] is not None for d in days):
        if not issues:
            issues.append("VO₂ max")
        values = {r["date"]:r["vo2"] for r in old.get("days", [])}
        for day in days:
            day["vo2"] = values.get(day["date"])
    records = call("get_activities_by_date", start, end)
    if not isinstance(records, list) or (not records and old.get("profiles")):
        raise ValueError("Activities unavailable")
    sessions = activities(records, start, end)
    cache = old.get("profiles", {})
    profiles = {}
    progress(0, len(sessions))
    for index, (key, session) in enumerate(sessions, 1):
        token = session["file"]
        entry = cache.get(token)
        if not entry or entry["metadata"] != session or entry.get("retry"):
            failed = False
            try:
                trace = []
                if session["distance"] >= 100:
                    pause()
                    trace = samples(call("get_activity_details", key, maxchart=10000, maxpoly=1))
                    failed = not trace
                summary = analyze(session, trace)
            except Exception:
                failed = True
                summary = analyze(session, [])
            entry = {"metadata":session, "summary":summary, "retry":failed}
        profiles[token] = entry
        progress(index, len(sessions))
    if any(entry.get("retry") for entry in profiles.values()):
        issues.append("visinski profili")
    return dict(version=2, account=account, start=start, end=end, days=days, profiles=profiles, issues=issues)


class HillSync:
    def __init__(self, core):
        self.core = core
        self.path = Path(str(core.ARCHIVE_PATH) + "-hill.json")
        self.lock = threading.RLock()
        self.stopping = threading.Event()
        self.running = False
        self.attempt = self.retry = 0
        self.error = None
        self.progress = None
        self.data = self._load()

    def _load(self):
        try:
            d = json.loads(self.path.read_text("utf-8"))
            if valid_cache(d):
                return d
        except (ValueError, KeyError, TypeError, OSError, OverflowError):
            pass
        return None

    def _call(self, name, *args, **kwargs):
        core = self.core
        with core._garmin_connect_api_lock:
            if self.stopping.is_set() or core._cooldown("garmin-connect-hill"):
                raise RuntimeError("Not available")
            try:
                return getattr(core._get_garmin_connect_client(), name)(*args, **kwargs)
            except Exception as exc:
                try:
                    core._native_limit(exc)
                except core.GarminError as limited:
                    core._limit("garmin-connect-hill", limited.retry_after or RETRY)
                    raise
                raise

    def _progress(self, done, total):
        with self.lock:
            self.progress = {"done": done, "total": total}

    def _pause(self):
        if self.core._cooldown("garmin-connect-hill") or self.stopping.wait(.65):
            raise RuntimeError("Interrupted")

    def _run(self):
        try:
            data = fetch_snapshot(self._call, self.core.iso_today(), self.data, self._pause, self._progress)
            data["updated"] = datetime.now(self.core.LOCAL_TZ).isoformat(timespec="seconds")
            tmp = self.path.with_suffix(".json.part")
            tmp.write_text(json.dumps(data, allow_nan=False, separators=(",",":")), encoding="utf-8")
            tmp.replace(self.path)
            with self.lock:
                self.data = data
                self.error = None
                self.retry = 0
        except Exception:
            with self.lock:
                self.error = "Garmin Connect nije vratio nove podatke. Automatski ćemo pokušati ponovno."
                self.retry = time.monotonic() + RETRY
        finally:
            with self.lock:
                self.running = False
                self.progress = None

    def read(self, force=False):
        with self.lock:
            d = self.data
            now = time.monotonic()
            age = time.time() - datetime.fromisoformat(d["updated"]).timestamp() if d else None
            due = (self.error is not None or not d or age < 0 or age >= (RETRY if d["issues"] else INTERVAL)
                   or d["end"] != self.core.iso_today().isoformat())
            wait = max(0, self.core._cooldown("garmin-connect-hill"),
                       self.attempt + MIN_MANUAL - now if self.attempt else 0)
            if (not self.running and not self.stopping.is_set() and not wait
                    and (force or (due and now >= self.retry))):
                self.attempt = now
                wait = MIN_MANUAL
                self.running = True
                threading.Thread(target=self._run, name="hill-sync", daemon=True).start()
            snapshot = None
            if d:
                snapshot = dict(start=d["start"], end=d["end"], days=d["days"],
                                activities=[dict(p["summary"], key=k.removesuffix(".json"))
                                            for k,p in d["profiles"].items()])
            return dict(ok=True, snapshot=snapshot, refreshing=self.running, progress=self.progress,
                        updated=d["updated"] if d else None, issues=d["issues"] if d else [],
                        stale=bool(d and (self.error or due)), message=self.error, retryAfter=int(wait+.999))

    async def serve(self):
        # The initial request opts the local archive in. Resume persisted accounts on restart.
        try:
            while True:
                if self.data or self.attempt:
                    self.read()
                await asyncio.sleep(60)
        finally:
            self.stopping.set()
