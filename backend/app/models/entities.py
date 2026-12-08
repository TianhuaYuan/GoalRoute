"""Persistence model for docs/design/02-data-model.md (revision 0002).

Only enums frozen by Contract v0.1 and the approved U-items are constrained
with CHECK clauses. Values that are still pending (priority, goal status,
full task transition matrix) deliberately have no enum CHECK.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, new_public_id

TASK_STATUSES = ("TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED")
ATTEMPT_STATUSES = ("RUNNING", "PENDING_REVIEW", "FAILED", "TIMED_OUT", "CANCELLED")
PROPOSAL_STATUSES = ("PENDING_REVIEW", "APPLIED", "REJECTED")
CONFIRMATION_STATUSES = (
    "PROCESSING",
    "SUCCEEDED",
    "BUSINESS_FAILED",
    "FAILED_ROLLED_BACK",
    "INTERRUPTED_UNCERTAIN",
)
# Internal values added by 0006 for R12. They are not public Contract enums;
# the CHECK clauses keep the persisted rows inside the documented set while the
# API layer remains free to present them differently. R5 traces are owned by
# the backend planning line (planning_traces, revision 0005_planning_trace).
AGENT_SESSION_STATUSES = ("ACTIVE", "CLOSED")
AGENT_MESSAGE_ROLES = ("USER", "ASSISTANT", "TOOL", "SYSTEM")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    joined = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({joined})"


class IdMixin:
    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    public_id: Mapped[str] = mapped_column(
        String(32), nullable=False, unique=True, default=new_public_id
    )


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
        onupdate=text("now()"),
    )


class User(IdMixin, TimestampMixin, Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(Text, nullable=False)
    password_hash: Mapped[str] = mapped_column(Text, nullable=False)
    display_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    timezone: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'Asia/Shanghai'")
    )
    assistant_due_soon_days: Mapped[int | None] = mapped_column(Integer, nullable=True)

    __table_args__ = (
        CheckConstraint(
            "display_name IS NULL OR char_length(display_name) <= 100",
            name="display_name_length",
        ),
        CheckConstraint("assistant_due_soon_days IS NULL OR assistant_due_soon_days BETWEEN 0 AND 30",
                        name="assistant_due_soon_days_range"),
        Index("ix_users_email_lower", text("lower(email)"), unique=True),
    )


class AuthSession(IdMixin, Base):
    __tablename__ = "auth_sessions"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    csrf_token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rotated_from_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("auth_sessions.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        Index("ix_auth_sessions_user_id", "user_id"),
        Index("ix_auth_sessions_expires_at", "expires_at"),
    )


class Goal(IdMixin, TimestampMixin, Base):
    __tablename__ = "goals"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category: Mapped[str | None] = mapped_column(Text, nullable=True)
    priority: Mapped[str] = mapped_column(Text, nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    weekly_available_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completion_criteria: Mapped[str | None] = mapped_column(Text, nullable=True)
    revision: Mapped[int] = mapped_column(
        BigInteger, nullable=False, server_default=text("1")
    )

    __table_args__ = (
        CheckConstraint("char_length(title) <= 200", name="title_length"),
        CheckConstraint(
            "description IS NULL OR char_length(description) <= 2000",
            name="description_length",
        ),
        CheckConstraint("char_length(priority) <= 32", name="priority_length"),
        CheckConstraint(
            "weekly_available_minutes IS NULL OR weekly_available_minutes >= 0",
            name="weekly_available_minutes_non_negative",
        ),
        CheckConstraint(
            "completion_criteria IS NULL OR char_length(completion_criteria) <= 2000",
            name="completion_criteria_length",
        ),
        CheckConstraint("revision >= 1", name="revision_positive"),
        Index("ix_goals_user_id", "user_id"),
    )


class Stage(IdMixin, TimestampMixin, Base):
    __tablename__ = "stages"

    goal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("goals.id"), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        UniqueConstraint("goal_id", "id", name="uq_stages_goal_id_id"),
        CheckConstraint("char_length(title) <= 200", name="title_length"),
        CheckConstraint("order_index >= 1", name="order_index_positive"),
        Index("ix_stages_goal_id_order_index", "goal_id", "order_index"),
    )


class Task(IdMixin, TimestampMixin, Base):
    __tablename__ = "tasks"

    goal_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    stage_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    parent_task_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'TODO'"))
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    priority: Mapped[str] = mapped_column(Text, nullable=False)
    planned_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    completion_criteria: Mapped[str] = mapped_column(Text, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(["goal_id"], ["goals.id"], name="fk_tasks_goal_id_goals"),
        ForeignKeyConstraint(
            ["goal_id", "stage_id"], ["stages.goal_id", "stages.id"],
            name="fk_tasks_goal_id_stage_id_stages",
        ),
        ForeignKeyConstraint(
            ["goal_id", "stage_id", "parent_task_id"],
            ["tasks.goal_id", "tasks.stage_id", "tasks.id"],
            name="fk_tasks_goal_id_stage_id_parent_task_id_tasks",
        ),
        UniqueConstraint("goal_id", "id", name="uq_tasks_goal_id_id"),
        UniqueConstraint("goal_id", "stage_id", "id", name="uq_tasks_goal_id_stage_id_id"),
        CheckConstraint("char_length(title) <= 200", name="title_length"),
        CheckConstraint(_in_list("status", TASK_STATUSES), name="status_allowed"),
        CheckConstraint("char_length(priority) <= 32", name="priority_length"),
        CheckConstraint("planned_minutes >= 0", name="planned_minutes_non_negative"),
        CheckConstraint("char_length(completion_criteria) <= 2000", name="criteria_length"),
        CheckConstraint(
            "parent_task_id IS NULL OR parent_task_id <> id", name="parent_not_self"
        ),
        CheckConstraint(
            "completed_at IS NULL OR status = 'COMPLETED'", name="completed_at_requires_completed"
        ),
        Index("ix_tasks_goal_id_status_due_date", "goal_id", "status", "due_date"),
    )


class ExecutionLog(IdMixin, Base):
    __tablename__ = "execution_logs"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    goal_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    task_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    actual_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    blocked_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    # Idempotency provenance needed to replay POST /tasks/{taskId}/execution-logs
    # without inserting a second row (D-2026-11-03-13 DEC-06).
    idempotency_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    request_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_version: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["goal_id", "task_id"], ["tasks.goal_id", "tasks.id"],
            name="fk_execution_logs_goal_id_task_id_tasks",
        ),
        CheckConstraint("actual_minutes >= 0", name="actual_minutes_non_negative"),
        CheckConstraint("char_length(content) <= 2000", name="content_length"),
        CheckConstraint(
            "blocked_reason IS NULL OR char_length(blocked_reason) <= 1000",
            name="blocked_reason_length",
        ),
        Index("ix_execution_logs_task_id_recorded_at", "task_id", "recorded_at"),
        Index("ix_execution_logs_goal_id_recorded_at", "goal_id", "recorded_at"),
        Index(
            "uq_execution_logs_idempotency",
            "user_id",
            "task_id",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
    )


class PlanningAttempt(IdMixin, Base):
    __tablename__ = "planning_attempts"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    goal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("goals.id"), nullable=False)
    client_request_id: Mapped[str] = mapped_column(UUID(as_uuid=False), nullable=False)
    request_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    mode: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'RUNNING'"))
    source_version: Mapped[int] = mapped_column(BigInteger, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancel_requested_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    failure_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    failure_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    executor_owner: Mapped[str] = mapped_column(UUID(as_uuid=False), nullable=False)
    executor_epoch: Mapped[int] = mapped_column(
        BigInteger, nullable=False, server_default=text("1")
    )
    lease_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        UniqueConstraint("goal_id", "client_request_id", name="uq_planning_attempts_request"),
        CheckConstraint("mode IN ('INITIAL', 'ADJUSTMENT')", name="mode_allowed"),
        CheckConstraint(_in_list("status", ATTEMPT_STATUSES), name="status_allowed"),
        CheckConstraint(
            "failure_message IS NULL OR char_length(failure_message) <= 500",
            name="failure_message_length",
        ),
        CheckConstraint("executor_epoch >= 1", name="executor_epoch_positive"),
        Index("ix_planning_attempts_status_lease_expires_at", "status", "lease_expires_at"),
        Index("ix_planning_attempts_goal_id_status", "goal_id", "status"),
    )


class PlanningTrace(IdMixin, Base):
    """Append-only pipeline observation for one planning attempt (R5).

    Only counts, timings, provider labels and failure reasons are stored; model
    prompts, raw outputs and chain-of-thought are never persisted.
    """

    __tablename__ = "planning_traces"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    goal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("goals.id"), nullable=False)
    attempt_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("planning_attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    step: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    provider: Mapped[str | None] = mapped_column(Text, nullable=True)
    duration_ms: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0")
    )
    detail: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        UniqueConstraint(
            "attempt_id", "sequence", name="uq_planning_traces_attempt_sequence"
        ),
        CheckConstraint(_in_list("status", ("OK", "FALLBACK", "FAILED")), name="status_allowed"),
        CheckConstraint("sequence >= 1", name="sequence_positive"),
        CheckConstraint("duration_ms >= 0", name="duration_ms_nonnegative"),
        CheckConstraint("char_length(step) <= 32", name="step_length"),
        CheckConstraint(
            "provider IS NULL OR char_length(provider) <= 32", name="provider_length"
        ),
        Index("ix_planning_traces_attempt_id", "attempt_id"),
    )


class Proposal(IdMixin, TimestampMixin, Base):
    __tablename__ = "proposals"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    goal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("goals.id"), nullable=False)
    attempt_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("planning_attempts.id"), nullable=False, unique=True
    )
    mode: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'PENDING_REVIEW'")
    )
    proposal_revision: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("1")
    )
    source_version: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source_captured_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    source_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    commands: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False)
    diffs: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint("mode IN ('INITIAL', 'ADJUSTMENT')", name="mode_allowed"),
        CheckConstraint(_in_list("status", PROPOSAL_STATUSES), name="status_allowed"),
        CheckConstraint("proposal_revision >= 1", name="proposal_revision_positive"),
        CheckConstraint(
            "status <> 'APPLIED' OR decided_at IS NOT NULL", name="applied_requires_decided_at"
        ),
        CheckConstraint(
            "status <> 'REJECTED' OR decided_at IS NOT NULL", name="rejected_requires_decided_at"
        ),
        CheckConstraint(
            "summary IS NULL OR char_length(summary) <= 2000", name="summary_length"
        ),
        CheckConstraint(
            "rejection_reason IS NULL OR char_length(rejection_reason) <= 500",
            name="rejection_reason_length",
        ),
        Index("ix_proposals_user_id_goal_id_status", "user_id", "goal_id", "status"),
        Index("ix_proposals_goal_id_created_at", "goal_id", "created_at"),
    )


class ConfirmationExecution(IdMixin, TimestampMixin, Base):
    __tablename__ = "confirmation_executions"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    proposal_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("proposals.id"), nullable=False
    )
    operation: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'CONFIRM'")
    )
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    request_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    request_body: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'PROCESSING'")
    )
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    saved_error_code: Mapped[str | None] = mapped_column(Text, nullable=True)
    saved_error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    saved_error_details: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source_version: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    current_version: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    applied_entities: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB, nullable=True)
    readback: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    lease_owner: Mapped[str] = mapped_column(UUID(as_uuid=False), nullable=False)
    lease_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    executor_backend_pid: Mapped[int | None] = mapped_column(Integer, nullable=True)

    __table_args__ = (
        UniqueConstraint(
            "user_id", "proposal_id", "operation", "idempotency_key",
            name="uq_confirmation_executions_idempotency",
        ),
        CheckConstraint("operation = 'CONFIRM'", name="operation_allowed"),
        CheckConstraint(_in_list("status", CONFIRMATION_STATUSES), name="status_allowed"),
        CheckConstraint(
            "saved_error_message IS NULL OR char_length(saved_error_message) <= 300",
            name="saved_error_message_length",
        ),
        CheckConstraint(
            "status <> 'SUCCEEDED' OR (applied_at IS NOT NULL AND current_version IS NOT NULL)",
            name="succeeded_requires_result",
        ),
        CheckConstraint(
            "status NOT IN ('BUSINESS_FAILED', 'FAILED_ROLLED_BACK') OR "
            "(http_status IS NOT NULL AND saved_error_code IS NOT NULL)",
            name="failure_requires_saved_error",
        ),
        CheckConstraint(
            "status <> 'BUSINESS_FAILED' OR saved_error_message IS NOT NULL",
            name="business_failure_requires_message",
        ),
        Index("ix_confirmation_executions_proposal_id_created_at", "proposal_id", "created_at"),
        Index(
            "ix_confirmation_executions_status_lease_expires_at", "status", "lease_expires_at"
        ),
        Index(
            "uq_confirmation_executions_success_per_proposal",
            "proposal_id",
            unique=True,
            postgresql_where=text("status = 'SUCCEEDED'"),
        ),
    )


class GoalAudit(IdMixin, Base):
    __tablename__ = "goal_audits"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    goal_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("goals.id"), nullable=False)
    entity_type: Mapped[str] = mapped_column(Text, nullable=False)
    entity_public_id: Mapped[str] = mapped_column(Text, nullable=False)
    operation: Mapped[str] = mapped_column(Text, nullable=False)
    before_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    after_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_version_before: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source_version_after: Mapped[int] = mapped_column(BigInteger, nullable=False)
    proposal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("proposals.id"), nullable=True
    )
    confirmation_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("confirmation_executions.id"), nullable=True
    )
    actor: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        CheckConstraint(
            "entity_type IN ('GOAL', 'STAGE', 'TASK', 'EXECUTION_LOG')",
            name="entity_type_allowed",
        ),
        CheckConstraint(
            "operation IN ('CREATE', 'UPDATE', 'REOPEN', 'LOG')", name="operation_allowed"
        ),
        CheckConstraint("actor IN ('USER', 'CONFIRMATION')", name="actor_allowed"),
        CheckConstraint("reason IS NULL OR char_length(reason) <= 500", name="reason_length"),
        Index("ix_goal_audits_goal_id_created_at", "goal_id", "created_at"),
        Index("ix_goal_audits_confirmation_id", "confirmation_id"),
        Index("ix_goal_audits_proposal_id", "proposal_id"),
    )


class ModelSetting(Base):
    """Single-row runtime model provider configuration (2026-11-14).

    The row only carries overrides: an empty text column means "inherit the
    `.env` value", so clearing a field restores deployment defaults. The API
    key is stored as Fernet ciphertext plus its last four characters for the
    write-only echo; plaintext never reaches this table or the logs.
    """

    __tablename__ = "model_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    provider: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("''"))
    base_url: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("''"))
    model_name: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("''"))
    api_key_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    api_key_last4: Mapped[str | None] = mapped_column(String(4), nullable=True)
    timeout_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_by_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    __table_args__ = (
        CheckConstraint("id = 1", name="model_settings_single_row"),
        CheckConstraint(
            "provider IN ('', 'mock', 'deterministic', 'openai')",
            name="model_settings_provider_allowed",
        ),
        CheckConstraint(
            "char_length(base_url) <= 500", name="model_settings_base_url_length"
        ),
        CheckConstraint(
            "char_length(model_name) <= 200", name="model_settings_model_name_length"
        ),
        CheckConstraint(
            "timeout_seconds IS NULL OR (timeout_seconds >= 1 AND timeout_seconds <= 120)",
            name="model_settings_timeout_range",
        ),
    )


class ModelSettingsAudit(Base):
    """Append-only trail for the global model configuration.

    Reuses the `goal_audits` JSONB idea without its goal/source-version
    requirements, which do not exist for a process-wide setting. Each row keeps
    the actor (email survives a deleted account), the fields that actually
    changed, and the request id for cross-referencing logs. The API key is
    recorded as `set` / `cleared` only, never as a value.
    """

    __tablename__ = "model_settings_audits"

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor_email: Mapped[str] = mapped_column(Text, nullable=False)
    changes: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False)
    request_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    __table_args__ = (Index("ix_model_settings_audits_created_at", "created_at"),)


class AgentSession(IdMixin, TimestampMixin, Base):
    """Product-level conversation session (R12), separate from auth_sessions.

    A session may be general or bound to one goal. Messages remain an
    append-only transcript; a new session always re-reads formal facts instead
    of trusting the old transcript (ADR-0005).
    """

    __tablename__ = "agent_sessions"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    goal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("goals.id"), nullable=True
    )
    title: Mapped[str | None] = mapped_column(Text, nullable=True)
    create_idempotency_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    create_request_fingerprint: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'ACTIVE'")
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    last_activity_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint("title IS NULL OR char_length(title) <= 200", name="title_length"),
        CheckConstraint(_in_list("status", AGENT_SESSION_STATUSES), name="status_allowed"),
        Index("ix_agent_sessions_user_id_last_activity_at", "user_id", "last_activity_at"),
        Index("ix_agent_sessions_goal_id_started_at", "goal_id", "started_at"),
        Index("uq_agent_sessions_user_create_key", "user_id", "create_idempotency_key", unique=True),
    )


class AgentMessage(IdMixin, Base):
    """Append-only message in an agent session (R12).

    ``attempt_id`` / ``proposal_id`` link a message to the planning trace it
    produced or consumed. ``payload`` holds structured references only; message
    bodies stay in ``content`` and must not contain credentials or full model
    context (03 §7).
    """

    __tablename__ = "agent_messages"

    session_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("agent_sessions.id"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id"), nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    sequence_no: Mapped[int] = mapped_column(Integer, nullable=False)
    attempt_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("planning_attempts.id"), nullable=True
    )
    proposal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("proposals.id"), nullable=True
    )
    payload: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    # Append replay support (revision 0007). NULL keeps rows written before the
    # column existed and rows that did not carry an Idempotency-Key valid.
    idempotency_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    request_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        UniqueConstraint("session_id", "sequence_no", name="uq_agent_messages_session_sequence"),
        CheckConstraint(_in_list("role", AGENT_MESSAGE_ROLES), name="role_allowed"),
        CheckConstraint("char_length(content) <= 8000", name="content_length"),
        CheckConstraint("sequence_no >= 1", name="sequence_positive"),
        Index("ix_agent_messages_session_id_created_at", "session_id", "created_at"),
        Index("ix_agent_messages_attempt_id", "attempt_id"),
        Index(
            "uq_agent_messages_idempotency",
            "session_id",
            "idempotency_key",
            unique=True,
            postgresql_where=text("idempotency_key IS NOT NULL"),
        ),
    )


