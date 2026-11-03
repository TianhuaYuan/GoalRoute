"""Auth + goal routes against the container PostgreSQL (DATABASE_URL).

Each test uses a fresh app and unique emails; rows created here are removed
afterwards (goals first, users last). The database is never reset or dropped.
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
                    session.execute(
                        text(
                            "DELETE FROM goals WHERE user_id IN "
                            "(SELECT id FROM users WHERE lower(email) = :email)"
                        ),
                        {"email": email},
                    )
                    session.execute(
                        text("DELETE FROM users WHERE lower(email) = :email"),
                        {"email": email},
                    )
                session.commit()


def _unique_email() -> str:
    return f"auth-goals-{uuid.uuid4().hex}@example.com"


def _csrf(client: TestClient) -> str:
    response = client.get("/api/v1/auth/csrf")
    assert response.status_code == 204
    token = client.cookies.get(CSRF_COOKIE)
    assert token is not None
    return token


def _headers(client: TestClient) -> dict[str, str]:
    token = client.cookies.get(CSRF_COOKIE) or _csrf(client)
    return {CSRF_HEADER: token}


def _register(
    client: TestClient,
    emails: list[str],
    *,
    password: str = PASSWORD,
    display_name: str | None = "Ada",
) -> str:
    email = _unique_email()
    emails.append(email)
    body = {"email": email, "password": password}
    if display_name is not None:
        body["displayName"] = display_name
    response = client.post(
        "/api/v1/auth/register", json=body, headers=_headers(client)
    )
    assert response.status_code == 201, response.text
    return email


def _logout(client: TestClient) -> None:
    response = client.post("/api/v1/auth/logout", headers=_headers(client))
    assert response.status_code == 204, response.text


def _goal_body(title: str) -> dict[str, object]:
    return {
        "title": title,
        "description": "Local development goal.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": "2026-12-31",
        "weeklyAvailableMinutes": 600,
        "completionCriteria": "Can explain the topic without notes.",
    }


def test_csrf_missing_or_mismatched_returns_403(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = _unique_email()
    emails.append(email)
    _csrf(client)

    missing = client.post(
        "/api/v1/auth/register", json={"email": email, "password": PASSWORD}
    )
    assert missing.status_code == 403
    assert missing.json()["error"]["code"] == "CSRF_TOKEN_INVALID"

    mismatched = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD},
        headers={CSRF_HEADER: "not-the-cookie-value"},
    )
    assert mismatched.status_code == 403
    assert mismatched.json()["error"]["code"] == "CSRF_TOKEN_INVALID"


def test_register_returns_201_and_sets_both_cookies(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = _register(client, emails)

    assert client.cookies.get(SESSION_COOKIE) is not None
    assert client.cookies.get(CSRF_COOKIE) is not None

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    body = me.json()
    assert body["email"] == email.lower()
    assert body["displayName"] == "Ada"
    assert body["timezone"] == "Asia/Shanghai"
    assert body["userId"]


def test_duplicate_email_returns_409(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = _register(client, emails)
    duplicate = client.post(
        "/api/v1/auth/register",
        json={"email": email.upper(), "password": PASSWORD},
        headers=_headers(client),
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "EMAIL_ALREADY_REGISTERED"


def test_login_with_wrong_password_returns_401(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = _register(client, emails)
    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "wrong-password"},
        headers=_headers(client),
    )
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_me_requires_authentication(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, _emails = app_client
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTH_REQUIRED"


def test_login_after_logout_returns_session_and_me(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = _register(client, emails)
    _logout(client)

    assert client.get("/api/v1/auth/me").status_code == 401

    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": PASSWORD},
        headers=_headers(client),
    )
    assert login.status_code == 200, login.text
    assert login.json()["email"] == email
    assert client.cookies.get(SESSION_COOKIE) is not None

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == email


def test_logout_revokes_the_current_session(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    _logout(client)
    response = client.get("/api/v1/auth/me")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTH_REQUIRED"


def test_unauthenticated_goal_write_returns_401_before_csrf(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, _emails = app_client
    response = client.post("/api/v1/goals", json=_goal_body("No session"))
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "AUTH_REQUIRED"


def test_create_goal_returns_source_version_and_detail(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)

    created = client.post(
        "/api/v1/goals", json=_goal_body("Ship the backend slice"), headers=_headers(client)
    )
    assert created.status_code == 201, created.text
    goal = created.json()
    assert goal["sourceVersion"] == "sv-1"
    assert goal["goalId"]
    assert goal["title"] == "Ship the backend slice"
    assert goal["dueDate"] == "2026-12-31"
    assert goal["weeklyAvailableMinutes"] == 600
    assert goal["completionCriteria"] == "Can explain the topic without notes."

    detail = client.get(f"/api/v1/goals/{goal['goalId']}")
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert set(body) == {"goal", "stages", "tasks"}
    assert body["goal"]["goalId"] == goal["goalId"]
    assert body["goal"]["sourceVersion"] == "sv-1"
    assert body["stages"] == []
    assert body["tasks"] == []


def test_cross_user_goal_read_returns_404(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    created = client.post(
        "/api/v1/goals", json=_goal_body("Private goal"), headers=_headers(client)
    )
    goal_id = created.json()["goalId"]

    _logout(client)
    _register(client, emails, display_name="Bob")

    response = client.get(f"/api/v1/goals/{goal_id}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_goal_list_only_contains_current_user_goals(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    first = client.post(
        "/api/v1/goals", json=_goal_body("First goal"), headers=_headers(client)
    ).json()
    second = client.post(
        "/api/v1/goals", json=_goal_body("Second goal"), headers=_headers(client)
    ).json()

    own = client.get("/api/v1/goals")
    assert own.status_code == 200
    own_ids = {item["goalId"] for item in own.json()}
    assert own_ids == {first["goalId"], second["goalId"]}

    _logout(client)
    _register(client, emails, display_name="Bob")
    other = client.post(
        "/api/v1/goals", json=_goal_body("Bob goal"), headers=_headers(client)
    ).json()

    listed = client.get("/api/v1/goals")
    assert listed.status_code == 200
    listed_ids = {item["goalId"] for item in listed.json()}
    assert listed_ids == {other["goalId"]}
    assert client.get(f"/api/v1/goals/{first['goalId']}").status_code == 404
