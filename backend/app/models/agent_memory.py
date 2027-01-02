"""ORM models for GoalRoute 2.0/3.0 B2: temporal memory, patrol alerts, personal skills.

Schema contract: docs/design/20-GoalRoute2.0共享契约.md (§2 migration 0012 & §6.2 migration 0014).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.entities import IdMixin, _in_list

MEMORY_KINDS = ("PREFERENCE", "HABIT", "LESSON", "FACT")
PATROL_RULE_CODES = (
    "STALE_GOAL",
    "DEADLINE_RISK",
    "BLOCKED_CASCADE",
    "CROSS_GOAL_OVERLOAD",
    "CHRONIC_DEFERRAL",
)
PATROL_SEVERITIES = ("info", "warning", "critical")
PATROL_ALERT_STATUSES = ("OPEN", "DISMISSED", "RESOLVED")


class UserMemoryItem(IdMixin, Base):
    """Bi-temporal auditable personal memory item owned by a single user.

    Deletions are physical hard deletes (no tombstones) so forgotten items can
    never leak back into future recall traces.
    """

    __tablename__ = "user_memory_items"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    goal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("goals.id", ondelete="SET NULL"), nullable=True
    )
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    tags: Mapped[list[str]] = mapped_column(
        JSONB, nullable=False, server_default=text("'[]'::jsonb"), default=list
    )
    confidence: Mapped[float] = mapped_column(
        Float, nullable=False, server_default=text("0.8"), default=0.8
    )
    valid_from: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    valid_to: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    recall_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    last_recalled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        CheckConstraint(_in_list("kind", MEMORY_KINDS), name="kind_allowed"),
        CheckConstraint(
            "char_length(content) >= 1 AND char_length(content) <= 4000",
            name="content_length",
        ),
        CheckConstraint("confidence >= 0.0 AND confidence <= 1.0", name="confidence_range"),
        CheckConstraint(
            "valid_to IS NULL OR valid_to >= valid_from",
            name="valid_window_ordered",
        ),
        CheckConstraint("recall_count >= 0", name="recall_count_non_negative"),
        Index("ix_user_memory_items_user_id", "user_id"),
        Index("ix_user_memory_items_user_id_valid_from", "user_id", "valid_from"),
        Index("ix_user_memory_items_goal_id", "goal_id"),
    )


class PatrolAlert(IdMixin, Base):
    """Proactive lazy-tick patrol alert generated for a single user."""

    __tablename__ = "patrol_alerts"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    goal_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("goals.id", ondelete="SET NULL"), nullable=True
    )
    rule_code: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_action: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb"), default=dict
    )
    status: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'OPEN'"), default="OPEN"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint(_in_list("rule_code", PATROL_RULE_CODES), name="rule_code_allowed"),
        CheckConstraint(_in_list("severity", PATROL_SEVERITIES), name="severity_allowed"),
        CheckConstraint(
            "char_length(title) >= 1 AND char_length(title) <= 200",
            name="title_length",
        ),
        CheckConstraint(
            "char_length(summary) >= 1 AND char_length(summary) <= 2000",
            name="summary_length",
        ),
        CheckConstraint(_in_list("status", PATROL_ALERT_STATUSES), name="status_allowed"),
        Index("ix_patrol_alerts_user_id", "user_id"),
        Index("ix_patrol_alerts_user_id_status_created_at", "user_id", "status", "created_at"),
        Index("ix_patrol_alerts_goal_id", "goal_id"),
    )


class PersonalSkill(IdMixin, Base):
    """Distilled personal execution method card (SKILL.md) owned by a single user."""

    __tablename__ = "personal_skills"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    slug: Mapped[str] = mapped_column(String(80), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    trigger_condition: Mapped[str] = mapped_column(Text, nullable=False)
    strategy: Mapped[str] = mapped_column(Text, nullable=False)
    markdown_body: Mapped[str] = mapped_column(Text, nullable=False)
    enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true"), default=True
    )
    confidence: Mapped[float] = mapped_column(
        Float, nullable=False, server_default=text("0.8"), default=0.8
    )
    source_log_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
        onupdate=text("now()"),
    )

    __table_args__ = (
        CheckConstraint(
            "char_length(slug) >= 1 AND char_length(slug) <= 80",
            name="slug_length",
        ),
        CheckConstraint(
            "char_length(title) >= 1 AND char_length(title) <= 200",
            name="title_length",
        ),
        CheckConstraint(
            "char_length(trigger_condition) >= 1 AND char_length(trigger_condition) <= 1000",
            name="trigger_condition_length",
        ),
        CheckConstraint(
            "char_length(strategy) >= 1 AND char_length(strategy) <= 2000",
            name="strategy_length",
        ),
        CheckConstraint(
            "char_length(markdown_body) >= 1 AND char_length(markdown_body) <= 16000",
            name="markdown_body_length",
        ),
        CheckConstraint("confidence >= 0.0 AND confidence <= 1.0", name="confidence_range"),
        CheckConstraint(
            "source_log_count >= 0",
            name="source_log_count_non_negative",
        ),
        UniqueConstraint("user_id", "slug", name="uq_personal_skills_user_id_slug"),
        Index("ix_personal_skills_user_id", "user_id"),
        Index("ix_personal_skills_user_id_updated_at", "user_id", "updated_at"),
    )


__all__ = [
    "MEMORY_KINDS",
    "PATROL_ALERT_STATUSES",
    "PATROL_RULE_CODES",
    "PATROL_SEVERITIES",
    "PatrolAlert",
    "PersonalSkill",
    "UserMemoryItem",
]
