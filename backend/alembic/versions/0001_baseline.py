"""baseline: empty application schema

Revision ID: 0001_baseline
Revises:
Create Date: 2026-11-03

The business tables depend on docs/design/02-data-model.md, which is not yet
in main (P1 gap I-05). This revision intentionally creates no application
tables: it proves the migration chain and alembic_version table work on
PostgreSQL 16 in the local development container.
"""

from __future__ import annotations

from collections.abc import Sequence

revision: str = "0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """No application tables yet. Business schema waits for the frozen contract."""


def downgrade() -> None:
    """Nothing to reverse."""
