"""runtime model settings (hot-reloadable provider configuration)

Revision ID: 0008_model_settings
Revises: 0007_agent_message_idempotency
Create Date: 2026-11-14

Additive only: one new single-row table. Empty text columns mean "inherit the
environment value", so a fresh install keeps behaving exactly like `.env`.
The API key column stores Fernet ciphertext, never plaintext.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008_model_settings"
down_revision: str | None = "0007_agent_message_idempotency"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "model_settings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("provider", sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column("base_url", sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column("model_name", sa.Text(), server_default=sa.text("''"), nullable=False),
        sa.Column("api_key_ciphertext", sa.Text(), nullable=True),
        sa.Column("api_key_last4", sa.String(length=4), nullable=True),
        sa.Column("timeout_seconds", sa.Integer(), nullable=True),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("updated_by_user_id", sa.BigInteger(), nullable=True),
        sa.ForeignKeyConstraint(
            ["updated_by_user_id"],
            ["users.id"],
            name="fk_model_settings_updated_by_user_id_users",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_model_settings"),
        sa.CheckConstraint("id = 1", name="model_settings_single_row"),
        sa.CheckConstraint(
            "provider IN ('', 'mock', 'deterministic', 'openai')",
            name="model_settings_provider_allowed",
        ),
        sa.CheckConstraint(
            "char_length(base_url) <= 500", name="model_settings_base_url_length"
        ),
        sa.CheckConstraint(
            "char_length(model_name) <= 200", name="model_settings_model_name_length"
        ),
        sa.CheckConstraint(
            "timeout_seconds IS NULL OR (timeout_seconds >= 1 AND timeout_seconds <= 120)",
            name="model_settings_timeout_range",
        ),
    )


def downgrade() -> None:
    op.drop_table("model_settings")
