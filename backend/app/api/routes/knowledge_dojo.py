"""B6 NotebookLM Knowledge Dojo API routes (Contract §8.1).

Mounted under ``/api/v1``:
- ``POST /api/v1/dojo/goals/{goalId}/synthesize``
- ``POST /api/v1/dojo/goals/{goalId}/ask``
- ``POST /api/v1/dojo/quiz/save-sm2``

All endpoints enforce session authentication + CSRF double-submit protection
via ``require_user_with_csrf`` and strict cross-user ``404 RESOURCE_NOT_FOUND``
isolation.
"""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends, Request

from app.api.deps import require_user_with_csrf
from app.core.db import session_scope
from app.models.entities import User
from app.services.knowledge_dojo import (
    DojoAskRequest,
    DojoAskResponse,
    DojoSaveSm2Request,
    DojoSaveSm2Response,
    DojoSynthesizeRequest,
    DojoSynthesizeResponse,
    ask_knowledge_dojo,
    save_dojo_quiz_to_sm2,
    synthesize_knowledge_dojo,
)

router = APIRouter(prefix="/dojo", tags=["dojo"])


@router.post(
    "/goals/{goalId}/synthesize",
    response_model=DojoSynthesizeResponse,
    operation_id="synthesizeDojoStudio",
)
def synthesize_dojo_route(
    goalId: str,
    request: Request,
    payload: DojoSynthesizeRequest = Body(default_factory=DojoSynthesizeRequest),
    user: User = Depends(require_user_with_csrf),
) -> DojoSynthesizeResponse:
    """Synthesize concept map, dual-host Chinese podcast script, and Feynman quiz."""
    with session_scope(request.app.state.session_factory) as session:
        return synthesize_knowledge_dojo(
            session,
            goal_public_id=goalId,
            user=user,
            payload=payload,
        )


@router.post(
    "/goals/{goalId}/ask",
    response_model=DojoAskResponse,
    operation_id="askDojoQuestion",
)
def ask_dojo_route(
    goalId: str,
    payload: DojoAskRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> DojoAskResponse:
    """Answer a question grounded strictly in goal tasks, logs, and pasted sourceText."""
    with session_scope(request.app.state.session_factory) as session:
        return ask_knowledge_dojo(
            session,
            goal_public_id=goalId,
            user=user,
            payload=payload,
        )


@router.post(
    "/quiz/save-sm2",
    response_model=DojoSaveSm2Response,
    operation_id="saveDojoQuizToSm2",
)
def save_dojo_sm2_route(
    payload: DojoSaveSm2Request,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> DojoSaveSm2Response:
    """Persist quiz/flashcard items into ``review_cards`` with idempotent deduplication."""
    with session_scope(request.app.state.session_factory) as session:
        return save_dojo_quiz_to_sm2(
            session,
            user=user,
            payload=payload,
        )
