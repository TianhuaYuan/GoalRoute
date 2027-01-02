"""External connector pull and personal data export routes (GoalRoute 4.0 B5).

Mounted under ``/api/v1`` as:
- ``POST /api/v1/connectors/github/pull``
- ``GET  /api/v1/export/calendar.ics``
- ``GET  /api/v1/export/upcoming-schedule``
- ``GET  /api/v1/export/weekly-brief``
"""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import require_user, require_user_with_csrf
from app.api.routes.telemetry import PendingTelemetryDto
from app.core.db import session_scope
from app.models.entities import User
from app.services.connectors_export import (
    authenticate_calendar_ics_token,
    build_upcoming_schedule,
    build_weekly_brief,
    export_user_calendar_ics,
    pull_github_public_events,
)

connectors_export_router = APIRouter(tags=["connectors", "export"])
router = connectors_export_router

_GITHUB_USERNAME_RE = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$"
)


def _parse_goal_id_filters(
    *,
    goal_id: str | None = None,
    goal_ids: str | None = None,
) -> list[str] | None:
    collected: list[str] = []
    seen: set[str] = set()
    if goal_id is not None:
        cleaned = goal_id.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            collected.append(cleaned)
    if goal_ids is not None:
        for raw_part in goal_ids.split(","):
            cleaned = raw_part.strip()
            if cleaned and cleaned not in seen:
                seen.add(cleaned)
                collected.append(cleaned)
    return collected or None


class GitHubPullRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=39)
    goalId: str | None = None
    limit: int = Field(default=5, ge=1, le=20)

    @field_validator("username")
    @classmethod
    def _validate_username(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped or _GITHUB_USERNAME_RE.fullmatch(stripped) is None:
            raise ValueError("Invalid GitHub username.")
        return stripped


class GitHubPullResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str
    source: Literal["github_live", "fallback"]
    fetched: int
    stagedNew: int
    duplicates: int
    items: list[PendingTelemetryDto]


class UpcomingScheduleGoalDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goalId: str
    title: str
    category: str | None
    dueDate: date | None
    weeklyAvailableMinutes: int | None
    remainingTaskCount: int
    remainingMinutes: int


class UpcomingScheduleItemDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    taskId: str
    goalId: str
    goalTitle: str
    stageTitle: str
    title: str
    status: str
    priority: str
    dueDate: date | None
    plannedMinutes: int
    overdue: bool


class UpcomingScheduleResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    goals: list[UpcomingScheduleGoalDto]
    items: list[UpcomingScheduleItemDto]


class WeeklyBriefMetricsDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    totalPlannedMinutes: int
    totalActualMinutes: int
    totalFocusMinutes: int
    completedTasks: int
    completedTaskCount: int
    focusSessionsCount: int
    blockedTasks: int
    optimismRatio: float
    streakDays: int
    goldenWindow: str


class WeeklyBriefSankeyNodeDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    category: Literal["goal", "stage", "outcome"]


class WeeklyBriefSankeyLinkDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: str
    target: str
    value: int


class WeeklyBriefSankeyDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    nodes: list[WeeklyBriefSankeyNodeDto]
    links: list[WeeklyBriefSankeyLinkDto]


class WeeklyBriefHeatmapPointDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str
    minutes: int
    count: int


class WeeklyBriefResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    periodLabel: str
    generatedAt: datetime
    metrics: WeeklyBriefMetricsDto
    totalFocusMinutes: int
    completedTaskCount: int
    focusSessionsCount: int
    streakDays: int
    goldenWindow: str
    optimismRatio: float
    growthComment: str
    sankey: WeeklyBriefSankeyDto
    heatmap: list[WeeklyBriefHeatmapPointDto]
    highlights: list[str]
    risks: list[str]
    nextWeekFocus: list[str]
    markdown: str


@connectors_export_router.post(
    "/connectors/github/pull",
    response_model=GitHubPullResponse,
)
def pull_github_events(
    body: GitHubPullRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GitHubPullResponse:
    """Pull public GitHub events and stage them into pending telemetry."""

    with session_scope(request.app.state.session_factory) as session:
        result = pull_github_public_events(
            session,
            user_id=user.id,
            username=body.username,
            goal_public_id=body.goalId,
            limit=body.limit,
        )
        response = GitHubPullResponse.model_validate(result)
        session.commit()
    return response


@connectors_export_router.get("/export/calendar.ics")
def export_calendar_ics(
    request: Request,
    goalId: str | None = Query(default=None),
    goalIds: str | None = Query(default=None),
    token: str | None = Query(default=None),
) -> Response:
    """Export the authenticated user's tasks as an RFC 5545 iCalendar feed.

    Authenticates via either standard session Cookie OR a Personal Access Token
    query parameter (``?token=gr_pat_...``) scoped to ``calendar_ics`` or ``all``.
    """

    parsed_goal_ids = _parse_goal_id_filters(goal_id=goalId, goal_ids=goalIds)

    if token is not None:
        with session_scope(request.app.state.session_factory) as session:
            user = authenticate_calendar_ics_token(session, token)
            request.state.user_id = user.id
            ics_text = export_user_calendar_ics(
                session,
                user=user,
                goal_public_ids=parsed_goal_ids,
            )
            session.commit()
    else:
        user = require_user(request)
        with session_scope(request.app.state.session_factory) as session:
            ics_text = export_user_calendar_ics(
                session,
                user=user,
                goal_public_ids=parsed_goal_ids,
            )

    return Response(
        content=ics_text,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="goalroute-calendar.ics"'},
    )


@connectors_export_router.get(
    "/export/upcoming-schedule",
    response_model=UpcomingScheduleResponse,
)
def export_upcoming_schedule(
    request: Request,
    goalIds: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> UpcomingScheduleResponse:
    """Return the signed-in user's real active goals and upcoming unfinished tasks."""

    parsed_goal_ids = _parse_goal_id_filters(goal_ids=goalIds)
    with session_scope(request.app.state.session_factory) as session:
        schedule = build_upcoming_schedule(
            session,
            user=user,
            goal_public_ids=parsed_goal_ids,
        )
        response = UpcomingScheduleResponse.model_validate(schedule)
    return response


@connectors_export_router.get(
    "/export/weekly-brief",
    response_model=WeeklyBriefResponse,
)
def export_weekly_brief(
    request: Request,
    days: int = Query(default=7, ge=1, le=30),
    goalId: str | None = Query(default=None),
    goalIds: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> WeeklyBriefResponse:
    """Generate a read-only personal execution weekly brief with Sankey and heatmap data."""

    parsed_goal_ids = _parse_goal_id_filters(goal_id=goalId, goal_ids=goalIds)
    with session_scope(request.app.state.session_factory) as session:
        brief = build_weekly_brief(
            session,
            user=user,
            days=days,
            goal_public_ids=parsed_goal_ids,
        )
        response = WeeklyBriefResponse.model_validate(brief)
    return response


__all__ = [
    "GitHubPullRequest",
    "GitHubPullResponse",
    "UpcomingScheduleGoalDto",
    "UpcomingScheduleItemDto",
    "UpcomingScheduleResponse",
    "WeeklyBriefHeatmapPointDto",
    "WeeklyBriefMetricsDto",
    "WeeklyBriefResponse",
    "WeeklyBriefSankeyDto",
    "WeeklyBriefSankeyLinkDto",
    "WeeklyBriefSankeyNodeDto",
    "connectors_export_router",
    "export_calendar_ics",
    "export_upcoming_schedule",
    "export_weekly_brief",
    "pull_github_events",
    "router",
]
