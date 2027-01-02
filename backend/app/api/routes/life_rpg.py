"""Life RPG profile & Weekly Chronicle API routes (GoalRoute Window 13).

Mounted under ``/api/v1`` as:
- ``GET /api/v1/rpg/profile``
- ``GET /api/v1/rpg/weekly-chronicle``
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import require_user
from app.core.db import session_scope
from app.models.entities import User
from app.services.life_rpg_engine import build_life_rpg_profile, build_weekly_chronicle

life_rpg_router = APIRouter(prefix="/rpg", tags=["life-rpg"])
router = life_rpg_router


class RpgStatsDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalsCount: int = Field(ge=0)
    stagesCount: int = Field(ge=0)
    tasksTotal: int = Field(ge=0)
    tasksCompleted: int = Field(ge=0)
    executionLogsCount: int = Field(ge=0)
    totalFocusMinutes: int = Field(ge=0)
    reviewCardsCount: int = Field(ge=0)
    personalSkillsCount: int = Field(ge=0)


class RpgAttributeItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    score: int = Field(ge=0, le=100)
    label: str
    basis: str


class RpgAttributesDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    execution: RpgAttributeItemDto
    focus: RpgAttributeItemDto
    mastery: RpgAttributeItemDto
    calibration: RpgAttributeItemDto
    grit: RpgAttributeItemDto


class RpgBadgeDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    description: str
    unlocked: bool
    progress: int = Field(ge=0)
    target: int = Field(ge=1)
    metricLabel: str


class RpgDailyQuestDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questId: str
    title: str
    xpReward: int = Field(ge=0)
    completed: bool
    targetType: Literal["task", "review_card", "execution_log", "goal"]
    targetId: str | None = None
    progressText: str


class LifeProgressPeriodDaysDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    elapsedDays: int = Field(ge=0)
    totalDays: int = Field(ge=1)
    remainingDays: int = Field(ge=0)
    progressPct: float = Field(ge=0.0, le=100.0)


class LifeProgressDayDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str
    elapsedMinutes: int = Field(ge=0)
    totalMinutes: int = Field(ge=1)
    remainingMinutes: int = Field(ge=0)
    progressPct: float = Field(ge=0.0, le=100.0)


class LifeProgressDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timezone: str
    currentDate: str
    year: LifeProgressPeriodDaysDto
    month: LifeProgressPeriodDaysDto
    day: LifeProgressDayDto


class LifeRpgProfileResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    level: int = Field(ge=1, le=99)
    title: str
    xp: int = Field(ge=0)
    nextLevelXp: int = Field(ge=150)
    progressPct: float = Field(ge=0.0, le=100.0)
    streakDays: int = Field(ge=0)
    stats: RpgStatsDto
    attributes: RpgAttributesDto
    badges: list[RpgBadgeDto]
    dailyQuests: list[RpgDailyQuestDto]
    lifeProgress: LifeProgressDto


class ChronicleMetricsDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    totalFocusMinutes: int = Field(ge=0)
    logsCount: int = Field(ge=0)
    completedTasksCount: int = Field(ge=0)
    recoveredBlockersCount: int = Field(ge=0)
    newSkillsCount: int = Field(ge=0)
    reviewedCardsCount: int = Field(ge=0)
    activeDays: int = Field(ge=0)
    level: int = Field(ge=1, le=99)
    title: str


class ChronicleHighlightDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: str
    title: str
    detail: str
    metric: str


class ChronicleWinDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: str
    title: str
    detail: str
    xpEarned: int = Field(ge=0)
    occurredAt: datetime


class ChronicleBlockerDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    taskId: str
    taskTitle: str
    blockerNote: str
    status: str
    loggedMinutes: int = Field(ge=0)


class ChronicleSkillDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skillId: str
    title: str
    strategy: str
    confidence: float = Field(ge=0.0, le=1.0)


class WeeklyChronicleResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    issueNo: str
    dateRange: str
    windowDays: int = Field(ge=7, le=30)
    generatedAt: datetime
    coverHeadline: str
    editorialSummary: str
    goldenFocusWindow: str
    metrics: ChronicleMetricsDto
    highlights: list[ChronicleHighlightDto]
    topWins: list[ChronicleWinDto]
    overcomeBlockers: list[ChronicleBlockerDto]
    acquiredSkills: list[ChronicleSkillDto]
    nextWeekFocus: list[str]
    shareMarkdown: str


@life_rpg_router.get(
    "/profile",
    response_model=LifeRpgProfileResponse,
)
def get_life_rpg_profile(
    request: Request,
    goalId: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> LifeRpgProfileResponse:
    """Return the signed-in user's real-data Life RPG profile."""
    with session_scope(request.app.state.session_factory) as session:
        payload = build_life_rpg_profile(
            session,
            user=user,
            goal_public_id=goalId,
        )
        return LifeRpgProfileResponse.model_validate(payload)


@life_rpg_router.get(
    "/weekly-chronicle",
    response_model=WeeklyChronicleResponse,
)
def get_weekly_chronicle(
    request: Request,
    days: int = Query(default=7, ge=7, le=30),
    goalId: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> WeeklyChronicleResponse:
    """Return the signed-in user's magazine-style Weekly Chronicle."""
    with session_scope(request.app.state.session_factory) as session:
        payload = build_weekly_chronicle(
            session,
            user=user,
            days=days,
            goal_public_id=goalId,
        )
        return WeeklyChronicleResponse.model_validate(payload)


__all__ = [
    "ChronicleBlockerDto",
    "ChronicleHighlightDto",
    "ChronicleMetricsDto",
    "ChronicleSkillDto",
    "ChronicleWinDto",
    "LifeProgressDayDto",
    "LifeProgressDto",
    "LifeProgressPeriodDaysDto",
    "LifeRpgProfileResponse",
    "RpgAttributeItemDto",
    "RpgAttributesDto",
    "RpgBadgeDto",
    "RpgDailyQuestDto",
    "RpgStatsDto",
    "WeeklyChronicleResponse",
    "get_life_rpg_profile",
    "get_weekly_chronicle",
    "life_rpg_router",
    "router",
]
