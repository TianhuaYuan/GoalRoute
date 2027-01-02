"""Runtime model settings: persistence, precedence, secrecy and hot reload."""

from __future__ import annotations

import json
import logging
import os
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import _support
import pytest
from _support import real_db_client  # noqa: F401 - registers the app_client fixture
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.main import create_app
from app.services.model_settings import encrypt_api_key


@pytest.fixture(name="db_url", autouse=True)
def _db_url_fixture() -> str:
    _support.require_database()
    return os.environ["DATABASE_URL"]


def _delete_row(url: str) -> None:
    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM model_settings_audits"))
            connection.execute(text("DELETE FROM model_settings"))
    finally:
        engine.dispose()


@pytest.fixture(autouse=True)
def _clean_model_settings(db_url: str):
    _delete_row(db_url)
    yield
    _delete_row(db_url)


@pytest.fixture(name="stub_provider")
def _stub_provider():
    """Tiny OpenAI-compatible endpoint so hot reload can be observed offline."""

    state = {
        "requests": [],
        "status": 200,
        "body": {
            "choices": [
                {"message": {"content": "not json"}, "finish_reason": "stop"}
            ]
        },
    }

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:  # noqa: N802 - http.server naming
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b"{}"
            state["requests"].append(
                {
                    "path": self.path,
                    "authorization": self.headers.get("Authorization"),
                    "body": json.loads(raw or b"{}"),
                }
            )
            payload = json.dumps(state["body"]).encode("utf-8")
            self.send_response(state["status"])
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *_args) -> None:  # silence test output
            return

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield SimpleNamespace(base_url=f"http://127.0.0.1:{server.server_port}", state=state)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def _save(client: TestClient, **overrides: object):
    payload = {
        "provider": "mock",
        "baseUrl": "",
        "modelName": "",
        "timeoutSeconds": 30,
        "apiKey": None,
        "clearApiKey": False,
    }
    payload.update(overrides)
    return client.put("/api/v1/model-settings", json=payload, headers=_support.headers(client))


def test_model_settings_require_authentication(client: TestClient) -> None:
    assert client.get("/api/v1/model-settings").status_code == 401


def test_defaults_come_from_environment(app_client) -> None:
    client, emails = app_client
    _support.register(client, emails)

    body = client.get("/api/v1/model-settings", headers=_support.headers(client)).json()

    assert body["provider"] == "mock"
    assert body["effective"] == "mock"
    assert body["fallback"] is False
    assert body["apiKeyConfigured"] is False
    assert body["sources"]["provider"] == "default"
    assert body["updatedAt"] is None


def test_saved_values_win_over_environment_and_key_is_write_only(app_client) -> None:
    client, emails = app_client
    _support.register(client, emails)

    saved = _save(
        client,
        provider="mock",
        modelName="planner-small",
        timeoutSeconds=45,
        apiKey="sk-live-secret-9876",
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()

    # Secret never leaves the server; only presence and the last four digits.
    assert "sk-live-secret-9876" not in saved.text
    assert body["apiKeyConfigured"] is True
    assert body["apiKeyLast4"] == "9876"
    assert body["apiKeySource"] == "database"
    assert body["modelName"] == "planner-small"
    assert body["timeoutSeconds"] == 45
    assert body["sources"]["modelName"] == "database"

    reread = client.get("/api/v1/model-settings", headers=_support.headers(client))
    assert "sk-live-secret-9876" not in reread.text
    assert reread.json()["apiKeyLast4"] == "9876"


def test_keeping_the_key_and_clearing_it(app_client) -> None:
    client, emails = app_client
    _support.register(client, emails)
    _save(client, apiKey="sk-keep-me-0001")

    # apiKey=None keeps the stored key even when other fields change.
    kept = _save(client, provider="mock", modelName="next-model")
    assert kept.json()["apiKeyLast4"] == "0001"

    cleared = _save(client, clearApiKey=True)
    assert cleared.json()["apiKeyConfigured"] is False
    assert cleared.json()["apiKeyLast4"] is None


def test_openai_requires_base_url_model_and_key(app_client) -> None:
    client, emails = app_client
    _support.register(client, emails)

    response = _save(client, provider="openai")

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_MODEL_SETTINGS"
    assert set(response.json()["error"]["details"]["missingFields"]) == {
        "baseUrl",
        "modelName",
        "apiKey",
    }


def test_unknown_provider_is_rejected(app_client) -> None:
    client, emails = app_client
    _support.register(client, emails)

    response = _save(client, provider="anthropic")

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_MODEL_SETTINGS"


def test_hot_reload_applies_to_the_next_generation(app_client, stub_provider) -> None:
    """A save takes effect without a restart: the provider is called once.

    The stub has no valid plan JSON, so the request knowingly falls back; the
    fallback reason proves the database configuration (not `mock`) was used.
    """

    client, emails = app_client
    _support.register(client, emails)
    goal = _support.create_goal(client, "Hot reload goal")

    _save(
        client,
        provider="openai",
        baseUrl=stub_provider.base_url,
        modelName="stub-model",
        apiKey="sk-hot-reload",
        timeoutSeconds=10,
    )

    attempt = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_support.headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    proposal = client.get(
        f"/api/v1/proposals/{attempt.json()['proposalId']}", headers=_support.headers(client)
    )
    assert proposal.status_code == 200, proposal.text

    assert stub_provider.state["requests"], "the saved provider was never called"
    request = stub_provider.state["requests"][0]
    assert request["path"].endswith("/chat/completions")
    assert request["authorization"] == "Bearer sk-hot-reload"
    assert request["body"]["model"] == "stub-model"
    assert (proposal.json()["summary"] or "").strip() and "provider=mock" not in (proposal.json()["summary"] or "")


def test_reading_after_save_uses_the_database_row(app_client) -> None:
    client, emails = app_client
    _support.register(client, emails)

    _save(client, provider="mock", modelName="db-model")
    body = client.get("/api/v1/model-settings", headers=_support.headers(client)).json()

    assert body["modelName"] == "db-model"
    assert body["sources"]["modelName"] == "database"
    assert body["effective"] == "mock"


def test_test_connection_reports_auth_failure(app_client, stub_provider) -> None:
    client, emails = app_client
    _support.register(client, emails)
    stub_provider.state["status"] = 401
    stub_provider.state["body"] = {"error": {"message": "bad key"}}

    response = client.post(
        "/api/v1/model-settings/test-connection",
        json={
            "provider": "openai",
            "baseUrl": stub_provider.base_url,
            "modelName": "stub-model",
            "apiKey": "sk-wrong",
        },
        headers=_support.headers(client),
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ok"] is False
    assert body["reasonCode"] == "AUTH_FAILED"
    assert "sk-wrong" not in response.text


def test_test_connection_succeeds_and_is_minimal(app_client, stub_provider) -> None:
    client, emails = app_client
    _support.register(client, emails)
    stub_provider.state["body"] = {
        "choices": [{"message": {"content": "pong"}, "finish_reason": "stop"}]
    }

    response = client.post(
        "/api/v1/model-settings/test-connection",
        json={
            "provider": "openai",
            "baseUrl": stub_provider.base_url,
            "modelName": "stub-model",
            "apiKey": "sk-good",
        },
        headers=_support.headers(client),
    )

    assert response.status_code == 200, response.text
    assert response.json()["ok"] is True
    sent = stub_provider.state["requests"][0]["body"]
    assert sent["max_tokens"] == 1
    assert sent["messages"] == [{"role": "user", "content": "ping"}]


def test_admin_allowlist_limits_writes(db_url: str) -> None:
    _support.require_database()
    settings = Settings(
        database_url=db_url,
        cors_origins="",
        model_settings_admin_emails="boss@example.com",
    )
    app = create_app(settings)
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            _support.register(client, emails, prefix="intruder")
            denied = _save(client, provider="mock")
            assert denied.status_code == 403
            assert denied.json()["error"]["code"] == "FORBIDDEN"
            # Reads stay open so the page can explain the effective provider.
            assert client.get(
                "/api/v1/model-settings", headers=_support.headers(client)
            ).status_code == 200
        finally:
            _support.cleanup_accounts(app, emails)


def test_undecryptable_key_is_reported_not_silently_missing(
    app_client, db_url: str, caplog
) -> None:
    """A rotated passphrase must surface a fixable state, not a 500 or "no key"."""

    client, emails = app_client
    _support.register(client, emails)
    rotated = Settings(
        database_url=db_url, model_settings_encryption_key="rotated-passphrase"
    )
    stale_ciphertext = encrypt_api_key(rotated, "sk-stale-secret-4321")
    engine = create_engine(db_url)
    try:
        with engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO model_settings "
                    "(id, provider, base_url, model_name, api_key_ciphertext, "
                    " api_key_last4, timeout_seconds, updated_at) "
                    "VALUES (1, 'openai', 'https://example.invalid/v1', 'stale-model', "
                    " :cipher, '4321', 30, now())"
                ),
                {"cipher": stale_ciphertext},
            )
    finally:
        engine.dispose()

    with caplog.at_level(logging.WARNING, logger="app.services.model_settings"):
        response = client.get("/api/v1/model-settings", headers=_support.headers(client))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["apiKeyConfigured"] is False
    assert body["apiKeyState"] == "undecryptable"
    assert body["apiKeyLast4"] is None
    assert body["fallback"] is True
    assert "sk-stale-secret-4321" not in response.text
    assert any("could not be decrypted" in record.message for record in caplog.records)

    # Generation still succeeds through the deterministic planner instead of 500.
    goal = _support.create_goal(client, "Undecryptable key goal")
    attempt = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_support.headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    proposal = client.get(
        f"/api/v1/proposals/{attempt.json()['proposalId']}",
        headers=_support.headers(client),
    )
    assert proposal.status_code == 200
    assert (proposal.json()["summary"] or "").strip() and "provider=mock" not in (proposal.json()["summary"] or "")


def test_save_writes_an_audit_trail_without_key_material(app_client, db_url: str) -> None:
    client, emails = app_client
    _support.register(client, emails)

    _save(client, provider="mock", modelName="first-model", apiKey="sk-audit-4321")
    _save(client, provider="mock", modelName="second-model")
    _save(client, provider="mock", modelName="second-model", clearApiKey=True)

    engine = create_engine(db_url)
    try:
        with engine.connect() as connection:
            rows = (
                connection.execute(
                    text(
                        "SELECT actor_email, changes, request_id "
                        "FROM model_settings_audits ORDER BY id"
                    )
                )
                .mappings()
                .all()
            )
    finally:
        engine.dispose()

    assert len(rows) == 3
    assert rows[0]["actor_email"] == emails[0].strip().lower()
    assert rows[0]["request_id"]
    assert {"field": "modelName", "before": "", "after": "first-model"} in rows[0]["changes"]
    assert {"field": "provider", "before": "", "after": "mock"} in rows[0]["changes"]
    assert {"field": "apiKey", "action": "set"} in rows[0]["changes"]

    # Keeping the stored key is not a change; clearing it is.
    assert all(entry["field"] != "apiKey" for entry in rows[1]["changes"])
    assert {"field": "apiKey", "action": "cleared"} in rows[2]["changes"]

    dumped = json.dumps([row["changes"] for row in rows])
    assert "sk-audit-4321" not in dumped
