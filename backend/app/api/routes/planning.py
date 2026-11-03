"""Planning attempts (Contract §3.2, §5; runtime design 03 §3–§5).

Generation runs inside the same bounded HTTP request through a pluggable
provider (`app.services.providers`). The default is the deterministic local
planner, so the chain works without a model key; `MODEL_PROVIDER=openai`
enables any OpenAI-compatible endpoint. Provider failures fall back to the
deterministic planner (see `MODEL_OUTPUT_INVALID` only when even that fails).
Failure codes stay internal (no new public codes, I-03 pending).
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

from fastapi import APIRouter, Depends, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError

from app.api.deps import require_user_with_csrf
from app.core.config import Settings
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import Goal, PlanningAttempt, Proposal, User
from app.schemas.proposals import (
    AttemptFailure,
    AttemptMode,
    AttemptStatus,
    GenerationAttemptOut,
    PlanningAttemptRequest,
)
from app.services.planning import capture_source
from app.services.providers import generate_plan

router = APIRouter(prefix="/goals/{goalId}/planning-attempts", tags=["planning"])

NOT_FOUND = "The goal or attempt does not exist."
CONFLICT = "The same clientRequestId was used with a different request."


def _fingerprint(mode: str, client_request_id: str, intent: str | None) -> str:
    payload = {"clientRequestId": client_request_id, "intent": intent or "", "mode": mode}
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _owner(request: Request) -> str:
    return request.app.state.executor_owner


def _attempt_out(
    session, attempt: PlanningAttempt, goal: Goal
) -> GenerationAttemptOut:
    proposal = session.execute(
        select(Proposal).where(Proposal.attempt_id == attempt.id)
    ).scalar_one_or_none()
    return GenerationAttemptOut(
        attemptId=attempt.public_id,
        goalId=goal.public_id,
        clientRequestId=attempt.client_request_id,
        mode=cast(AttemptMode, attempt.mode),
        status=cast(AttemptStatus, attempt.status),
        proposalId=proposal.public_id if proposal is not None else None,
        startedAt=attempt.started_at,
        deadlineAt=attempt.deadline_at,
        finishedAt=attempt.finished_at,
        failure=(
            AttemptFailure(code=attempt.failure_code, message=attempt.failure_message or "")
            if attempt.failure_code
            else None
        ),
    )


def _converge(session, attempt: PlanningAttempt, settings: Settings) -> None:
    """Close a stale RUNNING attempt without rerunning generation (03 §3.3)."""

    if attempt.status != "RUNNING":
        return
    now = datetime.now(UTC)
    if attempt.cancel_requested_at is not None:
        session.execute(
            update(PlanningAttempt)
            .where(PlanningAttempt.id == attempt.id, PlanningAttempt.status == "RUNNING")
            .values(status="CANCELLED", finished_at=now)
        )
    elif now >= attempt.deadline_at:
        session.execute(
            update(PlanningAttempt)
            .where(PlanningAttempt.id == attempt.id, PlanningAttempt.status == "RUNNING")
            .values(status="TIMED_OUT", finished_at=now)
        )
    elif attempt.lease_expires_at < now:
        taken = session.execute(
            update(PlanningAttempt)
            .where(
                PlanningAttempt.id == attempt.id,
                PlanningAttempt.status == "RUNNING",
                PlanningAttempt.lease_expires_at < now,
            )
            .values(
                executor_owner=uuid4(),
                executor_epoch=PlanningAttempt.executor_epoch + 1,
                lease_expires_at=now + timedelta(seconds=settings.attempt_lease_seconds),
            )
        ).rowcount
        if taken == 1:
            session.execute(
                update(PlanningAttempt)
                .where(PlanningAttempt.id == attempt.id, PlanningAttempt.status == "RUNNING")
                .values(
                    status="FAILED",
                    failure_code="INTERRUPTED",
                    failure_message="Generation was interrupted before it finished.",
                    finished_at=now,
                )
            )
    session.commit()
    session.refresh(attempt)


def _load_goal(session, goal_public_id: str, user: User) -> Goal:
    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user.id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return goal


def _load_attempt(session, goal: Goal, attempt_public_id: str) -> PlanningAttempt:
    attempt = session.execute(
        select(PlanningAttempt).where(
            PlanningAttempt.public_id == attempt_public_id,
            PlanningAttempt.goal_id == goal.id,
            PlanningAttempt.user_id == goal.user_id,
        )
    ).scalar_one_or_none()
    if attempt is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return attempt


def _find_by_request_id(session, goal: Goal, client_request_id: str) -> PlanningAttempt | None:
    return session.execute(
        select(PlanningAttempt).where(
            PlanningAttempt.goal_id == goal.id,
            PlanningAttempt.client_request_id == client_request_id,
        )
    ).scalar_one_or_none()


def _attempt_response(out: GenerationAttemptOut, status_code: int) -> JSONResponse:
    return JSONResponse(status_code=status_code, content=jsonable_encoder(out))


@router.post("", status_code=201, response_model=GenerationAttemptOut)
def create_attempt(
    goalId: str,
    payload: PlanningAttemptRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
):
    settings: Settings = request.app.state.settings
    factory = request.app.state.session_factory
    client_request_id = str(payload.clientRequestId)
    fingerprint = _fingerprint(payload.mode, client_request_id, payload.intent)

    with session_scope(factory) as session:
        goal = _load_goal(session, goalId, user)

        existing = _find_by_request_id(session, goal, client_request_id)
        if existing is not None:
            if existing.request_fingerprint != fingerprint:
                raise ApiError(409, "GENERATION_REQUEST_CONFLICT", CONFLICT)
            _converge(session, existing, settings)
            return _attempt_response(_attempt_out(session, existing, goal), 200)

        now = datetime.now(UTC)
        deadline = now + timedelta(seconds=settings.planning_deadline_seconds)
        attempt = PlanningAttempt(
            user_id=user.id,
            goal_id=goal.id,
            client_request_id=client_request_id,
            request_fingerprint=fingerprint,
            mode=payload.mode,
            status="RUNNING",
            source_version=goal.revision,
            started_at=now,
            deadline_at=deadline,
            executor_owner=_owner(request),
            executor_epoch=1,
            lease_expires_at=min(
                now + timedelta(seconds=settings.attempt_lease_seconds), deadline
            ),
        )
        session.add(attempt)
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            existing = _find_by_request_id(session, goal, client_request_id)
            if existing is None or existing.request_fingerprint != fingerprint:
                raise ApiError(409, "GENERATION_REQUEST_CONFLICT", CONFLICT) from None
            _converge(session, existing, settings)
            return _attempt_response(_attempt_out(session, existing, goal), 200)
        session.refresh(attempt)

        # Pluggable provider (mock/deterministic by default) with fallback.
        snapshot = capture_source(session, goal)
        snapshot["capturedAt"] = now.isoformat()
        try:
            commands, diffs, provider_name = generate_plan(settings, goal, snapshot)
        except ApiError:
            session.execute(
                update(PlanningAttempt)
                .where(PlanningAttempt.id == attempt.id, PlanningAttempt.status == "RUNNING")
                .values(
                    status="FAILED",
                    failure_code="MODEL_OUTPUT_INVALID",
                    failure_message="Planner output failed structural validation.",
                    finished_at=datetime.now(UTC),
                )
            )
            session.commit()
            raise ApiError(
                502,
                "MODEL_OUTPUT_INVALID",
                "Planner output failed structural validation.",
                details={"attemptId": attempt.public_id},
            ) from None
        attempt_public_id = attempt.public_id

        saved = cast(Any, session.execute(
            update(PlanningAttempt)
            .where(
                PlanningAttempt.id == attempt.id,
                PlanningAttempt.status == "RUNNING",
                PlanningAttempt.cancel_requested_at.is_(None),
                PlanningAttempt.executor_owner == _owner(request),
                PlanningAttempt.executor_epoch == 1,
                PlanningAttempt.deadline_at > datetime.now(UTC),
                text("EXISTS (SELECT 1 FROM goals WHERE id = :goal_id AND revision = :rev)").bindparams(
                    goal_id=goal.id, rev=attempt.source_version
                ),
            )
            .values(status="PENDING_REVIEW", finished_at=datetime.now(UTC))
        )).rowcount

        if saved != 1:
            session.rollback()
            fresh = _load_attempt(session, goal, attempt_public_id)
            _converge(session, fresh, settings)
            if fresh.status == "TIMED_OUT":
                raise ApiError(504, "GENERATION_TIMED_OUT", "Generation timed out.")
            return _attempt_response(_attempt_out(session, fresh, goal), 200)

        proposal = Proposal(
            user_id=user.id,
            goal_id=goal.id,
            attempt_id=attempt.id,
            mode=payload.mode,
            status="PENDING_REVIEW",
            proposal_revision=1,
            source_version=attempt.source_version,
            source_captured_at=now,
            source_snapshot=snapshot,
            commands=commands,
            diffs=diffs,
            summary=f"Planner output via provider={provider_name}.",
        )
        session.add(proposal)
        session.commit()
        session.refresh(attempt)
        return _attempt_out(session, attempt, goal)


@router.get("", response_model=GenerationAttemptOut)
def find_attempt(
    goalId: str,
    clientRequestId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GenerationAttemptOut:
    settings: Settings = request.app.state.settings
    with session_scope(request.app.state.session_factory) as session:
        goal = _load_goal(session, goalId, user)
        attempt = _find_by_request_id(session, goal, clientRequestId)
        if attempt is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        _converge(session, attempt, settings)
        return _attempt_out(session, attempt, goal)


@router.get("/{attemptId}", response_model=GenerationAttemptOut)
def get_attempt(
    goalId: str,
    attemptId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GenerationAttemptOut:
    settings: Settings = request.app.state.settings
    with session_scope(request.app.state.session_factory) as session:
        goal = _load_goal(session, goalId, user)
        attempt = _load_attempt(session, goal, attemptId)
        _converge(session, attempt, settings)
        return _attempt_out(session, attempt, goal)


@router.post("/{attemptId}/cancel", status_code=202, response_model=GenerationAttemptOut)
def cancel_attempt(
    goalId: str,
    attemptId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> GenerationAttemptOut:
    settings: Settings = request.app.state.settings
    with session_scope(request.app.state.session_factory) as session:
        goal = _load_goal(session, goalId, user)
        attempt = _load_attempt(session, goal, attemptId)
        now = datetime.now(UTC)
        session.execute(
            update(PlanningAttempt)
            .where(
                PlanningAttempt.id == attempt.id,
                PlanningAttempt.status == "RUNNING",
                PlanningAttempt.cancel_requested_at.is_(None),
            )
            .values(cancel_requested_at=now)
        )
        session.commit()
        session.refresh(attempt)
        _converge(session, attempt, settings)
        return _attempt_out(session, attempt, goal)
