"""Cognitive twin profile and lazy proactive patrol routes (GoalRoute 2.0 B2 §3.5).

All endpoints are strictly scoped to the authenticated session user.
Write endpoints require CSRF double-submit via `require_user_with_csrf`, and
cross-user resource access always returns `404 RESOURCE_NOT_FOUND`.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.cognitive_twin import ConfidenceLevel, build_cognitive_profile
from app.services.patrol import (
    PatrolRuleCode,
    PatrolSeverity,
    dismiss_patrol_alert,
    run_patrol,
)

router = APIRouter(prefix="/assistant", tags=["cognitive"])


class CategoryOptimismOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: str
    optimismRatio: float
    sampleCount: int


class EnergyCurvePointOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    hour: int
    score: float
    completedCount: int


class FrictionCandidateOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    taskId: str
    goalId: str
    title: str
    plannedMinutes: int
    deferralCount: int
    reason: str


class CognitiveProfileOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sampleCount: int
    confidence: ConfidenceLevel
    optimismRatio: float
    completionRate30d: float
    deferralRateOver90m: float
    byCategory: list[CategoryOptimismOut]
    energyCurve24h: list[EnergyCurvePointOut]
    goldenWindows: list[str]
    frictionCandidates: list[FrictionCandidateOut]


class PatrolAlertOut(BaseModel):
    model_config = ConfigDict(extra="forbid")
    alertId: str
    goalId: str | None
    ruleCode: PatrolRuleCode
    severity: PatrolSeverity
    title: str
    summary: str
    suggestedAction: dict[str, Any]
    status: Literal["OPEN", "DISMISSED", "RESOLVED"]
    createdAt: datetime
    resolvedAt: datetime | None = None


class PatrolAlertsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    generatedAt: datetime
    ranTick: bool
    items: list[PatrolAlertOut]


@router.get("/cognitive-profile", response_model=CognitiveProfileOut)
def get_cognitive_profile(
    request: Request,
    user: User = Depends(require_user),
) -> CognitiveProfileOut:
    """Return real-time SQL + EWMA cognitive twin calibration for the current user."""
    with session_scope(request.app.state.session_factory) as session:
        profile = build_cognitive_profile(
            session,
            user.id,
            user_timezone=user.timezone,
        )
    return CognitiveProfileOut.model_validate(profile)


@router.get("/patrol/alerts", response_model=PatrolAlertsResponse)
def get_patrol_alerts(
    request: Request,
    tick: bool = Query(default=False),
    user: User = Depends(require_user),
) -> PatrolAlertsResponse:
    """Return OPEN patrol alerts; when `tick=true`, run lazy patrol subject to 6h cooldown."""
    with session_scope(request.app.state.session_factory) as session:
        result = run_patrol(session, user, tick=tick, force=False)
    return PatrolAlertsResponse.model_validate(result)


@router.post("/patrol/run", response_model=PatrolAlertsResponse)
def force_run_patrol(
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PatrolAlertsResponse:
    """Force a fresh patrol evaluation immediately, bypassing the 6-hour cooldown."""
    with session_scope(request.app.state.session_factory) as session:
        result = run_patrol(session, user, tick=True, force=True)
    return PatrolAlertsResponse.model_validate(result)


@router.post("/patrol/alerts/{alertId}/dismiss", response_model=PatrolAlertOut)
def dismiss_alert(
    alertId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PatrolAlertOut:
    """Dismiss a user-owned patrol alert (cross-user or missing -> 404)."""
    with session_scope(request.app.state.session_factory) as session:
        updated = dismiss_patrol_alert(session, user, alertId)
    return PatrolAlertOut.model_validate(updated)
