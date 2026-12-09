"""goal completion criteria

Revision ID: 0003_goal_completion_criteria
Revises: 0002_business_schema
Create Date: 2026-11-03

Adds the nullable goal-level completion standard used by the goal form and
the frontend `goal.completionCriteria` field (docs/design/02-data-model.md §3.3).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003_goal_completion_criteria"
down_revision: str | None = "0002_business_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("goals", sa.Column("completion_criteria", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_goals_completion_criteria_length",
        "goals",
        "completion_criteria IS NULL OR char_length(completion_criteria) <= 2000",
    )


def downgrade() -> None:
    op.drop_constraint("ck_goals_completion_criteria_length", "goals", type_="check")
    op.drop_column("goals", "completion_criteria")
