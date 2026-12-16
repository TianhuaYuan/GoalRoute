"""Agent session resources (R12, minimal).

Create / list / read / append and generate a reply to the latest user message.
Replies read the current goal snapshot and never modify business tasks.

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
from uuid import NAMESPACE_URL, UUID, uuid5
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.timezone import USER_TIMEZONE
from app.models.entities import (
    AgentMessage,
    AgentSession,
    ExecutionLog,
    Goal,
    GoalAudit,
    Task,
    User,
)
from app.schemas.agent_sessions import (
    AgentMessageCreateRequest,
    AgentMessageCreateResponse,
    AgentMessageOut,
    AgentSessionCreateRequest,
    AgentSessionDetail,
    AgentSessionListResponse,
    AgentSessionOut,
    AgentSessionRenameRequest,
    MessageRole,
)
from app.services.chat import is_simulated, reply
from app.services.model_settings import runtime_settings
from app.services.observations import due_soon_window, goal_observations, goal_overview
from app.services.planning import capture_source
from app.services.providers import ProviderError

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
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> AgentSessionOut:
    key = _idempotency_key(idempotency_key) if idempotency_key is not None else None
    fingerprint = hashlib.sha256(json.dumps(payload.model_dump(), sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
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

        def existing_session() -> AgentSession | None:
            if key is None:
                return None
            return session.execute(select(AgentSession).where(
                AgentSession.user_id == user.id, AgentSession.create_idempotency_key == key,
            )).scalar_one_or_none()

        def replay(row: AgentSession) -> AgentSessionOut:
            if row.create_request_fingerprint != fingerprint:
                raise ApiError(409, "IDEMPOTENCY_KEY_REUSED", IDEMPOTENCY_KEY_REUSED)
            return _session_out(row, goal_public_id)

        existing = existing_session()
        if existing is not None:
            return replay(existing)
        row = AgentSession(user_id=user.id, goal_id=goal_id, title=payload.title,
                           create_idempotency_key=key, create_request_fingerprint=fingerprint if key else None)
        session.add(row)
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            existing = existing_session()
            if existing is not None:
                return replay(existing)
            raise
        session.refresh(row)
        return _session_out(row, goal_public_id)


@router.get("", response_model=AgentSessionListResponse)
def list_agent_sessions(
    request: Request,
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    goalId: str | None = Query(default=None),
    scope: Literal["general"] | None = Query(default=None),
    search: str | None = Query(default=None, max_length=200),
    user: User = Depends(require_user),
) -> AgentSessionListResponse:
    with session_scope(request.app.state.session_factory) as session:
        conditions = [AgentSession.user_id == user.id]
        if goalId is not None and scope is not None:
            raise ApiError(400, "INVALID_SCOPE", "Choose either a goal or general sessions.")
        if scope == "general":
            conditions.append(AgentSession.goal_id.is_(None))
        if goalId is not None:
            goal = session.execute(
                select(Goal).where(Goal.public_id == goalId, Goal.user_id == user.id)
            ).scalar_one_or_none()
            if goal is None:
                raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
            conditions.append(AgentSession.goal_id == goal.id)
        if search and search.strip():
            conditions.append(AgentSession.title.icontains(search.strip(), autoescape=True))
        base = select(AgentSession).where(*conditions)
        total = session.execute(
            select(func.count()).select_from(AgentSession).where(*conditions)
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


@router.patch("/{sessionId}", response_model=AgentSessionOut)
def rename_agent_session(
    sessionId: str,
    payload: AgentSessionRenameRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> AgentSessionOut:
    with session_scope(request.app.state.session_factory) as session:
        row = _owned_session(session, sessionId, user)
        row.title = payload.title
        session.commit()
        session.refresh(row)
        goal_key = row.goal_id
        return _session_out(
            row,
            _goal_public_ids(session, [row]).get(goal_key) if goal_key is not None else None,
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
        # Reconstruct action outcomes from authoritative records, not client state.
        actions = [(message, (message.payload or {}).get("action")) for message in messages
                   if message.role == "ASSISTANT" and (message.payload or {}).get("generatedByServer") is True]
        created_goal_ids: set[str] = set()
        for message, action in actions:
            body = message.payload
            created = body.get('createdGoalId') if isinstance(body, dict) else None
            if (
                isinstance(action, dict)
                and action.get('type') == 'goal_creation'
                and isinstance(created, str)
            ):
                created_goal_ids.add(created)
        existing_goal_ids = set(session.execute(select(Goal.public_id).where(
            Goal.user_id == user.id, Goal.public_id.in_(created_goal_ids),
        )).scalars().all()) if created_goal_ids else set()
        log_keys = {action["idempotencyKey"] for _, action in actions
                    if isinstance(action, dict) and action.get("type") == "execution_log"
                    and isinstance(action.get("idempotencyKey"), str)}
        saved_logs = set(session.execute(
            select(ExecutionLog.idempotency_key, Task.public_id)
            .join(Task, Task.id == ExecutionLog.task_id)
            .where(ExecutionLog.user_id == user.id, ExecutionLog.goal_id == row.goal_id,
                   ExecutionLog.idempotency_key.in_(log_keys))
        ).all()) if log_keys else set()
        versions = {int(action["sourceVersion"][3:]) for _, action in actions
                    if isinstance(action, dict) and action.get("type") in ("task_status", "task_edit", "goal_edit")
                    and isinstance(action.get("sourceVersion"), str)
                    and action["sourceVersion"].startswith("sv-") and action["sourceVersion"][3:].isdigit()}
        audits = session.execute(select(GoalAudit).where(
            GoalAudit.user_id == user.id, GoalAudit.goal_id == row.goal_id,
            GoalAudit.entity_type.in_(["TASK", "GOAL"]), GoalAudit.actor == "USER",
            GoalAudit.source_version_before.in_(versions),
        )).scalars().all() if versions else []
        output_messages = []
        for message in messages:
            output = _message_out(message, row.public_id)
            payload = output.payload or {}
            action = payload.get("action") if payload.get("generatedByServer") is True else None
            if isinstance(action, dict):
                if action.get('type') == 'goal_creation' and isinstance(payload.get('createdGoalId'), str):
                    output.payload = {**payload, 'actionResult': 'goal_created' if payload['createdGoalId'] in existing_goal_ids else 'goal_unavailable'}
                elif action.get("type") == "reminder_window" and "after" in action:
                    if user.assistant_due_soon_days == action["after"]:
                        output.payload = {**payload, "actionResult": "current_value_matches"}
                    elif user.assistant_due_soon_days != action.get("before"):
                        output.payload = {**payload, "actionResult": "changed"}
                elif (action.get("type") == "execution_log" and isinstance(action.get("idempotencyKey"), str)
                    and isinstance(action.get("taskId"), str)
                    and (action["idempotencyKey"], action["taskId"]) in saved_logs):
                    output.payload = {**payload, "actionResult": "saved"}
                elif action.get("type") == "task_status" and any(
                    audit.entity_type == "TASK" and audit.entity_public_id == action.get("taskId")
                    and f"sv-{audit.source_version_before}" == action.get("sourceVersion")
                    and (audit.before_snapshot or {}).get("status") == action.get("before")
                    and (audit.after_snapshot or {}).get("status") == action.get("after")
                    for audit in audits
                ):
                    output.payload = {**payload, "actionResult": "updated"}
                elif action.get("type") == "task_edit" and any(
                    audit.entity_type == "TASK" and audit.entity_public_id == action.get("taskId")
                    and f"sv-{audit.source_version_before}" == action.get("sourceVersion")
                    and isinstance(action.get("field"), str)
                    and (audit.before_snapshot or {}).get(action["field"]) == action.get("before")
                    and (audit.after_snapshot or {}).get(action["field"]) == action.get("after")
                    for audit in audits
                ):
                    output.payload = {**payload, "actionResult": "updated"}
                elif action.get("type") == "goal_edit" and action.get("goalId") == goal_public_id and any(
                    audit.entity_type == "GOAL" and audit.entity_public_id == goal_public_id
                    and f"sv-{audit.source_version_before}" == action.get("sourceVersion")
                    and isinstance(action.get("field"), str)
                    and (audit.before_snapshot or {}).get(action["field"]) == action.get("before")
                    and (audit.after_snapshot or {}).get(action["field"]) == action.get("after")
                    for audit in audits
                ):
                    output.payload = {**payload, "actionResult": "updated"}
            output_messages.append(output)
        base = _session_out(row, goal_public_id)
        return AgentSessionDetail(
            **base.model_dump(),
            messages=output_messages,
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

        if locked.title is None and payload.role == "USER":
            title = " ".join(payload.content.split())
            if title:
                locked.title = title[:40]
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


def build_chat_context(session, user: User, goal: Goal | None, default_due_soon_days: int) -> dict:
    """The authorized snapshot a chat reply reads: clock, preferences, goal, plan and recent logs."""
    logs = session.execute(select(ExecutionLog, Task).join(
        Task, (Task.id == ExecutionLog.task_id) & (Task.goal_id == ExecutionLog.goal_id)
    ).where(
        ExecutionLog.goal_id == goal.id, ExecutionLog.user_id == user.id,
    ).order_by(ExecutionLog.recorded_at.desc(), ExecutionLog.id.desc()).limit(10)).all() if goal else []
    try:
        zone = ZoneInfo(user.timezone) if user.timezone else USER_TIMEZONE
    except (ZoneInfoNotFoundError, ValueError):
        zone = USER_TIMEZONE
    observed_at = datetime.now(UTC)
    today = observed_at.astimezone(zone).date()
    due_soon_days = due_soon_window(user, default_due_soon_days)
    context = {"today": today.isoformat(), "timezone": str(zone),
               "assistantPreferences": {"dueSoonDays": user.assistant_due_soon_days,
                                        "defaultDueSoonDays": default_due_soon_days},
               "goalOverview": {"generatedAt": observed_at.isoformat(), "items": goal_overview(session, user.id)},
               "goalObservations": {"generatedAt": observed_at.isoformat(), "today": today.isoformat(),
                                    "timezone": str(zone), "dueSoonDays": due_soon_days,
                                    "items": goal_observations(session, user.id, today, due_soon_days)},
               "goal": {"goalId": goal.public_id, "title": goal.title, "description": goal.description,
                        "category": goal.category, "priority": goal.priority,
                        "dueDate": goal.due_date.isoformat() if goal.due_date else None,
                        "weeklyAvailableMinutes": goal.weekly_available_minutes,
                        "completionCriteria": goal.completion_criteria} if goal else {},
               "plan": capture_source(session, goal) if goal else {},
               "recentExecutionLogs": [{"taskId": task.public_id, "taskTitle": task.title,
                                         "content": x.content, "blockedReason": x.blocked_reason,
                                         "actualMinutes": x.actual_minutes,
                                         "recordedAt": x.recorded_at.isoformat()} for x, task in logs]}
    return context


@router.post("/{sessionId}/messages/{messageId}/reply", response_model=AgentMessageCreateResponse)
def reply_to_message(
    sessionId: str, messageId: str, request: Request,
    user: User = Depends(require_user_with_csrf),
) -> AgentMessageCreateResponse:
    """Reply once per user message; failed model calls do not write a reply."""
    key = str(uuid5(NAMESPACE_URL, f"goalroute-chat:{sessionId}:{messageId}"))
    factory = request.app.state.session_factory
    with session_scope(factory) as session:
        row = _owned_session(session, sessionId, user)
        prior = session.execute(select(AgentMessage).where(
            AgentMessage.session_id == row.id, AgentMessage.idempotency_key == key,
        )).scalar_one_or_none()
        if prior is not None:
            if prior.role != "ASSISTANT" or not (prior.payload or {}).get("generatedByServer"):
                raise ApiError(409, "IDEMPOTENCY_KEY_REUSED", IDEMPOTENCY_KEY_REUSED)
            return AgentMessageCreateResponse(message=_message_out(prior, sessionId), replayed=True)
        if row.status != "ACTIVE":
            raise ApiError(409, "SESSION_CLOSED", SESSION_CLOSED)
        goal = session.execute(select(Goal).where(
            Goal.id == row.goal_id, Goal.user_id == user.id,
        )).scalar_one_or_none() if row.goal_id is not None else None
        if row.goal_id is not None and goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
        source_revision = goal.revision if goal is not None else None
        messages = session.execute(select(AgentMessage).where(
            AgentMessage.session_id == row.id,
        ).order_by(AgentMessage.sequence_no.desc()).limit(20)).scalars().all()
        if not messages or messages[0].public_id != messageId or messages[0].role != "USER":
            raise ApiError(409, "MESSAGE_NOT_LATEST", "Only the latest user message can be answered.")
        history = [{"role": m.role.lower(), "content": m.content} for m in reversed(messages)
                   if m.role == "USER" or (m.role == "ASSISTANT" and (m.payload or {}).get("generatedByServer"))]
        context = build_chat_context(session, user, goal, request.app.state.settings.due_soon_days)
        config = runtime_settings(request.app.state.settings, session)
    try:
        content, used_tools, action = reply(config, context, history)
    except ProviderError as exc:
        raise ApiError(502, "CHAT_PROVIDER_FAILED", str(exc)) from None
    if action and action.get("type") == "execution_log":
        action = {**action, "idempotencyKey": key}
    with session_scope(factory) as session:
        row = _owned_session(session, sessionId, user)
        row = session.execute(select(AgentSession).where(AgentSession.id == row.id)
                              .with_for_update().execution_options(populate_existing=True)).scalar_one()
        prior = session.execute(select(AgentMessage).where(
            AgentMessage.session_id == row.id, AgentMessage.idempotency_key == key,
        )).scalar_one_or_none()
        if prior is not None:
            if prior.role != "ASSISTANT" or not (prior.payload or {}).get("generatedByServer"):
                raise ApiError(409, "IDEMPOTENCY_KEY_REUSED", IDEMPOTENCY_KEY_REUSED)
            return AgentMessageCreateResponse(message=_message_out(prior, sessionId), replayed=True)
        last = session.execute(select(AgentMessage).where(AgentMessage.session_id == row.id)
                               .order_by(AgentMessage.sequence_no.desc()).limit(1)).scalar_one_or_none()
        if row.status != "ACTIVE" or last is None or last.public_id != messageId:
            raise ApiError(409, "MESSAGE_NOT_LATEST", "The conversation changed; retry the latest message.")
        # The model runs without holding database locks. Reject its response if
        # business state changed in the meantime, so a retry takes a fresh snapshot.
        if source_revision is not None:
            latest_goal = session.execute(
                select(Goal).where(Goal.id == row.goal_id, Goal.user_id == user.id).with_for_update()
            ).scalar_one_or_none()
            if latest_goal is None:
                raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
            if latest_goal.revision != source_revision:
                raise ApiError(409, "CHAT_CONTEXT_CHANGED", "目标数据已变化，请重试以读取最新状态。")
        payload = {"generatedByServer": True, "usedTools": used_tools, "action": action}
        if is_simulated(config):
            payload["simulated"] = True
        if "get_goal_observations" in used_tools:
            payload["goalObservations"] = context["goalObservations"]
        if "get_goals_overview" in used_tools:
            payload["goalOverview"] = context["goalOverview"]
        message = AgentMessage(session_id=row.id, user_id=user.id, role="ASSISTANT", content=content,
                               sequence_no=last.sequence_no + 1, idempotency_key=key, payload=payload)
        session.add(message)
        row.last_activity_at = datetime.now(UTC)
        session.commit()
        session.refresh(message)
        return AgentMessageCreateResponse(message=_message_out(message, sessionId), replayed=False)
