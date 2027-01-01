"""Versioned, private Studio goal preferences. No Garmin access or SQLite writes."""
from contextlib import contextmanager
from datetime import date
from decimal import Decimal
import errno
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from time import monotonic, sleep
from typing import Literal
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

# As for run tracking, the tested production boundary is the single-owner
# Studio's private tailnet ACL, not a per-user Garmin or Studio account.
PRIVATE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
CAP = 6
MAX_BYTES = 4096
MAX_BODY = 1024
_WRITER = Lock()
_SPORT_WITH_DISTANCE = {"run", "ride", "virtual", "walk", "hike", "swim", "row", "ski"}
_ID = r"^[A-Za-z0-9-]{1,60}$"
_REV = r"^(?:empty|[0-9a-f]{32})$"


def problem(status, message):
    return HTTPException(status, message, headers=PRIVATE)


class StrictRecord(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class Goal(StrictRecord):
    id: str = Field(pattern=_ID, max_length=60)
    sport: Literal["run", "ride", "virtual", "walk", "workout", "hike", "swim", "row", "ski"]
    period: Literal["week", "month", "year"]
    metric: Literal["days", "count", "duration", "distance"]
    target: float = Field(gt=0, le=1_000_000, allow_inf_nan=False)

    @field_validator("target", mode="before")
    @classmethod
    def verify_number(cls, amount):
        if type(amount) not in (int, float):
            raise ValueError("Target must be a JSON number.")
        return amount

    @model_validator(mode="after")
    def verify_metric(self):
        amount = Decimal(str(self.target))
        if self.metric in ("days", "count") and amount != amount.to_integral_value():
            raise ValueError("The goal must be a whole number.")
        if self.metric in ("duration", "distance") and (amount * 100) % 1:
            raise ValueError("Use up to two decimals.")
        if self.metric == "distance" and self.sport not in _SPORT_WITH_DISTANCE:
            raise ValueError("This sport does not record distance.")
        max_days = {"week": 7, "month": 31, "year": 366}[self.period]
        if self.metric == "days" and amount > max_days:
            raise ValueError("The goal exceeds the possible calendar days.")
        return self


class State(StrictRecord):
    schemaVersion: Literal[1]
    revision: str = Field(pattern=_REV, max_length=32)
    goals: list[Goal] = Field(max_length=CAP)

    @field_validator("schemaVersion", mode="before")
    @classmethod
    def verify_schema(cls, value):
        if type(value) is not int or value != 1:
            raise ValueError("Invalid goal schema version.")
        return value

    @model_validator(mode="after")
    def consistent(self):
        if len({g.id for g in self.goals}) != len(self.goals) or self.revision == "empty" and self.goals:
            raise ValueError("Invalid goal identifiers or empty state.")
        return self


class Change(StrictRecord):
    revision: str = Field(pattern=_REV, max_length=32)
    action: Literal["create", "update", "remove"]
    id: str = Field(pattern=_ID, max_length=60)
    goal: Goal | None = None
    day: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")

    @model_validator(mode="after")
    def consistent(self):
        if self.action == "remove":
            if self.goal is not None or self.day is not None:
                raise ValueError("Remove only needs an identifier.")
        elif self.goal is None or self.goal.id != self.id or self.day is None:
            raise ValueError("Goal and reference date are required.")
        return self


def calendar_limit(day, period):
    import calendar
    if period == "week":
        return 7
    if period == "month":
        return calendar.monthrange(day.year, day.month)[1]
    return 366 if calendar.isleap(day.year) else 365


def _safe_path(core, path):
    root = Path(core.ROOT)
    try:
        # Keep custom archive destinations outside both public static roots.
        if path.is_symlink() or any(
            path.resolve().is_relative_to((root / name).resolve()) for name in ("dist", "public")
        ):
            raise ValueError("Public or linked goal file.")
    except (OSError, ValueError, RuntimeError) as exc:
        raise problem(503, "Privatna lokacija ciljeva nije dostupna.") from None
    return path


def settings_path(core):
    archive = Path(core.ARCHIVE_PATH)
    return _safe_path(core, archive.with_name(archive.name + "-summary-goals.json"))


def _load(path, *, allow_missing=True):
    try:
        with path.open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("Oversized goal settings.")
        return State.model_validate_json(raw)
    except FileNotFoundError:
        if allow_missing:
            return None
        raise problem(503, "Sigurnosna kopija ciljeva nije dostupna.") from None
    except (OSError, ValidationError, ValueError, OverflowError):
        # A corrupt file is never mistaken for a new profile.
        raise problem(503, "Spremljene ciljeve trenutačno nije moguće učitati.") from None


def _write(path, state):
    pending = None
    try:
        with NamedTemporaryFile(dir=path.parent, prefix=path.name + "-", delete=False) as out:
            pending = Path(out.name)
            out.write(state.model_dump_json().encode("utf-8"))
            out.flush()
            os.fsync(out.fileno())
        for attempt in range(10):
            try:
                os.replace(pending, path)
                break
            except PermissionError:
                if attempt == 9:
                    raise
                # A reader in another Windows process may hold a short-lived handle.
                sleep(.018)
        pending = None
        if os.name == "posix":
            # Make the directory entry durable where directory fsync is supported.
            directory = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    except OSError:
        raise problem(503, "Spremanje ciljeva nije moguće potvrditi.") from None
    finally:
        if pending is not None:
            try:
                pending.unlink(missing_ok=True)
            except OSError:
                pass


@contextmanager
def _exclusive(core, path):
    """Process and OS lock around compare-and-replace; no other archive is locked."""
    lock = _safe_path(core, path.with_name(path.name + ".lock"))
    with _WRITER:
        flags = os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
        try:
            fd = os.open(lock, flags, 0o600)
        except OSError:
            raise problem(503, "Privatna pohrana ciljeva nije dostupna.") from None
        acquired = False
        try:
            deadline = monotonic() + 2.0
            while not acquired:
                try:
                    if os.name == "nt":
                        import msvcrt
                        # Windows byte-range locks are allowed past end of file.
                        os.lseek(fd, 0, os.SEEK_SET)
                        msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    else:
                        import fcntl
                        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    acquired = True
                except OSError as exc:
                    if exc.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK) or monotonic() >= deadline:
                        raise problem(503, "Ciljevi su zauzeti. Pokušaj ponovno.") from None
                    sleep(.02)
            yield
        finally:
            # Closing the descriptor releases the OS lock on both platforms.
            os.close(fd)


def load_state(core):
    with _WRITER:
        return _load(settings_path(core)) or State(schemaVersion=1, revision="empty", goals=[])


def apply_change(core, change):
    if change.day is not None:
        try:
            target_day = date.fromisoformat(change.day)
        except ValueError:
            raise problem(422, "Odaberi valjani datum.") from None
        if not date(1900, 1, 1) <= target_day <= core.iso_today():
            raise problem(422, "Odaberi valjani datum.")
        if change.goal.metric == "days" and change.goal.target > calendar_limit(target_day, change.goal.period):
            raise problem(422, "Cilj ne može premašiti broj dana u odabranom razdoblju.")
    path = settings_path(core)
    with _exclusive(core, path):
        current = _load(settings_path(core)) or State(schemaVersion=1, revision="empty", goals=[])
        if current.revision != change.revision:
            return current, 409, "revision"
        existing = next((goal for goal in current.goals if goal.id == change.id), None)
        if change.action == "create":
            if existing is not None:
                return current, 409, "id"
            if len(current.goals) >= CAP:
                return current, 409, "cap"
            goals = [*current.goals, change.goal]
        elif not existing:
            return current, 409, "missing"
        elif change.action == "remove":
            goals = [g for g in current.goals if g.id != change.id]
        elif existing == change.goal:
            return current, 200, None
        else:
            goals = [change.goal if g.id == change.id else g for g in current.goals]
        saved = State(schemaVersion=1, revision=uuid4().hex, goals=goals)
        _write(path, saved)
        return saved, 200, None


def _origin_guard(request, *, writing):
    site = request.headers.get("sec-fetch-site")
    if site is not None and site != "same-origin" and (writing or site != "none"):
        raise problem(403, "Otvori ciljeve unutar ove aplikacije.")
    origin = request.headers.get("origin")
    if writing and not origin:
        raise problem(403, "Spremi ciljeve u aplikaciji OTKOR.")
    if origin is not None:
        try:
            parsed = urlsplit(origin)
            correct = (
                parsed.scheme in ("https", "http")
                and parsed.scheme == request.url.scheme
                and parsed.netloc.casefold() == request.url.netloc.casefold()
                and parsed.username is None and not parsed.path and not parsed.query and not parsed.fragment
            )
        except ValueError:
            correct = False
        if not correct:
            raise problem(403, "Otvori ciljeve unutar ove aplikacije.")


async def _change_body(request):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
        raise problem(415, "Spremanje ciljeva zahtijeva JSON.")
    try:
        declared = request.headers.get("content-length")
        if declared is not None and not 0 <= int(declared) <= MAX_BODY:
            raise problem(413, "Zahtjev je prevelik.")
    except ValueError:
        raise problem(400, "Neispravna veličina zahtjeva.") from None
    raw = bytearray()
    try:
        async for part in request.stream():
            if len(raw) + len(part) > MAX_BODY:
                raise problem(413, "Zahtjev je prevelik.")
            raw.extend(part)
        return Change.model_validate_json(raw)
    except ClientDisconnect:
        raise problem(400, "Prekinut zahtjev za spremanje.") from None
    except (ValidationError, ValueError, OverflowError):
        raise problem(422, "Provjeri podatke cilja.") from None


def register_summary_goals(router, core):
    @router.get("/summary-goals", response_model=State)
    def get_summary_goals(request: Request, response: Response):
        _origin_guard(request, writing=False)
        response.headers.update(PRIVATE)
        return load_state(core)

    @router.post("/summary-goals", response_model=State)
    async def edit_summary_goal(request: Request, response: Response):
        _origin_guard(request, writing=True)
        changed = await _change_body(request)
        saved, status, reason = await run_in_threadpool(apply_change, core, changed)
        if status != 200:
            return JSONResponse(
                {"reason": reason, "current": saved.model_dump(mode="json")}, status_code=status, headers=PRIVATE,
            )
        response.headers.update(PRIVATE)
        return saved


def backup_goal_settings(core, destination):
    """Include a validated, bounded companion only after the user has stored goals."""
    with _WRITER:
        state = _load(settings_path(core))
    if state is None:
        return None
    backup = _safe_path(core, Path(destination).with_suffix(".summary-goals.json"))
    if backup.exists():
        raise problem(409, "Prateća sigurnosna kopija već postoji.")
    _write(backup, state)
    return backup


def restore_goal_settings(core, companion):
    """Validated offline restore into an empty goal store; never a web route."""
    source = _safe_path(core, Path(companion))
    state = _load(source, allow_missing=False)
    path = settings_path(core)
    with _exclusive(core, path):
        if _load(settings_path(core)) is not None:
            raise problem(409, "Ciljevi već postoje. Obnova ih ne prepisuje.")
        restored = State(schemaVersion=1, revision=uuid4().hex, goals=state.goals)
        _write(path, restored)
    return restored

