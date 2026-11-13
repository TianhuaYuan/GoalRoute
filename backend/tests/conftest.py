"""TestClient fixture. The database port is closed; liveness must still pass."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture(autouse=True)
def _pin_deployment_policy(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pin deployment-owned settings for in-process tests.

    Two settings must not leak from the host environment into the suite:

    1. `SESSION_COOKIE_SECURE` — `TestClient` speaks plain `http://testserver`,
       so a `Secure` cookie (compose sets it to true) is never echoed back and
       every CSRF/session call would fail with 403. Cookie-flag behaviour is
       covered explicitly by `tests/security/test_cookie_flags.py`.
    2. `MODEL_*` — once `.env` names a real provider (ADR-0001 D3 定版,
       `D-2026-11-13-01`), the injected `MODEL_PROVIDER=openai` without a key
       would flip generation to the deterministic fallback and break the
       provider/trace assertions. Tests always run the `mock` provider;
       real-provider behaviour is out of scope for the automated suite.
    """

    original = Settings.from_env.__func__

    def from_env(cls: type[Settings]) -> Settings:
        return original(cls).model_copy(
            update={
                "session_cookie_secure": False,
                "model_provider": "",
                "model_base_url": "",
                "model_name": "",
                "model_api_key": "",
            }
        )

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
