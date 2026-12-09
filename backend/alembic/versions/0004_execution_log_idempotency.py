"""execution log idempotency provenance

Revision ID: 0004_execution_log_idempotency
Revises: 0003_goal_completion_criteria
Create Date: 2026-11-03

Persists the Idempotency-Key semantics for POST /tasks/{taskId}/execution-logs
(D-2026-11-03-13 DEC-06). Logs stay append-only; the new columns only record
provenance so a replay returns the original result instead of a second row.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004_execution_log_idempotency"
down_revision: str | None = "0003_goal_completion_criteria"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("execution_logs", sa.Column("idempotency_key", sa.Text(), nullable=True))
    op.add_column(
        "execution_logs", sa.Column("request_fingerprint", sa.String(length=64), nullable=True)
    )
    op.add_column("execution_logs", sa.Column("source_version", sa.BigInteger(), nullable=True))
    op.create_index(
        "uq_execution_logs_idempotency",
        "execution_logs",
        ["user_id", "task_id", "idempotency_key"],
        unique=True,
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_execution_logs_idempotency", table_name="execution_logs")
    op.drop_column("execution_logs", "source_version")
    op.drop_column("execution_logs", "request_fingerprint")
    op.drop_column("execution_logs", "idempotency_key")
