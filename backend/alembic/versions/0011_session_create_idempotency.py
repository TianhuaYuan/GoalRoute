"""Add optional idempotency for conversation creation.

Revision ID: 0011_session_create_idempotency
Revises: 0010_assistant_preferences
"""
import sqlalchemy as sa

from alembic import op

revision = "0011_session_create_idempotency"
down_revision = "0010_assistant_preferences"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("agent_sessions", sa.Column("create_idempotency_key", sa.Text(), nullable=True))
    op.add_column("agent_sessions", sa.Column("create_request_fingerprint", sa.Text(), nullable=True))
    op.create_index("uq_agent_sessions_user_create_key", "agent_sessions", ["user_id", "create_idempotency_key"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_agent_sessions_user_create_key", table_name="agent_sessions")
    op.drop_column("agent_sessions", "create_request_fingerprint")
    op.drop_column("agent_sessions", "create_idempotency_key")
