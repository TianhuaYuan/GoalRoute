"""TestClient fixture. The database port is closed; liveness must still pass."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture
def client() -> TestClient:
    settings = Settings(
        database_url="postgresql+psycopg://postgres:postgres@127.0.0.1:1/goalroute_dev",
        db_connect_timeout_seconds=1,
        cors_origins="",
    )
    app = create_app(settings)
    with TestClient(app) as test_client:
        yield test_client
