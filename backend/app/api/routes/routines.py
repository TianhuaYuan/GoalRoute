"""Scheduled personal agent routine routes (GoalRoute 4.0 B2 §7.5).

Mounted under ``/api/v1`` by ``app.api.router``:
- ``GET  /api/v1/agent/routines``
- ``PATCH /api/v1/agent/routines/{routineId}``
- ``POST /api/v1/agent/routines/{routineId}/run``

All endpoints are strictly scoped to the authenticated session user.
Write endpoints require CSRF double-submit via ``require_user_with_csrf``;
cross-user or missing resources always return ``404 RESOURCE_NOT_FOUND``.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.agent_routines import (
    list_or_init_user_routines,
    run_user_routine,
    update_user_routine,
)

router = APIRouter(prefix="/agent/routines", tags=["agent-routines"])

RoutineKindLiteral = Literal[
    "morning_brief",
    "overload_patrol",
    "dream_consolidate",
    "review_nudge",
]


class AgentRoutineOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    routineId: str
    slug: str
    title: str
    description: str
    scheduleLabel: str
    kind: RoutineKindLiteral
    enabled: bool
    pushToWechat: bool
    lastRunAt: datetime | None
    lastSummary: str | None
    runCount: int
    createdAt: datetime
    updatedAt: datetime


class AgentRoutineListOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[AgentRoutineOut]


class AgentRoutineUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool | None = None
    scheduleLabel: str | None = Field(default=None, min_length=1, max_length=120)
    pushToWechat: bool | None = None


class AgentRoutineRunOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    routine: AgentRoutineOut
    summary: str
    highlights: list[str]
    pushedToWechat: bool


@router.get("", response_model=AgentRoutineListOut)
def get_agent_routines(
    request: Request,
    user: User = Depends(require_user),
) -> AgentRoutineListOut:
    """List personal agent routines, initializing the 4 defaults idempotently on first visit."""
    with session_scope(request.app.state.session_factory) as session:
        items = list_or_init_user_routines(session, user)
    return AgentRoutineListOut.model_validate({"items": items})


@router.patch("/{routineId}", response_model=AgentRoutineOut)
def patch_agent_routine(
    routineId: str,
    payload: AgentRoutineUpdateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> AgentRoutineOut:
    """Update a user-owned agent routine (cross-user or missing -> 404)."""
    with session_scope(request.app.state.session_factory) as session:
        updated = update_user_routine(
            session,
            user,
            routineId,
            enabled=payload.enabled,
            schedule_label=payload.scheduleLabel,
            push_to_wechat=payload.pushToWechat,
        )
    return AgentRoutineOut.model_validate(updated)


@router.post("/{routineId}/run", response_model=AgentRoutineRunOut)
def run_agent_routine(
    routineId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> AgentRoutineRunOut:
    """Execute a user-owned agent routine immediately and return grounded Chinese highlights."""
    with session_scope(request.app.state.session_factory) as session:
        result = run_user_routine(session, user, routineId)
    return AgentRoutineRunOut.model_validate(result)
