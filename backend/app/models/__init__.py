"""ORM models for the local development schema (docs/design/02-data-model.md).

Importing this package registers every table on ``Base.metadata`` so Alembic
autogenerate sees the full schema. Table and column definitions live in
``app.models.entities``.
"""

from app.models import entities  # noqa: F401  (registers tables on Base.metadata)
from app.models.base import Base, new_public_id

__all__ = ["Base", "new_public_id"]
