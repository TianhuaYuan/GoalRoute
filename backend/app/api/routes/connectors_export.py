"""External connector pull and personal data export routes (GoalRoute 3.0 B5).

Mounted under ``/api/v1`` as:
- ``POST /api/v1/connectors/github/pull``
- ``GET  /api/v1/export/calendar.ics``
- ``GET  /api/v1/export/weekly-brief``
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.api.deps import require_user, require_user_with_csrf
from app.api.routes.telemetry import PendingTelemetryDto
from app.core.db import session_scope
from app.models.entities import User
from app.services.connectors_export import (
    build_weekly_brief,
    export_user_calendar_ics,
    pull_github_public_events,
)

connectors_export_router = APIRouter(tags=["connectors", "export"])
router = connectors_export_router

_GITHUB_USERNAME_RE = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$"
)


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


class WeeklyBriefMetricsDto(BaseModel):
    model_config = ConfigDict(extra="forbid")

    totalPlannedMinutes: int
    totalActualMinutes: int
    completedTasks: int
    blockedTasks: int
    optimismRatio: float
    streakDays: int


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
    user: User = Depends(require_user),
) -> Response:
    """Export the signed-in user's tasks as an RFC 5545 iCalendar feed."""

    with session_scope(request.app.state.session_factory) as session:
        ics_text = export_user_calendar_ics(
            session,
            user=user,
            goal_public_id=goalId,
        )
    return Response(
        content=ics_text,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="goalroute-calendar.ics"'},
    )


@connectors_export_router.get(
    "/export/weekly-brief",
    response_model=WeeklyBriefResponse,
)
def export_weekly_brief(
    request: Request,
    days: int = Query(default=7, ge=1, le=30),
    goalId: str | None = Query(default=None),
    user: User = Depends(require_user),
) -> WeeklyBriefResponse:
    """Generate a read-only personal execution weekly brief with Sankey and heatmap data."""

    with session_scope(request.app.state.session_factory) as session:
        brief = build_weekly_brief(
            session,
            user=user,
            days=days,
            goal_public_id=goalId,
        )
        response = WeeklyBriefResponse.model_validate(brief)
    return response


__all__ = [
    "GitHubPullRequest",
    "GitHubPullResponse",
    "WeeklyBriefHeatmapPointDto",
    "WeeklyBriefMetricsDto",
    "WeeklyBriefResponse",
    "WeeklyBriefSankeyDto",
    "WeeklyBriefSankeyLinkDto",
    "WeeklyBriefSankeyNodeDto",
    "connectors_export_router",
    "export_calendar_ics",
    "export_weekly_brief",
    "pull_github_events",
    "router",
]
