"""Bounded opt-in Garmin MCP history, with date and device proof. No alternate source."""
import asyncio
from contextlib import nullcontext
from datetime import date, datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import tempfile
import time
import threading

from . import chronic_snapshot as chronic

CONTRACT = "garmin-primary-load-ratio-v1"
CATALOG = "garmin-dedicated-primary-load-ratio-v2"
WINDOW = 28
RETENTION = 365
REQUEST_INTERVAL = 8.0
FAILED_RETRY = 120
LIMIT_RETRY = 300
MISSING_RETRY = 6 * 3600
TODAY_RETRY = 3600
DAILY_CHECK = 15 * 60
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
        return self.read_with_check()[0]

    def read_with_check(self):
        try:
            with self.path.open("rb") as f:
                raw = f.read(MAX_FILE_BYTES + 1)
        except FileNotFoundError:
            return {}, None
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
        # Older envelopes only have per-day timestamps.
        return days, data.get("lastChecked")

    def add(self, day, value, today, checked):
        start = today - timedelta(days=RETENTION - 1)
        if not start <= day <= today:
            return
        state = {d:r for d,r in self.read().items() if str(start) <= d <= str(today)}
        key = str(day)
        previous = state.get(key)
        # A null Garmin reading must not erase a verified prior ratio for the same date.
        stamp = datetime.fromtimestamp(checked, timezone.utc).isoformat()
        if previous is None or previous["ratio"] is None or value is not None:
            state[key] = {"ratio": value, "checkedAt": stamp}
        self._write(self.path, {"contract":CONTRACT, "days":state, "lastChecked":stamp})

    @staticmethod
    def _write(path, data):
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                          prefix=path.name+".", suffix=".part", delete=False) as handle:
            temp = Path(handle.name)
            try:
                json.dump(data, handle, allow_nan=False, sort_keys=True, separators=(",",":"))
                handle.flush()
                os.fsync(handle.fileno())
                handle.close()
                temp.replace(path)
            finally:
                temp.unlink(missing_ok=True)

    @property
    def chronic_path(self):
        return self.path.with_suffix('.chronic.json')

    def read_chronic(self, today):
        try:
            with self.chronic_path.open('rb') as f:
                raw = f.read(chronic.MAX_BYTES + 1)
            if len(raw) > chronic.MAX_BYTES:
                raise ValueError('Chronic history too large')
            data = json.loads(raw)
            _, end, prior = chronic.validate(data)
            if end > today:
                raise ValueError('Chronic history contains a future date')
        except FileNotFoundError:
            return {}, None
        return prior, data.get("lastSuccess")

    def add_chronic(self, day, value, today, checked=None):
        # Keep the original snapshot and the legacy ratio format readable on rollback.
        first = today - timedelta(days=RETENTION - 1)
        if not first <= day <= today or not chronic.native_number(value):
            return
        prior, _ = self.read_chronic(today)
        prior[day] = dict(date=str(day), sourceDate=str(day), source=chronic.SOURCE,
                          primaryDeviceVerified=True, chronicLoad=value)
        self._write(self.chronic_path, dict(contract=chronic.YEAR_CONTRACT,
                    startDate=str(first), endDate=str(today),
                    lastSuccess=datetime.fromtimestamp(checked, timezone.utc).isoformat() if checked is not None else None,
                    observations=[prior[d] for d in sorted(prior) if first <= d <= today]))

    def chronic_rows(self, end, today):
        return chronic.view(end, today, self.chronic_path)['chronicObservations']



class LoadRatioHistory:
    def __init__(self, path, today, read_mcp, *, enabled=False, available=lambda: True,
                 contract_available=lambda: True, generation=lambda: 0, clock=time.time, sleep=asyncio.sleep,
                 producer_lease=None, marker_current=None, capture_training=None, central_scope=None):
        self.archive = RatioArchive(path)
        self.today = today
        self.read_mcp = read_mcp
        self.enabled = enabled
        self.available = available
        self.contract_available = contract_available
        self.generation = generation
        if (producer_lease is None) != (marker_current is None):
            raise ValueError("Incomplete history producer guard")
        self.producer_lease, self.marker_current = producer_lease, marker_current
        self.capture_training = capture_training
        self.failed_generation = None
        self.clock = clock
        self.sleep = sleep
        self.task = None
        self._admission_guard = threading.RLock()
        self._scheduled_active = False
        self.retry_at = 0
        self.request_after = 0
        self.recheck = {}
        self.state = "idle"
        self.fill = {"attempted": 0, "outcomes": {}}
        # In Studio's MCP runtime, explicit history requests are durable hints
        # to the existing scheduler. Standalone legacy fixtures can still use
        # the historical async service, but production never starts it.
        self.central_scope = central_scope
        self.central_path = Path(str(path) + '-load-ratio-requests-v1.json')

    def _central_scope(self):
        import re
        value = self.central_scope() if self.central_scope else None
        if (not isinstance(value, tuple) or len(value) != 2 or
                any(type(x) is not str or re.fullmatch(r'[0-9a-f]{64}',x) is None for x in value)):
            return None
        return value

    def _central_load(self):
        from .period_archive_retention import _plain, _get
        from .native_performance_history import _unique
        owner = self._central_scope()
        if owner is None: raise ValueError('Missing ratio queue owner')
        path = _plain(self.central_path)
        try: env = json.loads(_get(path,65536),object_pairs_hook=_unique)
        except FileNotFoundError: return {'schema':1,'owner':list(owner),'days':{}}
        allowed={'pending','admitted','received','empty','skipped','failed','blocked','deferred'}
        if (not isinstance(env,dict) or set(env)!={'schema','owner','days'} or type(env['schema']) is not int
                or env['schema']!=1 or env['owner']!=list(owner) or not isinstance(env['days'],dict)
                or len(env['days'])>RETENTION or any(canonical(k) is None or v not in allowed for k,v in env['days'].items())):
            raise ValueError('Invalid ratio requests or owner')
        return env

    def _central_write(self, env):
        from .period_archive_retention import _plain
        if env['owner']!=list(self._central_scope() or ()): raise SourceAuthentication('Ratio queue owner changed')
        self.archive._write(_plain(self.central_path),env)

    def _central_status(self):
        if self.central_scope is None or self._central_scope() is None:return None
        try:
            with self._admission_guard:
                days=self._central_load()['days']
                if 'admitted' in days.values():return 'backoff'
                first=self.today()-timedelta(days=RETENTION-1)
                if any(v=='pending' and first<=canonical(k)<self.today() for k,v in days.items()):return 'running'
        except (OSError,ValueError,TypeError):return 'archive_error'
        return None

    def _central_enqueue(self, days):
        from .local_mcp_refresh import _state_lock
        try:
            with self._admission_guard, _state_lock(self.central_path):
                env=self._central_load(); entries=env['days']
                if 'admitted' in entries.values():return
                today=self.today(); first=today-timedelta(days=RETENTION-1)
                entries={k:v for k,v in entries.items() if first<=canonical(k)<today}
                valid=list(self.pending(days,self.archive.read(),self.archive.chronic_rows(max(days),today))) if days else []
                for day in valid:
                    if first<=day<today:entries.setdefault(str(day),'pending')
                if entries!=env['days']:
                    env['days']=entries;self._central_write(env)
                    self.fill={'attempted':0,'outcomes':{}}
        except (OSError,ValueError,TypeError,SourceUnavailable):
            self.state='archive_error'

    def history_ready_sync(self):
        if self.central_scope is None or self.running() or not self.enabled or not self.available() or not self.contract_available():return False
        if self.clock()<max(self.retry_at,self.request_after) or self.state=='contract_missing' and self.failed_generation==self.generation():return False
        return self._central_status()=='running'

    def refresh_requested_sync(self, read_mcp, deadline, *, monotonic=time.monotonic):
        # Same central dispatch thread, one request in the tail. Persist the
        # admission before I/O, never automatically repeat ambiguous work.
        from .local_mcp_refresh import _state_lock, DISPATCH_GAP
        if deadline-monotonic()<17+DISPATCH_GAP or not self.history_ready_sync():return {'state':'deferred','publishedKeys':[]}
        try:
            with self._admission_guard, _state_lock(self.central_path):
                env=self._central_load(); entries=env['days']; today=self.today()
                if 'admitted' in entries.values():return {'state':'deferred','publishedKeys':[]}
                first=today-timedelta(days=RETENTION-1)
                candidates=sorted((canonical(k) for k,v in entries.items() if v=='pending' and first<=canonical(k)<today),reverse=True)
                if not candidates or self._scheduled_active or deadline-monotonic()<17+DISPATCH_GAP:return {'state':'deferred','publishedKeys':[]}
                day=candidates[0]; key=str(day)
                actual=set(self.pending([day],self.archive.read(),self.archive.chronic_rows(day,today)))
                if day not in actual:
                    entries[key]='skipped';self._central_write(env);return {'state':'deferred','publishedKeys':[]}
                entries[key]='admitted';self._central_write(env)
                self._scheduled_active=True;self.request_after=self.clock()+REQUEST_INTERVAL;self.fill['attempted']+=1
            # No UI lock across provider I/O: GETs continue to read the last
            # valid archive while the one owner performs its bounded request.
            outcome='failed'; changed=False
            generation=self.generation()
            try:
                response=read_mcp(day)
                if not isinstance(response,dict) or response.get('training_contract')!='studio-dated-training-v1':raise ContractMissing
                changed=self._commit_response(response,day,generation)
                outcome='received' if changed else 'empty'
            except NoMeasurement:
                self.note('no_dated_status_record');outcome='empty'
            except ContractMissing:
                self.note('contract_missing');self.failed_generation=generation;self.state='contract_missing';outcome='deferred'
            except RateLimited:
                self.note('rate_limited');self.state='rate_limited';self.retry_at=self.clock()+LIMIT_RETRY;outcome='blocked'
            except (SourceUnavailable,TimeoutError):
                self.note('source_unavailable');self.state='backoff';self.retry_at=self.clock()+FAILED_RETRY;outcome='blocked'
            except (OSError,ValueError,TypeError):
                self.note('archive_error');self.state='archive_error';self.retry_at=self.clock()+FAILED_RETRY
            finally:
                with self._admission_guard, _state_lock(self.central_path):
                    try:
                        latest=self._central_load()
                        if latest!=env:raise ValueError('Ratio queue changed during admission')
                        latest['days'][key]=outcome;self._central_write(latest)
                    finally:self._scheduled_active=False
            return {'state':outcome,'publishedKeys':['training_status_load'] if changed else [],'found':1,'filled':int(changed)}
        except (OSError,ValueError,TypeError,SourceUnavailable):
            with self._admission_guard:self._scheduled_active=False
            self.state='archive_error';return {'state':'deferred','publishedKeys':[]}

    def note(self, outcome):
        totals = self.fill["outcomes"]
        totals[outcome] = totals.get(outcome, 0) + 1

    def days(self, end, *, window=WINDOW):
        today = self.today()
        start = max(today - timedelta(days=RETENTION-1), end - timedelta(days=window-1))
        stop = min(end, today)
        return [stop-timedelta(days=i) for i in range((stop-start).days+1)]

    def running(self):
        with self._admission_guard:
            return self._scheduled_active or self.task is not None and not self.task.done()

    def selected(self, day):
        """One local point from the same Studio archive as the chart, without starting a job."""
        if day not in self.days(day, window=1):
            return {"ok": True, "date": str(day), "observations": []}
        try:
            record = self.archive.read().get(str(day))
        except (OSError, ValueError, TypeError):
            return {"ok": True, "date": str(day), "state": "archive_error", "observations": []}
        rows = [{"date": str(day), "ratio": record["ratio"]}] if record else []
        return {"ok": True, "date": str(day), "observations": rows}

    def result(self, end):
        try:
            data = self.archive.read()
        except (OSError, ValueError, TypeError):
            return {"ok": True, "date":str(end), "state":"archive_error", "canStart":False, "observations":[]}
        days = self.days(end)
        # The passive projection can show the whole retained history. Eligibility and POST stay at 28 days.
        observed = self.days(end, window=RETENTION)
        rows = [{"date":str(d), "ratio":data[str(d)]["ratio"]} for d in reversed(observed) if str(d) in data]
        chronic_rows = self.archive.chronic_rows(end, self.today())
        central_state=self._central_status()
        if self.running() or central_state=="running":
            state = "running"
        elif central_state is not None:
            state = central_state
        elif not self.enabled:
            state = "disabled"
        elif self.state == "contract_missing" and self.failed_generation == self.generation():
            state = self.state
        elif self.clock() < self.retry_at:
            state = self.state
        elif not self.available():
            state = "offline"
        elif not self.contract_available():
            state = "contract_missing"
        elif next(self.pending(days, data, chronic_rows), None) is None:
            state = "cached" if rows else "unverified"
        else:
            state = "idle"
        return {"ok":True, "date":str(end), "state":state, "canStart":state=="idle",
                "daily":self.enabled and end == self.today(),
                "chronicObservations":chronic_rows,
                "retryAfter":max(0, math.ceil(self.retry_at-self.clock())), "observations":rows,
                "fill":{"attempted":self.fill["attempted"], "outcomes":dict(self.fill["outcomes"])}}

    def recheck_after(self, day):
        return TODAY_RETRY if day == self.today() else MISSING_RETRY

    def pending(self, days, data, chronic_rows):
        chronic_days = {r["date"] for r in chronic_rows}
        now = self.clock()
        self.recheck = {d:until for d,until in self.recheck.items() if until > now}
        for day in days:
            row = data.get(str(day))
            if day in self.recheck:
                continue
            if row is None:
                yield day
            elif (row["ratio"] is None or str(day) not in chronic_days or day == self.today()) and now >= datetime.fromisoformat(row["checkedAt"]).timestamp()+self.recheck_after(day):
                yield day

    async def serve(self):
        # Wait for the shared MCP session. A dashboard visit is not a prerequisite.
        if not self.enabled or self.central_scope is not None:
            return
        await self.sleep(60)
        while True:
            self.start_today()
            await self.sleep(DAILY_CHECK)

    def start_today(self):
        # Never turn missing older days into an implicit 28-day backfill.
        if self.central_scope is not None:return
        day = self.today()
        if self.request_after > self.clock() or not self.result(day)["canStart"]:
            return
        self._start([day])

    def start(self, end):
        state = self.result(end)
        if not state["canStart"]:
            return state
        if self.central_scope is not None:self._central_enqueue(self.days(end))
        else:self._start(self.days(end))
        return self.result(end)

    def _start(self, days):
        if self.central_scope is not None:return
        with self._admission_guard:
            if self.running():
                return
            try:
                if not days:
                    return
                todo = list(self.pending(days, self.archive.read(), self.archive.chronic_rows(days[0], self.today())))
            except (OSError,ValueError,TypeError):
                return
            if todo:
                # This check and task creation share one event loop, with no await in between.
                self.fill = {"attempted": 0, "outcomes": {}}
                self.task = asyncio.create_task(self._run(todo), name="garmin-native-ratio-window")

    async def _run(self, todo):
        self.state = "idle"
        for day in todo:
            gap = self.request_after-self.clock()
            if gap > 0:
                await self.sleep(gap)
            self.request_after = self.clock()+REQUEST_INTERVAL
            self.fill["attempted"] += 1
            try:
                generation = self.generation()
                response = await self.read_mcp(day)
                self._commit_response(response, day, generation)
            except NoMeasurement:
                self.note("no_dated_status_record")
                self.recheck[day] = self.clock() + self.recheck_after(day)
            except ContractMissing:
                self.note("contract_missing")
                self.failed_generation = generation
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

    def refresh_today_sync(self, read_mcp):
        """One scheduler-owned today admission; never walks historical dates.

        The caller already owns the scheduler's durable ledger and pacing. The
        same thread performs the source request and commit; never re-enter the
        asyncio manual task (which would lose its thread-local pacing marker).
        """
        from .local_mcp_refresh import Outcome
        with self._admission_guard:
            if (self.running() or self.capture_training is None or not self.enabled or
                    not self.available() or not self.contract_available()):
                return Outcome('deferred')
            now=self.clock()
            if now<max(self.retry_at,self.request_after):
                return Outcome('deferred', max(self.retry_at,self.request_after)-now)
            if self.state=='contract_missing' and self.failed_generation==self.generation():
                return Outcome('deferred')
            self._scheduled_active=True
            self.fill={'attempted':1,'outcomes':{}}
            self.request_after=now+REQUEST_INTERVAL
            self.state='idle'
        try:
            day=self.today(); generation=self.generation()
            response=read_mcp(day)
            if not isinstance(response,dict) or response.get('training_contract')!='studio-dated-training-v1':
                raise ContractMissing
            usable=self._commit_response(response,day,generation)
            if self.fill['outcomes'].get('training_archive_error'):
                return Outcome('deferred')
            return Outcome('received' if usable else 'empty')
        except NoMeasurement:
            self.note('no_dated_status_record')
            self.recheck[day]=self.clock()+self.recheck_after(day)
            return Outcome('empty')
        except ContractMissing:
            self.note('contract_missing');self.failed_generation=generation;self.state='contract_missing'
            return Outcome('deferred')
        except RateLimited:
            self.note('rate_limited');self.state='rate_limited';self.retry_at=self.clock()+LIMIT_RETRY
            return Outcome('blocked',LIMIT_RETRY)
        except (SourceUnavailable,TimeoutError) as exc:
            self.note('auth_unavailable' if isinstance(exc,SourceAuthentication) else 'source_unavailable')
            self.state='backoff';self.retry_at=self.clock()+FAILED_RETRY
            return Outcome('blocked' if isinstance(exc,SourceAuthentication) else 'failed',FAILED_RETRY)
        except (OSError,ValueError,TypeError):
            self.note('archive_error');self.state='archive_error';self.retry_at=self.clock()+FAILED_RETRY
            return Outcome('deferred',FAILED_RETRY)
        finally:
            with self._admission_guard:
                self._scheduled_active=False

    def _commit_response(self, response, day, generation):
        if self.generation() != generation:
            raise SourceUnavailable("MCP generation changed")
        # Explicit source account evidence (hashed, no raw IDs) must
        # match the verified producer before any legacy or new writes.
        if isinstance(response,dict) and response.get('training_contract')=='studio-dated-training-v1':
            account = response.get('source_account')
            if account is not None:
                marker = response.get('_mcpProducer')
                if (not isinstance(marker,tuple) or len(marker)!=2 or not isinstance(marker[1],tuple)
                        or len(marker[1])!=2 or account!=marker[1][1] or marker[0]!=generation
                        or self.marker_current is None or not self.marker_current(marker)):
                    raise SourceAuthentication('Source owner mismatch')
        reason, ratio = checked_ratio(response, day)
        # The candidate extension carries independently dated status/focus.
        # Never invoke the callback for an old companion or a retired owner.
        if self.capture_training is not None and response.get('training_contract') == 'studio-dated-training-v1':
            marker = response.get('_mcpProducer')
            if (self.producer_lease is None or not isinstance(marker, tuple) or len(marker) != 2 or
                    marker[0] != generation or not self.marker_current(marker)):
                raise SourceUnavailable('MCP producer changed')
            try:
                with self.producer_lease(marker[1]):
                    if not self.marker_current(marker):
                        raise SourceUnavailable('MCP producer changed')
                    self.capture_training(response, day, self.today(), marker[1])
            except (OSError, ValueError, TypeError):
                # Optional training archive failure cannot corrupt or erase
                # the existing independently validated ratio and chronic data.
                self.note('training_archive_error')
            except Exception as exc:
                import garmin_mcp_source
                if isinstance(exc, getattr(garmin_mcp_source, 'SourceBlocked', ())):
                    raise SourceUnavailable('MCP producer unavailable') from None
                raise
        now = self.clock()
        if reason == "verified":
            # Local file is tiny (at most one year) and written atomically, on the same writer.
            today = self.today()
            marker = response.get("_mcpProducer")
            if self.producer_lease is not None:
                if (not isinstance(marker, tuple) or len(marker) != 2 or
                        marker[0] != generation or not self.marker_current(marker)):
                    raise SourceUnavailable("MCP producer changed")
                lease = self.producer_lease(marker[1])
            else:
                # Standalone synthetic/legacy fixture only. Production
                # supplies both callbacks before its session starts.
                lease = nullcontext()
            try:
                with lease:
                    if self.marker_current is not None and not self.marker_current(marker):
                        raise SourceUnavailable("MCP producer changed")
                    self.archive.add(day, ratio, today, now)
                    self.archive.add_chronic(day, response.get("chronic_load"), today, now)
            except Exception as exc:
                import garmin_mcp_source
                if isinstance(exc, getattr(garmin_mcp_source, "SourceBlocked", ())):
                    raise SourceUnavailable("MCP producer unavailable") from None
                raise
            self.note("native_ratio_unavailable" if ratio is None else "verified")
        else:
            # Whitelist only anonymous finite categories; diagnostic text remains private.
            diagnostic = response.get("verification_reason")
            source_reasons = ("no_dated_status_record", "primary_training_device_unavailable",
                "contradictory_primary_device", "ambiguous_status_device", "conflicting_status_device",
                "date_not_verified")
            self.note(diagnostic if type(diagnostic) is str and diagnostic in source_reasons else reason)
        # Suppress duplicate admissions even if a stale row or null did not replace old data.
        self.recheck[day] = now + self.recheck_after(day)
        from .mcp_training_archive import observation
        return ((reason == "verified" and (ratio is not None or chronic.native_number(response.get("chronic_load"))))
                or bool(observation(response, str(day))))

    async def close(self):
        # Scheduler owns and joins the synchronous worker; cancel only manual history.
        if self.task is not None and not self.task.done():
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
