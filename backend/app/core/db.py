"""Synchronous SQLAlchemy 2.0 engine and session factory.

Each caller creates and closes its own short session in the same worker
thread (ADR-0002). This shell does not open a session from a route.
Readiness uses one short connection and closes it.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings


def create_engine_from_settings(settings: Settings) -> Engine:
    return create_engine(
        settings.database_url,
        pool_pre_ping=True,
        pool_size=2,
        # Burst headroom for concurrent sync requests in the FastAPI thread
        # pool: each request checks out one connection per short session, and
        # a 2-connection ceiling made them queue past the pool timeout.
        max_overflow=8,
        pool_timeout=settings.db_connect_timeout_seconds,
        connect_args={"connect_timeout": settings.db_connect_timeout_seconds},
    )


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


@contextmanager
def session_scope(factory: sessionmaker[Session]) -> Iterator[Session]:
    """Open a short session and always close it. Not attached to a route."""

    session = factory()
    try:
        yield session
    finally:
        session.close()


def ping_database(engine: Engine) -> None:
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
