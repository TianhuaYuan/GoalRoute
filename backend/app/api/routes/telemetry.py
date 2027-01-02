"""GRTP-v1 external reality telemetry inbox routes (Contract §5.3).

Mounted under ``/api/v1`` as:
- ``POST /api/v1/telemetry/ingest``
- ``POST /api/v1/telemetry/simulate-sample``
- ``GET  /api/v1/telemetry/pending``
- ``POST /api/v1/telemetry/pending/{recordId}/confirm``

Hard invariants:
- Ingest only stages into ``pending_telemetry_records(status='PENDING')`` and
  NEVER writes ``execution_logs`` or advances ``goals.revision``.
- Without a valid session cookie + CSRF, ``POST /telemetry/ingest`` enforces
  fail-closed HMAC-SHA256 ``X-Webhook-Signature`` verification (401/403).
- Cross-user ``goalId`` / ``taskId`` / ``recordId`` always returns ``404 RESOURCE_NOT_FOUND``.
"""

from __future__ import annotations

import os
from datetime import datetime
from typing import Any, Literal, cast

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select

from app.api.deps import require_user, require_user_with_csrf
from app.core.db import session_scope
from app.core.errors import ApiError
from app.core.security import SESSION_COOKIE_NAME
from app.models.channels_telemetry import PendingTelemetryRecord
from app.models.entities import User
from app.services.integrations.telemetry_inbox import (
    MAX_EXTERNAL_EVENT_ID_LENGTH,
    MAX_OBSERVED_MINUTES,
    MAX_SUMMARY_LENGTH,
    MAX_TITLE_LENGTH,
    ConfirmAction,
    SampleTelemetrySource,
    TelemetrySource,
    TelemetryStatus,
    configured_telemetry_hmac_secret,
    confirm_pending_record,
    ingest_pending_record,
    list_pending_records,
    resolve_goal_and_task,
    resolve_record_public_ids,
    simulate_sample,
    verify_hmac_signature,
)

router = APIRouter(prefix="/telemetry", tags=["telemetry"])

SIGNATURE_HEADER = "X-Webhook-Signature"
LEGACY_SIGNATURE_HEADER = "X-Webhook-Signature-256"
USER_EMAIL_HEADER = "X-Telemetry-User-Email"
ALT_USER_EMAIL_HEADER = "X-Webhook-User-Email"
DEFAULT_USER_EMAIL_ENV = "TELEMETRY_WEBHOOK_USER_EMAIL"


class TelemetryIngestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: TelemetrySource
    externalEventId: str = Field(min_length=1, max_length=MAX_EXTERNAL_EVENT_ID_LENGTH)
    goalId: str | None = None
    taskId: str | None = None
    title: str = Field(min_length=1, max_length=MAX_TITLE_LENGTH)
    summary: str = Field(default="", max_length=MAX_SUMMARY_LENGTH)
    observedMinutes: int = Field(default=0, ge=0, le=MAX_OBSERVED_MINUTES)
    payload: dict[str, Any] = Field(default_factory=dict)

    @field_validator("externalEventId", "title")
    @classmethod
    def _require_non_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("field must not be blank")
        return stripped


class TelemetrySimulateSampleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: SampleTelemetrySource
    goalId: str | None = None
    taskId: str | None = None


class TelemetryConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: ConfirmAction
    taskId: str | None = None
    minutes: int | None = Field(default=None, ge=0, le=MAX_OBSERVED_MINUTES)


class PendingTelemetryDto(BaseModel):
    recordId: str
    source: str
    externalEventId: str
    goalId: str | None
    taskId: str | None
    title: str
    summary: str
    observedMinutes: int
    payload: dict[str, Any]
    status: TelemetryStatus
    createdAt: datetime
    resolvedAt: datetime | None = None


class PendingTelemetryListResponse(BaseModel):
    items: list[PendingTelemetryDto]


class PendingTelemetryConfirmResponse(PendingTelemetryDto):
    executionLogId: str | None = None


async def _read_raw_body(request: Request) -> bytes:
    return await request.body()


def _record_to_dto(
    record: PendingTelemetryRecord,
    *,
    goal_public_id: str | None,
    task_public_id: str | None,
) -> PendingTelemetryDto:
    return PendingTelemetryDto(
        recordId=record.public_id,
        source=record.source,
        externalEventId=record.external_event_id,
        goalId=goal_public_id,
        taskId=task_public_id,
        title=record.title,
        summary=record.summary,
        observedMinutes=record.observed_minutes,
        payload=dict(record.payload or {}),
        status=cast(TelemetryStatus, record.status),
        createdAt=record.created_at,
        resolvedAt=record.resolved_at,
    )


def _extract_signature(
    x_webhook_signature: str | None,
    x_webhook_signature_256: str | None,
) -> str | None:
    sig1 = x_webhook_signature.strip() if x_webhook_signature else None
    sig2 = x_webhook_signature_256.strip() if x_webhook_signature_256 else None
    if sig1 and sig2 and sig1 != sig2:
        raise ApiError(
            403,
            "WEBHOOK_SIGNATURE_INVALID",
            "Conflicting webhook signature headers.",
        )
    return sig1 or sig2


def _authenticate_ingest_user(
    request: Request,
    *,
    raw_body: bytes,
    x_webhook_signature: str | None,
    x_webhook_signature_256: str | None,
    x_telemetry_user_email: str | None,
    x_webhook_user_email: str | None,
) -> User:
    """Authenticate ``POST /telemetry/ingest`` via session+CSRF or fail-closed HMAC."""

    if request.cookies.get(SESSION_COOKIE_NAME):
        return require_user_with_csrf(request)

    signature = _extract_signature(x_webhook_signature, x_webhook_signature_256)
    if not signature:
        raise ApiError(
            401,
            "AUTH_REQUIRED",
            "Authentication or a valid X-Webhook-Signature header is required.",
        )

    secret = configured_telemetry_hmac_secret()
    if not secret or not verify_hmac_signature(raw_body, signature, secret):
        raise ApiError(
            403,
            "WEBHOOK_SIGNATURE_INVALID",
            "Webhook signature is missing or invalid.",
        )

    email = (
        (x_telemetry_user_email or "").strip()
        or (x_webhook_user_email or "").strip()
        or os.environ.get(DEFAULT_USER_EMAIL_ENV, "").strip()
    )
    if not email:
        raise ApiError(
            403,
            "WEBHOOK_AUTH_FAILED",
            "Webhook credentials could not be resolved to an account.",
        )

    with session_scope(request.app.state.session_factory) as session:
        user = session.execute(
            select(User).where(func.lower(User.email) == email.lower())
        ).scalar_one_or_none()
        if user is None:
            # Generic 403 avoids leaking whether an account email exists.
            raise ApiError(
                403,
                "WEBHOOK_AUTH_FAILED",
                "Webhook credentials could not be resolved to an account.",
            )
        request.state.user_id = user.id
        return user


@router.post("/ingest", status_code=201, response_model=PendingTelemetryDto)
def ingest_telemetry(
    body: TelemetryIngestRequest,
    request: Request,
    raw_body: bytes = Depends(_read_raw_body),
    x_webhook_signature: str | None = Header(default=None, alias=SIGNATURE_HEADER),
    x_webhook_signature_256: str | None = Header(default=None, alias=LEGACY_SIGNATURE_HEADER),
    x_telemetry_user_email: str | None = Header(default=None, alias=USER_EMAIL_HEADER),
    x_webhook_user_email: str | None = Header(default=None, alias=ALT_USER_EMAIL_HEADER),
) -> JSONResponse:
    """Idempotently stage external telemetry into ``pending_telemetry_records``."""

    user = _authenticate_ingest_user(
        request,
        raw_body=raw_body,
        x_webhook_signature=x_webhook_signature,
        x_webhook_signature_256=x_webhook_signature_256,
        x_telemetry_user_email=x_telemetry_user_email,
        x_webhook_user_email=x_webhook_user_email,
    )

    with session_scope(request.app.state.session_factory) as session:
        goal, task = resolve_goal_and_task(
            session,
            user_id=user.id,
            goal_public_id=body.goalId,
            task_public_id=body.taskId,
        )
        record, created = ingest_pending_record(
            session,
            user_id=user.id,
            source=body.source,
            external_event_id=body.externalEventId,
            title=body.title,
            summary=body.summary,
            observed_minutes=body.observedMinutes,
            payload=body.payload,
            goal_id=goal.id if goal is not None else None,
            task_id=task.id if task is not None else None,
        )
        goal_map, task_map = resolve_record_public_ids(session, [record])
        dto = _record_to_dto(
            record,
            goal_public_id=goal_map.get(record.goal_id) if record.goal_id is not None else None,
            task_public_id=task_map.get(record.task_id) if record.task_id is not None else None,
        )
        session.commit()

    return JSONResponse(
        status_code=201 if created else 200,
        content=jsonable_encoder(dto),
    )


@router.post("/simulate-sample", status_code=201, response_model=PendingTelemetryDto)
def simulate_telemetry_sample(
    body: TelemetrySimulateSampleRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PendingTelemetryDto:
    """Inject a realistic staged telemetry event for demo/testing (no log mutation)."""

    with session_scope(request.app.state.session_factory) as session:
        goal, task = resolve_goal_and_task(
            session,
            user_id=user.id,
            goal_public_id=body.goalId,
            task_public_id=body.taskId,
        )
        record = simulate_sample(
            session,
            user_id=user.id,
            source=body.source,
            goal_id=goal.id if goal is not None else None,
            task_id=task.id if task is not None else None,
            goal_title=goal.title if goal is not None else None,
        )
        dto = _record_to_dto(
            record,
            goal_public_id=goal.public_id if goal is not None else None,
            task_public_id=task.public_id if task is not None else None,
        )
        session.commit()
    return dto


@router.get("/pending", response_model=PendingTelemetryListResponse)
def list_pending_telemetry(
    request: Request,
    status: Literal["PENDING", "CONFIRMED", "DISMISSED", "ALL"] = Query(default="PENDING"),
    user: User = Depends(require_user),
) -> PendingTelemetryListResponse:
    """List staged telemetry records scoped strictly to the signed-in user."""

    with session_scope(request.app.state.session_factory) as session:
        records = list_pending_records(session, user_id=user.id, status=status)
        goal_map, task_map = resolve_record_public_ids(session, records)
        items = [
            _record_to_dto(
                rec,
                goal_public_id=goal_map.get(rec.goal_id) if rec.goal_id is not None else None,
                task_public_id=task_map.get(rec.task_id) if rec.task_id is not None else None,
            )
            for rec in records
        ]
    return PendingTelemetryListResponse(items=items)


@router.post("/pending/{recordId}/confirm", response_model=PendingTelemetryConfirmResponse)
def confirm_pending_telemetry(
    recordId: str,
    body: TelemetryConfirmRequest,
    request: Request,
    user: User = Depends(require_user_with_csrf),
) -> PendingTelemetryConfirmResponse:
    """Explicitly confirm a staged telemetry record into an ``ExecutionLog`` or dismiss it."""

    with session_scope(request.app.state.session_factory) as session:
        result = confirm_pending_record(
            session,
            user=user,
            record_public_id=recordId,
            action=body.action,
            task_public_id=body.taskId,
            minutes=body.minutes,
        )
        base = _record_to_dto(
            result.record,
            goal_public_id=result.goal_public_id,
            task_public_id=result.task_public_id,
        )
        session.commit()
    return PendingTelemetryConfirmResponse(
        **base.model_dump(),
        executionLogId=result.execution_log_id,
    )


__all__ = [
    "PendingTelemetryConfirmResponse",
    "PendingTelemetryDto",
    "PendingTelemetryListResponse",
    "TelemetryConfirmRequest",
    "TelemetryIngestRequest",
    "TelemetrySimulateSampleRequest",
    "router",
]
