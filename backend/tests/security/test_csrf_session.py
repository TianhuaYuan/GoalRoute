"""CSRF double-submit, session rotation, expiry and logout replay.

Real PostgreSQL via DATABASE_URL; created rows are removed in teardown.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app

SESSION_COOKIE = "goalroute_session"
CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "correct-horse-battery"


def _require_database() -> None:
    url = os.environ.get("DATABASE_URL", "")
    if not url.startswith("postgresql"):
        pytest.skip("DATABASE_URL is not a PostgreSQL URL")
    engine = create_engine(url)
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception:
        engine.dispose()
        pytest.skip("PostgreSQL is not reachable")
    engine.dispose()


@pytest.fixture()
def app_client() -> Iterator[tuple[TestClient, list[str]]]:
    _require_database()
    app = create_app(Settings.from_env())
    emails: list[str] = []
    with TestClient(app) as client:
        try:
            yield client, emails
        finally:
            with session_scope(app.state.session_factory) as session:
                for email in emails:
                    ids = [
                        row[0]
                        for row in session.execute(
                            text("SELECT id FROM users WHERE lower(email) = :email"),
                            {"email": email},
                        ).all()
                    ]
                    if not ids:
                        continue
                    for statement in (
                        "DELETE FROM auth_sessions WHERE user_id = ANY(:ids)",
                        "DELETE FROM execution_logs WHERE user_id = ANY(:ids)",
                        "DELETE FROM goal_audits WHERE user_id = ANY(:ids)",
                        "DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)",
                        "DELETE FROM proposals WHERE user_id = ANY(:ids)",
                        "DELETE FROM planning_attempts WHERE user_id = ANY(:ids)",
                        "DELETE FROM tasks WHERE goal_id IN "
                        "(SELECT id FROM goals WHERE user_id = ANY(:ids))",
                        "DELETE FROM stages WHERE goal_id IN "
                        "(SELECT id FROM goals WHERE user_id = ANY(:ids))",
                        "DELETE FROM goals WHERE user_id = ANY(:ids)",
                        "DELETE FROM users WHERE id = ANY(:ids)",
                    ):
                        session.execute(text(statement), {"ids": ids})
                session.commit()


def _register(client: TestClient, emails: list[str]) -> str:
    email = f"csrf-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    assert client.get("/api/v1/auth/csrf").status_code == 204
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Ada"},
        headers={CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""},
    )
    assert response.status_code == 201, response.text
    return email


def _set_cookie(client: TestClient, name: str, value: str) -> None:
    """Replace a cookie without leaving a duplicate in the jar."""

    client.cookies.delete(name)
    client.cookies.set(name, value, domain="testserver.local", path="/")


def _cookie_headers(client: TestClient) -> dict[str, str]:
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _goal_body() -> dict[str, object]:
    return {
        "title": "CSRF goal",
        "priority": "NORMAL",
        "weeklyAvailableMinutes": 600,
    }


def _assert_error(response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    body = response.json()
    assert body["error"]["code"] == code, response.text


def test_csrf_pair_must_be_bound_to_the_session(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    bound_token = client.cookies.get(CSRF_COOKIE)
    assert bound_token

    # A consistent cookie/header pair that was never issued for this session
    # passes the plain double-submit check but must fail session binding.
    _set_cookie(client, CSRF_COOKIE, "attacker-chosen-token")
    forged = client.post(
        "/api/v1/goals",
        json=_goal_body(),
        headers={CSRF_HEADER: "attacker-chosen-token"},
    )
    _assert_error(forged, 403, "CSRF_TOKEN_INVALID")

    # The server-issued pair still works, so the rejection was the binding.
    _set_cookie(client, CSRF_COOKIE, bound_token)
    accepted = client.post("/api/v1/goals", json=_goal_body(), headers=_cookie_headers(client))
    assert accepted.status_code == 201, accepted.text


def test_csrf_rotation_invalidates_the_previous_token(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    first = client.cookies.get(CSRF_COOKIE)
    assert first

    # Force rotation by presenting a token that no longer matches the session.
    _set_cookie(client, CSRF_COOKIE, "stale-token")
    assert client.get("/api/v1/auth/csrf").status_code == 204
    rotated = client.cookies.get(CSRF_COOKIE)
    assert rotated and rotated != first

    # The pre-rotation token is now only a consistent pair, not a valid one.
    _set_cookie(client, CSRF_COOKIE, first)
    stale = client.post(
        "/api/v1/goals", json=_goal_body(), headers={CSRF_HEADER: first}
    )
    _assert_error(stale, 403, "CSRF_TOKEN_INVALID")

    _set_cookie(client, CSRF_COOKIE, rotated)
    fresh = client.post("/api/v1/goals", json=_goal_body(), headers=_cookie_headers(client))
    assert fresh.status_code == 201, fresh.text


def test_login_rotates_and_revokes_the_previous_session(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = _register(client, emails)
    original = client.cookies.get(SESSION_COOKIE)
    assert original

    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": PASSWORD},
        headers=_cookie_headers(client),
    )
    assert login.status_code == 200, login.text
    replacement = client.cookies.get(SESSION_COOKIE)
    assert replacement and replacement != original

    assert client.get("/api/v1/auth/me").status_code == 200

    # Replaying the pre-login cookie must not authenticate.
    _set_cookie(client, SESSION_COOKIE, original)
    _assert_error(client.get("/api/v1/auth/me"), 401, "AUTH_REQUIRED")
    _assert_error(
        client.post("/api/v1/goals", json=_goal_body(), headers=_cookie_headers(client)),
        401,
        "AUTH_REQUIRED",
    )


def test_expired_session_is_rejected(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = _register(client, emails)
    with session_scope(client.app.state.session_factory) as session:
        session.execute(
            text(
                "UPDATE auth_sessions SET expires_at = now() - interval '1 minute' "
                "WHERE user_id = (SELECT id FROM users WHERE lower(email) = :email)"
            ),
            {"email": email},
        )
        session.commit()

    assert client.get("/api/v1/auth/me").status_code == 401
    _assert_error(
        client.post("/api/v1/goals", json=_goal_body(), headers=_cookie_headers(client)),
        401,
        "AUTH_REQUIRED",
    )


def test_non_ascii_csrf_header_is_403_not_500(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, _emails = app_client
    assert client.get("/api/v1/auth/csrf").status_code == 204
    # httpx refuses non-ASCII header text, so send the raw Latin-1 bytes a
    # hostile client could put on the wire.
    non_ascii = b"t\xf6ken"
    response = client.post(
        "/api/v1/auth/logout",
        headers={CSRF_HEADER: non_ascii},
    )
    _assert_error(response, 403, "CSRF_TOKEN_INVALID")


def test_unknown_email_still_runs_password_verification(
    app_client: tuple[TestClient, list[str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    import app.api.routes.auth as auth_module

    client, _emails = app_client
    assert client.get("/api/v1/auth/csrf").status_code == 204
    seen: list[str | None] = []
    real = auth_module.verify_login_password

    def spy(password_hash: str | None, password: str) -> bool:
        seen.append(password_hash)
        return real(password_hash, password)

    monkeypatch.setattr(auth_module, "verify_login_password", spy)

    response = client.post(
        "/api/v1/auth/login",
        json={"email": f"nobody-{uuid.uuid4().hex}@example.com", "password": PASSWORD},
        headers=_cookie_headers(client),
    )
    _assert_error(response, 401, "INVALID_CREDENTIALS")
    assert seen == [None]
