"""ORM models for the local development schema (docs/design/02-数据模型设计.md).

Importing this package registers every table on ``Base.metadata`` so Alembic
autogenerate sees the full schema. Table and column definitions live in
``app.models.entities``.
"""

from app.models import agent_memory, agent_routines, channels_telemetry, entities  # noqa: F401  (registers tables on Base.metadata)
from app.models.agent_memory import PatrolAlert, PersonalSkill, UserMemoryItem
from app.models.agent_routines import AgentRoutine
from app.models.base import Base, new_public_id
from app.models.channels_telemetry import (
    PendingTelemetryRecord,
    ReviewCard,
    WechatBinding,
)

__all__ = [
    "AgentRoutine",
    "Base",
    "PatrolAlert",
    "PendingTelemetryRecord",
    "PersonalSkill",
    "ReviewCard",
    "UserMemoryItem",
    "WechatBinding",
    "new_public_id",
]

# GoalRoute 4.0 B3: open ecosystem (external MCP servers & Personal Access Tokens).
from app.models import open_ecosystem  # noqa: E402, F401
from app.models.open_ecosystem import (  # noqa: E402
    EXTERNAL_MCP_STATUSES,
    PAT_SCOPES,
    ExternalMcpServer,
    PersonalAccessToken,
)

__all__ += [
    "EXTERNAL_MCP_STATUSES",
    "ExternalMcpServer",
    "PAT_SCOPES",
    "PersonalAccessToken",
]
