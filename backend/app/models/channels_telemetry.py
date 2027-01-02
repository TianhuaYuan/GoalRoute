"""SQLAlchemy 2 ORM models for Wave 2 B3 (WeChat, GRTP telemetry inbox, SM-2 review).

Shared contract: docs/design/20-GoalRoute2.0共享契约.md (§5.1).
All tables enforce strict ``user_id`` ownership isolation and use opaque ULID
``public_id`` identifiers via ``IdMixin``.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.entities import IdMixin, TimestampMixin

WECHAT_MODES: tuple[str, ...] = ("SIMULATOR", "ILINK")
WECHAT_STATUSES: tuple[str, ...] = ("UNBOUND", "WAITING_SCAN", "BOUND")
TELEMETRY_SOURCES: tuple[str, ...] = (
    "github",
    "leetcode",
    "anki",
    "wakatime",
    "mcp",
    "webhook",
)
TELEMETRY_STATUSES: tuple[str, ...] = ("PENDING", "CONFIRMED", "DISMISSED")

_JSONB_VARIANT = JSON().with_variant(JSONB(), "postgresql")


def _in_list(column: str, values: tuple[str, ...]) -> str:
    joined = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({joined})"


class WechatBinding(IdMixin, TimestampMixin, Base):
    """Per-user WeChat personal agent channel binding (iLink or local simulator)."""

    __tablename__ = "wechat_bindings"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    mode: Mapped[str] = mapped_column(
        Text, nullable=False, default="SIMULATOR", server_default=text("'SIMULATOR'")
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="UNBOUND", server_default=text("'UNBOUND'")
    )
    bot_token_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    ilink_base_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    peer_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    display_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    qr_payload: Mapped[str | None] = mapped_column(Text, nullable=True)
    recent_messages: Mapped[list[dict[str, Any]]] = mapped_column(
        _JSONB_VARIANT, nullable=False, default=list, server_default=text("'[]'")
    )
    last_active_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    __table_args__ = (
        CheckConstraint(_in_list("mode", WECHAT_MODES), name="mode_allowed"),
        CheckConstraint(_in_list("status", WECHAT_STATUSES), name="status_allowed"),
        CheckConstraint(
            "display_name IS NULL OR char_length(display_name) <= 120",
            name="display_name_length",
        ),
        Index("ix_wechat_bindings_user_id", "user_id"),
    )


class PendingTelemetryRecord(IdMixin, Base):
    """GRTP-v1 staged external telemetry awaiting explicit user confirmation.

    Ingesting into this table NEVER mutates ``execution_logs`` or advances
    ``goals.revision``.
    """

    __tablename__ = "pending_telemetry_records"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    goal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("goals.id", ondelete="SET NULL"), nullable=True
    )
    task_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    source: Mapped[str] = mapped_column(Text, nullable=False)
    external_event_id: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=text("''")
    )
    observed_minutes: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    payload: Mapped[dict[str, Any]] = mapped_column(
        _JSONB_VARIANT, nullable=False, default=dict, server_default=text("'{}'")
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, default="PENDING", server_default=text("'PENDING'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "source",
            "external_event_id",
            name="uq_pending_telemetry_user_source_event",
        ),
        CheckConstraint(_in_list("source", TELEMETRY_SOURCES), name="source_allowed"),
        CheckConstraint(_in_list("status", TELEMETRY_STATUSES), name="status_allowed"),
        CheckConstraint(
            "observed_minutes >= 0", name="observed_minutes_non_negative"
        ),
        CheckConstraint(
            "char_length(external_event_id) <= 255", name="external_event_id_length"
        ),
        CheckConstraint("char_length(title) <= 300", name="title_length"),
        CheckConstraint("char_length(summary) <= 2000", name="summary_length"),
        Index("ix_pending_telemetry_records_user_id", "user_id"),
        Index(
            "ix_pending_telemetry_records_user_status_created",
            "user_id",
            "status",
            "created_at",
        ),
    )


class ReviewCard(IdMixin, Base):
    """SM-2 spaced-repetition flashcard scoped to a user (and optional goal/task)."""

    __tablename__ = "review_cards"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    goal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("goals.id", ondelete="SET NULL"), nullable=True
    )
    task_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    front: Mapped[str] = mapped_column(Text, nullable=False)
    back: Mapped[str] = mapped_column(Text, nullable=False)
    easiness_factor: Mapped[float] = mapped_column(
        Float, nullable=False, default=2.5, server_default=text("2.5")
    )
    interval_days: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default=text("1")
    )
    repetitions: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default=text("0")
    )
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    last_reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        CheckConstraint("easiness_factor >= 1.3", name="easiness_factor_min"),
        CheckConstraint("interval_days >= 0", name="interval_days_non_negative"),
        CheckConstraint("repetitions >= 0", name="repetitions_non_negative"),
        CheckConstraint("char_length(front) <= 2000", name="front_length"),
        CheckConstraint("char_length(back) <= 4000", name="back_length"),
        Index("ix_review_cards_user_id", "user_id"),
        Index("ix_review_cards_user_id_due_date", "user_id", "due_date"),
        Index(
            "ix_review_cards_user_id_goal_id_due_date",
            "user_id",
            "goal_id",
            "due_date",
        ),
    )
