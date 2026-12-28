"""Route-by-route authentication and ownership (authorization) matrix.

Every user-data route must (1) reject requests without a valid session with
`401 AUTH_REQUIRED` and (2) answer another account's resource with
`404 RESOURCE_NOT_FOUND`, never revealing whether it exists.

Runs against the real PostgreSQL instance through DATABASE_URL; rows created
here are removed in teardown and nothing is reset or dropped.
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


def _headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _register(client: TestClient, emails: list[str]) -> str:
    email = f"authz-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Ada"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return email


def _logout(client: TestClient) -> None:
    assert client.post("/api/v1/auth/logout", headers=_headers(client)).status_code == 204


def _goal_body() -> dict[str, object]:
    return {
        "title": "Authorization goal",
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


def _confirmed_goal(client: TestClient) -> tuple[dict, dict, dict, dict]:
    """Create and confirm a goal owned by the current session.

    Returns (goal, proposal, detail, attempt).
    """

    goal = client.post("/api/v1/goals", json=_goal_body(), headers=_headers(client)).json()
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
    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)).json()
    return goal, proposal, detail, attempt


def _assert_error(response, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    body = response.json()
    assert body["error"]["code"] == code, response.text
    assert body["error"]["requestId"] == response.headers["X-Request-ID"]


def _protected_requests(goal_id: str, task_id: str) -> list[tuple[str, str, dict | None]]:
    """Every authenticated, user-data route, addressed with arbitrary ids."""

    attempt_id = str(uuid.uuid4())
    proposal_id = str(uuid.uuid4())
    log_id = str(uuid.uuid4())
    return [
        ("get", "/api/v1/auth/me", None),
        ("get", "/api/v1/goals", None),
        ("post", "/api/v1/goals", _goal_body()),
        ("get", f"/api/v1/goals/{goal_id}", None),
        ("patch", f"/api/v1/goals/{goal_id}", {"sourceVersion": "sv-1", "title": "x"}),
        ("get", f"/api/v1/goals/{goal_id}/stats", None),
        ("get", f"/api/v1/goals/{goal_id}/calendar", None),
        ("get", f"/api/v1/goals/{goal_id}/proposals", None),
        ("get", f"/api/v1/goals/{goal_id}/audits", None),
        (
            "post",
            f"/api/v1/goals/{goal_id}/planning-attempts",
            {"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        ),
        (
            "get",
            f"/api/v1/goals/{goal_id}/planning-attempts?clientRequestId={uuid.uuid4()}",
            None,
        ),
        ("get", f"/api/v1/goals/{goal_id}/planning-attempts/{attempt_id}", None),
        ("post", f"/api/v1/goals/{goal_id}/planning-attempts/{attempt_id}/cancel", None),
        ("get", f"/api/v1/proposals/{proposal_id}", None),
        ("put", f"/api/v1/proposals/{proposal_id}", {"proposalRevision": 1, "summary": "x", "commands": []}),
        ("post", f"/api/v1/proposals/{proposal_id}/reject", {"proposalRevision": 1}),
        (
            "post",
            f"/api/v1/proposals/{proposal_id}/confirm",
            {"proposalRevision": 1, "sourceVersion": "sv-1", "summary": "x", "commands": []},
        ),
        ("get", f"/api/v1/proposals/{proposal_id}/confirmation", None),
        ("patch", f"/api/v1/tasks/{task_id}", {"status": "IN_PROGRESS", "sourceVersion": "sv-1"}),
        ("get", f"/api/v1/tasks/{task_id}/execution-logs", None),
        (
            "post",
            f"/api/v1/tasks/{task_id}/execution-logs",
            {"actualMinutes": 30, "content": "Notes."},
        ),
        (
            "patch",
            f"/api/v1/tasks/{task_id}/execution-logs/{log_id}",
            {"actualMinutes": 45, "content": "Corrected."},
        ),
    ]


def test_unauthenticated_requests_get_401(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, _emails = app_client
    # A fresh client never obtained a session cookie.
    for method, url, payload in _protected_requests(
        str(uuid.uuid4()), str(uuid.uuid4())
    ):
        headers = {"Idempotency-Key": str(uuid.uuid4())}
        kwargs: dict[str, object] = {"headers": headers}
        if payload is not None:
            kwargs["json"] = payload
        response = getattr(client, method)(url, **kwargs)
        _assert_error(response, 401, "AUTH_REQUIRED")


def test_foreign_resources_are_404_not_403(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, proposal, detail, attempt = _confirmed_goal(client)
    goal_id = goal["goalId"]
    task_id = detail["tasks"][0]["taskId"]
    log = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json={"actualMinutes": 30, "content": "Session notes."},
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert log.status_code == 201, log.text

    _logout(client)
    _register(client, emails)  # second, unrelated account

    foreign_cases: list[tuple[str, str, dict | None, dict[str, str]]] = [
        ("get", f"/api/v1/goals/{goal_id}", None, {}),
        ("patch", f"/api/v1/goals/{goal_id}", {"sourceVersion": "sv-1", "title": "x"}, {}),
        ("get", f"/api/v1/goals/{goal_id}/stats", None, {}),
        ("get", f"/api/v1/goals/{goal_id}/calendar", None, {}),
        ("get", f"/api/v1/goals/{goal_id}/proposals", None, {}),
        ("get", f"/api/v1/goals/{goal_id}/audits", None, {}),
        (
            "post",
            f"/api/v1/goals/{goal_id}/planning-attempts",
            {"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
            {},
        ),
        (
            "get",
            f"/api/v1/goals/{goal_id}/planning-attempts?clientRequestId={attempt['clientRequestId']}",
            None,
            {},
        ),
        ("get", f"/api/v1/goals/{goal_id}/planning-attempts/{attempt['attemptId']}", None, {}),
        (
            "post",
            f"/api/v1/goals/{goal_id}/planning-attempts/{attempt['attemptId']}/cancel",
            None,
            {},
        ),
        ("get", f"/api/v1/proposals/{proposal['proposalId']}", None, {}),
        (
            "put",
            f"/api/v1/proposals/{proposal['proposalId']}",
            {
                "proposalRevision": proposal["proposalRevision"],
                "summary": "x",
                "commands": [],
            },
            {},
        ),
        (
            "post",
            f"/api/v1/proposals/{proposal['proposalId']}/reject",
            {"proposalRevision": proposal["proposalRevision"]},
            {},
        ),
        (
            "post",
            f"/api/v1/proposals/{proposal['proposalId']}/confirm",
            {
                "proposalRevision": proposal["proposalRevision"],
                "sourceVersion": proposal["sourceVersion"],
                "summary": proposal["summary"],
                "commands": [],
            },
            {"Idempotency-Key": str(uuid.uuid4())},
        ),
        (
            "get",
            f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
            None,
            {"Idempotency-Key": str(uuid.uuid4())},
        ),
        (
            "patch",
            f"/api/v1/tasks/{task_id}",
            {"status": "IN_PROGRESS", "sourceVersion": "sv-1"},
            {},
        ),
        ("get", f"/api/v1/tasks/{task_id}/execution-logs", None, {}),
        (
            "post",
            f"/api/v1/tasks/{task_id}/execution-logs",
            {"actualMinutes": 15, "content": "Intrusion."},
            {"Idempotency-Key": str(uuid.uuid4())},
        ),
        (
            "patch",
            f"/api/v1/tasks/{task_id}/execution-logs/{log.json()['log']['logId']}",
            {"actualMinutes": 1, "content": "Intrusion."},
            {},
        ),
    ]

    for method, url, payload, extra_headers in foreign_cases:
        kwargs: dict[str, object] = {
            "headers": {**_headers(client), **extra_headers, "Idempotency-Key": str(uuid.uuid4())}
        }
        if payload is not None:
            kwargs["json"] = payload
        response = getattr(client, method)(url, **kwargs)
        _assert_error(response, 404, "RESOURCE_NOT_FOUND")


def test_foreign_and_missing_ids_return_identical_bodies(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal, _proposal, detail, _attempt = _confirmed_goal(client)
    _logout(client)
    _register(client, emails)

    def normalized(response) -> dict:
        body = response.json()
        body["error"].pop("requestId", None)
        return body

    foreign = client.get(f"/api/v1/goals/{goal['goalId']}")
    missing = client.get(f"/api/v1/goals/{uuid.uuid4()}")
    assert normalized(foreign) == normalized(missing)
    assert foreign.status_code == missing.status_code == 404

    task_foreign = client.get(f"/api/v1/tasks/{detail['tasks'][0]['taskId']}/execution-logs")
    task_missing = client.get(f"/api/v1/tasks/{uuid.uuid4()}/execution-logs")
    assert normalized(task_foreign) == normalized(task_missing)
    assert task_foreign.status_code == task_missing.status_code == 404
