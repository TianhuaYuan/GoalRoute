"""GRTP-v1 telemetry staging inbox service.

All external activity events (webhooks, MCP pullers, or demo sample generators)
enter ``pending_telemetry_records`` with ``status='PENDING'``. Ingesting into
the inbox NEVER writes ``execution_logs`` and NEVER advances ``goals.revision``.

Only an explicit user confirmation (``action='confirm_log'``) atomically creates
a formal ``ExecutionLog`` (with ``GoalAudit`` and ``goals.revision`` increment)
and transitions the staged record to ``CONFIRMED``.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import uuid4

from sqlalchemy import case, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.channels_telemetry import (
    TELEMETRY_SOURCES,
    TELEMETRY_STATUSES,
    PendingTelemetryRecord,
)
from app.models.entities import ExecutionLog, Goal, GoalAudit, Task, User
from app.services.integrations.events import clamp_text

TelemetrySource = Literal["github", "leetcode", "anki", "wakatime", "mcp", "webhook"]
SampleTelemetrySource = Literal["github", "leetcode", "anki", "wakatime"]
TelemetryStatus = Literal["PENDING", "CONFIRMED", "DISMISSED"]
ConfirmAction = Literal["confirm_log", "dismiss"]

SIGNATURE_PREFIX = "sha256="
TELEMETRY_SECRET_ENV = "TELEMETRY_WEBHOOK_SECRET"
WEBHOOK_SECRET_ENV = "WEBHOOK_PAYLOAD_SECRET"

MAX_EXTERNAL_EVENT_ID_LENGTH = 255
MAX_TITLE_LENGTH = 300
MAX_SUMMARY_LENGTH = 2000
MAX_OBSERVED_MINUTES = 24 * 60

_TASK_STATUS_PRIORITY = case(
    (Task.status == "IN_PROGRESS", 0),
    (Task.status == "TODO", 1),
    (Task.status == "BLOCKED", 2),
    else_=3,
)


@dataclass(frozen=True)
class TelemetryConfirmResult:
    """Outcome of confirming or dismissing a staged telemetry record."""

    record: PendingTelemetryRecord
    goal_public_id: str | None
    task_public_id: str | None
    execution_log_id: str | None


def verify_hmac_signature(raw: bytes, signature: str | None, secret: str) -> bool:
    """Verify an HMAC-SHA256 digest in constant time (fail-closed)."""

    if not secret or not signature:
        return False
    candidate = signature.strip()
    if not candidate:
        return False
    expected_hex = hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    if candidate.startswith(SIGNATURE_PREFIX):
        expected = SIGNATURE_PREFIX + expected_hex
        return hmac.compare_digest(expected.encode("utf-8"), candidate.encode("utf-8"))
    return hmac.compare_digest(expected_hex.encode("utf-8"), candidate.encode("utf-8"))


def configured_telemetry_hmac_secret() -> str:
    """Return the configured HMAC secret for telemetry ingest, or empty string."""

    return (
        os.environ.get(TELEMETRY_SECRET_ENV, "").strip()
        or os.environ.get(WEBHOOK_SECRET_ENV, "").strip()
    )


def resolve_owned_goal(session: Session, goal_public_id: str, user_id: int) -> Goal:
    """Load a goal owned by ``user_id``, or raise 404 RESOURCE_NOT_FOUND."""

    goal = session.execute(
        select(Goal).where(Goal.public_id == goal_public_id, Goal.user_id == user_id)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
    return goal


def resolve_owned_task(
    session: Session, task_public_id: str, user_id: int
) -> tuple[Task, Goal]:
    """Load a task and its goal owned by ``user_id``, or raise 404 RESOURCE_NOT_FOUND."""

    row = session.execute(
        select(Task, Goal)
        .join(Goal, Goal.id == Task.goal_id)
        .where(Task.public_id == task_public_id, Goal.user_id == user_id)
    ).one_or_none()
    if row is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The task does not exist.")
    return row[0], row[1]


def resolve_goal_and_task(
    session: Session,
    *,
    user_id: int,
    goal_public_id: str | None = None,
    task_public_id: str | None = None,
) -> tuple[Goal | None, Task | None]:
    """Validate optional ``goalId`` / ``taskId`` ownership for ``user_id``."""

    goal: Goal | None = None
    task: Task | None = None
    if goal_public_id is not None:
        goal = resolve_owned_goal(session, goal_public_id, user_id)
    if task_public_id is not None:
        task, task_goal = resolve_owned_task(session, task_public_id, user_id)
        if goal is not None and task.goal_id != goal.id:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "The task does not belong to the specified goal.",
                details={
                    "violations": [
                        {
                            "path": "taskId",
                            "code": "TASK_GOAL_MISMATCH",
                            "message": "taskId does not belong to the specified goalId.",
                        }
                    ]
                },
            )
        goal = task_goal
    return goal, task


def resolve_record_public_ids(
    session: Session, records: list[PendingTelemetryRecord]
) -> tuple[dict[int, str], dict[int, str]]:
    """Batch-resolve internal goal/task IDs on telemetry records to public ULIDs."""

    goal_ids = {rec.goal_id for rec in records if rec.goal_id is not None}
    task_ids = {rec.task_id for rec in records if rec.task_id is not None}
    goal_map: dict[int, str] = {}
    task_map: dict[int, str] = {}
    if goal_ids:
        rows = session.execute(
            select(Goal.id, Goal.public_id).where(Goal.id.in_(goal_ids))
        ).all()
        goal_map = {row[0]: row[1] for row in rows}
    if task_ids:
        rows = session.execute(
            select(Task.id, Task.public_id).where(Task.id.in_(task_ids))
        ).all()
        task_map = {row[0]: row[1] for row in rows}
    return goal_map, task_map


def ingest_pending_record(
    session: Session,
    *,
    user_id: int,
    source: str,
    external_event_id: str,
    title: str,
    summary: str = "",
    observed_minutes: int = 0,
    payload: dict[str, Any] | None = None,
    goal_id: int | None = None,
    task_id: int | None = None,
) -> tuple[PendingTelemetryRecord, bool]:
    """Idempotently stage a telemetry event in ``pending_telemetry_records``.

    Deduplicates on ``(user_id, source, external_event_id)`` using a savepoint so
    concurrent deliveries never abort an outer transaction.

    HARD INVARIANT: Never writes ``execution_logs`` or increments ``goals.revision``.
    """

    if source not in TELEMETRY_SOURCES:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Unsupported telemetry source.",
            details={
                "violations": [
                    {
                        "path": "source",
                        "code": "UNSUPPORTED_SOURCE",
                        "message": f"source must be one of: {', '.join(TELEMETRY_SOURCES)}.",
                    }
                ]
            },
        )

    normalized_event_id = clamp_text(external_event_id.strip(), MAX_EXTERNAL_EVENT_ID_LENGTH)
    normalized_title = clamp_text(title.strip(), MAX_TITLE_LENGTH)
    normalized_summary = clamp_text(summary.strip(), MAX_SUMMARY_LENGTH)
    if not normalized_event_id or not normalized_title:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "externalEventId and title must not be blank.",
        )

    clamped_minutes = max(0, min(int(observed_minutes), MAX_OBSERVED_MINUTES))

    existing = session.execute(
        select(PendingTelemetryRecord).where(
            PendingTelemetryRecord.user_id == user_id,
            PendingTelemetryRecord.source == source,
            PendingTelemetryRecord.external_event_id == normalized_event_id,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return existing, False

    record = PendingTelemetryRecord(
        user_id=user_id,
        goal_id=goal_id,
        task_id=task_id,
        source=source,
        external_event_id=normalized_event_id,
        title=normalized_title,
        summary=normalized_summary,
        observed_minutes=clamped_minutes,
        payload=dict(payload) if payload is not None else {},
        status="PENDING",
        created_at=datetime.now(UTC),
    )

    try:
        with session.begin_nested():
            session.add(record)
            session.flush()
    except IntegrityError:
        existing = session.execute(
            select(PendingTelemetryRecord).where(
                PendingTelemetryRecord.user_id == user_id,
                PendingTelemetryRecord.source == source,
                PendingTelemetryRecord.external_event_id == normalized_event_id,
            )
        ).scalar_one_or_none()
        if existing is not None:
            return existing, False
        raise

    return record, True


def simulate_sample(
    session: Session,
    *,
    user_id: int,
    source: SampleTelemetrySource,
    goal_id: int | None = None,
    task_id: int | None = None,
    goal_title: str | None = None,
) -> PendingTelemetryRecord:
    """Generate a realistic staged telemetry record for demos and testing."""

    now = datetime.now(UTC)
    token = uuid4().hex[:10]
    context_label = (goal_title or "GoalRoute 实战项目").strip()

    if source == "github":
        external_event_id = f"gh_sim_{token}"
        title = "提交 feat: 补齐异步模块测试与边界校验"
        summary = f"3 files changed, +142 -18 lines · 关联目标「{context_label}」"
        observed_minutes = 45
        payload: dict[str, Any] = {
            "simulated": True,
            "repository": "goalroute/workspace",
            "branch": "feat/milestone-sync",
            "commitSha": f"{token}a9c4e1",
            "filesChanged": 3,
            "additions": 142,
            "deletions": 18,
            "observedAt": now.isoformat(),
        }
    elif source == "leetcode":
        external_event_id = f"lc_sim_{token}"
        title = "[Medium] 146. LRU Cache — Accepted (Python3)"
        summary = f"LeetCode AC · Medium · 耗时 108ms (超越 88%) · 约 35 分钟（{context_label}）"
        observed_minutes = 35
        payload = {
            "simulated": True,
            "problemId": "146",
            "titleSlug": "lru-cache",
            "difficulty": "Medium",
            "language": "python3",
            "statusDisplay": "Accepted",
            "observedAt": now.isoformat(),
        }
    elif source == "anki":
        external_event_id = f"anki_sim_{token}"
        title = f"Anki 每日复习 · {context_label}核心卡组 (42 张)"
        summary = "今日复习 42 张卡片，记住率 88%，连续打卡 7 天 · 约 25 分钟"
        observed_minutes = 25
        payload = {
            "simulated": True,
            "deckName": context_label,
            "reviewedCards": 42,
            "retentionRate": 0.88,
            "streakDays": 7,
            "observedAt": now.isoformat(),
        }
    elif source == "wakatime":
        external_event_id = f"wk_sim_{token}"
        title = f"WakaTime 专注编码会话 · {context_label}"
        summary = "IDE 深度编码 50 分钟 · Python (68%) / TypeScript (32%)"
        observed_minutes = 50
        payload = {
            "simulated": True,
            "editor": "VS Code",
            "projectName": context_label,
            "primaryLanguage": "Python",
            "activeMinutes": 50,
            "observedAt": now.isoformat(),
        }
    else:
        raise ApiError(
            422,
            "INVALID_REQUEST",
            "Unsupported sample telemetry source.",
        )

    record, _ = ingest_pending_record(
        session,
        user_id=user_id,
        source=source,
        external_event_id=external_event_id,
        title=title,
        summary=summary,
        observed_minutes=observed_minutes,
        payload=payload,
        goal_id=goal_id,
        task_id=task_id,
    )
    return record


def list_pending_records(
    session: Session,
    *,
    user_id: int,
    status: str | None = "PENDING",
    limit: int = 100,
) -> list[PendingTelemetryRecord]:
    """List staged telemetry records strictly scoped to ``user_id``."""

    statement = select(PendingTelemetryRecord).where(
        PendingTelemetryRecord.user_id == user_id
    )
    if status is not None and status != "ALL":
        if status not in TELEMETRY_STATUSES:
            raise ApiError(
                422,
                "INVALID_REQUEST",
                "Invalid telemetry status filter.",
            )
        statement = statement.where(PendingTelemetryRecord.status == status)
    statement = statement.order_by(
        PendingTelemetryRecord.created_at.desc(),
        PendingTelemetryRecord.id.desc(),
    ).limit(limit)
    return list(session.execute(statement).scalars().all())


def _confirm_idempotency_key(record_public_id: str) -> str:
    return f"telemetry:{record_public_id}"


def _confirm_fingerprint(
    record_public_id: str,
    task_public_id: str,
    actual_minutes: int,
    content: str,
) -> str:
    body = {
        "recordId": record_public_id,
        "taskId": task_public_id,
        "actualMinutes": actual_minutes,
        "content": content,
    }
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _lock_owned_goal(session: Session, goal_id: int, user_id: int) -> Goal:
    goal = session.execute(
        select(Goal)
        .where(Goal.id == goal_id, Goal.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if goal is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The goal does not exist.")
    return goal


def _resolve_confirm_target_task(
    session: Session,
    *,
    user_id: int,
    record: PendingTelemetryRecord,
    task_public_id: str | None,
) -> tuple[Task, Goal]:
    """Resolve the target task for ``confirm_log`` with strict ownership checks."""

    if task_public_id is not None:
        return resolve_owned_task(session, task_public_id, user_id)

    if record.task_id is not None:
        row = session.execute(
            select(Task, Goal)
            .join(Goal, Goal.id == Task.goal_id)
            .where(Task.id == record.task_id, Goal.user_id == user_id)
        ).one_or_none()
        if row is not None:
            return row[0], row[1]

    if record.goal_id is not None:
        goal = session.execute(
            select(Goal).where(Goal.id == record.goal_id, Goal.user_id == user_id)
        ).scalar_one_or_none()
        if goal is not None:
            candidate = session.execute(
                select(Task)
                .where(Task.goal_id == goal.id)
                .order_by(
                    _TASK_STATUS_PRIORITY,
                    Task.due_date.asc().nulls_last(),
                    Task.id.asc(),
                )
                .limit(1)
            ).scalar_one_or_none()
            if candidate is not None:
                return candidate, goal

    raise ApiError(
        422,
        "TELEMETRY_TASK_REQUIRED",
        "A valid taskId is required to confirm this telemetry record as an execution log.",
        details={
            "violations": [
                {
                    "path": "taskId",
                    "code": "TASK_REQUIRED",
                    "message": "Provide a valid taskId owned by the current user.",
                }
            ]
        },
    )


def _format_log_content(record: PendingTelemetryRecord) -> str:
    if record.summary and record.summary != record.title:
        combined = f"{record.title} — {record.summary}"
    else:
        combined = record.title
    return clamp_text(combined.strip() or record.source, MAX_SUMMARY_LENGTH)


def confirm_pending_record(
    session: Session,
    *,
    user: User,
    record_public_id: str,
    action: ConfirmAction,
    task_public_id: str | None = None,
    minutes: int | None = None,
) -> TelemetryConfirmResult:
    """Confirm a staged telemetry record into an ``ExecutionLog`` or dismiss it.

    - Cross-user ``recordId`` or ``taskId`` always raises ``404 RESOURCE_NOT_FOUND``.
    - Re-sending the same terminal action is idempotent (no duplicate log write).
    - Sending the opposite action on an already-resolved record raises ``409``.
    """

    record = session.execute(
        select(PendingTelemetryRecord)
        .where(
            PendingTelemetryRecord.public_id == record_public_id,
            PendingTelemetryRecord.user_id == user.id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if record is None:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "The telemetry record does not exist.")

    # Validate explicit taskId ownership even on already-resolved records so cross-user
    # probes never leak state via 409 instead of 404.
    if task_public_id is not None:
        resolve_owned_task(session, task_public_id, user.id)

    if record.status == "CONFIRMED":
        if action != "confirm_log":
            raise ApiError(
                409,
                "TELEMETRY_ALREADY_RESOLVED",
                "This telemetry record has already been confirmed.",
            )
        existing_log = session.execute(
            select(ExecutionLog).where(
                ExecutionLog.user_id == user.id,
                ExecutionLog.idempotency_key == _confirm_idempotency_key(record.public_id),
            )
        ).scalar_one_or_none()
        goal_map, task_map = resolve_record_public_ids(session, [record])
        return TelemetryConfirmResult(
            record=record,
            goal_public_id=goal_map.get(record.goal_id) if record.goal_id is not None else None,
            task_public_id=task_map.get(record.task_id) if record.task_id is not None else None,
            execution_log_id=existing_log.public_id if existing_log is not None else None,
        )

    if record.status == "DISMISSED":
        if action != "dismiss":
            raise ApiError(
                409,
                "TELEMETRY_ALREADY_RESOLVED",
                "This telemetry record has already been dismissed.",
            )
        goal_map, task_map = resolve_record_public_ids(session, [record])
        return TelemetryConfirmResult(
            record=record,
            goal_public_id=goal_map.get(record.goal_id) if record.goal_id is not None else None,
            task_public_id=task_map.get(record.task_id) if record.task_id is not None else None,
            execution_log_id=None,
        )

    now = datetime.now(UTC)

    if action == "dismiss":
        record.status = "DISMISSED"
        record.resolved_at = now
        session.flush()
        goal_map, task_map = resolve_record_public_ids(session, [record])
        return TelemetryConfirmResult(
            record=record,
            goal_public_id=goal_map.get(record.goal_id) if record.goal_id is not None else None,
            task_public_id=task_map.get(record.task_id) if record.task_id is not None else None,
            execution_log_id=None,
        )

    task, _task_goal = _resolve_confirm_target_task(
        session,
        user_id=user.id,
        record=record,
        task_public_id=task_public_id,
    )
    goal = _lock_owned_goal(session, task.goal_id, user.id)
    actual_minutes = (
        max(0, min(int(minutes), MAX_OBSERVED_MINUTES))
        if minutes is not None
        else max(0, int(record.observed_minutes))
    )
    content = _format_log_content(record)
    idempotency_key = _confirm_idempotency_key(record.public_id)
    fingerprint = _confirm_fingerprint(
        record.public_id, task.public_id, actual_minutes, content
    )

    existing_log = session.execute(
        select(ExecutionLog).where(
            ExecutionLog.user_id == user.id,
            ExecutionLog.task_id == task.id,
            ExecutionLog.idempotency_key == idempotency_key,
        )
    ).scalar_one_or_none()

    if existing_log is None:
        revision_before = goal.revision
        log = ExecutionLog(
            user_id=user.id,
            goal_id=goal.id,
            task_id=task.id,
            actual_minutes=actual_minutes,
            content=content,
            blocked_reason=None,
            recorded_at=now,
            idempotency_key=idempotency_key,
            request_fingerprint=fingerprint,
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
                    "actualMinutes": actual_minutes,
                    "content": content,
                    "blockedReason": None,
                    "recordedAt": now.isoformat(),
                    "telemetryRecordId": record.public_id,
                    "telemetrySource": record.source,
                    "externalEventId": record.external_event_id,
                },
                reason=f"telemetry:{record.source}:{record.public_id}",
                source_version_before=revision_before,
                source_version_after=goal.revision,
                actor="USER",
            )
        )
    else:
        log = existing_log

    record.goal_id = goal.id
    record.task_id = task.id
    record.observed_minutes = actual_minutes
    record.status = "CONFIRMED"
    record.resolved_at = now
    session.flush()

    return TelemetryConfirmResult(
        record=record,
        goal_public_id=goal.public_id,
        task_public_id=task.public_id,
        execution_log_id=log.public_id,
    )


__all__ = [
    "ConfirmAction",
    "MAX_EXTERNAL_EVENT_ID_LENGTH",
    "MAX_OBSERVED_MINUTES",
    "MAX_SUMMARY_LENGTH",
    "MAX_TITLE_LENGTH",
    "SIGNATURE_PREFIX",
    "SampleTelemetrySource",
    "TELEMETRY_SECRET_ENV",
    "TelemetryConfirmResult",
    "TelemetrySource",
    "TelemetryStatus",
    "WEBHOOK_SECRET_ENV",
    "configured_telemetry_hmac_secret",
    "confirm_pending_record",
    "ingest_pending_record",
    "list_pending_records",
    "resolve_goal_and_task",
    "resolve_owned_goal",
    "resolve_owned_task",
    "resolve_record_public_ids",
    "simulate_sample",
    "verify_hmac_signature",
]
