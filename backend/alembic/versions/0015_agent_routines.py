"""Add agent_routines table for GoalRoute 4.0 B2 scheduled personal agent routines.

Revision ID: 0015_agent_routines
Revises: 0014_personal_skills_and_dream
Create Date: 2027-01-02

Additive only: creates ``agent_routines`` scoped strictly by ``user_id`` with
unique ``(user_id, slug)`` constraint for concurrent idempotent initialization.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0015_agent_routines"
down_revision: str | None = "0014_personal_skills_and_dream"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "agent_routines",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("schedule_label", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column(
            "enabled",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column(
            "push_to_wechat",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_summary", sa.Text(), nullable=True),
        sa.Column(
            "run_count",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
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
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.CheckConstraint(
            "kind IN ('morning_brief', 'overload_patrol', 'dream_consolidate', 'review_nudge')",
            name=op.f("ck_agent_routines_kind_allowed"),
        ),
        sa.CheckConstraint(
            "char_length(slug) >= 1 AND char_length(slug) <= 80",
            name=op.f("ck_agent_routines_slug_length"),
        ),
        sa.CheckConstraint(
            "char_length(title) >= 1 AND char_length(title) <= 200",
            name=op.f("ck_agent_routines_title_length"),
        ),
        sa.CheckConstraint(
            "char_length(description) >= 1 AND char_length(description) <= 1000",
            name=op.f("ck_agent_routines_description_length"),
        ),
        sa.CheckConstraint(
            "char_length(schedule_label) >= 1 AND char_length(schedule_label) <= 120",
            name=op.f("ck_agent_routines_schedule_label_length"),
        ),
        sa.CheckConstraint(
            "last_summary IS NULL OR char_length(last_summary) <= 2000",
            name=op.f("ck_agent_routines_last_summary_length"),
        ),
        sa.CheckConstraint(
            "run_count >= 0",
            name=op.f("ck_agent_routines_run_count_non_negative"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_agent_routines_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_agent_routines")),
        sa.UniqueConstraint("public_id", name=op.f("uq_agent_routines_public_id")),
        sa.UniqueConstraint(
            "user_id",
            "slug",
            name="uq_agent_routines_user_id_slug",
        ),
    )
    op.create_index(
        "ix_agent_routines_user_id",
        "agent_routines",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_agent_routines_user_id_updated_at",
        "agent_routines",
        ["user_id", "updated_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_agent_routines_user_id_updated_at", table_name="agent_routines")
    op.drop_index("ix_agent_routines_user_id", table_name="agent_routines")
    op.drop_table("agent_routines")
