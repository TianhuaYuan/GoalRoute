"""agent sessions and messages (R12)

Revision ID: 0006_agent_sessions
Revises: 0005_planning_trace
Create Date: 2026-11-04

Additive only: two new tables, no column or table is dropped. Product-level
``agent_sessions`` stay separate from authentication ``auth_sessions`` (U-13).

This revision intentionally stacks on ``0005_planning_trace`` from the backend
planning line so R5 has exactly one trace table (``planning_traces``). Do not
recreate a second tool-trace table here.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0006_agent_sessions"
down_revision: str | None = "0005_planning_trace"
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


def downgrade() -> None:
    op.drop_index("ix_agent_messages_attempt_id", table_name="agent_messages")
    op.drop_index("ix_agent_messages_session_id_created_at", table_name="agent_messages")
    op.drop_table("agent_messages")

    op.drop_index("ix_agent_sessions_goal_id_started_at", table_name="agent_sessions")
    op.drop_index("ix_agent_sessions_user_id_last_activity_at", table_name="agent_sessions")
    op.drop_table("agent_sessions")
