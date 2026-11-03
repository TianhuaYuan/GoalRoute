"""SQLAlchemy 2.0 declarative base.

No tables are mapped. Formal Alembic revisions and production schema are
BLOCK. Do not treat this base as a migrated business schema.
"""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Empty declarative base. metadata.tables stays empty in this shell."""
