"""Sleep-time dream consolidation and personal SKILL.md routes (GoalRoute 3.0 B2 §6.2).

Mounted under ``/api/v1`` by ``app.api.router``:
- ``POST /api/v1/assistant/dream-consolidate``
- ``GET /api/v1/assistant/skills``
- ``PATCH /api/v1/assistant/skills/{skillId}``
- ``DELETE /api/v1/assistant/skills/{skillId}``

All endpoints are strictly scoped to the authenticated session user.
Write endpoints require CSRF double-submit via ``require_user_with_csrf``;
cross-user or missing resources always return ``404 RESOURCE_NOT_FOUND``.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.dream_consolidator import (
    delete_user_skill,
    list_user_skills,
    run_dream_consolidation,
    update_user_skill,
)

router = APIRouter(prefix="/assistant", tags=["skills-dream"])


class PersonalSkillOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    skillId: str
    slug: str
    title: str
    triggerCondition: str
    strategy: str
    markdownBody: str
    enabled: bool
    confidence: float
    sourceLogCount: int
    updatedAt: datetime


class PersonalSkillListOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[PersonalSkillOut]


class DreamConsolidateOut(BaseModel):
    model_config = ConfigDict(extra="forbid")

    durationMs: int
    optimismRatio: float
    consolidatedMemories: int
    supersededMemories: int
    morningBrief: str
    distilledSkills: list[PersonalSkillOut]


class PersonalSkillUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool | None = None
    title: str | None = Field(default=None, min_length=1, max_length=200)
    triggerCondition: str | None = Field(default=None, min_length=1, max_length=1000)
    strategy: str | None = Field(default=None, min_length=1, max_length=2000)
    markdownBody: str | None = Field(default=None, min_length=1, max_length=16000)


@router.post("/dream-consolidate", response_model=DreamConsolidateOut)
def dream_consolidate(
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> DreamConsolidateOut:
    """Trigger sleep-time memory consolidation and personal SKILL.md distillation."""

    with session_scope(request.app.state.session_factory) as session:
        result = run_dream_consolidation(session, user)
    return DreamConsolidateOut.model_validate(result)


@router.get("/skills", response_model=PersonalSkillListOut)
def get_personal_skills(
    request: Request,
    user: User = Depends(require_user),
) -> PersonalSkillListOut:
    """List personal SKILL.md method cards owned by the authenticated user."""

    with session_scope(request.app.state.session_factory) as session:
        items = list_user_skills(session, user)
    return PersonalSkillListOut.model_validate({"items": items})


@router.patch("/skills/{skillId}", response_model=PersonalSkillOut)
def patch_personal_skill(
    skillId: str,
    payload: PersonalSkillUpdateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PersonalSkillOut:
    """Update a user-owned personal skill card (cross-user or missing -> 404)."""

    with session_scope(request.app.state.session_factory) as session:
        updated = update_user_skill(
            session,
            user,
            skillId,
            enabled=payload.enabled,
            title=payload.title,
            trigger_condition=payload.triggerCondition,
            strategy=payload.strategy,
            markdown_body=payload.markdownBody,
        )
    return PersonalSkillOut.model_validate(updated)


@router.delete("/skills/{skillId}", status_code=204)
def delete_personal_skill(
    skillId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> Response:
    """Physically delete a user-owned personal skill card (cross-user or missing -> 404)."""

    with session_scope(request.app.state.session_factory) as session:
        delete_user_skill(session, user, skillId)
    return Response(status_code=204)
