"""Share only a self-confirmed VO2 reference table and derived age band."""
from pathlib import Path
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import Field, ValidationError, field_validator, model_validator
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

# Reuse the proven same-origin and atomic companion-file mechanics. This new
# companion is never a goal, part of SQLite, a Garmin request, or a public file.
from .summary_goals import PRIVATE, StrictRecord, _exclusive, _origin_guard, _safe_path, _write

MAX_FILE = 512
MAX_BODY = 256
REV = r"^(?:empty|[0-9a-f]{32})$"
Table = Literal["male", "female"]
Band = Literal[20, 30, 40, 50, 60, 70]


def problem(status, detail):
    return HTTPException(status, detail, headers=PRIVATE)


class Reference(StrictRecord):
    sex: Table
    band: Band

    @field_validator("band", mode="before")
    @classmethod
    def whole_band(cls, value):
        if type(value) is not int:
            raise ValueError("Invalid band.")
        return value


class State(StrictRecord):
    schemaVersion: Literal[1]
    revision: str = Field(pattern=REV, max_length=32)
    reference: Reference | None

    @field_validator("schemaVersion", mode="before")
    @classmethod
    def whole_version(cls, value):
        if type(value) is not int:
            raise ValueError("Invalid schema.")
        return value

    @model_validator(mode="after")
    def consistent(self):
        if self.revision == "empty" and self.reference is not None:
            raise ValueError("Invalid empty state.")
        return self


class Input(StrictRecord):
    sex: Table
    age: int = Field(strict=True, ge=20, le=79)

    @field_validator("age", mode="before")
    @classmethod
    def whole_age(cls, value):
        if type(value) is not int:
            raise ValueError("Age must be a whole number.")
        return value


class Change(StrictRecord):
    revision: str = Field(pattern=REV, max_length=32)
    reference: Input | None


def location(core):
    archive = Path(core.ARCHIVE_PATH)
    try:
        # Distinct owned file. Do not copy values into goals, logs or SQLite.
        return _safe_path(core, archive.with_name(archive.name + "-vo2-reference.json"))
    except HTTPException:
        raise problem(503, "Privatna lokacija VO2 profila nije dostupna.") from None


def load(path):
    try:
        with path.open("rb") as file:
            body = file.read(MAX_FILE + 1)
        if len(body) > MAX_FILE:
            raise ValueError("Oversized preference.")
        return State.model_validate_json(body)
    except FileNotFoundError:
        return State(schemaVersion=1, revision="empty", reference=None)
    except (OSError, ValidationError, ValueError, OverflowError):
        raise problem(503, "Spremljeni VO2 profil nije moguce ucitati.") from None


def update(core, change):
    path = location(core)
    try:
        with _exclusive(core, path):
            previous = load(path)
            if previous.revision != change.revision:
                return previous, False
            supplied = change.reference
            # Exact age was entered intentionally only for deriving the band;
            # it is not included in the persisted or returned model.
            record = None if supplied is None else Reference(sex=supplied.sex, band=(supplied.age // 10) * 10)
            state = State(schemaVersion=1, revision=uuid4().hex, reference=record)
            _write(path, state)
            return state, True
    except HTTPException:
        raise problem(503, "Spremanje VO2 profila nije moguce potvrditi.") from None


def origin(request, *, writing):
    try:
        _origin_guard(request, writing=writing)
    except HTTPException:
        raise problem(403, "Otvori VO2 profil unutar ovog Studija.") from None


async def parse_body(request):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
        raise problem(415, "Spremanje VO2 profila zahtijeva JSON.")
    try:
        declared = request.headers.get("content-length")
        if declared is not None and not 0 <= int(declared) <= MAX_BODY:
            raise problem(413, "Zahtjev je prevelik.")
    except ValueError:
        raise problem(400, "Neispravna velicina zahtjeva.") from None
    data = bytearray()
    try:
        async for part in request.stream():
            if len(data) + len(part) > MAX_BODY:
                raise problem(413, "Zahtjev je prevelik.")
            data.extend(part)
        return Change.model_validate_json(data)
    except ClientDisconnect:
        raise problem(400, "Prekinut zahtjev za spremanje.") from None
    except (ValidationError, ValueError, OverflowError):
        raise problem(422, "Odaberi tablicu i unesi dob od 20 do 79 u cijelim godinama.") from None


def register_vo2_profile(router, core):
    @router.get("/vo2-profile", response_model=State)
    def get_vo2_profile(request: Request, response: Response):
        origin(request, writing=False)
        response.headers.update(PRIVATE)
        return load(location(core))

    @router.put("/vo2-profile", response_model=State)
    async def put_vo2_profile(request: Request, response: Response):
        origin(request, writing=True)
        changed = await parse_body(request)
        saved, accepted = await run_in_threadpool(update, core, changed)
        if not accepted:
            return JSONResponse({"reason": "revision", "current": saved.model_dump(mode="json")},
                                status_code=409, headers=PRIVATE)
        response.headers.update(PRIVATE)
        return saved

