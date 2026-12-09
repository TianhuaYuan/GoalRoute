"""Add an optional per-user assistant due-soon window.

Revision ID: 0010_assistant_preferences
Revises: 0009_model_settings_audit
"""
import sqlalchemy as sa

from alembic import op

revision = "0010_assistant_preferences"
down_revision = "0009_model_settings_audit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("assistant_due_soon_days", sa.Integer(), nullable=True))
    op.create_check_constraint(op.f("ck_users_assistant_due_soon_days_range"), "users",
                               "assistant_due_soon_days IS NULL OR assistant_due_soon_days BETWEEN 0 AND 30")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_users_assistant_due_soon_days_range"), "users", type_="check")
    op.drop_column("users", "assistant_due_soon_days")
