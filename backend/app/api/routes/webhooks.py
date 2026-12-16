# Copied from GoalRoute 既有写入口径（backend/app/api/routes/tasks.py 的 create_execution_log）+ 各解析器上游见 app/services/integrations/*，backend/app/api/routes/webhooks.py，然后按 GoalRoute 适配。
"""`POST /api/v1/webhooks/ingest` — automatic check-in from external services.

Machine-to-machine counterpart of `POST /tasks/{taskId}/execution-logs`:

* Identity is a shared secret (`X-Webhook-Token` == `WEBHOOK_INGEST_TOKEN`,
  constant-time compare; an unset variable rejects everything with 403). There
  is no session cookie, so CSRF does not apply; the user is named explicitly
  by `userEmail` in the body and every task lookup is scoped to that user.
* `source` selects a parser from `app.services.integrations`, which turns the
  already-fetched `payload` JSON into `ActivityEvent` rows. No network call
  is made here.
* Each event is matched to a task of that user by title keywords (or pinned
  with `taskId`). Unmatched or ambiguous events are reported in `skipped`
  and nothing is written for them. Matched events become `execution_logs`
  rows with the goal revision bump and `LOG` audit the manual route writes,
  keyed by `idempotency_key = webhook:<source>:<externalId>` so a
  re-delivered webhook is a no-op.

The router is not mounted by `app/api/router.py` yet; `register_routes` only
needs `app.include_router(webhooks_router, prefix="/api/v1")`.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
from typing import Any

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.entities import ExecutionLog, Goal, GoalAudit, Task, User
from app.services.integrations import ActivityEvent, ActivitySource, parse_events

router = APIRouter(prefix="/webhooks", tags=["webhooks"])

TOKEN_HEADER = "X-Webhook-Token"
TOKEN_ENV = "WEBHOOK_INGEST_TOKEN"
SIGNATURE_HEADER = "X-Webhook-Signature-256"
PAYLOAD_SECRET_ENV = "WEBHOOK_PAYLOAD_SECRET"
SIGNATURE_PREFIX = "sha256="

REASON_NO_MATCH = "no_matching_task"
REASON_AMBIGUOUS = "ambiguous_match"
REASON_DUPLICATE = "duplicate"

_WORD_RE = re.compile(r"\w+")
MIN_KEYWORD_LENGTH = 2


class WebhookIngestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: ActivitySource
    # Account whose tasks receive the logs; resolved server-side, never an id.
    userEmail: str = Field(min_length=3, max_length=320)
    # Raw response from the external service (see app/services/integrations).
    payload: dict[str, Any]
    # Restrict matching to one goal (public id); default: all goals of the user.
    goalId: str | None = None
    # Pin every event to one task (public id), bypassing keyword matching.
    taskId: str | None = None
    # Per-source parser options, e.g. {"minutesPerProblem": 45}.
    options: dict[str, Any] = Field(default_factory=dict)


class WebhookSkipped(BaseModel):
    externalId: str
    title: str
    reason: str


class WebhookIngestResponse(BaseModel):
    imported: int
    skipped: list[WebhookSkipped]


def require_webhook_token(
    x_webhook_token: str | None = Header(default=None, alias=TOKEN_HEADER),
) -> None:
    """Reject when the token is missing, wrong or not configured at all (403)."""

    expected = os.environ.get(TOKEN_ENV, "")
    if not expected or not x_webhook_token:
        raise ApiError(403, "WEBHOOK_TOKEN_INVALID", "Webhook token is missing or invalid.")
    if not hmac.compare_digest(expected.encode(), x_webhook_token.encode()):
        raise ApiError(403, "WEBHOOK_TOKEN_INVALID", "Webhook token is missing or invalid.")


def canonical_payload(payload: dict[str, Any]) -> bytes:
    """Bytes a sender signs: compact JSON with sorted keys and raw Unicode."""

    return json.dumps(
        payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode()


def verify_payload_signature(raw: bytes, signature: str | None) -> bool:
    """Optional per-payload HMAC (same `sha256=<hex>` format as GitHub webhooks)."""

    secret = os.environ.get(PAYLOAD_SECRET_ENV, "")
    if not secret or not signature or not signature.startswith(SIGNATURE_PREFIX):
        return False
    expected = SIGNATURE_PREFIX + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.strip().encode())


def _keywords(text: str) -> set[str]:
    return {word.casefold() for word in _WORD_RE.findall(text) if len(word) >= MIN_KEYWORD_LENGTH}


def _match_score(event_title: str, task_title: str) -> int:
    """Keyword hits between the event title and a task title (0 = no match)."""

    event_words = _keywords(event_title)
    task_folded = task_title.casefold()
    score = sum(1 for word in event_words if word in task_folded)
    task_stripped = task_title.strip().casefold()
    if task_stripped and task_stripped in event_title.casefold():
        # A task title quoted verbatim in the event outranks any word-hit mix.
        score += len(event_words) + 1
    return score


def _match_task(event: ActivityEvent, tasks: list[Task]) -> Task | str | None:
    """Best task for an event title; "ambiguous" when two tasks tie, None when none."""

    best: Task | None = None
    best_score = 0
    tied = False
    for task in tasks:
        score = _match_score(event.title, task.title)
        if score > best_score:
            best, best_score, tied = task, score, False
        elif score == best_score and score > 0:
            tied = True
    if best is None:
        return None
    return REASON_AMBIGUOUS if tied else best


def _lock_goal(session, goal_id: int, user_id: int) -> Goal:
    goal = session.execute(
        select(Goal)
        .where(Goal.id == goal_id, Goal.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
    return goal


def _append_log(session, user: User, task: Task, event: ActivityEvent) -> None:
    """Same write the manual route performs: lock goal, insert, bump revision, audit."""

    goal = _lock_goal(session, task.goal_id, user.id)
    revision_before = goal.revision
    log = ExecutionLog(
        user_id=user.id,
        goal_id=goal.id,
        task_id=task.id,
        actual_minutes=event.minutes,
        content=event.summary,
        blocked_reason=None,
        recorded_at=event.occurred_at,
        idempotency_key=event.idempotency_key(),
        request_fingerprint=hashlib.sha256(
            event.model_dump_json(exclude={"source"}).encode()
        ).hexdigest(),
        source_version=revision_before + 1,
    )
    session.add(log)
    session.flush()
    goal.revision = revision_before + 1
    session.add(
        GoalAudit(
            user_id=user.id,
            goal_id=goal.id,
            entity_type="EXECUTION_LOG",
            entity_public_id=log.public_id,
            operation="LOG",
            before_snapshot=None,
            after_snapshot={
                "actualMinutes": event.minutes,
                "content": event.summary,
                "blockedReason": None,
                "recordedAt": event.occurred_at.isoformat(),
                "activitySource": str(event.source),
                "externalId": event.external_id,
            },
            reason=f"webhook:{event.source}:{event.external_id}",
            source_version_before=revision_before,
            source_version_after=goal.revision,
            actor="USER",
        )
    )
    # `autoflush=False`: flush so the next `_lock_goal` re-reads the bumped revision.
    session.flush()


def _load_tasks(
    session, request_body: WebhookIngestRequest, user: User
) -> list[Task]:
    statement = (
        select(Task)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Goal.user_id == user.id)
        .order_by(Task.id)
    )
    if request_body.taskId is not None:
        pinned = session.execute(
            statement.where(Task.public_id == request_body.taskId)
        ).scalar_one_or_none()
        if pinned is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The task does not exist.")
        return [pinned]
    if request_body.goalId is not None:
        goal = session.execute(
            select(Goal).where(Goal.public_id == request_body.goalId, Goal.user_id == user.id)
        ).scalar_one_or_none()
        if goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
        statement = statement.where(Task.goal_id == goal.id)
    return list(session.execute(statement).scalars().all())


@router.post("/ingest", response_model=WebhookIngestResponse)
def ingest_webhook(
    request_body: WebhookIngestRequest,
    request: Request,
    _token: None = Depends(require_webhook_token),
    x_webhook_signature: str | None = Header(default=None, alias=SIGNATURE_HEADER),
) -> WebhookIngestResponse:
    raw = canonical_payload(request_body.payload)
    if x_webhook_signature is not None and not verify_payload_signature(raw, x_webhook_signature):
        raise ApiError(403, "WEBHOOK_SIGNATURE_INVALID", "Webhook payload signature is invalid.")

    try:
        events = parse_events(request_body.source, request_body.payload, request_body.options)
    except (TypeError, ValueError) as exc:
        raise ApiError(
            422,
            "WEBHOOK_PAYLOAD_INVALID",
            "The webhook payload could not be parsed.",
            details={
                "violations": [
                    {"path": "payload", "code": "UNPARSEABLE", "message": str(exc)}
                ]
            },
        ) from None

    skipped: list[WebhookSkipped] = []
    imported = 0
    with session_scope(request.app.state.session_factory) as session:
        user = session.execute(
            select(User).where(func.lower(User.email) == request_body.userEmail.strip().lower())
        ).scalar_one_or_none()
        if user is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The user does not exist.")
        request.state.user_id = user.id

        tasks = _load_tasks(session, request_body, user)
        planned: list[tuple[Task, ActivityEvent]] = []
        for event in events:
            if request_body.taskId is not None:
                planned.append((tasks[0], event))
                continue
            matched = _match_task(event, tasks)
            if isinstance(matched, Task):
                planned.append((matched, event))
            else:
                reason = REASON_NO_MATCH if matched is None else REASON_AMBIGUOUS
                skipped.append(
                    WebhookSkipped(
                        externalId=event.external_id, title=event.title, reason=reason
                    )
                )

        try:
            for task, event in planned:
                existing = session.execute(
                    select(ExecutionLog).where(
                        ExecutionLog.user_id == user.id,
                        ExecutionLog.task_id == task.id,
                        ExecutionLog.idempotency_key == event.idempotency_key(),
                    )
                ).scalar_one_or_none()
                if existing is not None:
                    skipped.append(
                        WebhookSkipped(
                            externalId=event.external_id,
                            title=event.title,
                            reason=REASON_DUPLICATE,
                        )
                    )
                    continue
                _append_log(session, user, task, event)
                imported += 1
            session.commit()
        except IntegrityError:
            session.rollback()
            raise ApiError(
                409, "WEBHOOK_CONFLICT", "The webhook was delivered concurrently; retry."
            ) from None

    return WebhookIngestResponse(imported=imported, skipped=skipped)
