"""ORM models for the local development schema (docs/design/02-数据模型设计.md).

Importing this package registers every table on ``Base.metadata`` so Alembic
autogenerate sees the full schema. Table and column definitions live in
``app.models.entities``.
"""

from app.models import entities  # noqa: F401  (registers tables on Base.metadata)
from app.models.base import Base, new_public_id

__all__ = ["Base", "new_public_id"]

# B3 Wave 2 exports (appended at bottom to avoid merge conflicts with B2)
from app.models import channels_telemetry  # noqa: E402, F401
from app.models.channels_telemetry import (  # noqa: E402
    PendingTelemetryRecord,
    ReviewCard,
    WechatBinding,
)

__all__ += ["PendingTelemetryRecord", "ReviewCard", "WechatBinding"]
