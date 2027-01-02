"""Confirm Apply routes (Contract §5.1, §5.2; GoalRoute 2.0 §3.6 telemetry).

The POST endpoint is the only path that writes formal goal/stage/task rows.
The original POST and key-based GET require an Idempotency-Key header (a UUID).
Responses remain backwards-compatible and attach an optional read-only
``telemetry`` object (``idempotencyMs``, ``lockAndCasMs``, ``auditMs``,
``readbackMs``, ``versionBefore``, ``versionAfter``, ``replayed``).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import select

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import ConfirmationExecution, Proposal, User
from app.schemas.proposals import ConfirmRequest
from app.services.confirm import get_confirmation, run_confirmation

router = APIRouter(prefix="/proposals", tags=["confirmation"])

NOT_FOUND = "The proposal or confirmation does not exist."


def _ensure_telemetry(body: dict[str, Any]) -> dict[str, Any]:
    """Ensure confirm responses carry the read-only camelCase telemetry block."""
    telemetry = body.get("telemetry")
    if isinstance(telemetry, dict):
        return body
    enriched = dict(body)
    enriched["telemetry"] = {
        "idempotencyMs": 0,
        "lockAndCasMs": 0,
        "auditMs": 0,
        "readbackMs": 0,
        "versionBefore": body.get("sourceVersion"),
        "versionAfter": body.get("currentVersion"),
        "replayed": bool(body.get("replayed", False)),
    }
    return enriched


def _idempotency_key(raw: str | None) -> str:
    if not raw:
        raise ApiError(
            400, "MISSING_IDEMPOTENCY_KEY", "The Idempotency-Key header is required."
        )
    try:
        return str(UUID(raw))
    except ValueError:
        raise ApiError(
            400, "MALFORMED_REQUEST", "The Idempotency-Key header must be a UUID."
        ) from None


def _owned_proposal(session, proposal_public_id: str, user: User) -> Proposal:
    proposal = session.execute(
        select(Proposal).where(
            Proposal.public_id == proposal_public_id, Proposal.user_id == user.id
        )
    ).scalar_one_or_none()
    if proposal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return proposal


@router.post("/{proposalId}/confirm", status_code=200)
def confirm_proposal(
    proposalId: str,
    payload: ConfirmRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(require_user_with_csrf),
) -> JSONResponse:
    key = _idempotency_key(idempotency_key)
    status_code, body = run_confirmation(
        factory=request.app.state.session_factory,
        settings=request.app.state.settings,
        user=user,
        proposal_public_id=proposalId,
        payload=payload,
        key=key,
    )
    return JSONResponse(status_code=status_code, content=jsonable_encoder(_ensure_telemetry(body)))


@router.get("/{proposalId}/confirmation", status_code=200)
def read_confirmation(
    proposalId: str,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(require_user_with_csrf),
) -> JSONResponse:
    key = _idempotency_key(idempotency_key)
    with session_scope(request.app.state.session_factory) as session:
        proposal = _owned_proposal(session, proposalId, user)
        row = session.execute(
            select(ConfirmationExecution).where(
                ConfirmationExecution.user_id == user.id,
                ConfirmationExecution.proposal_id == proposal.id,
                ConfirmationExecution.operation == "CONFIRM",
                ConfirmationExecution.idempotency_key == key,
            )
        ).scalar_one_or_none()
        if row is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
        execution_id = row.id

    status_code, body = get_confirmation(
        factory=request.app.state.session_factory,
        settings=request.app.state.settings,
        execution_id=execution_id,
    )
    return JSONResponse(status_code=status_code, content=jsonable_encoder(_ensure_telemetry(body)))


@router.get('/{proposalId}/confirmations/{confirmationId}', status_code=200)
def read_confirmation_by_id(
    proposalId: str,
    confirmationId: str,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> JSONResponse:
    """Recheck an owned, committed confirmation without resubmitting it."""
    with session_scope(request.app.state.session_factory) as session:
        proposal = _owned_proposal(session, proposalId, user)
        row = session.execute(
            select(ConfirmationExecution).where(
                ConfirmationExecution.public_id == confirmationId,
                ConfirmationExecution.user_id == user.id,
                ConfirmationExecution.proposal_id == proposal.id,
                ConfirmationExecution.operation == 'CONFIRM',
                ConfirmationExecution.status == 'SUCCEEDED',
            )
        ).scalar_one_or_none()
        if row is None:
            raise ApiError(404, 'RESOURCE_NOT_FOUND', NOT_FOUND)
        execution_id = row.id
    status_code, body = get_confirmation(request.app.state.session_factory, request.app.state.settings, execution_id)
    return JSONResponse(status_code=status_code, content=jsonable_encoder(_ensure_telemetry(body)))
