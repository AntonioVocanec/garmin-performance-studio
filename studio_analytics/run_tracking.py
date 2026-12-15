"""Opt-in dashboard preferences and read-only checks against later activities."""

import os
from datetime import date
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from typing import Literal

from fastapi import HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

from nutrition.models import Meal

from .running import valid_day
from .run_evidence import run_evidence


_PRIVATE = {'Cache-Control': 'private, no-store'}
# The dashboard has one server process. Serialize compare-and-replace across
# FastAPI worker threads without acquiring the Garmin archive lock.
_WRITER = Lock()


class _Input(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True, frozen=True)


class TrackingFilters(_Input):
    metric: Literal['avgHeartRate', 'paceSecondsPerKm']
    exposure: int = Field(ge=1, le=2)
    meal: Meal | Literal['all']
    sleep: bool
    load: bool
    energy: bool
    weather: bool
    profile: bool
    allowUnknown: bool

    @field_validator('allowUnknown')
    @classmethod
    def require_intent(cls, value):
        if value:
            raise ValueError('Za praćenje je potrebna poznata namjena treninga.')
        return value


class TrackingSection(_Input):
    """Fixed distances only. The observed performance is never part of a saved question."""
    offsetMeters: int = Field(ge=0, le=500000)
    lengthMeters: int = Field(ge=1000, le=500000)
    sameRoute: bool
    weatherConsent: bool = False


class TrackingQuestion(_Input):
    id: str = Field(pattern=r'^[1-9][0-9]{0,19}$')
    day: str = Field(min_length=10, max_length=10)
    question: Literal['carbs', 'sleep', 'load', 'heat', 'wind', 'hrv', 'rest', 'effort', 'drift']
    filters: TrackingFilters
    treadmill: bool = False
    section: TrackingSection | None = None

    @field_validator('day')
    @classmethod
    def check_day(cls, value):
        if not valid_day(value) or value < '0002-01-01':
            raise ValueError('Provjeri datum trčanja.')
        return value

    @model_validator(mode='after')
    def check_scope(self):
        if self.treadmill and (self.filters.weather or self.filters.profile
                               or self.question in ('heat', 'wind', 'drift')):
            raise ValueError('Za traku odaberi provjeru bez uvjeta na ruti.')
        if self.section and self.section.weatherConsent != (self.question in ('heat','wind')):
            raise ValueError('Za praćenje uvjeta na dionici potrebna je posebna privola.')
        if self.section is not None and (self.treadmill or self.filters.weather or self.question == 'drift'):
            raise ValueError('Za dionicu odaberi trčanje na otvorenom bez filtra vremena i promjene pulsa.')
        return self


class TrackingState(_Input):
    revision: int = Field(ge=0, le=2**53-1)
    questions: list[TrackingQuestion] = Field(max_length=12)

    @field_validator('questions')
    @classmethod
    def distinct(cls, values):
        if len(set(values)) != len(values):
            raise ValueError('Svaku provjeru spremi samo jednom.')
        return values


class RunRating(_Input):
    rating: Literal['Da', 'Djelomično', 'Ne']
    reason: Literal['', 'Puls i tempo', 'Dionice', 'Prehrana', 'Uvjeti', 'Nešto drugo']
    day: str | None = Field(default=None, pattern=r'^\d{4}-\d{2}-\d{2}$')

    @field_validator('day')
    @classmethod
    def calendar_day(cls, value):
        if value is not None:
            date.fromisoformat(value)
        return value


class FeedbackState(_Input):
    revision: int = Field(ge=0)
    answers: dict[str, RunRating] = Field(max_length=10000)

    @field_validator('answers')
    @classmethod
    def check_keys(cls, values):
        if any(not (key.isascii() and key.isdigit() and 1 <= len(key) <= 20) for key in values):
            raise ValueError('Neispravna oznaka aktivnosti.')
        return values


def _settings_path(core, name='tracking'):
    archive = Path(core.ARCHIVE_PATH)
    path = archive.with_name(archive.name + '-run-' + name + '.json')
    # A custom archive path must never make this file a public dashboard asset.
    root = Path(core.ROOT)
    if path.is_symlink() or any(path.resolve().is_relative_to((root / d).resolve())
                                for d in ('dist', 'public')):
        raise HTTPException(503, 'Lokacija postavki praćenja nije dostupna.', headers=_PRIVATE)
    return path


def _load(path,model=TrackingState):
    try:
        return model.model_validate_json(path.read_bytes())
    except FileNotFoundError:
        if model is FeedbackState:
            return FeedbackState(revision=0,answers={})
        return TrackingState(revision=0, questions=[])
    except (OSError, ValidationError):
        # A corrupt file must not masquerade as an empty list and be overwritten.
        raise HTTPException(503, 'Postavke praćenja nije moguće učitati.', headers=_PRIVATE) from None


def _save(path, state):
    temp = None
    try:
        with NamedTemporaryFile(dir=path.parent, prefix=path.name+'-', delete=False) as out:
            temp = Path(out.name)
            out.write(state.model_dump_json(exclude_unset=True).encode('utf-8'))
            out.flush()
            os.fsync(out.fileno())
        os.replace(temp, path)
    except OSError:
        if temp:
            temp.unlink(missing_ok=True)
        raise HTTPException(503, 'Spremanje provjera nije uspjelo.', headers=_PRIVATE) from None


def register_tracking(router, core, sections=None):
    @router.get('/run-feedback')
    def get_feedback(response: Response):
        response.headers.update(_PRIVATE)
        with _WRITER:
            current = _load(_settings_path(core, 'feedback'), FeedbackState)
        return dict(ok=True, **current.model_dump())

    @router.put('/run-feedback')
    def save_feedback(request: Request, response: Response, body: FeedbackState):
        response.headers.update(_PRIVATE)
        if request.headers.get('sec-fetch-site', 'same-origin') != 'same-origin':
            raise HTTPException(403, 'Spremi ocjene iz ove aplikacije.', headers=_PRIVATE)
        if request.headers.get('content-type', '').partition(';')[0].strip().lower() != 'application/json':
            raise HTTPException(415, 'Zahtjev zahtijeva JSON.', headers=_PRIVATE)
        today = str(core.iso_today())
        if any(a.day and a.day > today for a in body.answers.values()):
            raise HTTPException(422, 'Datum trčanja ne može biti u budućnosti.', headers=_PRIVATE)
        with _WRITER:
            path = _settings_path(core, 'feedback')
            current = _load(path, FeedbackState)
            if body.revision != current.revision:
                raise HTTPException(409, 'Ocjene su promijenjene. Osvježi prikaz.', headers=_PRIVATE)
            if current.answers != body.answers:
                current = FeedbackState(revision=current.revision+1, answers=body.answers)
                _save(path, current)
        return dict(ok=True, **current.model_dump())

    @router.get('/run-tracking')
    def get_tracking(response: Response):
        response.headers.update(_PRIVATE)
        with _WRITER:
            current = _load(_settings_path(core))
        return dict(ok=True, **current.model_dump(exclude_unset=True))

    @router.put('/run-tracking')
    def save_tracking(request: Request, response: Response, body: TrackingState):
        response.headers.update(_PRIVATE)
        if request.headers.get('sec-fetch-site', 'same-origin') != 'same-origin':
            raise HTTPException(403, 'Spremi provjere iz ove aplikacije.', headers=_PRIVATE)
        if request.headers.get('content-type', '').partition(';')[0].strip().lower() != 'application/json':
            raise HTTPException(415, 'Zahtjev zahtijeva JSON.', headers=_PRIVATE)
        today = str(core.iso_today())
        if any(q.day > today for q in body.questions):
            raise HTTPException(422, 'Datum trčanja ne može biti u budućnosti.', headers=_PRIVATE)
        with _WRITER:
            path = _settings_path(core)
            current = _load(path)
            if body.revision != current.revision:
                raise HTTPException(409, 'Provjere su promijenjene. Osvježi ih i pokušaj ponovno.',
                                    headers=_PRIVATE)
            if body.questions != current.questions:
                current = TrackingState(revision=current.revision+1, questions=body.questions)
                _save(path, current)
        return dict(ok=True, **current.model_dump(exclude_unset=True))

    @router.get('/run-followups')
    def get_followups(response: Response, day: date, end: date,
                      activity_id: str = Query(alias='activityId', pattern=r'^[1-9][0-9]{0,19}$'),
                      treadmill: bool = False,
                      offset: int | None = Query(None, alias='offsetMeters', ge=0, le=500000),
                      length: int | None = Query(None, alias='lengthMeters', ge=1000, le=500000),
                      batch: int = Query(0, ge=0, le=100), sectionWeather: bool = False):
        today = core.iso_today()
        if day.year < 2 or not day <= end <= today:
            raise HTTPException(422, 'Provjeri razdoblje praćenja trčanja.', headers=_PRIVATE)
        if ((offset is None) != (length is None) or ((batch or sectionWeather) and offset is None)
                or (offset is not None and treadmill)):
            raise HTTPException(422, 'Za dionicu zadaj početak i duljinu na otvorenom.', headers=_PRIVATE)
        if offset is not None and sections is None:
            raise HTTPException(503, 'Izvor dionica nije dostupan.', headers=_PRIVATE)
        with core.archive_connection() as db:
            if not db.in_transaction:
                db.execute('BEGIN')
            report = run_evidence(db, day, activity_id, min((end-day).days, 90), today,
                                  treadmill, followups=True)
        if report is None:
            raise HTTPException(404, 'Polazno trčanje nije pronađeno za taj datum.', headers=_PRIVATE)
        response.headers.update(_PRIVATE)
        if offset is None:
            return report

        # A fixed interval never falls back to session averages. The reader
        # runs after closing SQLite, shares the manual comparison cache, and
        # only checks later activities of confirmed matching intent. Each
        # saved question can then filter the same data by route or profile.
        try:
            return sections.compare(report, offset, length, batch, False, future=True, **({"weather":True} if sectionWeather else {}))
        except ValueError as exc:
            raise HTTPException(422, 'Provjeri duljinu i početak spremljene dionice.', headers=_PRIVATE) from exc
