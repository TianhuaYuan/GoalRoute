"""TestClient fixture. The database port is closed; liveness must still pass."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture(autouse=True)
def _pin_cookie_policy(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pin the session-cookie policy for in-process tests.

    `TestClient` speaks plain `http://testserver`, so the deployment cookie
    policy (compose injects `SESSION_COOKIE_SECURE=true`) must not leak into
    the suite: a `Secure` cookie is never echoed back and every CSRF/session
    call would fail with 403. Cookie-flag behaviour itself is covered
    explicitly by `tests/security/test_cookie_flags.py`.
    """

    original = Settings.from_env.__func__

    def from_env(cls: type[Settings]) -> Settings:
        return original(cls).model_copy(update={"session_cookie_secure": False})

    monkeypatch.setattr(Settings, "from_env", classmethod(from_env))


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
