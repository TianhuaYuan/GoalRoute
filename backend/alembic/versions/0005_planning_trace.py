"""planning trace observations

Revision ID: 0005_planning_trace
Revises: 0004_execution_log_idempotency
Create Date: 2026-11-04

R5: append-only pipeline observation for planning attempts
(docs/design/05-planning-trace.md). Stores step names, timings, provider labels
and fallback reasons only; never model prompts or raw outputs.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0005_planning_trace"
down_revision: str | None = "0004_execution_log_idempotency"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "planning_traces",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("goal_id", sa.BigInteger(), nullable=False),
        sa.Column("attempt_id", sa.BigInteger(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("step", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("provider", sa.Text(), nullable=True),
        sa.Column("duration_ms", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("detail", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.CheckConstraint(
            "status IN ('OK', 'FALLBACK', 'FAILED')",
            name=op.f("ck_planning_traces_status_allowed"),
        ),
        sa.CheckConstraint("sequence >= 1", name=op.f("ck_planning_traces_sequence_positive")),
        sa.CheckConstraint(
            "duration_ms >= 0", name=op.f("ck_planning_traces_duration_ms_nonnegative")
        ),
        sa.CheckConstraint("char_length(step) <= 32", name=op.f("ck_planning_traces_step_length")),
        sa.CheckConstraint(
            "provider IS NULL OR char_length(provider) <= 32",
            name=op.f("ck_planning_traces_provider_length"),
        ),
        sa.ForeignKeyConstraint(
            ["attempt_id"],
            ["planning_attempts.id"],
            name=op.f("fk_planning_traces_attempt_id_planning_attempts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"], ["goals.id"], name=op.f("fk_planning_traces_goal_id_goals")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_planning_traces_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_planning_traces")),
        sa.UniqueConstraint("public_id", name=op.f("uq_planning_traces_public_id")),
        sa.UniqueConstraint(
            "attempt_id", "sequence", name="uq_planning_traces_attempt_sequence"
        ),
    )
    op.create_index(
        "ix_planning_traces_attempt_id", "planning_traces", ["attempt_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_planning_traces_attempt_id", table_name="planning_traces")
    op.drop_table("planning_traces")
