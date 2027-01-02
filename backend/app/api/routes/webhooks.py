"""`POST /api/v1/webhooks/ingest` — fail-closed external activity staging.

Machine-to-machine ingest into the GRTP-v1 staging inbox
(``pending_telemetry_records``):

* Authentication is strictly fail-closed:
  1. Shared token ``X-Webhook-Token`` == ``WEBHOOK_INGEST_TOKEN`` (403 if
     missing, invalid, or unconfigured).
  2. Mandatory HMAC-SHA256 ``X-Webhook-Signature`` (or legacy
     ``X-Webhook-Signature-256``) verified against ``WEBHOOK_PAYLOAD_SECRET``
     over the raw request body or ``canonical_payload(payload)`` (403 if
     secret is unconfigured, header is missing, or signature does not match).
* ``source`` selects a pure parser from ``app.services.integrations`` that
  turns the already-fetched ``payload`` JSON into ``ActivityEvent`` rows.
* HARD INVARIANT: Ingest NEVER writes ``execution_logs`` and NEVER advances
  ``goals.revision``. Parsed events are idempotently staged into
  ``pending_telemetry_records(status='PENDING')`` via ``telemetry_inbox``;
  users promote them to formal ``ExecutionLog`` rows explicitly via
  ``POST /api/v1/telemetry/pending/{recordId}/confirm``.
"""

from __future__ import annotations

import hmac
import json
import os
import re
from typing import Any

from fastapi import APIRouter, Depends, Header, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import session_scope
from app.core.errors import ApiError
from app.models.channels_telemetry import TELEMETRY_SOURCES
from app.models.entities import Goal, Task, User
from app.services.integrations import ActivityEvent, ActivitySource, parse_events
from app.services.integrations.telemetry_inbox import (
    SIGNATURE_PREFIX,
    ingest_pending_record,
    verify_hmac_signature,
)

router = APIRouter(prefix="/webhooks", tags=["webhooks"])

TOKEN_HEADER = "X-Webhook-Token"
TOKEN_ENV = "WEBHOOK_INGEST_TOKEN"
SIGNATURE_HEADER = "X-Webhook-Signature"
LEGACY_SIGNATURE_HEADER = "X-Webhook-Signature-256"
PAYLOAD_SECRET_ENV = "WEBHOOK_PAYLOAD_SECRET"

REASON_NO_MATCH = "no_matching_task"
REASON_AMBIGUOUS = "ambiguous_match"
REASON_DUPLICATE = "duplicate"

_WORD_RE = re.compile(r"\w+")
MIN_KEYWORD_LENGTH = 2


class WebhookIngestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: ActivitySource
    # Account whose staging inbox receives the events; resolved server-side.
    userEmail: str = Field(min_length=3, max_length=320)
    # Raw response from the external service (see app/services/integrations).
    payload: dict[str, Any]
    # Restrict task matching and staging attribution to one goal (public id).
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


async def _read_raw_body(request: Request) -> bytes:
    return await request.body()


def require_webhook_token(
    x_webhook_token: str | None = Header(default=None, alias=TOKEN_HEADER),
) -> None:
    """Reject when the token is missing, wrong or not configured at all (403)."""

    expected = os.environ.get(TOKEN_ENV, "")
    if not expected or not x_webhook_token:
        raise ApiError(403, "WEBHOOK_TOKEN_INVALID", "Webhook token is missing or invalid.")
    if not hmac.compare_digest(expected.encode("utf-8"), x_webhook_token.encode("utf-8")):
        raise ApiError(403, "WEBHOOK_TOKEN_INVALID", "Webhook token is missing or invalid.")


def canonical_payload(payload: dict[str, Any]) -> bytes:
    """Bytes a sender signs: compact JSON with sorted keys and raw Unicode."""

    return json.dumps(
        payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")


def verify_payload_signature(raw: bytes, signature: str | None) -> bool:
    """Mandatory HMAC-SHA256 verification (fail-closed; requires WEBHOOK_PAYLOAD_SECRET)."""

    secret = os.environ.get(PAYLOAD_SECRET_ENV, "").strip()
    return verify_hmac_signature(raw, signature, secret)


def _require_valid_signature(
    raw_body: bytes,
    payload: dict[str, Any],
    x_webhook_signature: str | None,
    x_webhook_signature_256: str | None,
) -> None:
    """Enforce mandatory HMAC-SHA256 verification; missing header or secret always fails (403)."""

    sig1 = x_webhook_signature.strip() if x_webhook_signature else None
    sig2 = x_webhook_signature_256.strip() if x_webhook_signature_256 else None
    if sig1 and sig2 and sig1 != sig2:
        raise ApiError(
            403, "WEBHOOK_SIGNATURE_INVALID", "Webhook payload signature is invalid."
        )
    signature = sig1 or sig2
    if not signature:
        raise ApiError(
            403, "WEBHOOK_SIGNATURE_INVALID", "Webhook payload signature is missing."
        )
    canonical = canonical_payload(payload)
    if not (
        verify_payload_signature(raw_body, signature)
        or verify_payload_signature(canonical, signature)
    ):
        raise ApiError(
            403, "WEBHOOK_SIGNATURE_INVALID", "Webhook payload signature is invalid."
        )


def _keywords(text: str) -> set[str]:
    return {
        word.casefold()
        for word in _WORD_RE.findall(text)
        if len(word) >= MIN_KEYWORD_LENGTH
    }


def _match_score(event_title: str, task_title: str) -> int:
    """Keyword hits between the event title and a task title (0 = no match)."""

    event_words = _keywords(event_title)
    task_folded = task_title.casefold()
    score = sum(1 for word in event_words if word in task_folded)
    task_stripped = task_title.strip().casefold()
    if task_stripped and task_stripped in event_title.casefold():
        score += len(event_words) + 1
    return score


def _match_task(event: ActivityEvent, tasks: list[Task]) -> Task | str | None:
    """Best task for an event title; ``REASON_AMBIGUOUS`` on tie, None when none."""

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


def _load_scope(
    session: Session, request_body: WebhookIngestRequest, user: User
) -> tuple[Goal | None, list[Task]]:
    """Resolve optional goal/task ownership (404 on cross-user access) and candidate tasks."""

    statement = (
        select(Task)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Goal.user_id == user.id)
        .order_by(Task.id)
    )
    scoped_goal: Goal | None = None
    if request_body.goalId is not None:
        scoped_goal = session.execute(
            select(Goal).where(
                Goal.public_id == request_body.goalId, Goal.user_id == user.id
            )
        ).scalar_one_or_none()
        if scoped_goal is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
        statement = statement.where(Task.goal_id == scoped_goal.id)

    if request_body.taskId is not None:
        pinned = session.execute(
            statement.where(Task.public_id == request_body.taskId)
        ).scalar_one_or_none()
        if pinned is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The task does not exist.")
        if scoped_goal is None:
            scoped_goal = session.get(Goal, pinned.goal_id)
        return scoped_goal, [pinned]

    return scoped_goal, list(session.execute(statement).scalars().all())


def _storage_source_and_event_id(event: ActivityEvent) -> tuple[str, str]:
    """Map an ``ActivityEvent`` to a valid ``pending_telemetry_records`` source & key."""

    raw_source = str(event.source)
    if raw_source in TELEMETRY_SOURCES:
        return raw_source, event.external_id
    prefix = f"{raw_source}:"
    event_id = (
        event.external_id
        if event.external_id.startswith(prefix)
        else f"{prefix}{event.external_id}"
    )
    return "webhook", event_id


@router.post("/ingest", response_model=WebhookIngestResponse)
def ingest_webhook(
    request_body: WebhookIngestRequest,
    request: Request,
    raw_body: bytes = Depends(_read_raw_body),
    _token: None = Depends(require_webhook_token),
    x_webhook_signature: str | None = Header(default=None, alias=SIGNATURE_HEADER),
    x_webhook_signature_256: str | None = Header(
        default=None, alias=LEGACY_SIGNATURE_HEADER
    ),
) -> WebhookIngestResponse:
    """Authenticate via token + mandatory HMAC and stage events into the telemetry inbox."""

    _require_valid_signature(
        raw_body,
        request_body.payload,
        x_webhook_signature,
        x_webhook_signature_256,
    )

    try:
        events = parse_events(
            request_body.source, request_body.payload, request_body.options
        )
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
            select(User).where(
                func.lower(User.email) == request_body.userEmail.strip().lower()
            )
        ).scalar_one_or_none()
        if user is None:
            raise ApiError(404, "RESOURCE_NOT_FOUND", "The user does not exist.")
        request.state.user_id = user.id

        scoped_goal, tasks = _load_scope(session, request_body, user)
        for event in events:
            matched_task: Task | None = None
            match_status = "pinned" if request_body.taskId is not None else "matched"
            if request_body.taskId is not None:
                matched_task = tasks[0]
            else:
                candidate = _match_task(event, tasks)
                if isinstance(candidate, Task):
                    matched_task = candidate
                else:
                    match_status = REASON_NO_MATCH if candidate is None else REASON_AMBIGUOUS

            storage_source, external_event_id = _storage_source_and_event_id(event)
            record_goal_id = (
                matched_task.goal_id
                if matched_task is not None
                else (scoped_goal.id if scoped_goal is not None else None)
            )
            record_task_id = matched_task.id if matched_task is not None else None

            _record, created = ingest_pending_record(
                session,
                user_id=user.id,
                source=storage_source,
                external_event_id=external_event_id,
                title=event.title,
                summary=event.summary,
                observed_minutes=event.minutes,
                payload={
                    "activitySource": str(event.source),
                    "externalId": event.external_id,
                    "occurredAt": event.occurred_at.isoformat(),
                    "matchStatus": match_status,
                    "ingestVia": "webhook",
                },
                goal_id=record_goal_id,
                task_id=record_task_id,
            )
            if created:
                imported += 1
            else:
                skipped.append(
                    WebhookSkipped(
                        externalId=event.external_id,
                        title=event.title,
                        reason=REASON_DUPLICATE,
                    )
                )
        session.commit()

    return WebhookIngestResponse(imported=imported, skipped=skipped)


__all__ = [
    "LEGACY_SIGNATURE_HEADER",
    "PAYLOAD_SECRET_ENV",
    "SIGNATURE_HEADER",
    "SIGNATURE_PREFIX",
    "TOKEN_ENV",
    "TOKEN_HEADER",
    "WebhookIngestRequest",
    "WebhookIngestResponse",
    "WebhookSkipped",
    "canonical_payload",
    "ingest_webhook",
    "require_webhook_token",
    "router",
    "verify_payload_signature",
]
