"""Add personal_skills table for GoalRoute 3.0 B2 sleep-time dream consolidation.

Revision ID: 0014_personal_skills_and_dream
Revises: 0013_wechat_telemetry_sm2
Create Date: 2027-01-02

Additive only: creates ``personal_skills`` (distilled personal SKILL.md method
cards) scoped strictly by ``user_id`` with unique ``(user_id, slug)`` constraint
for atomic idempotent upsert.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0014_personal_skills_and_dream"
down_revision: str | None = "0013_wechat_telemetry_sm2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "personal_skills",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("trigger_condition", sa.Text(), nullable=False),
        sa.Column("strategy", sa.Text(), nullable=False),
        sa.Column("markdown_body", sa.Text(), nullable=False),
        sa.Column(
            "enabled",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column(
            "confidence",
            sa.Float(),
            server_default=sa.text("0.8"),
            nullable=False,
        ),
        sa.Column(
            "source_log_count",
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
            "char_length(slug) >= 1 AND char_length(slug) <= 80",
            name=op.f("ck_personal_skills_slug_length"),
        ),
        sa.CheckConstraint(
            "char_length(title) >= 1 AND char_length(title) <= 200",
            name=op.f("ck_personal_skills_title_length"),
        ),
        sa.CheckConstraint(
            "char_length(trigger_condition) >= 1 AND char_length(trigger_condition) <= 1000",
            name=op.f("ck_personal_skills_trigger_condition_length"),
        ),
        sa.CheckConstraint(
            "char_length(strategy) >= 1 AND char_length(strategy) <= 2000",
            name=op.f("ck_personal_skills_strategy_length"),
        ),
        sa.CheckConstraint(
            "char_length(markdown_body) >= 1 AND char_length(markdown_body) <= 16000",
            name=op.f("ck_personal_skills_markdown_body_length"),
        ),
        sa.CheckConstraint(
            "confidence >= 0.0 AND confidence <= 1.0",
            name=op.f("ck_personal_skills_confidence_range"),
        ),
        sa.CheckConstraint(
            "source_log_count >= 0",
            name=op.f("ck_personal_skills_source_log_count_non_negative"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_personal_skills_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_personal_skills")),
        sa.UniqueConstraint("public_id", name=op.f("uq_personal_skills_public_id")),
        sa.UniqueConstraint(
            "user_id",
            "slug",
            name="uq_personal_skills_user_id_slug",
        ),
    )
    op.create_index(
        "ix_personal_skills_user_id",
        "personal_skills",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_personal_skills_user_id_updated_at",
        "personal_skills",
        ["user_id", "updated_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_personal_skills_user_id_updated_at", table_name="personal_skills")
    op.drop_index("ix_personal_skills_user_id", table_name="personal_skills")
    op.drop_table("personal_skills")
