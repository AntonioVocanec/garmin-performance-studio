"""Refresh the dashboard's private, rolling Training Readiness archive."""
import asyncio
import json
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from scripts.readiness_intelligence import build

SCOPE = "garmin-connect-readiness"
INTERVAL = 1800
RETRY = 300
MIN_MANUAL = 60


def validate(data):
    end = datetime.fromisoformat(data["syncedAt"])
    if end.tzinfo is None or len(data["days"]) != 90 or not isinstance(data["runna"]["upcoming"], list):
        raise ValueError("Invalid archive")
    for offset, day in enumerate(data["days"], -89):
        if day["date"] != (end.date() + timedelta(days=offset)).isoformat():
            raise ValueError("Invalid day")
        if not (isinstance(day["work"]["plans"], list) and isinstance(day["work"]["activities"], list)
                and isinstance(day["study"]["runs"], list) and isinstance(day["study"]["food"], dict)
                and isinstance(day["readings"], list)):
            raise ValueError("Invalid sources")
    return end


class ReadinessSync:
    def __init__(self, core):
        self.core = core
        self.path = Path(str(core.ARCHIVE_PATH) + "-readiness.json")
        self.lock = threading.Lock()
        self.stopping = threading.Event()
        self.running = False
        self.attempt = self.retry = 0
        self.error = None
        try:
            data = json.loads(self.path.read_text("utf-8"))
            validate(data)
            self.data = data
        except (OSError, KeyError, TypeError, ValueError, OverflowError):
            self.data = None

    def get_training_readiness_range(self, start, end):
        core = self.core
        with core._garmin_connect_api_lock:
            if self.stopping.is_set() or core._cooldown(SCOPE):
                raise RuntimeError("Unavailable")
            try:
                return core._get_garmin_connect_client().get_training_readiness_range(start, end)
            except Exception as exc:
                try:
                    core._native_limit(exc)
                except core.GarminError as limited:
                    core._limit(SCOPE, limited.retry_after or RETRY)
                    raise
                raise

    def _run(self):
        try:
            data = build(Path(self.core.ARCHIVE_PATH), self, datetime.now(self.core.LOCAL_TZ), research=True)
            validate(data)
            # Do not silently drop previously measured days on partial Garmin responses.
            if self.data:
                known = {d["date"] for d in self.data["days"] if d["readings"]}
                if any(d["date"] in known and not d["readings"] for d in data["days"]):
                    raise ValueError("Incomplete history")
            if self.stopping.is_set():
                return
            temp = self.path.with_suffix(".json.part")
            temp.write_text(json.dumps(data, allow_nan=False, separators=(",", ":")), encoding="utf-8")
            temp.replace(self.path)
            with self.lock:
                self.data = data
                self.error = None
                self.retry = 0
        except Exception:
            with self.lock:
                self.error = "Osvježavanje spremnosti nije uspjelo. Automatski ćemo pokušati ponovno."
                self.retry = time.monotonic() + RETRY
        finally:
            with self.lock:
                self.running = False

    def read(self, force=False):
        with self.lock:
            data = self.data
            now = time.monotonic()
            updated = datetime.fromisoformat(data["syncedAt"]) if data else None
            due = (not updated or self.error is not None or updated.date() != self.core.iso_today()
                   or not 0 <= time.time() - updated.timestamp() < INTERVAL)
            wait = max(self.core._cooldown(SCOPE), self.attempt + MIN_MANUAL - now if self.attempt else 0, 0)
            if (not self.running and not self.stopping.is_set() and not wait
                    and (force or (due and now >= self.retry))):
                self.attempt = now
                wait = MIN_MANUAL
                self.running = True
                threading.Thread(target=self._run, name="readiness-sync", daemon=True).start()
            return dict(ok=True, snapshot=data, refreshing=self.running, message=self.error,
                        stale=bool(data and due), retryAfter=int(wait + .999))

    async def serve(self):
        try:
            while True:
                if self.data or self.attempt:
                    self.read()
                await asyncio.sleep(60)
        finally:
            self.stopping.set()
