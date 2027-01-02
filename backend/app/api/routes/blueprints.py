"""Goal Blueprint Market API routes (GoalRoute 4.0 Window 17).

Mounted under ``/api/v1`` by ``app.api.router``:
- ``GET /api/v1/blueprints`` (optional ``?category=`` filter, ``require_user``)
- ``GET /api/v1/blueprints/{slug}`` (``require_user``, 404 ``BLUEPRINT_NOT_FOUND``)
- ``POST /api/v1/blueprints/{slug}/install`` (``require_user_with_csrf``, 201)

All request/response models enforce strict ``camelCase`` and ``extra="forbid"``.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.blueprint_market import (
    BlueprintDifficulty,
    TaskPriority,
    get_blueprint,
    install_blueprint,
    list_blueprints,
)

router = APIRouter(prefix="/blueprints", tags=["blueprints"])

MIN_START_DATE = date(2000, 1, 1)
MAX_START_DATE = date(2100, 12, 31)


class BlueprintTaskOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    priority: TaskPriority
    plannedMinutes: int
    dayOffset: int
    completionCriteria: str


class BlueprintStageOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    orderIndex: int
    title: str
    tasks: list[BlueprintTaskOut]


class BlueprintFlashcardOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    front: str
    back: str


class BlueprintOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slug: str
    title: str
    subtitle: str
    category: str
    categoryLabel: str
    difficulty: BlueprintDifficulty
    recommendedWeeklyMinutes: int
    estimatedWeeks: int
    tags: list[str]
    summary: str
    completionCriteria: str
    stageCount: int
    taskCount: int
    flashcardCount: int
    totalPlannedMinutes: int
    stages: list[BlueprintStageOut]
    flashcards: list[BlueprintFlashcardOut]


class BlueprintListOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total: int
    categories: list[str]
    items: list[BlueprintOut]


class BlueprintInstallRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    weeklyAvailableMinutes: int = Field(default=360, ge=30, le=5040, strict=True)
    startDate: date | None = None
    applyCognitiveCalibration: bool = Field(default=True, strict=True)
    includeFlashcards: bool = Field(default=True, strict=True)

    @field_validator("startDate", mode="before")
    @classmethod
    def _reject_non_date_scalars(cls, value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, bool | int | float | datetime):
            raise ValueError("startDate must be an ISO calendar date string (YYYY-MM-DD).")
        parsed: date
        if isinstance(value, str):
            raw = value.strip()
            if len(raw) != 10:
                raise ValueError("startDate must use YYYY-MM-DD format.")
            parsed = date.fromisoformat(raw)
        elif isinstance(value, date):
            parsed = value
        else:
            raise ValueError("startDate must be an ISO calendar date string (YYYY-MM-DD).")
        if parsed < MIN_START_DATE or parsed > MAX_START_DATE:
            raise ValueError(
                f"startDate must be between {MIN_START_DATE.isoformat()} and "
                f"{MAX_START_DATE.isoformat()}."
            )
        return parsed


class BlueprintInstallOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalId: str
    slug: str
    title: str
    stageCount: int
    taskCount: int
    flashcardCount: int
    estimatedWeeks: int
    appliedOptimismRatio: float
    startDate: date
    dueDate: date
    totalPlannedMinutes: int


@router.get("", response_model=BlueprintListOut)
def get_blueprints(
    category: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> BlueprintListOut:
    """List curated China-context goal blueprints with optional category filtering."""
    _ = user
    return BlueprintListOut.model_validate(list_blueprints(category=category))


@router.get("/{slug}", response_model=BlueprintOut)
def get_blueprint_detail(
    slug: str,
    user: User = Depends(require_user),
) -> BlueprintOut:
    """Fetch a single curated blueprint detail by slug."""
    _ = user
    return BlueprintOut.model_validate(get_blueprint(slug))


@router.post("/{slug}/install", status_code=201, response_model=BlueprintInstallOut)
def install_blueprint_route(
    slug: str,
    request: Request,
    payload: BlueprintInstallRequest = Body(default_factory=BlueprintInstallRequest),
    user: User = Depends(require_user_with_csrf),
) -> BlueprintInstallOut:
    """Clone a curated blueprint into user-owned Goal, Stages, Tasks, GoalAudit and ReviewCards."""
    with session_scope(request.app.state.session_factory) as session:
        result = install_blueprint(
            session,
            user,
            slug,
            weekly_available_minutes=payload.weeklyAvailableMinutes,
            start_date=payload.startDate,
            apply_cognitive_calibration=payload.applyCognitiveCalibration,
            include_flashcards=payload.includeFlashcards,
        )
    return BlueprintInstallOut.model_validate(result)
