"""Alembic environment for the local PostgreSQL 16 baseline.

The URL comes from Settings.from_env() (DATABASE_URL) so no credential is
written into alembic.ini or this module.
"""

from __future__ import annotations

from alembic import context

from app.core.config import Settings
from app.core.db import create_engine_from_settings
from app.models import Base

config = context.config
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Render SQL without a live connection."""

    context.configure(
        url=Settings.from_env().database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Apply revisions through a short connection."""

    engine = create_engine_from_settings(Settings.from_env())
    try:
        with engine.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                compare_type=True,
            )
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
