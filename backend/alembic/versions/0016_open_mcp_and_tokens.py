# NOTE: When merging feat/be-b3-wechat-telemetry into main after B2, update down_revision to "0015_agent_routines" (single-line change).
"""Add external_mcp_servers and personal_access_tokens tables for GoalRoute 4.0 B3.

Revision ID: 0016_open_mcp_and_tokens
Revises: 0014_personal_skills_and_dream
Create Date: 2027-01-02

Additive only: creates ``external_mcp_servers`` (user-owned external MCP
JSON-RPC servers with Fernet-encrypted credentials and cached tool metadata)
and ``personal_access_tokens`` (user-owned PATs stored as SHA-256 hex digests).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0016_open_mcp_and_tokens"
down_revision: str | None = "0014_personal_skills_and_dream"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "external_mcp_servers",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("endpoint_url", sa.Text(), nullable=False),
        sa.Column("auth_header_name", sa.Text(), nullable=True),
        sa.Column("auth_token_enc", sa.Text(), nullable=True),
        sa.Column(
            "enabled",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column(
            "cached_tools",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("last_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "last_status",
            sa.Text(),
            server_default=sa.text("'UNKNOWN'"),
            nullable=False,
        ),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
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
        sa.CheckConstraint(
            "last_status IN ('UNKNOWN', 'CONNECTED', 'DEGRADED', 'ERROR')",
            name=op.f("ck_external_mcp_servers_last_status_allowed"),
        ),
        sa.CheckConstraint(
            "char_length(name) >= 1 AND char_length(name) <= 120",
            name=op.f("ck_external_mcp_servers_name_length"),
        ),
        sa.CheckConstraint(
            "char_length(endpoint_url) >= 1 AND char_length(endpoint_url) <= 2048",
            name=op.f("ck_external_mcp_servers_endpoint_url_length"),
        ),
        sa.CheckConstraint(
            "auth_header_name IS NULL OR "
            "(char_length(auth_header_name) >= 1 AND char_length(auth_header_name) <= 100)",
            name=op.f("ck_external_mcp_servers_auth_header_name_length"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_external_mcp_servers_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_external_mcp_servers")),
        sa.UniqueConstraint(
            "public_id", name=op.f("uq_external_mcp_servers_public_id")
        ),
    )
    op.create_index(
        "ix_external_mcp_servers_user_id",
        "external_mcp_servers",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_external_mcp_servers_user_id_created_at",
        "external_mcp_servers",
        ["user_id", "created_at"],
        unique=False,
    )

    op.create_table(
        "personal_access_tokens",
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column(
            "scope",
            sa.Text(),
            server_default=sa.text("'all'"),
            nullable=False,
        ),
        sa.Column("token_prefix", sa.Text(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("id", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("public_id", sa.String(length=32), nullable=False),
        sa.CheckConstraint(
            "scope IN ('mcp', 'mobile_shortcut', 'calendar_ics', 'all')",
            name=op.f("ck_personal_access_tokens_scope_allowed"),
        ),
        sa.CheckConstraint(
            "char_length(name) >= 1 AND char_length(name) <= 120",
            name=op.f("ck_personal_access_tokens_name_length"),
        ),
        sa.CheckConstraint(
            "char_length(token_prefix) >= 1 AND char_length(token_prefix) <= 32",
            name=op.f("ck_personal_access_tokens_token_prefix_length"),
        ),
        sa.CheckConstraint(
            "char_length(token_hash) >= 1 AND char_length(token_hash) <= 128",
            name=op.f("ck_personal_access_tokens_token_hash_length"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_personal_access_tokens_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_personal_access_tokens")),
        sa.UniqueConstraint(
            "public_id", name=op.f("uq_personal_access_tokens_public_id")
        ),
        sa.UniqueConstraint(
            "token_hash", name=op.f("uq_personal_access_tokens_token_hash")
        ),
    )
    op.create_index(
        "ix_personal_access_tokens_user_id",
        "personal_access_tokens",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_personal_access_tokens_token_hash",
        "personal_access_tokens",
        ["token_hash"],
        unique=False,
    )
    op.create_index(
        "ix_personal_access_tokens_user_id_created_at",
        "personal_access_tokens",
        ["user_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_personal_access_tokens_user_id_created_at",
        table_name="personal_access_tokens",
    )
    op.drop_index(
        "ix_personal_access_tokens_token_hash",
        table_name="personal_access_tokens",
    )
    op.drop_index(
        "ix_personal_access_tokens_user_id",
        table_name="personal_access_tokens",
    )
    op.drop_table("personal_access_tokens")

    op.drop_index(
        "ix_external_mcp_servers_user_id_created_at",
        table_name="external_mcp_servers",
    )
    op.drop_index(
        "ix_external_mcp_servers_user_id",
        table_name="external_mcp_servers",
    )
    op.drop_table("external_mcp_servers")
