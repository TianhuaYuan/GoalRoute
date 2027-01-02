# NOTE: When merging feat/be-b3-wechat-telemetry into main after B2, change down_revision to "0012_agent_memory_and_patrol" (single line).
"""WeChat channel bindings, GRTP telemetry inbox, and SM-2 review cards.

Revision ID: 0013_wechat_telemetry_sm2
Revises: 0011_session_create_idempotency
Create Date: 2027-01-02

Additive only: creates ``wechat_bindings``, ``pending_telemetry_records``,
and ``review_cards`` with strict ``user_id`` indexing and ownership isolation.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0013_wechat_telemetry_sm2"
down_revision: str | None = "0011_session_create_idempotency"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "wechat_bindings",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "mode", sa.Text(), server_default=sa.text("'SIMULATOR'"), nullable=False
        ),
        sa.Column(
            "status", sa.Text(), server_default=sa.text("'UNBOUND'"), nullable=False
        ),
        sa.Column("bot_token_enc", sa.Text(), nullable=True),
        sa.Column("ilink_base_url", sa.Text(), nullable=True),
        sa.Column("peer_id", sa.Text(), nullable=True),
        sa.Column("display_name", sa.Text(), nullable=True),
        sa.Column("qr_payload", sa.Text(), nullable=True),
        sa.Column(
            "recent_messages",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("last_active_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "mode IN ('SIMULATOR', 'ILINK')",
            name=op.f("ck_wechat_bindings_mode_allowed"),
        ),
        sa.CheckConstraint(
            "status IN ('UNBOUND', 'WAITING_SCAN', 'BOUND')",
            name=op.f("ck_wechat_bindings_status_allowed"),
        ),
        sa.CheckConstraint(
            "display_name IS NULL OR char_length(display_name) <= 120",
            name=op.f("ck_wechat_bindings_display_name_length"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_wechat_bindings_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_wechat_bindings")),
        sa.UniqueConstraint("public_id", name=op.f("uq_wechat_bindings_public_id")),
        sa.UniqueConstraint("user_id", name=op.f("uq_wechat_bindings_user_id")),
    )
    op.create_index(
        "ix_wechat_bindings_user_id", "wechat_bindings", ["user_id"], unique=False
    )

    op.create_table(
        "pending_telemetry_records",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), nullable=True),
        sa.Column("task_id", sa.BigInteger(), nullable=True),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("external_event_id", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("summary", sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column(
            "observed_minutes", sa.Integer(), server_default=sa.text("0"), nullable=False
        ),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "status", sa.Text(), server_default=sa.text("'PENDING'"), nullable=False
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
            "source IN ('github', 'leetcode', 'anki', 'wakatime', 'mcp', 'webhook')",
            name=op.f("ck_pending_telemetry_records_source_allowed"),
        ),
        sa.CheckConstraint(
            "status IN ('PENDING', 'CONFIRMED', 'DISMISSED')",
            name=op.f("ck_pending_telemetry_records_status_allowed"),
        ),
        sa.CheckConstraint(
            "observed_minutes >= 0",
            name=op.f("ck_pending_telemetry_records_observed_minutes_non_negative"),
        ),
        sa.CheckConstraint(
            "char_length(external_event_id) <= 255",
            name=op.f("ck_pending_telemetry_records_external_event_id_length"),
        ),
        sa.CheckConstraint(
            "char_length(title) <= 300",
            name=op.f("ck_pending_telemetry_records_title_length"),
        ),
        sa.CheckConstraint(
            "char_length(summary) <= 2000",
            name=op.f("ck_pending_telemetry_records_summary_length"),
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"],
            ["goals.id"],
            name=op.f("fk_pending_telemetry_records_goal_id_goals"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.id"],
            name=op.f("fk_pending_telemetry_records_task_id_tasks"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_pending_telemetry_records_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_pending_telemetry_records")),
        sa.UniqueConstraint(
            "public_id", name=op.f("uq_pending_telemetry_records_public_id")
        ),
        sa.UniqueConstraint(
            "user_id",
            "source",
            "external_event_id",
            name="uq_pending_telemetry_user_source_event",
        ),
    )
    op.create_index(
        "ix_pending_telemetry_records_user_id",
        "pending_telemetry_records",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_pending_telemetry_records_user_status_created",
        "pending_telemetry_records",
        ["user_id", "status", "created_at"],
        unique=False,
    )

    op.create_table(
        "review_cards",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), nullable=True),
        sa.Column("task_id", sa.BigInteger(), nullable=True),
        sa.Column("front", sa.Text(), nullable=False),
        sa.Column("back", sa.Text(), nullable=False),
        sa.Column(
            "easiness_factor", sa.Float(), server_default=sa.text("2.5"), nullable=False
        ),
        sa.Column(
            "interval_days", sa.Integer(), server_default=sa.text("1"), nullable=False
        ),
        sa.Column(
            "repetitions", sa.Integer(), server_default=sa.text("0"), nullable=False
        ),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("last_reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.CheckConstraint(
            "easiness_factor >= 1.3",
            name=op.f("ck_review_cards_easiness_factor_min"),
        ),
        sa.CheckConstraint(
            "interval_days >= 0",
            name=op.f("ck_review_cards_interval_days_non_negative"),
        ),
        sa.CheckConstraint(
            "repetitions >= 0",
            name=op.f("ck_review_cards_repetitions_non_negative"),
        ),
        sa.CheckConstraint(
            "char_length(front) <= 2000",
            name=op.f("ck_review_cards_front_length"),
        ),
        sa.CheckConstraint(
            "char_length(back) <= 4000",
            name=op.f("ck_review_cards_back_length"),
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"],
            ["goals.id"],
            name=op.f("fk_review_cards_goal_id_goals"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.id"],
            name=op.f("fk_review_cards_task_id_tasks"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_review_cards_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_review_cards")),
        sa.UniqueConstraint("public_id", name=op.f("uq_review_cards_public_id")),
    )
    op.create_index("ix_review_cards_user_id", "review_cards", ["user_id"], unique=False)
    op.create_index(
        "ix_review_cards_user_id_due_date",
        "review_cards",
        ["user_id", "due_date"],
        unique=False,
    )
    op.create_index(
        "ix_review_cards_user_id_goal_id_due_date",
        "review_cards",
        ["user_id", "goal_id", "due_date"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_review_cards_user_id_goal_id_due_date", table_name="review_cards")
    op.drop_index("ix_review_cards_user_id_due_date", table_name="review_cards")
    op.drop_index("ix_review_cards_user_id", table_name="review_cards")
    op.drop_table("review_cards")

    op.drop_index(
        "ix_pending_telemetry_records_user_status_created",
        table_name="pending_telemetry_records",
    )
    op.drop_index(
        "ix_pending_telemetry_records_user_id",
        table_name="pending_telemetry_records",
    )
    op.drop_table("pending_telemetry_records")

    op.drop_index("ix_wechat_bindings_user_id", table_name="wechat_bindings")
    op.drop_table("wechat_bindings")
