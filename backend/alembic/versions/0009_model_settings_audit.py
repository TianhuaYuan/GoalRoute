"""model settings audit trail

Revision ID: 0009_model_settings_audit
Revises: 0008_model_settings
Create Date: 2026-11-14

Additive only: append-only audit table for the runtime model settings page.
The API key is never stored here; its change is recorded as set/cleared.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0009_model_settings_audit"
down_revision: str | None = "0008_model_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "model_settings_audits",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=True),
        sa.Column("actor_email", sa.Text(), nullable=False),
        sa.Column("changes", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("request_id", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_model_settings_audits_user_id_users",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_model_settings_audits"),
    )
    op.create_index(
        "ix_model_settings_audits_created_at",
        "model_settings_audits",
        ["created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_model_settings_audits_created_at", table_name="model_settings_audits")
    op.drop_table("model_settings_audits")
