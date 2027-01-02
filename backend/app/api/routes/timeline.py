"""Plan Time Machine & 3-Way Rebase Preview routes (Contract §3.4).

Mounted under `/api/v1` by `app/api/router.py`:
- `GET  /goals/{goalId}/timeline`
- `GET  /goals/{goalId}/timeline/{revision}`
- `POST /goals/{goalId}/timeline/{revision}/rollback-proposal`
- `GET  /proposals/{proposalId}/rebase-preview`
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import require_user_with_csrf
from app.api.routes.proposals import proposal_out
from app.core.db import session_scope
from app.models.entities import User
from app.schemas.proposals import ProposalOut
from app.services.timeline import (
    build_rebase_preview,
    build_timeline_frames,
    create_rollback_proposal,
    load_owned_goal,
    load_owned_proposal,
    reconstruct_snapshot,
)

router = APIRouter(tags=["timeline"])


class TimelineFrameOut(BaseModel):
    revision: int
    sourceVersion: str
    actor: Literal["USER", "CONFIRMATION"]
    label: str
    summary: str
    changedCount: int
    createdAt: datetime


class GoalTimelineOut(BaseModel):
    goalId: str
    currentVersion: str
    frames: list[TimelineFrameOut]


class TimelineStageOut(BaseModel):
    stageId: str
    title: str
    order: int


class TimelineTaskOut(BaseModel):
    taskId: str
    title: str
    stageRef: str
    parentTaskRef: str | None
    status: str
    dueDate: str | None
    priority: str
    plannedMinutes: int
    completionCriteria: str


class TimelineSnapshotOut(BaseModel):
    goalId: str
    revision: int
    sourceVersion: str
    stages: list[TimelineStageOut]
    tasks: list[TimelineTaskOut]


class RollbackProposalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=500)
    summary: str | None = Field(default=None, max_length=2000)


class RebaseAutoApplicableItem(BaseModel):
    entityType: Literal["STAGE", "TASK"]
    operation: Literal["CREATE", "UPDATE"]
    taskId: str | None = None
    stageId: str | None = None
    localRef: str | None = None
    field: str | None = None
    baseValue: Any = None
    currentValue: Any = None
    proposalValue: Any = None
    reason: str | None = None


class RebaseConflictItem(BaseModel):
    taskId: str
    field: str
    baseValue: Any
    currentValue: Any
    proposalValue: Any


class RebasePreviewOut(BaseModel):
    proposalId: str
    baseVersion: str
    currentVersion: str
    autoApplicable: list[RebaseAutoApplicableItem]
    conflicts: list[RebaseConflictItem]


@router.get("/goals/{goalId}/timeline", response_model=GoalTimelineOut)
def get_goal_timeline(
    goalId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GoalTimelineOut:
    with session_scope(request.app.state.session_factory) as session:
        goal = load_owned_goal(session, goalId, user)
        data = build_timeline_frames(session, goal, user)
        return GoalTimelineOut.model_validate(data)


@router.get("/goals/{goalId}/timeline/{revision}", response_model=TimelineSnapshotOut)
def get_goal_timeline_snapshot(
    goalId: str,
    revision: int,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> TimelineSnapshotOut:
    with session_scope(request.app.state.session_factory) as session:
        goal = load_owned_goal(session, goalId, user)
        snapshot = reconstruct_snapshot(session, goal, user, revision)
        return TimelineSnapshotOut.model_validate(snapshot)


@router.post(
    "/goals/{goalId}/timeline/{revision}/rollback-proposal",
    status_code=201,
    response_model=ProposalOut,
)
def post_goal_rollback_proposal(
    goalId: str,
    revision: int,
    request: Request,
    payload: RollbackProposalRequest | None = Body(default=None),
    user: User = Depends(require_user_with_csrf),
) -> ProposalOut:
    executor_owner = str(getattr(request.app.state, "executor_owner", uuid4()))
    with session_scope(request.app.state.session_factory) as session:
        goal = load_owned_goal(session, goalId, user)
        proposal = create_rollback_proposal(
            session,
            goal,
            user,
            revision,
            executor_owner=executor_owner,
            custom_reason=payload.reason if payload else None,
            custom_summary=payload.summary if payload else None,
        )
        return proposal_out(session, proposal, goal)


@router.get("/proposals/{proposalId}/rebase-preview", response_model=RebasePreviewOut)
def get_proposal_rebase_preview(
    proposalId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> RebasePreviewOut:
    with session_scope(request.app.state.session_factory) as session:
        proposal, goal = load_owned_proposal(session, proposalId, user)
        preview = build_rebase_preview(session, proposal, goal, user)
        return RebasePreviewOut.model_validate(preview)
