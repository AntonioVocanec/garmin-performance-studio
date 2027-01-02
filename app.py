from __future__ import annotations

import sqlite3
import asyncio
import logging
from itertools import count
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path
import threading
from typing import Annotated, Literal
from urllib.parse import unquote

from fastapi import FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.middleware.gzip import GZipMiddleware
from studio_analytics.mcp_tool_freshness import ToolFreshness
from starlette.exceptions import HTTPException as StarletteHTTPException

import server as core
from studio_analytics.hill_sync import HillSync
from studio_analytics.readiness_sync import ReadinessSync
from garmin_reads import finish_local_thread
from weather_forecast import ForecastUnavailable, forecast
from weather_radar import basemap as radar_basemap, radar

logger = logging.getLogger("garmin-dashboard.backups")
_lab_ai_status_lock = threading.Lock()
_lab_ai_request_ids = count(1)
_lab_ai_visible_request = 0
_lab_ai_last_status: dict[str, object] = {"state": "not_checked", "checkedAt": None, "message": None}


def _record_lab_ai_status(request_id: int, state: str, message: str | None = None) -> None:
    global _lab_ai_visible_request
    checked_at = core.datetime.now(core.LOCAL_TZ).isoformat(timespec="seconds")
    with _lab_ai_status_lock:
        # A previous completion cannot clear the current request's busy/error status.
        if request_id < _lab_ai_visible_request:
            return
        _lab_ai_visible_request = request_id
        _lab_ai_last_status.update({"state": state, "checkedAt": checked_at, "message": message})


def _read_lab_ai_status() -> dict[str, object]:
    with _lab_ai_status_lock:
        return dict(_lab_ai_last_status)


async def _record_planned_meals() -> date | None:
    from nutrition.service import NutritionService

    day = core.iso_today()
    service = NutritionService(core.archive_connection, core.iso_today)
    try:
        skipped = await finish_local_thread(service.record_due_meals, day, core.LOCAL_TZ)
    except Exception as error:
        # A temporary database error must not stop Studio or expose the diary.
        logger.warning("Local meal posting deferred (%s)", type(error).__name__)
        return None
    if skipped:
        logger.warning("Changed or unavailable meal entries left untouched: %d", skipped)
    return day


async def _watch_meal_day(posted: date | None) -> None:
    # Observe the civil day, including after sleep and DST changes. No database
    # polling on a completed day and no connection to the Garmin scheduler.
    while True:
        await asyncio.sleep(60 - core.time.time() % 60)
        if posted != core.iso_today():
            posted = await _record_planned_meals()


async def _periodic_backups() -> None:
    while True:
        await asyncio.sleep(24 * 60 * 60)
        try:
            path = await finish_local_thread(core.backup_archive)
            logger.info("SQLite backup completed: %s", path.name)
        except (OSError, sqlite3.Error):
            logger.exception("Automatic SQLite backup failed")


def _write_diagnostics():
    import json
    from garmin_reads import dashboard_reads
    report = core.diag.snapshot()
    with dashboard_reads.lock:
        report['workerPool'] = {'pending': len(dashboard_reads.pending),
                                'running': sum(f.running() for f in dashboard_reads.pending.values())}
    with core._data_cache_lock:
        report['cooldownSeconds'] = sorted(d for k in core._source_limits if (d := core._cooldown(k)))
        ages = [max(0,core.time.monotonic()-item[0]) for item in core._data_cache.values()]
        report['sourceCache'] = {'entries':len(ages),'oldestSeconds':int(max(ages,default=0))}
    report['capturedAt'] = core.datetime.now(core.LOCAL_TZ).isoformat(timespec='seconds')
    report['mcpBinding'] = core.garmin_mcp_source.client.binding_status()
    try:
        report['freshness'] = core.diag.freshness(core, app.state)
    except Exception:
        # Optional probes must never prevent the regular diagnostics heartbeat.
        report['freshness'] = {'state': 'unavailable'}
    path = core.ARCHIVE_PATH.with_suffix('.diagnostics.json')
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(report), encoding='utf-8')
    temporary.replace(path)
    core.diag.history.flush(path.with_suffix(".history"), report["workerPool"])


async def _report_diagnostics():
    while True:
        try:
            await finish_local_thread(_write_diagnostics)
        except (OSError, ValueError):
            logger.warning("Local diagnostics snapshot unavailable")
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    core.initialize_archive()
    hill = _app.state.hill = HillSync(core, passive=True)
    readiness = _app.state.readiness = ReadinessSync(core, passive=True)
    from studio_analytics.load_ratio_history import LoadRatioHistory
    mcp = core.garmin_mcp_source.client
    from studio_analytics import period_archive_retention as retention, daily_source_api, mcp_passive_daily
    from studio_analytics.run_archive import LocalRuns
    from studio_analytics import mcp_activity_refresh
    from studio_analytics import mcp_overview_settings
    def read_bound_daily(path, params, scope):
        from studio_analytics import mcp_profile_extra
        if mcp_profile_extra.covered_exact(path,params):
            return mcp_profile_extra.read_exact(core,path,params,scope)
        if mcp_overview_settings.covered_exact(path,params):
            return mcp_overview_settings.read_exact(core,path,params,scope)
        if mcp_passive_daily.registered(path,params):
            return mcp_passive_daily.read_registered(core,path,params,scope)
        return mcp_activity_refresh.read_exact(core,path,params,scope)
    def capture_bound_daily(path, params, data, producer, scope, requested, fetched):
        return daily_source_api.capture(core,path,params,data,producer,scope,requested,fetched)
    mcp.configure(LocalRuns(core.ARCHIVE_PATH).folder/core.garmin_mcp_source.GUARD_NAME,
                  lambda: retention.bound_scope(retention.root(),core.ARCHIVE_PATH,hill.data),
                  local_only=True, local_loader=read_bound_daily, local_writer=capture_bound_daily)
    from studio_analytics import mcp_training_archive
    async def read_requested_ratio(day):
        # Only the existing explicit history job (or the legacy MCP scheduler)
        # enters here. GETs only read the local ratio archive.
        with mcp.refresh_permission():
            return await mcp.ratio_status(day)
    _app.state.load_ratio_history = LoadRatioHistory(core.ARCHIVE_PATH, core.iso_today, read_requested_ratio,
        enabled=core.GARMIN_MCP_RATIO_HISTORY, available=lambda: mcp.session is not None,
        contract_available=lambda: mcp.ratio_capability, generation=lambda: mcp.ratio_generation,
        producer_lease=mcp.producer_lease, marker_current=mcp.marker_current,
        capture_training=lambda raw, day, today, owner: mcp_training_archive.save(
            retention.root(),core.ARCHIVE_PATH,owner,raw,day,today,current_scope=mcp.current_scope),
        central_scope=mcp.current_scope)
    with core.archive_connection() as db:
        db.execute("UPDATE nutrition_ai_requests SET state='interrupted',error='Prethodni proces je prekinut; provjeri ishod prije novog zahtjeva.' WHERE state='running'")
    try:
        path = await finish_local_thread(core.backup_archive)
        logger.info("SQLite backup completed: %s", path.name)
    except (OSError, sqlite3.Error):
        logger.exception("Startup SQLite backup failed")
    posted_day = await _record_planned_meals()
    history = _analytics_router.run_history
    # Retired activity-sync ledger is read only. A refusal must survive removal
    # of the old worker; the legacy/ordinary history keep their own owner.
    await asyncio.to_thread(history.restore_retired_activity_holds)
    history_task=asyncio.create_task(history.serve(),name="studio-run-history")
    from studio_analytics.mcp_refresh_jobs import create as create_mcp_refresh
    # The registry owns source refreshes. Passive pages have no provider permission.
    companion=core.GARMIN_MCP_RATIO_COMPANION
    extended=bool(core.GARMIN_MCP_RATIO_HISTORY and companion and len(companion)==3 and companion[2]=='studio-mcp-direct-v1')
    _app.state.mcp_refresh = create_mcp_refresh(core, mcp, enabled=bool(core.GARMIN_MCP_EXECUTABLE), history=history,
                                               ratio_service=_app.state.load_ratio_history if extended else None)
    tasks = [asyncio.create_task(_periodic_backups()), asyncio.create_task(_report_diagnostics()),
             asyncio.create_task(_watch_meal_day(posted_day), name="studio-meal-day"),
             history_task,
             asyncio.create_task(_app.state.readiness.serve()),
             asyncio.create_task(_app.state.hill.serve())]
    if core.GARMIN_MCP_EXECUTABLE:
        tasks.append(asyncio.create_task(core.garmin_mcp_source.client.serve(
            core.GARMIN_MCP_EXECUTABLE, core.GARMIN_CONNECT_TOKEN_PATH, load_ratio=core.GARMIN_MCP_RATIO_HISTORY,
            companion=core.GARMIN_MCP_RATIO_COMPANION if core.GARMIN_MCP_RATIO_HISTORY else None,
            refresh=_app.state.mcp_refresh,
        )))
    try:
        yield
    finally:
        # Refuse new native reads/publications while the other owners close.
        hill.stopping.set()
        readiness.stopping.set()
        await _app.state.load_ratio_history.close()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        # Also cover a lifespan that closes before its serve tasks enter finally.
        await asyncio.gather(hill.close(),readiness.close())
        mcp.detach_archive()
        try:
            await finish_local_thread(core.diag.history.flush, core.ARCHIVE_PATH.with_suffix(".diagnostics.history"), {})
        except (OSError, ValueError):
            logger.warning("Final diagnostics write unavailable")


app = FastAPI(
    title="OTKOR API",
    description="Lokalni API za Garmin sažetke, Runna raspored i osobni dnevnik.",
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=3)


class JournalInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    rpe: float | None = Field(default=None, ge=0, le=10)
    fatigue: float | None = Field(default=None, ge=0, le=10)
    soreness: float | None = Field(default=None, ge=0, le=10)
    mood: int | None = Field(default=None, ge=1, le=5)
    notes: str = Field(default="", max_length=500)
    expectedUpdatedAt: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def validate_date(self) -> JournalInput:
        if self.date > core.iso_today():
            raise ValueError("Dnevnik se može spremiti za današnji ili raniji datum.")
        return self


class LifeEventInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: date
    time: str | None = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    category: Literal["sauna", "illness", "travel", "alcohol", "caffeine", "stress", "physical_load", "recovery", "other"]
    impact: int = Field(ge=1, le=5)
    note: str = Field(default="", max_length=240)

    @model_validator(mode="after")
    def validate_date(self) -> LifeEventInput:
        if self.date > core.iso_today():
            raise ValueError("Događaj se može spremiti za današnji ili raniji datum.")
        return self


class ActivityRpeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rpe: int | None = Field(default=None, ge=0, le=10)
    note: str = Field(default="", max_length=240)
    expectedRpe: int | None = Field(default=None, ge=0, le=10)
    expectedNote: str | None = Field(default=None, max_length=240)
    expectedDate: date | None = None


class BloodLabResult(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    test_name: str = Field(alias="testName", min_length=1, max_length=180)
    category: str = Field(max_length=80)
    value_text: str = Field(alias="valueText", max_length=100)
    numeric_value: float | None = Field(alias="numericValue", default=None, allow_inf_nan=False)
    unit: str | None = Field(default=None, max_length=40)
    reference_range: str | None = Field(alias="referenceRange", default=None, max_length=160)
    lab_flag: str | None = Field(alias="labFlag", default=None, max_length=80)
    interpretation: str = Field(max_length=1000)
    confidence: Literal["high", "medium", "low"]
    page_number: int | None = Field(alias="pageNumber", default=None, ge=1, le=1000)
    needs_review: bool = Field(alias="needsReview")
    source_document: int | None = Field(alias="sourceDocument", default=None, ge=1, le=core.MAX_LAB_PDF_FILES)
    report_date: date | None = Field(alias="reportDate", default=None)
    laboratory: str | None = Field(default=None, max_length=160)
    user_verified: bool = Field(alias="userVerified", default=False)
    user_verified_at: str | None = Field(alias="userVerifiedAt", default=None, max_length=40)
    interpretation_stale: bool = Field(alias="interpretationStale", default=False)
    correction_history: list[dict[str, object]] = Field(alias="correctionHistory", default_factory=list, max_length=1000)


class BloodLabDocument(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    document_number: int = Field(alias="documentNumber", ge=1, le=core.MAX_LAB_PDF_FILES)
    report_date: date | None = Field(alias="reportDate", default=None)
    laboratory: str | None = Field(default=None, max_length=160)
    note: str = Field(default="", max_length=1500)


class BloodLabAnalysis(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    report_date: date | None = Field(alias="reportDate", default=None)
    laboratory: str | None = Field(default=None, max_length=160)
    overview: str = Field(max_length=3000)
    documents: list[BloodLabDocument] = Field(default_factory=list, max_length=core.MAX_LAB_PDF_FILES)
    results: list[BloodLabResult] = Field(max_length=1000)
    questions_for_clinician: list[str] = Field(alias="questionsForClinician", max_length=30)
    explicit_alerts: list[str] = Field(alias="explicitAlerts", max_length=20)
    limitations: str = Field(max_length=1500)
    overview_stale: bool = Field(alias="overviewStale", default=False)

    @model_validator(mode="after")
    def validate_document_sources(self):
        numbers = [document.document_number for document in self.documents]
        if len(numbers) != len(set(numbers)):
            raise ValueError("Brojevi izvornih nalaza moraju biti jedinstveni.")
        if numbers and any(item.source_document not in numbers for item in self.results):
            raise ValueError("Svaka stavka mora pripadati izvornom nalazu.")
        if not numbers and any(item.source_document is not None for item in self.results):
            raise ValueError("Nedostaje popis izvornih nalaza.")
        return self


class BloodLabCorrectionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    test_name: str | None = Field(default=None, alias="testName", min_length=1, max_length=180)
    category: str | None = Field(default=None, max_length=80)
    value_text: str | None = Field(default=None, alias="valueText", min_length=1, max_length=100)
    numeric_value: float | None = Field(default=None, alias="numericValue", allow_inf_nan=False)
    unit: str | None = Field(default=None, max_length=40)
    reference_range: str | None = Field(default=None, alias="referenceRange", max_length=160)
    lab_flag: str | None = Field(default=None, alias="labFlag", max_length=80)
    confirm_against_original: bool = Field(default=False, alias="confirmAgainstOriginal")
    # Old clients/records without a version can update untouched rows only.
    expected_revision: int = Field(default=0, alias="expectedRevision", ge=0, strict=True)

    @model_validator(mode="after")
    def validate_action(self) -> BloodLabCorrectionInput:
        editable = {"test_name", "category", "value_text", "numeric_value", "unit", "reference_range", "lab_flag"}
        if not self.confirm_against_original and not (self.model_fields_set & editable):
            raise ValueError("Navedi ispravak ili potvrdi usporedbu s izvornikom.")
        if self.confirm_against_original and self.model_fields_set & editable:
            raise ValueError("Potvrdu izvornika spremi odvojeno od ispravka.")
        if {"test_name", "category", "value_text"} & self.model_fields_set:
            if self.test_name is None and "test_name" in self.model_fields_set:
                raise ValueError("Naziv pretrage ne može biti prazan.")
            if self.category is None and "category" in self.model_fields_set:
                raise ValueError("Kategorija ne može biti prazna.")
            if self.value_text is None and "value_text" in self.model_fields_set:
                raise ValueError("Vrijednost očitanja ne može biti prazna.")
        return self


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
    message = str(exc.detail) if isinstance(exc.detail, str) else "Zahtjev nije uspio."
    return JSONResponse(status_code=exc.status_code, content={"ok": False, "error": message}, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    details = [
        {"loc": error.get("loc"), "msg": error.get("msg"), "type": error.get("type")}
        for error in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={"ok": False, "error": "Podaci zahtjeva nisu valjani.", "details": details},
    )


def request_size_error(request: Request) -> JSONResponse | None:
    if request.method == "POST" and request.url.path == "/api/lab-reports/analyze":
        try:
            content_length = int(request.headers.get("content-length", "0"))
        except ValueError:
            return JSONResponse(status_code=400, content={"ok": False, "error": "Neispravna veličina PDF-a."})
        limit = core.MAX_LAB_PDF_BYTES if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() == "application/pdf" else core.MAX_LAB_UPLOAD_BYTES
        if content_length < 0:
            return JSONResponse(status_code=400, content={"ok": False, "error": "Neispravna veličina zahtjeva."})
        if content_length > limit:
            return JSONResponse(status_code=413, content={"ok": False, "error": "Odabrani PDF nalazi premašuju dopuštenu veličinu."})
    elif (request.method == "POST" and request.url.path in {"/api/journal", "/api/journal/events", "/api/analytics/sleep/interpret"}) or (
        request.method == "POST" and request.url.path.startswith("/api/activities/") and request.url.path.endswith("/rpe")
    ) or (
        request.method == "PUT" and request.url.path.startswith("/api/lab-reports/") and "/results/" in request.url.path
    ):
        try:
            content_length = int(request.headers.get("content-length", "0"))
        except ValueError:
            return JSONResponse(status_code=400, content={"ok": False, "error": "Neispravna veličina zahtjeva."})
        if content_length > 4096:
            return JSONResponse(status_code=413, content={"ok": False, "error": "Zahtjev je prevelik."})
    return None


class RequestSizeMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["method"] in {"POST", "PUT"}:
            error = request_size_error(Request(scope))
            if error is not None:
                await error(scope, receive, send)
                return
        await self.app(scope, receive, send)


app.add_middleware(RequestSizeMiddleware)
app.add_middleware(ToolFreshness)
app.add_middleware(core.diag.RequestTiming)


@app.get("/api/lab-reports", tags=["health"])
def get_blood_lab_reports(response: Response = None) -> dict[str, object]:
    if response is not None:
        response.headers["Cache-Control"] = "private, no-store"
    try:
        return {
            "ok": True,
            "aiConfigured": bool(core.OPENAI_API_KEY),
            "model": core.OPENAI_LAB_MODEL if core.OPENAI_API_KEY else None,
            "aiStatus": {
                **_read_lab_ai_status(),
                "configured": bool(core.OPENAI_API_KEY),
            },
            "reports": core.read_blood_lab_reports(),
        }
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Lokalna arhiva krvnih nalaza nije dostupna.") from exc


@app.post("/api/lab-reports/analyze", tags=["health"])
async def analyze_blood_lab_report(
    request: Request,
    x_health_analysis_consent: Annotated[str | None, Header()] = None,
) -> dict[str, object]:
    if x_health_analysis_consent != "true":
        raise HTTPException(status_code=403, detail="Potrebna je izričita suglasnost za slanje PDF-a AI analizi.")
    if not core.OPENAI_API_KEY:
        raise HTTPException(status_code=503, detail="OpenAI analiza nije konfigurirana. Dodaj OPENAI_API_KEY u .env i ponovno pokreni dashboard.")
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type not in {"application/pdf", "application/json"}:
        raise HTTPException(status_code=415, detail="Pošalji PDF nalaz ili skup PDF nalaza.")
    limit = core.MAX_LAB_PDF_BYTES if content_type == "application/pdf" else core.MAX_LAB_UPLOAD_BYTES
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > limit:
            raise HTTPException(status_code=413, detail="Odabrani PDF nalazi premašuju dopuštenu veličinu.")
        body.extend(chunk)
    try:
        documents = core.decode_blood_lab_upload(content_type, body)
    except core.LabUploadError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    # A disconnected/cancelled request can outlive its coroutine in the worker.
    # Let that worker finish its own status; it never writes a report on its own.
    return await asyncio.to_thread(_analyze_lab_documents, documents, next(_lab_ai_request_ids))


def _analyze_lab_documents(documents: list[bytes], request_id: int) -> dict[str, object]:
    try:
        _record_lab_ai_status(request_id, "checking", "Analiza je u tijeku.")
        analysis = core.analyze_blood_lab_pdfs(documents)
        validated = BloodLabAnalysis.model_validate(analysis)
        _record_lab_ai_status(request_id, "success", "Zadnja analiza uspješno je dovršena.")
        return {"ok": True, "analysis": validated.model_dump(mode="json", by_alias=True, exclude_unset=True), "model": core.OPENAI_LAB_MODEL}
    except core.LabAnalysisError as exc:
        message = str(exc)
        state = "quota" if "kredita" in message.lower() or "kvote" in message.lower() or "limit potrošnje" in message.lower() else "access_error" if "ključ" in message.lower() or "pristup" in message.lower() else "request_error"
        _record_lab_ai_status(request_id, state, message)
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        _record_lab_ai_status(request_id, "invalid_response", "AI odgovor nije valjan. PDF nije spremljen.")
        logger.error("Blood lab AI response could not be validated")
        raise HTTPException(status_code=502, detail="AI odgovor nije valjan. PDF nije spremljen.") from exc


@app.post("/api/lab-reports", tags=["health"])
def save_blood_lab_report(
    payload: BloodLabAnalysis,
    operation_id: Annotated[str | None, Header(alias="X-Studio-Save-Operation")] = None,
    response: Response = None,
) -> dict[str, object]:
    if response is not None:
        response.headers["Cache-Control"] = "private, no-store"
    if not payload.results:
        raise HTTPException(status_code=422, detail="Nema laboratorijskih stavki za spremanje.")
    try:
        report = core.save_blood_lab_report(payload.model_dump(mode="json", by_alias=True), operation_id)
        return {"ok": True, "report": report}
    except core.BloodLabSaveConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Oznaka ili sadržaj spremanja nalaza nije valjan.") from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Nalaz nije spremljen u lokalnu arhivu.") from exc


@app.put("/api/lab-reports/{report_id}/results/{result_index}", tags=["health"])
def correct_blood_lab_result(
    report_id: str,
    result_index: int,
    payload: BloodLabCorrectionInput,
    response: Response = None,
) -> dict[str, object]:
    if response is not None:
        response.headers["Cache-Control"] = "private, no-store"
    if len(report_id) != 32 or not report_id.isascii() or not all(char in "0123456789abcdef" for char in report_id):
        raise HTTPException(status_code=400, detail="ID nalaza nije valjan.")
    if not 0 <= result_index < 1000:
        raise HTTPException(status_code=400, detail="Indeks laboratorijskog rezultata nije valjan.")
    changes = payload.model_dump(mode="json", by_alias=True, exclude_unset=True, exclude={"confirm_against_original", "expected_revision"})
    try:
        report = core.update_blood_lab_result(
            report_id,
            result_index,
            changes,
            confirm_against_original=payload.confirm_against_original,
            expected_revision=payload.expected_revision,
        )
        if report is None:
            raise HTTPException(status_code=404, detail="Nalaz nije pronađen.")
        return {"ok": True, "report": report}
    except IndexError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except core.BloodLabRevisionConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Korekciju nije moguće spremiti u lokalnu arhivu.") from exc


@app.delete("/api/lab-reports/{report_id}", tags=["health"])
def remove_blood_lab_report(
    report_id: str,
    expected_revision: Annotated[str | None, Header(alias="X-Studio-Report-Revision", pattern=r"^[a-f0-9]{64}$")] = None,
    response: Response = None,
) -> dict[str, bool]:
    if response is not None:
        response.headers["Cache-Control"] = "private, no-store"
    if len(report_id) != 32 or not report_id.isascii() or not all(char in "0123456789abcdef" for char in report_id):
        raise HTTPException(status_code=400, detail="ID nalaza nije valjan.")
    try:
        if not core.delete_blood_lab_report(report_id, expected_revision=expected_revision if expected_revision is not None else ""):
            raise HTTPException(status_code=404, detail="Nalaz nije pronađen.")
        return {"ok": True}
    except core.BloodLabRevisionConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc), headers={"Cache-Control": "private, no-store"}) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Nalaz nije moguće ukloniti iz arhive.") from exc


@app.get("/api/weather/forecast", tags=["weather"])
def weather_forecast() -> dict:
    try:
        return forecast.get()
    except ForecastUnavailable as exc:
        raise HTTPException(status_code=503, detail="Prognoza trenutačno nije dostupna") from exc


@app.get("/api/weather/radar", tags=["weather"])
def weather_radar() -> Response:
    return JSONResponse(radar.overview(), headers={"Cache-Control": "private, no-store"})


@app.get("/api/weather/radar/base", tags=["weather"])
def weather_radar_base() -> Response:
    return JSONResponse(radar_basemap(), headers={"Cache-Control": "private, max-age=86400"})


@app.get("/api/weather/radar/forecast", tags=["weather"])
def weather_radar_forecast() -> Response:
    return JSONResponse(radar.forecast(), headers={"Cache-Control": "private, no-store"})


@app.get("/api/weather/radar/{stamp}", tags=["weather"])
def weather_radar_tile(stamp: int) -> Response:
    image = radar.image(stamp)
    if not image:
        raise HTTPException(status_code=404, detail="Radarska snimka nije dostupna.")
    return Response(image, media_type="image/png",
                    headers={"Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff"})


@app.get("/api/health", tags=["status"])
def health() -> dict[str, bool]:
    configured = bool(core.GARMIN_MCP_EXECUTABLE) if core.mcp_only() else bool(core.API_KEY)
    return {"ok": configured, "baseUrlConfigured": bool(core.BASE_URL)}


@app.get("/api/journal", tags=["journal"])
def get_journal(date_query: Annotated[str | None, Query(alias="date")] = None) -> dict[str, object]:
    try:
        target = core.parse_requested_date({"date": [date_query or ""]})
        return core.read_daily_journal(target)
    except core.GarminError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Lokalni dnevnik trenutno nije dostupan.") from exc


@app.post("/api/journal", tags=["journal"])
def post_journal(payload: JournalInput) -> dict[str, object]:
    try:
        return core.save_daily_journal(payload.model_dump(mode="json", exclude_unset=True))
    except core.JournalChanged as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Dnevnik nije spremljen u lokalnu bazu.") from exc


@app.post("/api/journal/events", tags=["journal"])
def post_life_event(payload: LifeEventInput) -> dict[str, object]:
    try:
        return core.save_life_event(payload.model_dump(mode="json"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Događaj nije spremljen u lokalnu bazu.") from exc


@app.delete("/api/journal/events/{event_id}", tags=["journal"])
def remove_life_event(event_id: str) -> dict[str, bool]:
    if len(event_id) > 64 or not event_id.isascii():
        raise HTTPException(status_code=400, detail="ID događaja nije valjan.")
    try:
        if not core.delete_life_event(event_id):
            raise HTTPException(status_code=404, detail="Događaj nije pronađen.")
        return {"ok": True}
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Događaj nije moguće ukloniti.") from exc


@app.get("/api/analytics/training-status-history", tags=["analytics"])
def get_training_status_history(day: date, response: Response, days: int = Query(90, ge=1, le=365)):
    from studio_analytics.status_history import window

    if not 1900 <= day.year <= 2199:
        raise HTTPException(422, "Odaberi ispravan datum.")
    response.headers["Cache-Control"] = "private, no-store"
    try:
        rows = window(core.ARCHIVE_PATH, day, core.iso_today(), days)
        if core.mcp_only():
            from studio_analytics import mcp_rich_passive, mcp_training_archive, period_archive_retention as retention
            client,owner=mcp_rich_passive.context(core)
            if owner is not None:
                observed=mcp_training_archive.read_range(retention.root(),core.ARCHIVE_PATH,owner,
                    first=day-timedelta(days=days-1),end=min(day,core.iso_today()),current_scope=client.current_scope)
                if mcp_rich_passive.verified_scope(core,client)==owner:
                    merged={r['date']:r for r in rows}
                    for r in mcp_training_archive.status_rows(observed):
                        merged[r['date']]=r
                    rows=[merged[d] for d in sorted(merged)]
        return {"ok": True, "date": str(day), "observations": rows}
    except (OSError, ValueError) as exc:
        raise HTTPException(503, "Povijest statusa treninga trenutačno nije dostupna.",
                            headers={"Cache-Control": "private, no-store"}) from exc


def _dated_chart_scope(request: Request, expected=None):
    from studio_analytics import period_archive_retention as retention
    active=getattr(getattr(request.app.state, "hill", None), "data", None)
    try:
        scope=retention.checked_bound_scope(retention.root(),core.ARCHIVE_PATH,active)
        if expected is not None and scope!=expected:raise ValueError("Scope changed")
        return scope
    except (FileNotFoundError, ValueError, TypeError) as exc:
        # Only definitive loss/change of binding revokes the prior representation.
        raise HTTPException(503, "Lokalna arhiva nije dostupna za odabrani profil.",
                            headers={"Cache-Control": "private, no-store",
                                     "X-Studio-Archive-Scope": "unavailable"}) from exc
    except OSError as exc:
        raise HTTPException(503, "Lokalna arhiva trenutno nije dostupna.",
                            headers={"Cache-Control": "private, no-store"}) from exc


def _dated_vo2_display(private, day: date, scope):
    """Single local display projection shared by VO2 and Hill Score charts."""
    from studio_analytics.vo2_dated_archive import read_window
    from studio_analytics.period_archive_retention import _plain
    from studio_analytics import vo2_reported as reported
    result = read_window(private, str(day), 365, today=str(core.iso_today()))
    initialized = private.is_file()
    if initialized:
        try:
            result = reported.overlay(result, reported.load(_plain(private.parent/reported.FILE), scope[1]))
        except (OSError, ValueError, TypeError):
            # A damaged optional display overlay is not evidence that native history vanished.
            result = dict(result, mcpReportedStatus='unavailable')
    return result, initialized


@app.get("/api/analytics/vo2-history", tags=["analytics"])
def dated_running_vo2_history(day: date, response: Response, request: Request):
    from studio_analytics.vo2_dated_archive import private_destination
    from studio_analytics.period_archive_retention import representation_scope, _plain
    from studio_analytics import vo2_reported as reported
    if not 1900 <= day.year <= 2199 or day > core.iso_today():
        raise HTTPException(422, "Odaberi ispravan datum.")
    response.headers["Cache-Control"] = "private, no-store"
    scope = _dated_chart_scope(request)
    representation = representation_scope(scope)
    private = private_destination()
    try:
        # Passive read only. Opening a chart never triggers a Garmin request.
        if private.is_file():
            from hashlib import sha256
            stat = private.stat()
            display = _plain(private.parent/reported.FILE)
            try:
                ds=display.stat();display_revision=(ds.st_dev,ds.st_ino,ds.st_mtime_ns,ds.st_size)
            except FileNotFoundError:display_revision=None
            # A matching file revision alone cannot authorize a different
            # profile or Studio. Include only the validated binding in the hash.
            revision = sha256(f"{representation}:{day}:{stat.st_dev}:{stat.st_ino}:{stat.st_mtime_ns}:{stat.st_size}:{display_revision}".encode()).hexdigest()
            etag = f'"{revision}"'
            response.headers["ETag"] = etag
            if request.headers.get("if-none-match") == etag:
                _dated_chart_scope(request, scope)
                return Response(status_code=304, headers={"ETag": etag, "Cache-Control": "private, no-store"})
        result, initialized = _dated_vo2_display(private, day, scope)
        _dated_chart_scope(request, scope)
        return {**result, "initialized": initialized, "representationScope": representation}
    except (OSError, ValueError) as exc:
        raise HTTPException(503, "Lokalna arhiva trkackih procjena nije dostupna.",
                            headers={"Cache-Control": "private, no-store"}) from exc


@app.get("/api/analytics/garmin-load-ratio-history", tags=["analytics"])
async def get_garmin_load_ratio_history(day: date, request: Request, response: Response, selected_only: bool = False):
    if not 1900 <= day.year <= 2199:
        raise HTTPException(422, "Odaberi ispravan datum.")
    response.headers["Cache-Control"] = "private, no-store"
    service = request.app.state.load_ratio_history
    if selected_only:
        return await asyncio.to_thread(service.selected, day)
    return service.result(day)


@app.post("/api/analytics/garmin-load-ratio-history", tags=["analytics"])
async def start_garmin_load_ratio_history(day: date, request: Request, response: Response):
    if (request.headers.get("sec-fetch-site", "same-origin") != "same-origin"
            or request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json"):
        raise HTTPException(403, "Otvori iz ove aplikacije.")
    if not 1900 <= day.year <= 2199 or day > core.iso_today():
        raise HTTPException(422, "Odaberi ispravan datum u prošlosti ili danas.")
    response.headers["Cache-Control"] = "private, no-store"
    return request.app.state.load_ratio_history.start(day)


@app.get("/api/analytics/training-log", tags=["analytics"])
def get_training_log(day: date, request: Request, calendarGoalStart: bool = False, includeOlder: bool = True):
    from studio_analytics.chronic_snapshot import view as chronic_snapshot
    from studio_analytics.training_log import training_log

    if not 1900 <= day.year <= 2199:
        raise HTTPException(422, "Odaberi ispravan datum.")
    snapshot = getattr(getattr(request.app.state, "readiness", None), "data", None)
    with core.archive_connection() as db:
        db.execute("BEGIN")
        data = training_log(db, day, snapshot, calendar_goal_start=calendarGoalStart, include_older=includeOlder)
    # The annual archive is already JSON-native; encode in this sync worker, not on the ASGI loop.
    today = core.iso_today()
    chronic = chronic_snapshot(day, today)
    service = getattr(request.app.state, 'load_ratio_history', None)
    if service is not None:
        daily = service.archive.chronic_rows(day, today)
        if daily:
            merged = {row['date']: row for row in chronic['chronicObservations'] + daily}
            chronic['chronicObservations'] = [merged[d] for d in sorted(merged)]
    if core.mcp_only():
        from studio_analytics import mcp_rich_passive, mcp_training_archive, period_archive_retention as retention
        client,owner=mcp_rich_passive.context(core)
        if owner is not None:
            observed=mcp_training_archive.read_range(retention.root(),core.ARCHIVE_PATH,owner,
                first=day-timedelta(days=364),end=min(day,today),current_scope=client.current_scope)
            if mcp_rich_passive.verified_scope(core,client)==owner:
                # Preserve native readiness-derived acute readings; fill only gaps.
                merged={r['date']:r for r in data['history']}
                for r in mcp_training_archive.acute_rows(observed):
                    merged.setdefault(r['date'],dict(r,source='garmin-mcp-dated-training-v1'))
                data['history']=[merged[d] for d in sorted(merged)]
    return JSONResponse({**data, **chronic}, headers={"Cache-Control": "private, no-store"})


@app.get("/api/analytics/run-insights/{key}", tags=["analytics"])
def run_insights(request: Request, key: str, day: date, sport: Annotated[str, Query(alias="type")],
                 route: bool = False):
    """Selected run and optional relative GPS path from the local archive."""
    from studio_analytics import run_insights_api as insights
    data = insights.detail(core, request, key, day, sport, route)
    return JSONResponse(data, headers=insights.PRIVATE)


@app.get("/api/analytics/run-map/{key}", tags=["analytics"])
def run_map(request: Request, key: str, day: date, sport: Annotated[str, Query(alias="type")],
            w: int = 350, h: int = 300):
    """Read the selected run's offline map, without transmitting a geographic query."""
    from studio_analytics import run_insights_api as insights
    data = insights.local_map(core, request, key, day, sport, w, h)
    return JSONResponse(data, headers=insights.PRIVATE)


@app.get("/api/activities/{activity_id}/archive", tags=["activities"])
def archived_activity(activity_id: str, response: Response):
    """Only locally verified measurements. Opening this view never contacts Garmin."""
    from studio_analytics.run_archive import LocalRuns
    from studio_analytics import mcp_activity_refresh
    response.headers["Cache-Control"] = "private, no-store"
    if not activity_id.isascii() or not activity_id.isdigit() or len(activity_id) > 20:
        raise HTTPException(400, "ID aktivnosti nije valjan.")
    with core.archive_connection() as db:
        item = db.execute("""SELECT a.activity_date, a.sport, a.distance_meters, a.duration_seconds,
                             r.watch_rpe, r.watch_feel FROM activities a LEFT JOIN activity_reviews r
                             ON r.activity_id=a.activity_id WHERE a.activity_id=?""", (activity_id,)).fetchone()
    if not item:
        raise HTTPException(404, "Aktivnost nije pronađena.")
    row = dict(id=activity_id, date=item[0], type=item[1], distanceMeters=item[2], durationSeconds=item[3])
    record = LocalRuns(core.ARCHIVE_PATH).read(row)
    from studio_analytics.mcp_activity_refresh import bound_record
    from studio_analytics.mcp_activity_details import sets_projection
    current_scope = core.garmin_mcp_source.client.current_scope
    scope = current_scope()
    measured = bound_record(record,scope)
    scope_unchanged = current_scope()==scope
    completeness=None
    if not scope_unchanged:
        measured = {}  # scope changed while reading; preserve only old local fields
    elif scope is not None:
        from studio_analytics import mcp_rich_passive
        client,verified=mcp_rich_passive.context(core)
        if verified == scope:
            completeness=mcp_activity_refresh.activity_completeness(row,record,scope,client.tools)
            if mcp_rich_passive.verified_scope(core,client)!=scope:
                completeness=None
        if current_scope()!=scope:
            completeness=None
            measured={}
    summary = {**record.get("multisport", {}).get("summary", {}), **measured.get("summary", {})}
    for key, value in (("watchRpe", item[4]), ("watchFeel", item[5])):
        if value is not None:
            summary[key] = value
    extra = record.get("multisport", {})
    return dict(ok=True, id=activity_id, date=item[0], summary=summary, km=record.get("km", []),
                completeness=completeness,
                splits=measured.get("splits") or extra.get("splits"),
                gear=measured.get("gear") or extra.get("gear"),
                intervals=measured.get("actualBlocks") or record.get("actualBlocks"),
                typedSplits=measured.get("typedSplits"),
                track=extra.get("track"), sets=sets_projection(measured.get("sets")) or extra.get("sets"))


@app.get("/api/activities/{activity_id}/rpe", tags=["activities"])
def get_activity_rpe(activity_id: str) -> dict[str, object]:
    if not activity_id.isascii() or not activity_id.isdigit() or len(activity_id) > 20:
        raise HTTPException(status_code=400, detail="ID aktivnosti nije valjan.")
    try:
        return core.read_activity_rpe(activity_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="RPE zapis nije dostupan.") from exc


@app.post("/api/activities/{activity_id}/rpe", tags=["activities"])
def post_activity_rpe(activity_id: str, payload: ActivityRpeInput) -> dict[str, object]:
    if not activity_id.isascii() or not activity_id.isdigit() or len(activity_id) > 20:
        raise HTTPException(status_code=400, detail="ID aktivnosti nije valjan.")
    try:
        return core.save_activity_rpe(activity_id, payload.model_dump(mode="json", exclude_unset=True))
    except core.JournalChanged as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="RPE nije spremljen u lokalnu bazu.") from exc


@app.get("/api/analytics/training-readiness", tags=["analytics"])
def get_training_readiness(request: Request, response: Response, force: bool = False):
    response.headers["Cache-Control"] = "private, no-store"
    from studio_analytics import mcp_rich_passive as local
    if local.enabled(core):
        return local.readiness(core, request.app.state.readiness)
    return request.app.state.readiness.read(force)


@app.get('/api/analytics/sleep', tags=['analytics'])
def dated_sleep_report(response: Response, day: Annotated[date, Query(alias='date')], period: int = 1):
    return _sleep_for_profile(response, day, period, include_saved=True)[0]


def _sleep_for_profile(response, day, period, *, include_saved):
    from studio_analytics import mcp_rich_passive as local, sleep_view
    headers = {'Cache-Control': 'private, no-store'}
    if period not in (1, 7, 28, 365) or not 1900 <= day.year <= 2199 or day > core.iso_today():
        raise HTTPException(422, 'Odaberi valjan datum i razdoblje.', headers=headers)
    if not local.enabled(core):
        raise HTTPException(404, 'Lokalna sinkronizacija nije uključena.', headers=headers)
    unavailable = HTTPException(503, 'Pričekaj potvrdu lokalnog profila.',
                                headers={**headers, 'X-Studio-Archive-Scope': 'unavailable'})
    client, scope = local.context(core)
    if scope is None:
        raise unavailable
    try:
        result = sleep_view.report(core, scope, day, period)
    except (OSError, sqlite3.Error, ValueError, TypeError, OverflowError):
        raise HTTPException(503, 'Lokalna arhiva sna trenutačno nije dostupna.', headers=headers)
    if include_saved and period == 1:
        from studio_analytics import sleep_ai
        sleep_ai.attach_saved(core, scope, result)
    if local.verified_scope(core, client) != scope:
        raise unavailable
    response.headers.update(headers)
    return result, scope


class SleepInterpretationRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    day: date
    approval: str | None = Field(default=None, pattern=r'^[a-f0-9]{64}$')


@app.post('/api/analytics/sleep/interpret', tags=['analytics'])
def interpret_sleep(body: SleepInterpretationRequest, request: Request, response: Response):
    from studio_analytics import sleep_ai
    from studio_analytics.private_history_requests import same_origin
    same_origin(request, writing=True)
    response.headers['Cache-Control'] = 'private, no-store'
    if (request.headers.get('content-type', '').partition(';')[0].strip().lower() != 'application/json'
            or request.headers.get('x-studio-sleep') != ('preview' if body.approval is None else 'confirm')):
        raise HTTPException(403, 'Pregledaj izvještaj pa potvrdi slanje.', headers={'Cache-Control': 'private, no-store'})
    report, scope = _sleep_for_profile(response, body.day, 1, include_saved=False)
    return sleep_ai.interpret(core, report, body.approval, scope=scope)


@app.get("/api/analytics/hill-history", tags=["analytics"])
def dated_hill_history(day: date, response: Response, request: Request):
    from studio_analytics import hill_dated_archive as hill, vo2_dated_archive as vo2
    if not 1900 <= day.year <= 2199 or day > core.iso_today():
        raise HTTPException(422, "Odaberi ispravan datum.")
    response.headers["Cache-Control"] = "private, no-store"
    scope = _dated_chart_scope(request)
    try:
        try:
            oxygen = _dated_vo2_display(vo2.private_destination(), day, scope)[0]["history"]
        except (OSError, ValueError):
            oxygen = []  # Independent series. No value invented if VO2 archive is missing.
        result = hill.read_window(hill.private_destination(), str(day), oxygen)
        _dated_chart_scope(request, scope)
        return result
    except (OSError, ValueError) as exc:
        raise HTTPException(503, "Lokalna arhiva za Hill Score nije dostupna.",
                            headers={"Cache-Control": "private, no-store"}) from exc


@app.get("/api/analytics/hill-score", tags=["analytics"])
def get_hill_score(request: Request, response: Response, force: bool = False, status_only: bool = False):
    response.headers["Cache-Control"] = "private, no-store"
    hill = request.app.state.hill
    return hill.recovery_status() if status_only else hill.read(force)


@app.get("/api/dashboard", tags=["dashboard"])
def get_dashboard(
    date_query: Annotated[str | None, Query(alias="date")] = None,
    force: bool = False,
    continuation: Annotated[str | None, Query(pattern="^[0-9a-f]{32}$")] = None,
) -> dict[str, object]:
    try:
        target = core.parse_requested_date({"date": [date_query or ""]})
        core.diag.observe("dashboard continuation" if continuation else "dashboard forced" if force else "dashboard normal")
        result = core.build_dashboard(target, continuation=continuation) if continuation else core.build_dashboard(target, force_refresh=force)
        sources = result.get("sources") or {}
        primary = ('dailySummaries', 'sleep', 'hrv', 'heartRate', 'sleepHistory', 'bodyBattery')
        complete = all(sources.get(k, {}).get('ok') and not sources[k].get('partial') for k in primary)
        core.diag.observe("dashboard six sources complete" if complete else "dashboard incomplete")
        return result
    except core.GarminError as exc:
        raise HTTPException(status_code=exc.status or 400, detail=str(exc)) from exc


@app.get('/api/overview-intraday', tags=['dashboard'])
def local_overview_intraday(day: date, request: Request, response: Response):
    from hashlib import sha256
    import json
    from studio_analytics import mcp_rich_passive as local
    headers={'Cache-Control':'private, no-store'}
    if day != core.iso_today():
        raise HTTPException(422,'Odaberi danasnji datum.',headers=headers)
    if not local.enabled(core):
        raise HTTPException(404,'Lokalna sinkronizacija nije ukljucena.',headers=headers)
    client,scope=local.context(core)
    def unavailable():
        return HTTPException(503,'Lokalni profil nije potvrden.',
            headers={**headers,'X-Studio-Archive-Scope':'unavailable'})
    if scope is None:
        raise unavailable()
    try:
        result=local.overview_intraday(core,day,client,scope)
    except (OSError,ValueError,TypeError):
        raise HTTPException(503,'Lokalna mjerenja trenutno nisu dostupna.',headers=headers)
    if result is None or local.verified_scope(core,client)!=scope or day!=core.iso_today():
        raise unavailable()
    # The ETag covers the precise retained field stamps and observations.
    # No generated-at timestamp or provider probe can invalidate it.
    etag='"'+sha256(json.dumps(result,sort_keys=True,allow_nan=False,
                             separators=(',',':')).encode()).hexdigest()+'"'
    headers['ETag']=etag
    if local.verified_scope(core,client)!=scope or day!=core.iso_today():
        raise unavailable()
    if request.headers.get('if-none-match')==etag:
        return Response(status_code=304,headers=headers)
    response.headers.update(headers)
    return result


@app.get("/api/analytics/run-catalog", tags=["analytics"])
def run_catalog(request: Request):
    from studio_analytics import run_insights_catalog as runs
    return JSONResponse(runs.catalog(core, request), headers=runs.PRIVATE)


@app.get("/api/analytics/run-gps-index", tags=["analytics"])
def run_gps_index(request: Request):
    from studio_analytics import run_insights_catalog as runs
    return JSONResponse(runs.gps_index(core, request), headers=runs.PRIVATE)


@app.get("/api/analytics/run-kilometers/{key}", tags=["analytics"])
def run_kilometers(request: Request, key: str, day: date, subtype: str = Query(alias="type"),
                   first: int = Query(1, ge=1, le=500), last: int = Query(..., ge=1, le=500)):
    from studio_analytics import run_insights_catalog as runs
    result = runs.kilometers(core, request, key, str(day), subtype, first, last)
    return JSONResponse(result, headers=runs.PRIVATE)


@app.get('/api/source-refresh', tags=['dashboard'])
def source_refresh_status(request: Request, response: Response, diagnostics: bool = False):
    response.headers['Cache-Control'] = 'private, no-store'
    refresh = getattr(request.app.state, 'mcp_refresh', None)
    status = refresh.status() if refresh else dict(enabled=False, running=False, pending=False,
        state='disabled', completedCycles=0, registered=0)
    if diagnostics and refresh is not None:
        status['diagnostics']=refresh.diagnostics()
    return dict(ok=True, **status)


@app.post('/api/source-refresh', tags=['dashboard'])
def request_source_refresh(request: Request, response: Response):
    # Only explicit browser/manual calls; no GET, page navigation or timer per tab.
    if (request.headers.get('sec-fetch-site', 'same-origin') != 'same-origin' or
            request.headers.get('content-type', '').partition(';')[0].strip().lower() != 'application/json'):
        raise HTTPException(403, 'Otvori iz ove aplikacije.')
    refresh = getattr(request.app.state, 'mcp_refresh', None)
    accepted = bool(refresh and refresh.request_refresh())
    return dict(**source_refresh_status(request, response), accepted=accepted)

@app.get("/api/health-status", tags=["health"])
def get_health_status(response: Response, date_query: Annotated[date | None, Query(alias="date")] = None,
                      force: bool = False) -> dict[str, object]:
    response.headers["Cache-Control"] = "private, no-store"
    today = core.iso_today()
    target = date_query or today
    if not date(2000, 1, 1) <= target <= today:
        raise HTTPException(400, "Odaberi prošli ili današnji datum.")
    from studio_analytics import mcp_rich_passive as local
    if local.enabled(core):
        return local.health_status(core, target)
    return core.health_status(target, force_refresh=force)


@app.get("/api/skin-temperature", tags=["health"])
def get_skin_temperature(
    date_query: Annotated[str | None, Query(alias="date")] = None,
    force: bool = False,
) -> dict[str, object]:
    try:
        target = core.parse_requested_date({"date": [date_query or ""]})
        from studio_analytics import mcp_rich_passive as local
        if local.enabled(core):
            return local.skin_temperature(core, target)
        return core.safe_garmin_skin_temperature_call(target, force_refresh=force)
    except core.GarminError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/pulse-ox", tags=["health"])
def get_pulse_ox(
    response: Response,
    date_query: Annotated[str | None, Query(alias="date")] = None,
    force: bool = False,
) -> dict[str, object]:
    response.headers["Cache-Control"] = "private, no-store"
    try:
        target = core.parse_requested_date({"date": [date_query or ""]})
        if target > core.iso_today() or target.year < 1970:
            raise HTTPException(status_code=400, detail="Datum je izvan raspona mjerenja.")
        from studio_analytics import mcp_rich_passive as local
        if local.enabled(core):
            return local.pulse_ox(core, target)
        return core.safe_pulse_ox_call(target, force_refresh=force)
    except core.GarminError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/garmin-profile", tags=["health", "activities"])
def get_garmin_profile(
    date_query: Annotated[str | None, Query(alias="date")] = None,
    force: bool = False,
) -> dict[str, object]:
    try:
        target = core.parse_requested_date({"date": [date_query or ""]})
        return core.safe_garmin_connect_profile_call(target, force_refresh=force)
    except core.GarminError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/ecg/{ecg_id}", tags=["health"])
def get_ecg_detail(ecg_id: str, force: bool = False, request: Request = None) -> dict[str, object]:
    if not ecg_id or len(ecg_id) > 128 or not ecg_id.isascii() or not all(char.isalnum() or char in "-_" for char in ecg_id):
        raise HTTPException(status_code=400, detail="ID ECG očitanja nije valjan.")
    if core.mcp_only():
        from studio_analytics import mcp_rich_passive, mcp_ecg
        try:
            client,owner=mcp_rich_passive.context(core)
            if owner is not None:
                interest=bool(request is not None and request.headers.get('x-studio-tool')=='ecg'
                              and request.headers.get('sec-fetch-site','same-origin')=='same-origin')
                local=mcp_ecg.local_detail(core,ecg_id,owner,client.current_scope,interest=interest)
                if local is not None and mcp_rich_passive.verified_scope(core,client)==owner:
                    return local
        except (OSError,ValueError,TypeError,AttributeError):
            pass
        return core.local_unavailable()
    return core.safe_garmin_ecg_detail_call(ecg_id, force_refresh=force)


def _catalog_activity(activity_id: str):
    if not activity_id.isascii() or not activity_id.isdigit() or len(activity_id) > 20:
        raise HTTPException(status_code=400, detail="ID aktivnosti nije valjan.")
    try:
        with core.archive_connection() as db:
            row = db.execute(
                """SELECT activity_id, activity_date, name, sport, is_run,
                          distance_meters, duration_seconds, pace_seconds_per_km,
                          average_heart_rate, training_load, elevation_gain
                   FROM activities WHERE activity_id=?""",
                (activity_id,),
            ).fetchone()
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail="Lokalna arhiva aktivnosti nije dostupna.") from exc
    if row is None:
        raise HTTPException(status_code=404, detail="Aktivnost nije pronađena u dostupnoj povijesti.")

    return core.normalize_activity_item({
        "activityId": row[0],
        "startTimeLocal": row[1],
        "activityName": row[2],
        "activityType": {"typeKey": row[3]},
        "distanceInMeters": row[5],
        "durationInSeconds": row[6],
        "averageHeartRate": row[8],
        "activityTrainingLoad": row[9],
        "elevationGain": row[10],
    })


def _detail_paths(activity_id):
    return {
        "summary": (f"activity-service/activity/{activity_id}", None),
        "chart": (
            f"activity-service/activity/{activity_id}/details",
            {"maxChartSize": 1200, "maxPolylineSize": 0, "maxHeatMapSize": 0},
        ),
        "workouts": (f"activity-service/activity/{activity_id}/workouts", None),
    }

def _cached_comparison_detail(run):
    """Reuse only an already local, exact activity cache; never fetch or archive."""
    from studio_analytics.activity_review import native_summary
    from studio_analytics.pace_pulse import compare_session

    key, day = str(run['id']), run['date']
    sources = core.cached_activity_sources(_detail_paths(key))
    if not sources or _source_state(sources['summary']) != 'available':
        return {}
    summary = sources['summary'].get('data')
    if native_summary(summary, key, day) is None:
        return {}

    normalized = core.normalize_activity_details(summary)
    fields = ('averageCadence','strideLength','groundContactTime','verticalOscillation','verticalRatio','averagePower')
    result = {field: normalized[field] for field in fields if normalized.get(field) is not None}
    chart = sources['chart'].get('data')
    if (_source_state(sources['chart']) == 'available' and isinstance(chart, dict)
            and str(chart.get('activityId')) == key):
        aligned_trace = []
        compare_session(run, summary, chart, 'available', 'available', trace_out=aligned_trace)
        if aligned_trace:
            result['trace'] = aligned_trace
    return result


def _source_state(source):
    if not source.get('ok'):return 'unavailable'
    if source.get('freshness')=='stale':return 'stale'
    return 'partial' if source.get('partial') else 'available'


def _comparison_snapshot(activity,sources):
    from hashlib import sha256
    from studio_analytics.pace_pulse import METHOD,RANGE_METHOD
    parts=[METHOD,RANGE_METHOD]
    for key in ('summary','chart'):
        revision=sources[key].get('_activityVersion')
        if not revision:return None
        parts.extend([revision,_source_state(sources[key])])
    parts.extend(activity.get(k) for k in ('id','date','type','isRun','isSauna','durationSeconds','distanceMeters'))
    return sha256(repr(parts).encode()).hexdigest()


def _pace_pulse_inputs(activity_id,snapshot):
    activity=_catalog_activity(activity_id)
    sources=core.cached_activity_sources(_detail_paths(activity_id))
    if not sources or not snapshot or snapshot!=_comparison_snapshot(activity,sources):
        raise HTTPException(409,'Snimka aktivnosti se promijenila ili je istekla. Ponovno učitaj detalje.')
    summary,chart=sources['summary'],sources['chart']
    return activity,summary['data'],chart['data'],_source_state(summary),_source_state(chart)


@app.get('/api/activities/{activity_id}/pace-pulse/suggestions',tags=['activities'])
def get_pace_suggestions(activity_id:str,snapshot:str):
    from studio_analytics.steady_pace import suggest
    return {'ok':True,**suggest(*_pace_pulse_inputs(activity_id,snapshot),snapshot=snapshot)}


@app.get('/api/activities/{activity_id}/pace-pulse',tags=['activities'])
def get_selected_pace_pulse(activity_id:str,snapshot:str,start:float,end:float):
    from studio_analytics.pace_pulse import compare_session
    inputs=_pace_pulse_inputs(activity_id,snapshot)
    try:
        report=compare_session(*inputs,bounds=(start,end))
    except ValueError as exc:
        raise HTTPException(422,str(exc)) from exc
    return {**report,'ok':True,'snapshotId':snapshot}


@app.get("/api/activities/{activity_id}/conditions", tags=["activities"])
def get_run_conditions(activity_id: str, response: Response, retry: bool = False) -> dict[str, object]:
    from studio_analytics.run_conditions import conditions
    from studio_analytics.run_section_sources import connect_chart
    response.headers["Cache-Control"] = "private, no-store"
    from studio_analytics.run_archive import LocalRuns
    from studio_analytics import run_local_weather
    run = _catalog_activity(activity_id)
    store = LocalRuns(core.ARCHIVE_PATH)
    result = run_local_weather.for_run(core, run, store, retry=retry)
    if result is not None:
        return result
    return conditions(run, _detail_paths(activity_id), core.safe_call, local=store, retry=retry,
                      connect=lambda key, params: connect_chart(core, key, params))


@app.post("/api/activities/{activity_id}/conditions/forget", tags=["activities"])
def forget_run_weather(activity_id: str, request: Request, response: Response):
    from studio_analytics.run_archive import LocalRuns
    from studio_analytics import mcp_activity_refresh
    from studio_analytics.run_wind_cache import WindHistory
    if (request.headers.get('sec-fetch-site','same-origin')!='same-origin'
            or request.headers.get('content-type','').partition(';')[0].strip().lower()!='application/json'):
        raise HTTPException(403, 'Otvori iz ove aplikacije.')
    response.headers["Cache-Control"] = "private, no-store"
    run = _catalog_activity(activity_id)
    try:
        WindHistory(LocalRuns(core.ARCHIVE_PATH),run).forget()
    except OSError:
        raise HTTPException(503, 'Spremljeno vrijeme nije moguće obrisati.') from None
    return dict(ok=True,activityId=activity_id)


@app.get("/api/activities/{activity_id}", tags=["activities"])
def get_activity_detail(activity_id: str, force: bool = False, request: Request = None) -> dict[str, object]:
    from studio_analytics import mcp_rich_passive
    representation = mcp_rich_passive.intraday_scope(core) if core.mcp_only() else None
    activity=_catalog_activity(activity_id)
    if representation and request is not None and request.headers.get('x-studio-tool')=='activity' and request.headers.get('sec-fetch-site','same-origin')=='same-origin':
        client,owner=mcp_rich_passive.context(core)
        worker=getattr(request.app.state,'mcp_refresh',None)
        if (worker is not None and owner is not None and mcp_rich_passive.verified_scope(core,client)==owner
                and activity.get('date') in (str(core.iso_today()),str(core.iso_today()-timedelta(days=1)))):
            worker.observe(('recent_activity',),hint=True,activity_id=activity_id)
    paths=_detail_paths(activity_id)
    with core.ThreadPoolExecutor(max_workers=3) as pool:
        futures = {
            name: pool.submit(core.safe_call, path, params, force)
            for name, (path, params) in paths.items()
        }
        results = {name: future.result() for name, future in futures.items()}
    summary_data = results["summary"].get("data") if results["summary"].get("ok") else {}
    chart_data = results["chart"].get("data") if results["chart"].get("ok") else {}
    workouts_data = results["workouts"].get("data") if results["workouts"].get("ok") else []
    if core.mcp_only():
        from studio_analytics.mcp_activity_gear import local_activity_gear
        gear_result = local_activity_gear(core,activity_id,core.garmin_mcp_source.client.current_scope()) or core.local_unavailable()
    else:
        gear_result = core.safe_garmin_activity_gear_call(activity_id, force_refresh=force)
    chart_result = results["chart"]
    chart_status = ("unavailable" if not chart_result.get("ok") else "stale" if chart_result.get("freshness") == "stale"
                    else "partial" if chart_result.get("partial") else "available")
    from studio_analytics.activity_quality import analyze
    detail = core.normalize_activity_details(summary_data, chart_data, workouts_data)
    if activity.get("isRun") and not activity.get("isSauna"):
        from studio_analytics.activity_review import existing_detail_rating
        try:
            stamp = date.fromisoformat(str(activity.get("date") or "")[:10])
            detail["garminSelfEvaluation"] = existing_detail_rating(core, activity_id, stamp, results["summary"])
        except (sqlite3.Error, HTTPException, ValueError):
            pass

    summary = summary_data.get("summaryDTO", summary_data) if isinstance(summary_data, dict) else {}
    detail["dataQuality"] = analyze(chart_data if isinstance(chart_data, dict) else {},
                                    summary if isinstance(summary, dict) else {}, activity, chart_status)
    if activity.get('isRun') and not activity.get('isSauna'):
        from studio_analytics.pace_pulse import compare_session
        aligned_trace=[]
        report=compare_session(activity,summary_data,chart_data,_source_state(results['summary']),chart_status,
                               trace_out=aligned_trace)
        report['snapshotId']=_comparison_snapshot(activity,results)
        report['traceAligned']=bool(aligned_trace)
        if aligned_trace:
            detail['trace']=aligned_trace
            detail['traceAvailable']=bool(chart_data.get('detailsAvailable',True))
        detail['sessionPacePulse']=report
    detail["dataQuality"]["structure"] = {"plannedSteps": sum(len(w["steps"]) for w in detail["workouts"]),
                                          "splitSummaries": len(detail["splits"]), "executedStepBoundaries": "unknown"}
    detail["gear"] = gear_result.get("data") if gear_result.get("ok") else {
        "available": False, "items": [], "linkedCount": 0,
        "message": gear_result.get("message") or "Garmin Connect oprema nije dostupna za ovu aktivnost.",
    }
    gear_items = detail["gear"].get("items", []) if isinstance(detail.get("gear"), dict) else []
    try:
        local_rpe = core.read_activity_rpe(activity_id).get("entry")
    except sqlite3.Error:
        local_rpe = None
    if core.mcp_only() and mcp_rich_passive.intraday_scope(core)!=representation:
        raise HTTPException(503,'Profil se promijenio tijekom citanja.',headers={'Cache-Control':'private, no-store'})
    return {
        "ok": True,
        "representationScope": representation,
        "activity": activity,
        "detail": detail,
        "localRpe": local_rpe,
        "gearSource": {
            "ok": bool(gear_result.get("ok")),
            "count": len(gear_items),
            "message": gear_result.get("message"),
        },
        "message": None if detail.get("traceAvailable") else "Garmin nije vratio vremenske uzorke pulsa za ovu aktivnost.",
    }


def frontend_index() -> Path:
    built = core.ROOT / "dist" / "index.html"
    return built if built.is_file() else core.ROOT / "index.html"


from nutrition.routes import create_router as create_nutrition_router
app.include_router(create_nutrition_router(core))
from studio_analytics.routes import create_router as create_analytics_router
_analytics_router = create_analytics_router(core, detail_paths=_detail_paths, local_comparison_detail=_cached_comparison_detail)
app.include_router(_analytics_router)
from studio_analytics.run_queue import ForegroundRuns
app.add_middleware(ForegroundRuns,history=_analytics_router.run_history)


@app.get("/", include_in_schema=False)
@app.get("/index.html", include_in_schema=False)
def index(request: Request) -> Response:
    path = frontend_index()
    headers = {"Cache-Control": "no-cache", "Vary": "Accept-Encoding"}
    response = FileResponse(path, media_type="text/html", headers=headers, stat_result=path.stat())
    etag = response.headers["etag"]
    condition = request.headers.get("if-none-match", "")
    if condition.strip() == "*" or any(
        tag.strip().removeprefix("W/") == etag for tag in condition.split(",")
    ):
        return Response(status_code=304, headers={**headers, "ETag": etag})
    return response


@app.get("/{asset_path:path}", include_in_schema=False)
def static_asset(asset_path: str) -> FileResponse:
    decoded = unquote(asset_path).replace("\\", "/")
    if not decoded or decoded.startswith("api/") or any(part in (".", "..") for part in decoded.split("/")):
        raise HTTPException(status_code=404, detail="Not found")

    for static_root in (core.ROOT / "dist", core.ROOT / "public"):
        resolved_root = static_root.resolve()
        candidate = (static_root / decoded).resolve()
        try:
            candidate.relative_to(resolved_root)
        except ValueError:
            continue
        if candidate.is_file():
            headers = {"X-Content-Type-Options": "nosniff"}
            if decoded == "service-worker.js":
                headers.update({"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})
            elif decoded.startswith("assets/"):
                headers["Cache-Control"] = "public, max-age=31536000, immutable"
            else:
                headers["Cache-Control"] = "no-cache"
            media_type = "application/manifest+json" if decoded == "manifest.webmanifest" else None
            return FileResponse(candidate, media_type=media_type, headers=headers)

    raise HTTPException(status_code=404, detail="Not found")
