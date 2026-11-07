"""Observability contract: request tracing, envelopes, inbox, redaction."""

from __future__ import annotations

import logging

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.observability import ErrorInbox, sanitize_text
from app.main import create_app


def _boom() -> None:
    # Contains a DSN so the redaction path is exercised, not just the happy path.
    raise RuntimeError(
        "boom postgresql+psycopg://postgres:s3cret@db:5432/goalroute_dev password=s3cret"
    )


def test_request_id_and_security_headers_on_success(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    request_id = response.headers["X-Request-ID"]
    assert len(request_id) == 36
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert response.headers["Referrer-Policy"] == "no-referrer"
    assert response.headers["Cache-Control"] == "no-store"


def test_unmatched_route_uses_contract_envelope(client: TestClient) -> None:
    response = client.get("/api/v1/does-not-exist")
    assert response.status_code == 404
    body = response.json()
    assert body["error"]["code"] == "RESOURCE_NOT_FOUND"
    assert body["error"]["message"] == "Resource not found."
    assert body["error"]["requestId"] == response.headers["X-Request-ID"]


def test_method_not_allowed_uses_contract_envelope(client: TestClient) -> None:
    response = client.post("/health")
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "METHOD_NOT_ALLOWED"


def test_unhandled_exception_returns_envelope_and_records_failure(
    client: TestClient, caplog
) -> None:
    client.app.add_api_route("/__boom", _boom, methods=["GET"])
    with caplog.at_level(logging.ERROR):
        response = client.get("/__boom")

    assert response.status_code == 500
    body = response.json()
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert body["error"]["message"] == "Unexpected server error."
    request_id = response.headers["X-Request-ID"]
    assert body["error"]["requestId"] == request_id
    assert "s3cret" not in response.text

    inbox = client.app.state.error_inbox
    assert len(inbox) == 1
    entry = inbox.recent(1)[0]
    assert entry["requestId"] == request_id
    assert entry["code"] == "INTERNAL_ERROR"
    assert entry["exceptionType"] == "RuntimeError"
    # The inbox keeps only the public message; the exception text stays in the log
    # line and is redacted there.
    assert entry["message"] == "Unexpected server error."
    assert "s3cret" not in entry["message"]

    traced = [record for record in caplog.records if getattr(record, "requestId", None) == request_id]
    assert traced, "the failure line must carry the request id"
    assert getattr(traced[0], "statusCode") == 500
    assert getattr(traced[0], "exceptionType") == "RuntimeError"


def test_request_log_carries_template_and_status(client: TestClient, caplog) -> None:
    with caplog.at_level(logging.INFO):
        response = client.get("/health")

    request_id = response.headers["X-Request-ID"]
    traced = [record for record in caplog.records if getattr(record, "requestId", None) == request_id]
    assert len(traced) == 1
    assert getattr(traced[0], "event") == "http_request"
    assert getattr(traced[0], "path") == "/health"
    assert getattr(traced[0], "statusCode") == 200
    assert isinstance(getattr(traced[0], "durationMs"), float)


def test_diagnostics_is_local_only(client: TestClient) -> None:
    local = client.get("/api/v1/diagnostics/errors")
    assert local.status_code == 200
    body = local.json()
    assert body["capacity"] == 50
    assert body["count"] == 0
    assert body["items"] == []

    settings = Settings(
        app_env="ci",
        database_url="postgresql+psycopg://postgres:postgres@127.0.0.1:1/goalroute_dev",
        db_connect_timeout_seconds=1,
        cors_origins="",
    )
    with TestClient(create_app(settings)) as ci_client:
        hidden = ci_client.get("/api/v1/diagnostics/errors")
    assert hidden.status_code == 404
    assert hidden.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_metrics_counts_requests_and_errors(client: TestClient) -> None:
    assert client.get("/api/v1/diagnostics/metrics").json()["totalRequests"] == 0

    client.get("/health")
    after_health = client.get("/api/v1/diagnostics/metrics").json()
    assert after_health["totalRequests"] == 2
    assert after_health["statusCounts"] == {"200": 2}
    assert after_health["serverErrorCount"] == 0
    assert after_health["averageDurationMs"] >= 0.0
    assert after_health["uptimeSeconds"] >= 0.0

    client.app.add_api_route("/__boom_metrics", _boom, methods=["GET"])
    client.get("/__boom_metrics")
    after_failure = client.get("/api/v1/diagnostics/metrics").json()
    assert after_failure["serverErrorCount"] == 1
    assert after_failure["statusCounts"]["500"] == 1


def test_metrics_is_local_only() -> None:
    settings = Settings(
        app_env="ci",
        database_url="postgresql+psycopg://postgres:postgres@127.0.0.1:1/goalroute_dev",
        db_connect_timeout_seconds=1,
        cors_origins="",
    )
    with TestClient(create_app(settings)) as ci_client:
        hidden = ci_client.get("/api/v1/diagnostics/metrics")
    assert hidden.status_code == 404
    assert hidden.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_metrics_reports_resolved_plan_provider(client: TestClient) -> None:
    provider = client.get("/api/v1/diagnostics/metrics").json()["planProvider"]
    assert provider == {
        "configured": "mock",
        "effective": "mock",
        "fallback": False,
        "fallbackReason": None,
        "apiKeyConfigured": False,
        "baseUrlConfigured": False,
        "modelNameConfigured": False,
        "networkEgress": False,
    }


def test_metrics_provider_status_never_calls_out(monkeypatch) -> None:
    def _forbidden(*args, **kwargs):
        raise AssertionError("provider status must not create an HTTP client")

    monkeypatch.setattr("app.services.providers.httpx.Client", _forbidden)
    settings = Settings(
        app_env="local",
        database_url="postgresql+psycopg://postgres:postgres@127.0.0.1:1/goalroute_dev",
        db_connect_timeout_seconds=1,
        cors_origins="",
        model_provider="openai",
        model_base_url="http://127.0.0.1:9/v1",
        model_name="example-model",
        model_api_key="placeholder-not-a-real-key",
    )
    with TestClient(create_app(settings)) as local_client:
        body = local_client.get("/api/v1/diagnostics/metrics").json()
    provider = body["planProvider"]
    assert provider["effective"] == "openai"
    assert provider["networkEgress"] is True
    assert provider["apiKeyConfigured"] is True
    assert "placeholder-not-a-real-key" not in str(body)


def test_error_inbox_is_bounded_and_sanitized() -> None:
    inbox = ErrorInbox(capacity=2)
    for index in range(3):
        inbox.record(
            request_id=f"req-{index}",
            method="GET",
            path="/health",
            status_code=500,
            code="INTERNAL_ERROR",
            message="db down postgresql+psycopg://postgres:s3cret@db:5432/goalroute_dev",
            exception_type="OperationalError",
        )
    assert len(inbox) == 2
    assert [item["requestId"] for item in inbox.recent(2)] == ["req-2", "req-1"]
    assert "s3cret" not in inbox.recent(1)[0]["message"]
    inbox.clear()
    assert len(inbox) == 0


def test_sanitize_text_removes_credentials() -> None:
    cleaned = sanitize_text(
        "connect postgresql://u:p@host/db password=hunter2 api_key=abc123", limit=120
    )
    assert "hunter2" not in cleaned
    assert "abc123" not in cleaned
    assert "<redacted-dsn>" in cleaned
    assert "password=<redacted>" in cleaned
