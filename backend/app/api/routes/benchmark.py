"""Benchmark Lab & Multi-Goal Spoken Voice Capture API routes.

Mounted under ``/api/v1/benchmark``:
- ``POST /api/v1/benchmark/run-ab`` (100% read-only A/B guardrail benchmark)
- ``POST /api/v1/benchmark/voice-capture`` (read-only multi-goal spoken intent capture)

Hard invariants:
- Both routes require authenticated session + CSRF (``require_user_with_csrf``:
  401 ``AUTH_REQUIRED`` first, then 403 ``CSRF_TOKEN_INVALID``).
- Neither route mutates or inserts any database rows (review-before-write red line).
- ``voice-capture`` strictly scopes goal queries to ``Goal.user_id == user.id``,
  returns ``404 RESOURCE_NOT_FOUND`` whenever an explicit ``goalId`` is not owned
  by the authenticated user, and closes the read-only session before parsing.
"""

from __future__ import annotations

from datetime import date, datetime
from functools import partial
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import anyio
from fastapi import APIRouter, Body, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import Goal, User
from app.services.benchmark_lab import (
    BenchmarkRunRequest,
    BenchmarkRunResponse,
    VoiceCaptureGoalContext,
    VoiceCaptureRequest,
    VoiceCaptureResponse,
    capture_voice_intents,
    run_ab_benchmark,
)

router = APIRouter(prefix="/benchmark", tags=["benchmark"])
benchmark_router = router

_GOAL_NOT_FOUND_MESSAGE = "未找到对应目标或无权访问。"


def _user_today(user: User) -> date:
    if user.timezone:
        try:
            return datetime.now(ZoneInfo(user.timezone)).date()
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now(USER_TIMEZONE).date()


def _to_goal_context(goal: Goal) -> VoiceCaptureGoalContext:
    return VoiceCaptureGoalContext(
        goalId=goal.public_id,
        title=goal.title,
        description=goal.description,
        category=goal.category,
        dueDate=goal.due_date,
        weeklyAvailableMinutes=goal.weekly_available_minutes,
    )


def _load_active_goals(session: Session, user_id: int) -> list[VoiceCaptureGoalContext]:
    """Read-only snapshot of the authenticated user's active goals."""
    query = select(Goal).where(Goal.user_id == user_id)
    status_col = getattr(Goal, "status", None)
    if status_col is not None:
        query = query.where(status_col.notin_(("ARCHIVED", "COMPLETED")))
    goals = session.execute(query.order_by(Goal.updated_at.desc(), Goal.id.asc())).scalars().all()
    return [_to_goal_context(goal) for goal in goals]


def _load_owned_goal_context(
    session: Session, user_id: int, goal_public_id: str
) -> VoiceCaptureGoalContext:
    """Strictly verify ownership of an explicitly provided ``goalId`` (cross-user -> 404)."""
    query = select(Goal).where(
        Goal.public_id == goal_public_id,
        Goal.user_id == user_id,
    )
    status_col = getattr(Goal, "status", None)
    if status_col is not None:
        query = query.where(status_col.notin_(("ARCHIVED", "COMPLETED")))
    goal = session.execute(query).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", _GOAL_NOT_FOUND_MESSAGE)
    return _to_goal_context(goal)


@router.post(
    "/run-ab",
    response_model=BenchmarkRunResponse,
    operation_id="runBenchmarkAB",
)
async def run_benchmark_ab(
    request: Request,
    payload: BenchmarkRunRequest = Body(default_factory=BenchmarkRunRequest),
    user: User = Depends(require_user_with_csrf),
) -> BenchmarkRunResponse:
    """Run the deterministic Naive vs GoalRoute A/B benchmark suite (zero DB writes)."""
    return await anyio.to_thread.run_sync(
        partial(
            run_ab_benchmark,
            payload.scenarios,
            reference_date=_user_today(user),
        )
    )


@router.post(
    "/voice-capture",
    response_model=VoiceCaptureResponse,
    operation_id="captureVoiceIntents",
)
def capture_voice_intents_route(
    payload: VoiceCaptureRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> VoiceCaptureResponse:
    """Extract structured multi-goal intents from spoken/text transcript (zero DB writes)."""
    explicit_goal_id: str | None = None
    with session_scope(request.app.state.session_factory) as session:
        if payload.goalId is not None:
            owned_goal = _load_owned_goal_context(session, user.id, payload.goalId)
            active_goals = [owned_goal]
            explicit_goal_id = owned_goal.goalId
        else:
            active_goals = _load_active_goals(session, user.id)

    return capture_voice_intents(
        payload.transcript,
        active_goals,
        auto_match_goals=payload.autoMatchGoals,
        today=_user_today(user),
        explicit_goal_id=explicit_goal_id,
    )
