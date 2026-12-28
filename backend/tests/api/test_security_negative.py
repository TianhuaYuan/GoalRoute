"""Negative security cases: CSRF ordering, session lifecycle, cross-account access.

Runs against real PostgreSQL inside the Docker backend container. Rows created
here are removed in the fixture teardown; nothing is reset or dropped.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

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
                    session.execute(
                        text("DELETE FROM execution_logs WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM goal_audits WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM proposals WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM planning_attempts WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM tasks WHERE goal_id IN "
                             "(SELECT id FROM goals WHERE user_id = ANY(:ids))"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM stages WHERE goal_id IN "
                             "(SELECT id FROM goals WHERE user_id = ANY(:ids))"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM goals WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM users WHERE id = ANY(:ids)"), {"ids": ids}
                    )
                session.commit()


def _headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _register(client: TestClient, emails: list[str]) -> str:
    email = f"security-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Ada"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return email


def _logout(client: TestClient) -> None:
    response = client.post("/api/v1/auth/logout", headers=_headers(client))
    assert response.status_code == 204, response.text


def _goal_body() -> dict[str, object]:
    return {
        "title": "Security goal",
        "description": "Local development goal.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": (datetime.now(UTC).date() + timedelta(days=60)).isoformat(),
        "weeklyAvailableMinutes": 600,
        "completionCriteria": "Ship it.",
    }


def _commands(proposal: dict) -> list[dict]:
    commands = []
    for diff in proposal["diffs"]:
        command = {
            "operation": diff["operation"],
            "entityType": diff["entityType"],
            "reason": diff["reason"],
        }
        if diff["operation"] == "CREATE":
            command["localRef"] = diff["localRef"]
            command["after"] = dict(diff["after"])
        else:
            command["targetId"] = diff["targetId"]
            if diff["operation"] == "UPDATE":
                command["after"] = dict(diff["after"])
        commands.append(command)
    return commands


def _confirmed_goal(
    client: TestClient,
) -> tuple[dict, dict, dict]:
    """Create and confirm a goal; returns (goal, proposal, detail)."""
    goal = client.post(
        "/api/v1/goals", json=_goal_body(), headers=_headers(client)
    ).json()
    attempt = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_headers(client),
    ).json()
    proposal = client.get(
        f"/api/v1/proposals/{attempt['proposalId']}", headers=_headers(client)
    ).json()
    confirmed = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": _commands(proposal),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert confirmed.status_code == 200, confirmed.text
    detail = client.get(
        f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)
    ).json()
    return goal, proposal, detail


def _assert_error(response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    body = response.json()
    assert body["error"]["code"] == code, response.text
    assert body["error"]["requestId"] == response.headers["X-Request-ID"]
    assert "password" not in response.text.lower()


def test_csrf_guard_precedes_resource_lookup(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    # Ensure the CSRF cookie exists so only the header is missing.
    assert client.cookies.get(CSRF_COOKIE) is not None

    goal_id, task_id, log_id = (str(uuid.uuid4()) for _ in range(3))
    key = str(uuid.uuid4())
    requests = [
        ("post", "/api/v1/goals", _goal_body()),
        ("post", f"/api/v1/goals/{goal_id}/planning-attempts",
         {"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"}),
        ("post", f"/api/v1/goals/{goal_id}/planning-attempts/{task_id}/cancel", None),
        ("put", f"/api/v1/proposals/{goal_id}",
         {"proposalRevision": 1, "summary": "x", "commands": []}),
        ("post", f"/api/v1/proposals/{goal_id}/reject", {"proposalRevision": 1}),
        ("post", f"/api/v1/proposals/{goal_id}/confirm",
         {"proposalRevision": 1, "sourceVersion": "sv-1", "commands": []}),
        ("patch", f"/api/v1/tasks/{task_id}",
         {"status": "IN_PROGRESS", "sourceVersion": "sv-1"}),
        ("post", f"/api/v1/tasks/{task_id}/execution-logs",
         {"actualMinutes": 30, "content": "Checked."}),
        ("patch", f"/api/v1/tasks/{task_id}/execution-logs/{log_id}",
         {"actualMinutes": 45, "content": "Corrected."}),
    ]

    for method, url, payload in requests:
        headers = {"Idempotency-Key": key}  # deliberately no CSRF header
        response = getattr(client, method)(url, json=payload, headers=headers)
        _assert_error(response, 403, "CSRF_TOKEN_INVALID")

    # A wrong header value against a real resource must also be rejected.
    goal = client.post(
        "/api/v1/goals", json=_goal_body(), headers=_headers(client)
    )
    assert goal.status_code == 201, goal.text
    stale = client.post(
        "/api/v1/goals", json=_goal_body(),
        headers={CSRF_HEADER: "not-the-cookie-value"},
    )
    _assert_error(stale, 403, "CSRF_TOKEN_INVALID")


def test_session_cookie_flags_tampering_and_reuse_after_logout(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    email = f"security-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    registered = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Ada"},
        headers=_headers(client),
    )
    assert registered.status_code == 201, registered.text

    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200, me.text

    # Inspect the cookie attributes the browser would enforce.
    set_cookies = registered.headers.get_list("set-cookie")
    session_line = next(
        line for line in set_cookies if line.startswith(f"{SESSION_COOKIE}=")
    )
    csrf_line = next(
        line for line in set_cookies if line.startswith(f"{CSRF_COOKIE}=")
    )
    assert "HttpOnly" in session_line
    assert "samesite=lax" in session_line.lower()
    assert "Secure" not in session_line  # local http development
    assert "HttpOnly" not in csrf_line  # double-submit needs a readable token

    session_token = client.cookies.get(SESSION_COOKIE)
    assert session_token is not None

    # A tampered opaque token must not authenticate.
    client.cookies.clear()
    client.cookies.set(SESSION_COOKIE, "tampered-token-value", domain="testserver", path="/")
    tampered = client.get("/api/v1/auth/me")
    _assert_error(tampered, 401, "AUTH_REQUIRED")

    # Restore the real token, log out, then replay the old cookie.
    client.cookies.clear()
    client.cookies.set(SESSION_COOKIE, session_token, domain="testserver", path="/")
    _logout(client)
    client.cookies.clear()
    client.cookies.set(SESSION_COOKIE, session_token, domain="testserver", path="/")
    replayed = client.get("/api/v1/auth/me")
    _assert_error(replayed, 401, "AUTH_REQUIRED")

    # The revoked token also fails on a write without touching any other user.
    write = client.post(
        "/api/v1/goals", json=_goal_body(), headers=_headers(client)
    )
    _assert_error(write, 401, "AUTH_REQUIRED")


def test_cross_account_reads_and_writes_return_404(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal, detail = _confirmed_goal(client)
    goal_id = goal["goalId"]
    task_id = detail["tasks"][0]["taskId"]

    log = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json={"actualMinutes": 30, "content": "Session notes."},
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log.status_code == 201, log.text
    log_id = log.json()["log"]["logId"]

    _logout(client)
    _register(client, emails)  # second, unrelated account

    isolation_cases = [
        ("get", f"/api/v1/goals/{goal_id}", None),
        ("get", f"/api/v1/goals/{goal_id}/stats", None),
        ("get", f"/api/v1/goals/{goal_id}/calendar", None),
        ("get", f"/api/v1/goals/{goal_id}/proposals", None),
        ("get", f"/api/v1/goals/{goal_id}/audits", None),
        ("get", f"/api/v1/proposals/{proposal['proposalId']}", None),
        ("get", f"/api/v1/tasks/{task_id}/execution-logs", None),
        ("patch", f"/api/v1/tasks/{task_id}",
         {"status": "IN_PROGRESS", "sourceVersion": "sv-1"}),
        ("post", f"/api/v1/tasks/{task_id}/execution-logs",
         {"actualMinutes": 15, "content": "Intrusion."}),
        ("patch", f"/api/v1/tasks/{task_id}/execution-logs/{log_id}",
         {"actualMinutes": 1, "content": "Intrusion."}),
        ("put", f"/api/v1/proposals/{proposal['proposalId']}",
         {"proposalRevision": proposal["proposalRevision"], "summary": "x", "commands": []}),
        ("post", f"/api/v1/proposals/{proposal['proposalId']}/reject",
         {"proposalRevision": proposal["proposalRevision"]}),
    ]
    for method, url, payload in isolation_cases:
        kwargs: dict[str, object] = {
            "headers": {**_headers(client), "Idempotency-Key": str(uuid.uuid4())}
        }
        if payload is not None:
            kwargs["json"] = payload
        response = getattr(client, method)(url, **kwargs)
        _assert_error(response, 404, "RESOURCE_NOT_FOUND")

    # The second account can still operate its own data.
    own = client.post(
        "/api/v1/goals", json=_goal_body(), headers=_headers(client)
    )
    assert own.status_code == 201, own.text
    own_id = own.json()["goalId"]
    assert client.get(f"/api/v1/goals/{own_id}/stats", headers=_headers(client)).status_code == 200

    # A's rows were never changed by B's rejected writes.
    _logout(client)
    _register(client, emails)  # third account, still not A
    assert client.get(f"/api/v1/goals/{goal_id}", headers=_headers(client)).status_code == 404
