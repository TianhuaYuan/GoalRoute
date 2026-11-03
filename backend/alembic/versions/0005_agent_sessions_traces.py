"""agent sessions (R12) and planning tool traces (R5)

Revision ID: 0005_agent_sessions_traces
Revises: 0004_execution_log_idempotency
Create Date: 2026-11-04

Additive only: three new tables, no column or table is dropped. Product-level
``agent_sessions`` stay separate from authentication ``auth_sessions`` (U-13).
``planning_tool_invocations`` records the read-only tool trail that R5 needs
without changing any existing business table.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0005_agent_sessions_traces"
down_revision: str | None = "0004_execution_log_idempotency"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "agent_sessions",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), nullable=True),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default=sa.text("'ACTIVE'"), nullable=False),
        sa.Column(
            "started_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "last_activity_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint(
            "title IS NULL OR char_length(title) <= 200",
            name=op.f("ck_agent_sessions_title_length"),
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'CLOSED')",
            name=op.f("ck_agent_sessions_status_allowed"),
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"], ["goals.id"], name=op.f("fk_agent_sessions_goal_id_goals")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_agent_sessions_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_agent_sessions")),
        sa.UniqueConstraint("public_id", name=op.f("uq_agent_sessions_public_id")),
    )
    op.create_index(
        "ix_agent_sessions_user_id_last_activity_at",
        "agent_sessions",
        ["user_id", "last_activity_at"],
        unique=False,
    )
    op.create_index(
        "ix_agent_sessions_goal_id_started_at",
        "agent_sessions",
        ["goal_id", "started_at"],
        unique=False,
    )

    op.create_table(
        "agent_messages",
        sa.Column("session_id", sa.BigInteger(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("attempt_id", sa.BigInteger(), nullable=True),
        sa.Column("proposal_id", sa.BigInteger(), nullable=True),
        sa.Column("payload", postgresql.JSONB(), nullable=True),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint(
            "role IN ('USER', 'ASSISTANT', 'TOOL', 'SYSTEM')",
            name=op.f("ck_agent_messages_role_allowed"),
        ),
        sa.CheckConstraint(
            "char_length(content) <= 8000", name=op.f("ck_agent_messages_content_length")
        ),
        sa.CheckConstraint(
            "sequence_no >= 1", name=op.f("ck_agent_messages_sequence_positive")
        ),
        sa.ForeignKeyConstraint(
            ["attempt_id"], ["planning_attempts.id"],
            name=op.f("fk_agent_messages_attempt_id_planning_attempts"),
        ),
        sa.ForeignKeyConstraint(
            ["proposal_id"], ["proposals.id"],
            name=op.f("fk_agent_messages_proposal_id_proposals"),
        ),
        sa.ForeignKeyConstraint(
            ["session_id"], ["agent_sessions.id"],
            name=op.f("fk_agent_messages_session_id_agent_sessions"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_agent_messages_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_agent_messages")),
        sa.UniqueConstraint(
            "session_id", "sequence_no", name="uq_agent_messages_session_sequence"
        ),
        sa.UniqueConstraint("public_id", name=op.f("uq_agent_messages_public_id")),
    )
    op.create_index(
        "ix_agent_messages_session_id_created_at",
        "agent_messages",
        ["session_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_agent_messages_attempt_id", "agent_messages", ["attempt_id"], unique=False
    )

    op.create_table(
        "planning_tool_invocations",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), nullable=False),
        sa.Column("attempt_id", sa.BigInteger(), nullable=False),
        sa.Column("sequence_no", sa.Integer(), nullable=False),
        sa.Column("tool_name", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default=sa.text("'SUCCEEDED'"), nullable=False),
        sa.Column("request_digest", sa.String(length=64), nullable=True),
        sa.Column("arguments", postgresql.JSONB(), nullable=True),
        sa.Column("result_summary", postgresql.JSONB(), nullable=True),
        sa.Column("error_code", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.CheckConstraint(
            "status IN ('SUCCEEDED', 'FAILED')",
            name=op.f("ck_planning_tool_invocations_status_allowed"),
        ),
        sa.CheckConstraint(
            "char_length(tool_name) <= 100",
            name=op.f("ck_planning_tool_invocations_tool_name_length"),
        ),
        sa.CheckConstraint(
            "error_code IS NULL OR char_length(error_code) <= 100",
            name=op.f("ck_planning_tool_invocations_error_code_length"),
        ),
        sa.CheckConstraint(
            "sequence_no >= 1",
            name=op.f("ck_planning_tool_invocations_sequence_positive"),
        ),
        sa.CheckConstraint(
            "duration_ms IS NULL OR duration_ms >= 0",
            name=op.f("ck_planning_tool_invocations_duration_non_negative"),
        ),
        sa.ForeignKeyConstraint(
            ["attempt_id"], ["planning_attempts.id"],
            name=op.f("fk_planning_tool_invocations_attempt_id_planning_attempts"),
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"], ["goals.id"],
            name=op.f("fk_planning_tool_invocations_goal_id_goals"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"],
            name=op.f("fk_planning_tool_invocations_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_planning_tool_invocations")),
        sa.UniqueConstraint(
            "attempt_id", "sequence_no", name="uq_planning_tool_invocations_sequence"
        ),
        sa.UniqueConstraint("public_id", name=op.f("uq_planning_tool_invocations_public_id")),
    )
    op.create_index(
        "ix_planning_tool_invocations_attempt_id_started_at",
        "planning_tool_invocations",
        ["attempt_id", "started_at"],
        unique=False,
    )
    op.create_index(
        "ix_planning_tool_invocations_goal_id_started_at",
        "planning_tool_invocations",
        ["goal_id", "started_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_planning_tool_invocations_goal_id_started_at",
        table_name="planning_tool_invocations",
    )
    op.drop_index(
        "ix_planning_tool_invocations_attempt_id_started_at",
        table_name="planning_tool_invocations",
    )
    op.drop_table("planning_tool_invocations")

    op.drop_index("ix_agent_messages_attempt_id", table_name="agent_messages")
    op.drop_index("ix_agent_messages_session_id_created_at", table_name="agent_messages")
    op.drop_table("agent_messages")

    op.drop_index("ix_agent_sessions_goal_id_started_at", table_name="agent_sessions")
    op.drop_index("ix_agent_sessions_user_id_last_activity_at", table_name="agent_sessions")
    op.drop_table("agent_sessions")
