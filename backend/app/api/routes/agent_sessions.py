"""Agent session resources (R12, minimal).

Create / list / read-with-transcript / append-message only. No streaming and
no model call: an `ASSISTANT` message is written by the caller as a
deterministic stub through the same append endpoint (D-2026-11-04-46).

Ownership follows `agent_sessions.user_id`; a session or message owned by
another account is reported as `404 RESOURCE_NOT_FOUND`. Appends require
`Idempotency-Key`, assign `sequenceNo` on the server and hold a row lock on the
session so concurrent appends cannot reuse a sequence.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import AgentMessage, AgentSession, Goal, User
from app.schemas.agent_sessions import (
    AgentMessageCreateRequest,
    AgentMessageCreateResponse,
    AgentMessageOut,
    AgentSessionCreateRequest,
    AgentSessionDetail,
    AgentSessionListResponse,
    AgentSessionOut,
    MessageRole,
)

router = APIRouter(prefix="/agent-sessions", tags=["agent-sessions"])

NOT_FOUND = "The agent session does not exist."
IDEMPOTENCY_KEY_REUSED = "This Idempotency-Key was already used with a different request body."
SESSION_CLOSED = "The agent session is closed."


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


def _owned_session(session, session_public_id: str, user: User) -> AgentSession:
    row = session.execute(
        select(AgentSession).where(
            AgentSession.public_id == session_public_id, AgentSession.user_id == user.id
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", NOT_FOUND)
    return row


def _goal_public_ids(session, rows: list[AgentSession]) -> dict[int, str]:
    ids = {row.goal_id for row in rows if row.goal_id is not None}
    if not ids:
        return {}
    return dict(
        session.execute(
            select(Goal.id, Goal.public_id).where(Goal.id.in_(ids))
        ).all()
    )


def _session_out(row: AgentSession, goal_public_id: str | None) -> AgentSessionOut:
    return AgentSessionOut(
        sessionId=row.public_id,
        goalId=goal_public_id,
        title=row.title,
        status=cast("Literal['ACTIVE', 'CLOSED']", row.status),
        startedAt=row.started_at,
        lastActivityAt=row.last_activity_at,
        createdAt=row.created_at,
    )


def _message_out(message: AgentMessage, session_public_id: str) -> AgentMessageOut:
    return AgentMessageOut(
        messageId=message.public_id,
        sessionId=session_public_id,
        role=cast("MessageRole", message.role),
        content=message.content,
        sequenceNo=message.sequence_no,
        payload=message.payload,
        createdAt=message.created_at,
    )


def _fingerprint(session_public_id: str, payload: AgentMessageCreateRequest) -> str:
    body = {
        "sessionId": session_public_id,
        "role": payload.role,
        "content": payload.content,
    }
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


@router.post("", status_code=201, response_model=AgentSessionOut)
def create_agent_session(
    payload: AgentSessionCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> AgentSessionOut:
    with session_scope(request.app.state.session_factory) as session:
        goal_public_id = None
        goal_id = None
        if payload.goalId is not None:
            goal = session.execute(
                select(Goal).where(Goal.public_id == payload.goalId, Goal.user_id == user.id)
            ).scalar_one_or_none()
            if goal is None:
                raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
            goal_id = goal.id
            goal_public_id = goal.public_id

        row = AgentSession(user_id=user.id, goal_id=goal_id, title=payload.title)
        session.add(row)
        session.commit()
        session.refresh(row)
        return _session_out(row, goal_public_id)


@router.get("", response_model=AgentSessionListResponse)
def list_agent_sessions(
    request: Request,
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(require_user),
) -> AgentSessionListResponse:
    with session_scope(request.app.state.session_factory) as session:
        base = select(AgentSession).where(AgentSession.user_id == user.id)
        total = session.execute(
            select(func.count()).select_from(AgentSession).where(AgentSession.user_id == user.id)
        ).scalar_one()
        rows = list(
            session.execute(
                base.order_by(AgentSession.last_activity_at.desc(), AgentSession.id.desc())
                .limit(limit)
                .offset(offset)
            ).scalars()
        )
        goals = _goal_public_ids(session, rows)
        return AgentSessionListResponse(
            items=[
                _session_out(
                    row, goals.get(row.goal_id) if row.goal_id is not None else None
                )
                for row in rows
            ],
            total=total,
            limit=limit,
            offset=offset,
        )


@router.get("/{sessionId}", response_model=AgentSessionDetail)
def get_agent_session(
    sessionId: str,
    request: Request,
    user: User = Depends(require_user),
) -> AgentSessionDetail:
    with session_scope(request.app.state.session_factory) as session:
        row = _owned_session(session, sessionId, user)
        goal_public_id = (
            session.execute(
                select(Goal.public_id).where(Goal.id == row.goal_id)
            ).scalar_one()
            if row.goal_id is not None
            else None
        )
        messages = session.execute(
            select(AgentMessage)
            .where(AgentMessage.session_id == row.id)
            .order_by(AgentMessage.sequence_no.asc())
        ).scalars().all()
        base = _session_out(row, goal_public_id)
        return AgentSessionDetail(
            **base.model_dump(),
            messages=[_message_out(message, row.public_id) for message in messages],
        )


@router.post(
    "/{sessionId}/messages",
    status_code=201,
    response_model=AgentMessageCreateResponse,
)
def append_agent_message(
    sessionId: str,
    payload: AgentMessageCreateRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
):
    key = _idempotency_key(idempotency_key)
    fingerprint = _fingerprint(sessionId, payload)
    now = datetime.now(UTC)

    with session_scope(request.app.state.session_factory) as session:
        row = _owned_session(session, sessionId, user)

        existing = session.execute(
            select(AgentMessage).where(
                AgentMessage.session_id == row.id,
                AgentMessage.idempotency_key == key,
            )
        ).scalar_one_or_none()
        if existing is not None:
            if existing.request_fingerprint != fingerprint:
                raise ApiError(409, "IDEMPOTENCY_KEY_REUSED", IDEMPOTENCY_KEY_REUSED)
            return _replay(existing, row)

        # Serialize appends on the session row so `sequence_no` stays dense and
        # unique under concurrent requests.
        locked = session.execute(
            select(AgentSession)
            .where(AgentSession.id == row.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one()
        if locked.status != "ACTIVE":
            raise ApiError(409, "SESSION_CLOSED", SESSION_CLOSED)

        next_sequence = session.execute(
            select(func.coalesce(func.max(AgentMessage.sequence_no), 0) + 1).where(
                AgentMessage.session_id == locked.id
            )
        ).scalar_one()

        message = AgentMessage(
            session_id=locked.id,
            user_id=user.id,
            role=payload.role,
            content=payload.content,
            sequence_no=next_sequence,
            idempotency_key=key,
            request_fingerprint=fingerprint,
        )
        session.add(message)
        try:
            session.flush()
        except IntegrityError:
            session.rollback()
            replay_row = session.execute(
                select(AgentMessage).where(
                    AgentMessage.session_id == row.id,
                    AgentMessage.idempotency_key == key,
                )
            ).scalar_one_or_none()
            if replay_row is not None:
                if replay_row.request_fingerprint != fingerprint:
                    raise ApiError(
                        409, "IDEMPOTENCY_KEY_REUSED", IDEMPOTENCY_KEY_REUSED
                    ) from None
                return _replay(replay_row, row)
            raise ApiError(
                409,
                "SEQUENCE_CONFLICT",
                "The message sequence changed; retry the append.",
            ) from None

        locked.last_activity_at = now
        session.commit()
        session.refresh(message)

        return JSONResponse(
            status_code=201,
            content=jsonable_encoder(
                AgentMessageCreateResponse(
                    message=_message_out(message, locked.public_id),
                    replayed=False,
                )
            ),
        )


def _replay(message: AgentMessage, row: AgentSession) -> JSONResponse:
    return JSONResponse(
        status_code=200,
        content=jsonable_encoder(
            AgentMessageCreateResponse(
                message=_message_out(message, row.public_id),
                replayed=True,
            )
        ),
    )
