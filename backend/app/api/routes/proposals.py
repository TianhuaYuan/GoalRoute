"""Proposal read/edit/reject (Contract §3.3–§3.5, §5).

Edits replace the whole command list, increment `proposalRevision` and let the
server rebuild the diffs. No formal goal/stage/task row is written here.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal, cast

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select, update

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import (
    ConfirmationExecution,
    Goal,
    PlanningAttempt,
    Proposal,
    User,
)
from app.schemas.proposals import (
    ConfirmationSummary,
    ProposalDiff,
    ProposalOut,
    ProposalRejectRequest,
    ProposalUpdateRequest,
)
from app.services.planning import evaluate_commands, normalize_commands

router = APIRouter(prefix="/proposals", tags=["proposals"])

NOT_FOUND = "The proposal does not exist."
REVISION_CONFLICT = "The proposal revision does not match the stored draft."
NOT_PENDING = "Only a pending proposal can be changed."


def _source_version(revision: int) -> str:
    return f"sv-{revision}"


def proposal_out(session, proposal: Proposal, goal: Goal) -> ProposalOut:
    confirmation = None
    if proposal.status == "APPLIED":
        execution = session.execute(
            select(ConfirmationExecution).where(
                ConfirmationExecution.proposal_id == proposal.id,
                ConfirmationExecution.status == "SUCCEEDED",
            )
        ).scalar_one_or_none()
        if execution is not None:
            confirmation = ConfirmationSummary(
                confirmationId=execution.public_id,
                status="APPLIED" if execution.readback else "RESULT_PENDING_CHECK",
            )
    attempt_public_id = session.execute(
        select(PlanningAttempt.public_id).where(PlanningAttempt.id == proposal.attempt_id)
    ).scalar_one()
    return ProposalOut(
        proposalId=proposal.public_id,
        attemptId=attempt_public_id,
        goalId=goal.public_id,
        mode=cast(Literal["INITIAL", "ADJUSTMENT"], proposal.mode),
        status=cast(Literal["PENDING_REVIEW", "APPLIED", "REJECTED"], proposal.status),
        proposalRevision=proposal.proposal_revision,
        sourceVersion=_source_version(proposal.source_version),
        sourceCapturedAt=proposal.source_captured_at,
        summary=proposal.summary,
        diffs=cast(list[ProposalDiff], proposal.diffs),
        isStale=goal.revision != proposal.source_version,
        createdAt=proposal.created_at,
        updatedAt=proposal.updated_at,
        rejectionReason=proposal.rejection_reason,
        decidedAt=proposal.decided_at,
        confirmation=confirmation,
    )


def load_proposal(session, proposal_public_id: str, user: User) -> tuple[Proposal, Goal]:
    proposal = session.execute(
        select(Proposal).where(
            Proposal.public_id == proposal_public_id, Proposal.user_id == user.id
        )
    ).scalar_one_or_none()
    if proposal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    goal = session.execute(
        select(Goal).where(Goal.id == proposal.goal_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        # Defense in depth: a proposal must never expose another account's goal
        # even if its goal_id were corrupted.
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return proposal, goal


@router.get("/{proposalId}", response_model=ProposalOut)
def get_proposal(
    proposalId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ProposalOut:
    with session_scope(request.app.state.session_factory) as session:
        proposal, goal = load_proposal(session, proposalId, user)
        return proposal_out(session, proposal, goal)


@router.put("/{proposalId}", response_model=ProposalOut)
def update_proposal(
    proposalId: str,
    payload: ProposalUpdateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ProposalOut:
    with session_scope(request.app.state.session_factory) as session:
        proposal, goal = load_proposal(session, proposalId, user)
        if proposal.proposal_revision != payload.proposalRevision:
            raise ApiError(409, "PROPOSAL_REVISION_CONFLICT", REVISION_CONFLICT)
        if proposal.status != "PENDING_REVIEW":
            raise ApiError(409, "PROPOSAL_NOT_PENDING", NOT_PENDING)

        commands = normalize_commands(payload.commands)
        diffs = evaluate_commands(commands, proposal.source_snapshot)

        updated = cast(
            Any,
            session.execute(
                update(Proposal)
                .where(
                    Proposal.id == proposal.id,
                    Proposal.status == "PENDING_REVIEW",
                    Proposal.proposal_revision == payload.proposalRevision,
                )
                .values(
                    commands=commands,
                    diffs=diffs,
                    summary=payload.summary,
                    proposal_revision=payload.proposalRevision + 1,
                    updated_at=datetime.now(UTC),
                )
            ),
        ).rowcount
        session.commit()
        if updated != 1:
            raise ApiError(409, "PROPOSAL_REVISION_CONFLICT", REVISION_CONFLICT)
        session.refresh(proposal)
        return proposal_out(session, proposal, goal)


@router.post("/{proposalId}/reject", response_model=ProposalOut)
def reject_proposal(
    proposalId: str,
    payload: ProposalRejectRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ProposalOut:
    with session_scope(request.app.state.session_factory) as session:
        proposal, goal = load_proposal(session, proposalId, user)
        if proposal.proposal_revision != payload.proposalRevision:
            raise ApiError(409, "PROPOSAL_REVISION_CONFLICT", REVISION_CONFLICT)
        if proposal.status != "PENDING_REVIEW":
            raise ApiError(409, "PROPOSAL_NOT_PENDING", NOT_PENDING)

        now = datetime.now(UTC)
        updated = cast(
            Any,
            session.execute(
                update(Proposal)
                .where(
                    Proposal.id == proposal.id,
                    Proposal.status == "PENDING_REVIEW",
                    Proposal.proposal_revision == payload.proposalRevision,
                )
                .values(
                    status="REJECTED",
                    rejection_reason=payload.reason,
                    decided_at=now,
                    updated_at=now,
                )
            ),
        ).rowcount
        session.commit()
        if updated != 1:
            raise ApiError(409, "PROPOSAL_NOT_PENDING", NOT_PENDING)
        session.refresh(proposal)
        return proposal_out(session, proposal, goal)
