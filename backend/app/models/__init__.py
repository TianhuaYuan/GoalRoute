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
