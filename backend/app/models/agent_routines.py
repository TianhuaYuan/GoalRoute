"""ORM model for GoalRoute 4.0 B2: scheduled personal agent routines.

Schema contract: docs/design/20-GoalRoute2.0共享契约.md (§7.1 migration 0015_agent_routines).
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.entities import IdMixin, _in_list

ROUTINE_KINDS = (
    "morning_brief",
    "overload_patrol",
    "dream_consolidate",
    "review_nudge",
)


class AgentRoutine(IdMixin, Base):
    """Per-user scheduled agent routine owned strictly by a single user."""

    __tablename__ = "agent_routines"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    slug: Mapped[str] = mapped_column(String(80), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    schedule_label: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true"), default=True
    )
    push_to_wechat: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false"), default=False
    )
    last_run_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    run_count: Mapped[int] = mapped_column(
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
        CheckConstraint(_in_list("kind", ROUTINE_KINDS), name="kind_allowed"),
        CheckConstraint(
            "char_length(slug) >= 1 AND char_length(slug) <= 80",
            name="slug_length",
        ),
        CheckConstraint(
            "char_length(title) >= 1 AND char_length(title) <= 200",
            name="title_length",
        ),
        CheckConstraint(
            "char_length(description) >= 1 AND char_length(description) <= 1000",
            name="description_length",
        ),
        CheckConstraint(
            "char_length(schedule_label) >= 1 AND char_length(schedule_label) <= 120",
            name="schedule_label_length",
        ),
        CheckConstraint(
            "last_summary IS NULL OR char_length(last_summary) <= 2000",
            name="last_summary_length",
        ),
        CheckConstraint("run_count >= 0", name="run_count_non_negative"),
        UniqueConstraint("user_id", "slug", name="uq_agent_routines_user_id_slug"),
        Index("ix_agent_routines_user_id", "user_id"),
        Index("ix_agent_routines_user_id_updated_at", "user_id", "updated_at"),
    )


__all__ = [
    "ROUTINE_KINDS",
    "AgentRoutine",
]
