"""agent message idempotency (R12 append contract)

Revision ID: 0007_agent_message_idempotency
Revises: 0006_agent_sessions
Create Date: 2026-11-04

Additive only: two nullable columns and one partial unique index on
``agent_messages``. Existing rows keep working because both columns stay NULL
and the index only covers rows carrying a key.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0007_agent_message_idempotency"
down_revision: str | None = "0006_agent_sessions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "agent_messages", sa.Column("idempotency_key", sa.Text(), nullable=True)
    )
    op.add_column(
        "agent_messages", sa.Column("request_fingerprint", sa.String(length=64), nullable=True)
    )
    op.create_index(
        "uq_agent_messages_idempotency",
        "agent_messages",
        ["session_id", "idempotency_key"],
        unique=True,
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_agent_messages_idempotency", table_name="agent_messages")
    op.drop_column("agent_messages", "request_fingerprint")
    op.drop_column("agent_messages", "idempotency_key")
