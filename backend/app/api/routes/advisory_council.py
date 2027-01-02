"""B7 4-Expert Advisory Council API routes (Contract §8.2).

Mounted under ``/api/v1``:
- ``POST /api/v1/council/deliberate`` (read-only 4-expert 2-round deliberation)
- ``POST /api/v1/council/to-proposal`` (201 Created standard ``ProposalOut``,
  ``status="PENDING_REVIEW"``, strictly locking ``COMPLETED -> KEEP``)

All endpoints enforce session authentication + CSRF double-submit protection
via ``require_user_with_csrf`` and strict cross-user ``404 RESOURCE_NOT_FOUND``
isolation.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.schemas.proposals import ProposalOut
from app.services.advisory_council import (
    CouncilDeliberateRequest,
    CouncilDeliberateResponse,
    CouncilToProposalRequest,
    convert_council_to_proposal,
    deliberate_council,
)

router = APIRouter(prefix="/council", tags=["council"])


@router.post(
    "/deliberate",
    response_model=CouncilDeliberateResponse,
    operation_id="deliberateAdvisoryCouncil",
)
def deliberate_council_route(
    payload: CouncilDeliberateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> CouncilDeliberateResponse:
    """Run a 2-round 4-expert deliberation grounded in live user goals and workload."""
    with session_scope(request.app.state.session_factory) as session:
        return deliberate_council(
            session,
            user=user,
            payload=payload,
        )


@router.post(
    "/to-proposal",
    status_code=201,
    response_model=ProposalOut,
    operation_id="convertCouncilToProposal",
)
def council_to_proposal_route(
    payload: CouncilToProposalRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> ProposalOut:
    """Convert council consensus action items into a PENDING_REVIEW Proposal."""
    executor_owner = getattr(request.app.state, "executor_owner", None)
    with session_scope(request.app.state.session_factory) as session:
        return convert_council_to_proposal(
            session,
            user=user,
            payload=payload,
            executor_owner=executor_owner,
        )
