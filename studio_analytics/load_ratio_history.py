"""Bounded opt-in Garmin MCP history, with date and device proof. No alternate source."""
import asyncio
from datetime import date, datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import tempfile
import time

CONTRACT = "garmin-primary-load-ratio-v1"
CATALOG = "garmin-dedicated-primary-load-ratio-v2"
WINDOW = 28
RETENTION = 365
REQUEST_INTERVAL = 8.0
FAILED_RETRY = 120
LIMIT_RETRY = 300
MISSING_RETRY = 6 * 3600
MAX_FILE_BYTES = 100_000


class SourceUnavailable(Exception):
    pass


class SourceAuthentication(SourceUnavailable):
    pass


class RateLimited(SourceUnavailable):
    pass


class NoMeasurement(Exception):
    pass


class ContractMissing(SourceUnavailable):
    pass


def number(value):
    if type(value) not in (int, float):
        return None
    try:
        return float(value) if value >= 0 and math.isfinite(value) else None
    except OverflowError:
        return None


def canonical(value):
    if type(value) is not str:
        return None
    try:
        day = date.fromisoformat(value)
        return day if day.isoformat() == value else None
    except ValueError:
        return None


def checked_ratio(payload, day):
    if not isinstance(payload, dict) or payload.get("load_ratio_provenance") != CONTRACT:
        raise ContractMissing
    if canonical(payload.get("source_calendar_date")) != day:
        return "unverified_date", None
    if payload.get("source_primary_tracker_verified") is not True:
        return "unverified_device", None
    if "load_ratio" not in payload or (payload["load_ratio"] is not None and number(payload["load_ratio"]) is None):
        return "invalid_value", None
    return "verified", number(payload["load_ratio"])


class RatioArchive:
    """One writer (one Studio process); no Garmin account, ID or raw answers on disk."""
    def __init__(self, path):
        self.path = Path(str(path) + "-load-ratio.json")

    def read(self):
        try:
            with self.path.open("rb") as f:
                raw = f.read(MAX_FILE_BYTES + 1)
        except FileNotFoundError:
            return {}
        if len(raw) > MAX_FILE_BYTES:
            raise ValueError("Ratio archive too large")
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("contract") != CONTRACT or not isinstance(data.get("days"), dict):
            raise ValueError("Unrecognised ratio archive")
        days = data["days"]
        for k, item in days.items():
            if canonical(k) is None or not isinstance(item, dict) or set(item) != {"ratio", "checkedAt"}:
                raise ValueError("Invalid ratio record")
            if item["ratio"] is not None and number(item["ratio"]) is None:
                raise ValueError("Invalid ratio value")
            stamp = datetime.fromisoformat(item["checkedAt"])
            if stamp.tzinfo is None:
                raise ValueError("Undated ratio check")
        return days

    def add(self, day, value, today, checked):
        start = today - timedelta(days=RETENTION - 1)
        if not start <= day <= today:
            return
        state = {d:r for d,r in self.read().items() if str(start) <= d <= str(today)}
        key = str(day)
        previous = state.get(key)
        # A null Garmin reading must not erase a verified prior ratio for the same date.
        if previous is not None and previous["ratio"] is not None and value is None:
            return
        state[key] = {"ratio": value, "checkedAt": datetime.fromtimestamp(checked, timezone.utc).isoformat()}
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=self.path.parent,
                                          prefix=self.path.name+".", suffix=".part", delete=False) as handle:
            temp = Path(handle.name)
            try:
                json.dump({"contract":CONTRACT, "days":state}, handle, allow_nan=False, sort_keys=True, separators=(",",":"))
                handle.flush()
                os.fsync(handle.fileno())
                handle.close()
                temp.replace(self.path)
            finally:
                temp.unlink(missing_ok=True)


class LoadRatioHistory:
    def __init__(self, path, today, read_mcp, *, enabled=False, available=lambda: True,
                 contract_available=lambda: True, clock=time.time, sleep=asyncio.sleep):
        self.archive = RatioArchive(path)
        self.today = today
        self.read_mcp = read_mcp
        self.enabled = enabled
        self.available = available
        self.contract_available = contract_available
        self.clock = clock
        self.sleep = sleep
        self.task = None
        self.retry_at = 0
        self.request_after = 0
        self.recheck = {}
        self.state = "idle"
        self.fill = {"attempted": 0, "outcomes": {}}

    def note(self, outcome):
        totals = self.fill["outcomes"]
        totals[outcome] = totals.get(outcome, 0) + 1

    def days(self, end, *, window=WINDOW):
        today = self.today()
        start = max(today - timedelta(days=RETENTION-1), end - timedelta(days=window-1))
        stop = min(end, today)
        return [stop-timedelta(days=i) for i in range((stop-start).days+1)]

    def running(self):
        return self.task is not None and not self.task.done()

    def result(self, end):
        try:
            data = self.archive.read()
        except (OSError, ValueError, TypeError):
            return {"ok": True, "date":str(end), "state":"archive_error", "canStart":False, "observations":[]}
        days = self.days(end)
        # The passive projection can show the whole retained history. Eligibility and POST stay at 28 days.
        observed = self.days(end, window=RETENTION)
        rows = [{"date":str(d), "ratio":data[str(d)]["ratio"]} for d in reversed(observed) if str(d) in data]
        if self.running():
            state = "running"
        elif not self.enabled:
            state = "disabled"
        elif self.state == "contract_missing":
            state = self.state
        elif self.clock() < self.retry_at:
            state = self.state
        elif not self.available():
            state = "offline"
        elif not self.contract_available():
            state = "contract_missing"
        elif next(self.pending(days, data), None) is None:
            state = "cached" if rows else "unverified"
        else:
            state = "idle"
        return {"ok":True, "date":str(end), "state":state, "canStart":state=="idle",
                "retryAfter":max(0, math.ceil(self.retry_at-self.clock())), "observations":rows,
                "fill":{"attempted":self.fill["attempted"], "outcomes":dict(self.fill["outcomes"])}}

    def pending(self, days, data):
        now = self.clock()
        self.recheck = {d:until for d,until in self.recheck.items() if until > now}
        for day in days:
            row = data.get(str(day))
            if day in self.recheck:
                continue
            if row is None:
                yield day
            elif (row["ratio"] is None or day == self.today()) and now >= datetime.fromisoformat(row["checkedAt"]).timestamp()+MISSING_RETRY:
                yield day

    def start(self, end):
        state = self.result(end)
        if not state["canStart"]:
            return state
        try:
            todo = list(self.pending(self.days(end), self.archive.read()))
        except (OSError,ValueError,TypeError):
            return self.result(end)
        if todo:
            # This check and task creation share one event loop, with no await in between.
            self.fill = {"attempted": 0, "outcomes": {}}
            self.task = asyncio.create_task(self._run(todo), name="garmin-native-ratio-window")
        return self.result(end)

    async def _run(self, todo):
        self.state = "idle"
        for day in todo:
            gap = self.request_after-self.clock()
            if gap > 0:
                await self.sleep(gap)
            self.request_after = self.clock()+REQUEST_INTERVAL
            self.fill["attempted"] += 1
            try:
                response = await self.read_mcp(day)
                reason, ratio = checked_ratio(response, day)
                now = self.clock()
                if reason == "verified":
                    # Local file is tiny (at most one year) and written atomically, on the same writer.
                    self.archive.add(day, ratio, self.today(), now)
                    self.note("native_ratio_unavailable" if ratio is None else "verified")
                else:
                    # Whitelist only anonymous finite categories; diagnostic text remains private.
                    diagnostic = response.get("verification_reason")
                    source_reasons = ("no_dated_status_record", "primary_training_device_unavailable",
                        "contradictory_primary_device", "ambiguous_status_device", "conflicting_status_device",
                        "date_not_verified")
                    self.note(diagnostic if type(diagnostic) is str and diagnostic in source_reasons else reason)
                # Suppress duplicate admissions even if a stale row or null did not replace old data.
                self.recheck[day] = now + MISSING_RETRY
            except NoMeasurement:
                self.note("no_dated_status_record")
                self.recheck[day] = self.clock() + MISSING_RETRY
            except ContractMissing:
                self.note("contract_missing")
                self.state = "contract_missing"
                return
            except RateLimited:
                self.note("rate_limited")
                self.state = "rate_limited"
                self.retry_at = self.clock()+LIMIT_RETRY
                return
            except (SourceUnavailable, TimeoutError) as exc:
                self.note("auth_unavailable" if isinstance(exc, SourceAuthentication) else "source_unavailable")
                self.state = "backoff"
                self.retry_at = self.clock()+FAILED_RETRY
                return
            except (OSError,ValueError,TypeError):
                self.note("archive_error")
                self.state = "archive_error"
                self.retry_at = self.clock()+FAILED_RETRY
                return

    async def close(self):
        if self.running():
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)

