"""SQLAlchemy 2 ORM models for GoalRoute 4.0 B3 open ecosystem (§7.1, §7.2, §7.3).

Defines:
- ``ExternalMcpServer`` (``external_mcp_servers``): user-owned external MCP
  servers with Fernet-encrypted optional auth credentials and cached tool list.
- ``PersonalAccessToken`` (``personal_access_tokens``): user-owned PATs stored
  strictly as SHA-256 hex digests of UTF-8 plain tokens (byte-aligned with B5).

All tables enforce strict ``user_id`` ownership isolation and use opaque ULID
``public_id`` identifiers via ``IdMixin``.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.entities import IdMixin, TimestampMixin, _in_list

EXTERNAL_MCP_STATUSES: tuple[str, ...] = (
    "UNKNOWN",
    "CONNECTED",
    "DEGRADED",
    "ERROR",
)

PAT_SCOPES: tuple[str, ...] = (
    "mcp",
    "mobile_shortcut",
    "calendar_ics",
    "all",
)

_JSONB_VARIANT = JSON().with_variant(JSONB(), "postgresql")


class ExternalMcpServer(IdMixin, TimestampMixin, Base):
    """User-registered external MCP JSON-RPC 2.0 server with cached tools."""

    __tablename__ = "external_mcp_servers"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    endpoint_url: Mapped[str] = mapped_column(Text, nullable=False)
    auth_header_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    auth_token_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    cached_tools: Mapped[list[dict[str, Any]]] = mapped_column(
        _JSONB_VARIANT,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    last_checked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_status: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="UNKNOWN",
        server_default=text("'UNKNOWN'"),
    )

    __table_args__ = (
        CheckConstraint(
            _in_list("last_status", EXTERNAL_MCP_STATUSES),
            name="last_status_allowed",
        ),
        CheckConstraint(
            "char_length(name) >= 1 AND char_length(name) <= 120",
            name="name_length",
        ),
        CheckConstraint(
            "char_length(endpoint_url) >= 1 AND char_length(endpoint_url) <= 2048",
            name="endpoint_url_length",
        ),
        CheckConstraint(
            "auth_header_name IS NULL OR "
            "(char_length(auth_header_name) >= 1 AND char_length(auth_header_name) <= 100)",
            name="auth_header_name_length",
        ),
        Index("ix_external_mcp_servers_user_id", "user_id"),
        Index("ix_external_mcp_servers_user_id_created_at", "user_id", "created_at"),
    )


class PersonalAccessToken(IdMixin, Base):
    """Per-user Personal Access Token (PAT) stored solely as a SHA-256 hex hash.

    ``token_hash`` is ``hashlib.sha256(plain_token.encode("utf-8")).hexdigest()``
    (byte-aligned with B5 ``calendar.ics`` token verification). Soft revocation
    sets ``revoked_at`` while keeping audit provenance intact.
    """

    __tablename__ = "personal_access_tokens"

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    scope: Mapped[str] = mapped_column(
        Text, nullable=False, default="all", server_default=text("'all'")
    )
    token_prefix: Mapped[str] = mapped_column(Text, nullable=False)
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )

    __table_args__ = (
        CheckConstraint(_in_list("scope", PAT_SCOPES), name="scope_allowed"),
        CheckConstraint(
            "char_length(name) >= 1 AND char_length(name) <= 120",
            name="name_length",
        ),
        CheckConstraint(
            "char_length(token_prefix) >= 1 AND char_length(token_prefix) <= 32",
            name="token_prefix_length",
        ),
        CheckConstraint(
            "char_length(token_hash) >= 1 AND char_length(token_hash) <= 128",
            name="token_hash_length",
        ),
        Index("ix_personal_access_tokens_user_id", "user_id"),
        Index("ix_personal_access_tokens_token_hash", "token_hash"),
        Index(
            "ix_personal_access_tokens_user_id_created_at",
            "user_id",
            "created_at",
        ),
    )


__all__ = [
    "EXTERNAL_MCP_STATUSES",
    "ExternalMcpServer",
    "PAT_SCOPES",
    "PersonalAccessToken",
]
