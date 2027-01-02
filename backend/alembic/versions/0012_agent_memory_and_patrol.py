"""Add user_memory_items and patrol_alerts tables for GoalRoute 2.0 B2.

Revision ID: 0012_agent_memory_and_patrol
Revises: 0011_session_create_idempotency
Create Date: 2027-01-02

Additive only: creates ``user_memory_items`` (bi-temporal personal memory items)
and ``patrol_alerts`` (lazy-tick proactive patrol alerts), both strictly
scoped by ``user_id`` with zero changes to the existing 15 core tables.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0012_agent_memory_and_patrol"
down_revision: str | None = "0011_session_create_idempotency"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_memory_items",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), nullable=True),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "tags",
            postgresql.JSONB(),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "confidence",
            sa.Float(),
            server_default=sa.text("0.8"),
            nullable=False,
        ),
        sa.Column(
            "valid_from",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("valid_to", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "recall_count",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("last_recalled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.CheckConstraint(
            "kind IN ('PREFERENCE', 'HABIT', 'LESSON', 'FACT')",
            name=op.f("ck_user_memory_items_kind_allowed"),
        ),
        sa.CheckConstraint(
            "char_length(content) >= 1 AND char_length(content) <= 4000",
            name=op.f("ck_user_memory_items_content_length"),
        ),
        sa.CheckConstraint(
            "confidence >= 0.0 AND confidence <= 1.0",
            name=op.f("ck_user_memory_items_confidence_range"),
        ),
        sa.CheckConstraint(
            "valid_to IS NULL OR valid_to >= valid_from",
            name=op.f("ck_user_memory_items_valid_window_ordered"),
        ),
        sa.CheckConstraint(
            "recall_count >= 0",
            name=op.f("ck_user_memory_items_recall_count_non_negative"),
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"],
            ["goals.id"],
            name=op.f("fk_user_memory_items_goal_id_goals"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_user_memory_items_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_memory_items")),
        sa.UniqueConstraint("public_id", name=op.f("uq_user_memory_items_public_id")),
    )
    op.create_index(
        "ix_user_memory_items_user_id",
        "user_memory_items",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_user_memory_items_user_id_valid_from",
        "user_memory_items",
        ["user_id", "valid_from"],
        unique=False,
    )
    op.create_index(
        "ix_user_memory_items_goal_id",
        "user_memory_items",
        ["goal_id"],
        unique=False,
    )

    op.create_table(
        "patrol_alerts",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), nullable=True),
        sa.Column("rule_code", sa.Text(), nullable=False),
        sa.Column("severity", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column(
            "suggested_action",
            postgresql.JSONB(),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.Text(),
            server_default=sa.text("'OPEN'"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.CheckConstraint(
            "rule_code IN ('STALE_GOAL', 'DEADLINE_RISK', 'BLOCKED_CASCADE', "
            "'CROSS_GOAL_OVERLOAD', 'CHRONIC_DEFERRAL')",
            name=op.f("ck_patrol_alerts_rule_code_allowed"),
        ),
        sa.CheckConstraint(
            "severity IN ('info', 'warning', 'critical')",
            name=op.f("ck_patrol_alerts_severity_allowed"),
        ),
        sa.CheckConstraint(
            "char_length(title) >= 1 AND char_length(title) <= 200",
            name=op.f("ck_patrol_alerts_title_length"),
        ),
        sa.CheckConstraint(
            "char_length(summary) >= 1 AND char_length(summary) <= 2000",
            name=op.f("ck_patrol_alerts_summary_length"),
        ),
        sa.CheckConstraint(
            "status IN ('OPEN', 'DISMISSED', 'RESOLVED')",
            name=op.f("ck_patrol_alerts_status_allowed"),
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"],
            ["goals.id"],
            name=op.f("fk_patrol_alerts_goal_id_goals"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_patrol_alerts_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_patrol_alerts")),
        sa.UniqueConstraint("public_id", name=op.f("uq_patrol_alerts_public_id")),
    )
    op.create_index(
        "ix_patrol_alerts_user_id",
        "patrol_alerts",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_patrol_alerts_user_id_status_created_at",
        "patrol_alerts",
        ["user_id", "status", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_patrol_alerts_goal_id",
        "patrol_alerts",
        ["goal_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_patrol_alerts_goal_id", table_name="patrol_alerts")
    op.drop_index("ix_patrol_alerts_user_id_status_created_at", table_name="patrol_alerts")
    op.drop_index("ix_patrol_alerts_user_id", table_name="patrol_alerts")
    op.drop_table("patrol_alerts")

    op.drop_index("ix_user_memory_items_goal_id", table_name="user_memory_items")
    op.drop_index("ix_user_memory_items_user_id_valid_from", table_name="user_memory_items")
    op.drop_index("ix_user_memory_items_user_id", table_name="user_memory_items")
    op.drop_table("user_memory_items")
