"""One background Garmin reader per Studio instance. The UI never waits on the network."""
import asyncio
from contextlib import nullcontext
from datetime import date, datetime, timedelta, timezone
from importlib.metadata import PackageNotFoundError, version
import logging
import os
from hashlib import sha256
import json
from pathlib import Path

from garmin_reads import await_local_completion, finish_local_thread
import threading
import time

from .hill_data import activities, analyze, readings, samples

INTERVAL = 30 * 60
RETRY = 5 * 60
MIN_MANUAL = 60
LOG = logging.getLogger(__name__)
ACTIVITY_LIST_CONTRACT = "0.3.20"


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


class SourceIdentityMismatch(ValueError):
    """The reserved reader no longer belongs to the confirmed source account."""


def owner_matches(row, owner):
    return isinstance(row, dict) and all(row.get(key) is None or str(row[key]) == str(owner)
                                       for key in ("userProfilePK", "userProfileId", "ownerId"))


def fetch_snapshot(call, today, previous, pause, progress, *, on_completed_list=None):
    start, end = (today - timedelta(days=89)).isoformat(), today.isoformat()
    raw, hill_session = call("get_hill_score", start, end, _with_profile=True)
    if not isinstance(raw, dict) or not raw.get("hillScoreDTOList"):
        raise ValueError("Hill Score unavailable")
    owner = raw.get("userProfilePK") or next((r.get("userProfilePK") for r in raw["hillScoreDTOList"]
                                              if isinstance(r, dict) and r.get("userProfilePK")), None)
    account = sha256(str(owner).encode()).hexdigest() if owner else None
    if (not account or hill_session != account or not owner_matches(raw, owner)
            or not all(owner_matches(row, owner) for row in raw["hillScoreDTOList"])):
        raise SourceIdentityMismatch("Hill account changed or unverified")
    old = previous if previous and previous.get("account") == account else {}
    hill_owner_ok = True
    issues = []
    checked = time.time()
    session_account, explicit_empty = None, False
    try:
        from .vo2_dated_archive import running_day, has_source_issue
        metrics, session_account = call("get_max_metrics_range", start, end, aggregation="daily", sport="running", _with_profile=True)
        explicit_empty = isinstance(metrics, list) and not metrics and bool(account) and session_account == account
        if session_account != account:
            raise SourceIdentityMismatch("VO2 profile mismatch")
        if isinstance(metrics, list) and any(
                isinstance(e, dict) and (not owner_matches(e, owner) or
                    isinstance(e.get("generic"), dict) and not owner_matches(e["generic"], owner))
                for e in metrics):
            raise SourceIdentityMismatch("VO2 response owner mismatch")
        if not isinstance(metrics, list) or not metrics:
            raise ValueError("VO2 unavailable")
        metrics = [e for e in metrics if isinstance(e,dict) and isinstance(e.get('generic'),dict)
                   and running_day(e,e['generic'],e['generic'].get('calendarDate'))]
    except Exception:
        metrics = []
        issues.append("VO₂ max")
    days = readings(raw, metrics, start, end)
    measured = any(d["vo2"] is not None for d in days)
    if not measured:
        if not issues:
            issues.append("VO₂ max")
        values = {r["date"]:r["vo2"] for r in old.get("days", [])}
        for day in days:
            day["vo2"] = values.get(day["date"])
    read_started = datetime.now(timezone.utc)
    records, records_account = call("get_activities_by_date", start, end, _with_profile=True)
    if records_account != account or isinstance(records,list) and any(
            isinstance(record,dict) and not owner_matches(record,owner) for record in records):
        raise SourceIdentityMismatch("Activity list account mismatch")
    if not isinstance(records, list) or (not records and old.get("profiles")):
        raise ValueError("Activities unavailable")
    if on_completed_list is not None and owner and old and old.get("account") == account:
        on_completed_list(records, date.fromisoformat(start), today, read_started)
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
                    detail, detail_account = call("get_activity_details", key, maxchart=10000, maxpoly=1, _with_profile=True)
                    if detail_account != account or isinstance(detail,dict) and not owner_matches(detail,owner):
                        raise SourceIdentityMismatch("Activity detail account mismatch")
                    # The older detail shape can omit the id. An explicit different id
                    # is contradictory even when the owner and measured trace are valid.
                    if isinstance(detail,dict) and detail.get("activityId") is not None and str(detail["activityId"]) != key:
                        raise SourceIdentityMismatch("Activity detail id mismatch")
                    trace = samples(detail)
                    failed = not trace
                summary = analyze(session, trace)
            except SourceIdentityMismatch:
                raise
            except Exception:
                failed = True
                summary = analyze(session, [])
            entry = {"metadata":session, "summary":summary, "retry":failed}
        profiles[token] = entry
        progress(index, len(sessions))
    if any(entry.get("retry") for entry in profiles.values()):
        issues.append("visinski profili")
    # Existing single-account responses only; mixed explicit owners never seed longer archives.
    vo2_owner_ok = session_account == account and not has_source_issue(issues)
    # An explicit empty reply confirms a successful read, never a new value.
    outcome = "ok" if measured and vo2_owner_ok else "empty" if explicit_empty and hill_owner_ok else "unavailable"
    # The last attempt is not the last successful response, and neither is a measurement date.
    success = checked if outcome != "unavailable" else old.get("vo2LastSuccess", old.get("vo2Checked"))
    return dict(version=2, account=account, start=start, end=end, days=days, profiles=profiles, issues=issues,
                vo2LastAttempt=checked, vo2LastSuccess=success, vo2Outcome=outcome,
                vo2Checked=checked if metrics and vo2_owner_ok else None,
                datedSourceVerified={"hill":hill_owner_ok,"vo2":vo2_owner_ok})


class HillSync:
    def __init__(self, core, *, passive=False):
        self.core = core
        self.passive = passive
        self.path = Path(str(core.ARCHIVE_PATH) + "-hill.json")
        self.lock = threading.RLock()
        self.stopping = threading.Event()
        self._publication = threading.RLock()
        self._worker = None
        self._closed = False
        self._closing_task = None
        self.running = False
        self.attempt = self.retry = 0
        self.error = None
        self.progress = None
        self.activity_recovery = None
        cfg = getattr(core, "ENV", None)
        cfg = cfg if isinstance(cfg, dict) else {}
        self.activity_recovery_enabled = os.getenv("GARMIN_ACTIVITY_COVERAGE_RECOVERY",
                                                   cfg.get("GARMIN_ACTIVITY_COVERAGE_RECOVERY", "")) == "1"
        if self.activity_recovery_enabled:
            try:
                self.activity_recovery_enabled = version("garminconnect") == ACTIVITY_LIST_CONTRACT
            except PackageNotFoundError:
                self.activity_recovery_enabled = False
        self.data = self._load()

    def _load(self):
        try:
            d = json.loads(self.path.read_text("utf-8"))
            if valid_cache(d):
                return d
        except (ValueError, KeyError, TypeError, OSError, OverflowError):
            pass
        return None

    def _call(self, name, *args, _with_profile=False, **kwargs):
        core = self.core
        with core._garmin_connect_api_lock:
            if self.stopping.is_set() or core._cooldown("garmin-connect-hill"):
                raise RuntimeError("Not available")
            try:
                client = core._get_garmin_connect_client()
                profile = getattr(client, "profile_id", None) if _with_profile else None
                if _with_profile and (type(profile) is not int or profile <= 0):
                    raise SourceIdentityMismatch("Missing session profile")
                rows = getattr(client, name)(*args, **kwargs)
                if _with_profile:
                    after = getattr(client, "profile_id", None)
                    if type(after) is not int or after != profile:
                        raise SourceIdentityMismatch("Session profile changed during read")
                    return rows, sha256(str(profile).encode()).hexdigest()
                return rows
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

    def _recover_activity_list(self, records, start, end, read_started):
        if self.stopping.is_set() or not self.activity_recovery_enabled:
            return
        from .activity_archive_recovery import repair_from_existing_hill
        try:
            result = repair_from_existing_hill(self.core, records, start, end, read_started)
        except Exception:
            # No record contents, account information or Garmin errors here.
            LOG.warning("Activity archive recovery deferred")
            result = {"state": "deferred"}
        with self.lock:
            self.activity_recovery = {**result, "checkedAt": read_started.isoformat(timespec="seconds")}

    def _run(self):
        if self.activity_recovery_enabled:
            with self.lock:
                self.activity_recovery = {"state": "awaiting_verified_existing_list"}
        try:
            from . import period_archive_retention as retention
            previous = self.data
            requested_day = self.core.iso_today()
            folder = retention.root()
            binding = folder / retention.BIND
            was_bound = binding.is_file()
            def recover(records, start, end, read_started):
                # Existing recovery uses the same verified completed list. Its write must
                # not race a binding change while that list was in flight.
                with self._publication:
                    if self.stopping.is_set():return
                    bound = was_bound or binding.is_file()
                    with (retention._lock(folder) if bound else nullcontext()):
                        if bound and not retention.account_ok(folder,self.core.ARCHIVE_PATH,previous):
                            raise SourceIdentityMismatch("Dated binding changed before recovery")
                        self._recover_activity_list(records, start, end, read_started)
            data = fetch_snapshot(self._call, requested_day, previous, self._pause, self._progress,
                on_completed_list=recover if self.activity_recovery_enabled else None)
            data["updated"] = datetime.now(self.core.LOCAL_TZ).isoformat(timespec="seconds")
            # A local midnight after reservation does not relabel or invalidate yesterday's
            # proven source interval. A clock moved backwards cannot publish future rows.
            if data["end"] != str(requested_day) or requested_day > self.core.iso_today():
                raise ValueError("Hill window no longer valid")
            with self._publication:
                if self.stopping.is_set():return
                bound = was_bound or binding.is_file()
                with (retention._lock(folder) if bound else nullcontext()):
                    with self.lock:
                        if (self.data is not previous or (bound and not retention.account_ok(folder,self.core.ARCHIVE_PATH,data))):
                            raise SourceIdentityMismatch("Dated binding changed before publication")
                        tmp = self.path.with_suffix(".json.part")
                        tmp.write_text(json.dumps(data, allow_nan=False, separators=(",",":")), encoding="utf-8")
                        tmp.replace(self.path)
                        self.data = data
                        self.error = None
                        self.retry = 0
                # This existing daemon has already published the new 90-day snapshot.
                # Do not hold self.lock, enqueue a job or call Garmin while retaining dated inputs.
                try:
                    # Retain this actual completed request's dates, including the oldest day
                    # that has just aged out of tomorrow's 90-day source window.
                    status = retention.observe(folder,self.core.ARCHIVE_PATH,data,previous,today=requested_day)
                    if any(isinstance(v,dict) and (v.get("state")=="deferred" or v.get("conflicts")) for v in status.values()):
                        LOG.warning("Some dated chart rows were deferred or conflicted; existing values preserved.")
                except Exception:
                    LOG.warning("Optional dated chart retention deferred; native refresh was successful.")
        except Exception:
            with self.lock:
                self.error = "Garmin Connect nije vratio nove podatke. Automatski ćemo pokušati ponovno."
                self.retry = time.monotonic() + RETRY
                if self.activity_recovery_enabled and self.activity_recovery.get("state") == "awaiting_verified_existing_list":
                    self.activity_recovery = {"state": "deferred"}
        finally:
            with self.lock:
                self.running = False
                self.progress = None

    def recovery_status(self):
        # A passive observer must not call read(), which can enqueue an existing Hill refresh.
        with self.lock:
            data = self.data
            status = self.activity_recovery or {"state": "pending" if self.activity_recovery_enabled else "disabled"}
            return {"ok": True, "enabled": self.activity_recovery_enabled, "archiveRecovery": dict(status),
                    "hillSnapshotUpdated": data["updated"] if data else None, "refreshing": self.running}

    def read(self, force=False):
        with self.lock:
            d = self.data
            now = time.monotonic()
            age = time.time() - datetime.fromisoformat(d["updated"]).timestamp() if d else None
            due = (self.error is not None or not d or age < 0 or age >= (RETRY if d["issues"] else INTERVAL)
                   or d["end"] != self.core.iso_today().isoformat())
            wait = max(0, self.core._cooldown("garmin-connect-hill"),
                       self.attempt + MIN_MANUAL - now if self.attempt else 0)
            if (not self.passive and not self.running and not self.stopping.is_set() and not wait
                    and (force or (due and now >= self.retry))):
                self.attempt = now
                wait = MIN_MANUAL
                self.running = True
                self._worker = threading.Thread(target=self._run, name="hill-sync", daemon=True)
                self._worker.start()
            snapshot = None
            # Keep the old bytes for recovery, but never serve a cached different account
            # when the Studio's optional dated account binding now belongs elsewhere.
            from . import period_archive_retention as retention
            folder = retention.root()
            wrong_account = bool(d and (folder/retention.BIND).is_file()
                                 and not retention.account_ok(folder,self.core.ARCHIVE_PATH,d))
            if d and not wrong_account:
                snapshot = dict(start=d["start"], end=d["end"], days=d["days"],
                                activities=[dict(p["summary"], key=k.removesuffix(".json"))
                                            for k,p in d["profiles"].items()])
            return dict(ok=True, snapshot=snapshot, refreshing=self.running, progress=self.progress,
                        updated=d["updated"] if d else None, issues=d["issues"] if d else [],
                        stale=bool(d and (self.error or due or wrong_account)),
                        message="Hill Score nije dostupan za trenutačni profil." if wrong_account else self.error,
                        retryAfter=int(wait+.999),
                        **({"activityArchiveRecovery": self.activity_recovery or {"state": "pending"}}
                           if self.activity_recovery_enabled else {}))

    def _drain_publication(self):
        # Wait only for an already-entered local publication. Never hold the
        # gate over authentication, source I/O or calculations.
        with self._publication:
            pass
        with self.lock:
            worker=self._worker
        if worker is not None and worker.is_alive():
            worker.join(timeout=1)
        self._closed=True

    async def close(self):
        self.stopping.set()
        if not self._closed:
            # If a provider stalls, the old daemon may still finish later;
            # it can no longer begin a local publication or another read.
            if self._closing_task is None:
                self._closing_task=asyncio.create_task(finish_local_thread(self._drain_publication))
            await await_local_completion(self._closing_task)

    async def serve(self):
        if self.passive:
            return  # The registered MCP job owns new observations.
        # The initial request opts the local archive in. Resume persisted accounts on restart.
        try:
            while True:
                if self.data or self.attempt:
                    self.read()
                await asyncio.sleep(60)
        finally:
            await self.close()
