"""Daily mood/energy check-in journal and mood-execution correlation routes.

Mounted under ``/api/v1`` by ``app.api.router``:
- ``POST /api/v1/journal/checkin``
- ``GET /api/v1/journal/entries``
- ``GET /api/v1/journal/mood-correlation``

All endpoints are strictly scoped to the authenticated session user.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.daily_journal import (
    CheckinSlot,
    MoodKind,
    compute_mood_correlation,
    create_checkin,
    list_entries,
)

router = APIRouter(prefix="/journal", tags=["journal"])


class JournalCheckinRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mood: MoodKind
    energyLevel: int = Field(ge=1, le=5, strict=True)
    slot: CheckinSlot
    note: str = Field(default="", max_length=1500, strict=True)
    tomorrowIntent: str = Field(default="", max_length=1000, strict=True)

    @field_validator("note", "tomorrowIntent")
    @classmethod
    def _strip_optional_text(cls, value: str) -> str:
        return value.strip()


class JournalEntryDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entryId: str
    mood: MoodKind
    moodLabel: str
    energyLevel: int
    slot: CheckinSlot
    slotLabel: str
    note: str
    tomorrowIntent: str
    checkinDate: str
    createdAt: datetime


class JournalEntriesOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    days: int
    total: int
    items: list[JournalEntryDto]


class MoodStatsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mood: MoodKind
    moodLabel: str
    checkinCount: int
    matchedDayCount: int
    totalFocusMinutes: int
    avgFocusMinutes: float
    completedTaskCount: int
    onTimeTaskCount: int
    onTimeCompletionRate: float


class EnergyStatsOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    energyLevel: int
    energyLabel: str
    checkinCount: int
    matchedDayCount: int
    totalFocusMinutes: int
    avgFocusMinutes: float
    completedTaskCount: int
    onTimeTaskCount: int
    onTimeCompletionRate: float


class MoodCorrelationOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    windowDays: int
    totalCheckins: int
    totalExecutionLogs: int
    matchedDays: int
    overallAvgFocusMinutes: float
    overallOnTimeCompletionRate: float
    bestMood: MoodKind | None
    bestEnergyLevel: int | None
    byMood: list[MoodStatsOut]
    byEnergyLevel: list[EnergyStatsOut]
    headlineAdvice: str
    personalizedAdvice: list[str]


@router.post("/checkin", status_code=201, response_model=JournalEntryDto)
def post_journal_checkin(
    payload: JournalCheckinRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> JournalEntryDto:
    """Create a daily mood/energy check-in backed by `user_memory_items`."""

    with session_scope(request.app.state.session_factory) as session:
        entry = create_checkin(
            session,
            user,
            mood=payload.mood,
            energy_level=payload.energyLevel,
            slot=payload.slot,
            note=payload.note,
            tomorrow_intent=payload.tomorrowIntent,
        )
        session.commit()
    return JournalEntryDto.model_validate(entry)


@router.get("/entries", response_model=JournalEntriesOut)
def get_journal_entries(
    request: Request,
    days: int = Query(default=14, ge=1, le=90),
    user: User = Depends(require_user),
) -> JournalEntriesOut:
    """List the current user's recent daily check-ins ordered newest-first."""

    with session_scope(request.app.state.session_factory) as session:
        result = list_entries(session, user, days=days)
    return JournalEntriesOut.model_validate(result)


@router.get("/mood-correlation", response_model=MoodCorrelationOut)
def get_mood_correlation(
    request: Request,
    days: int = Query(default=30, ge=1, le=180),
    user: User = Depends(require_user),
) -> MoodCorrelationOut:
    """Correlate daily mood/energy check-ins with focus logs and on-time task completion."""

    with session_scope(request.app.state.session_factory) as session:
        result = compute_mood_correlation(session, user, days=days)
    return MoodCorrelationOut.model_validate(result)
