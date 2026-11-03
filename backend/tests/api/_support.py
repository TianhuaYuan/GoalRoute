"""Shared helpers for API-level tests against the real PostgreSQL database.

These helpers only create, read and delete rows owned by test accounts. They
never reset or drop shared data. Every created email is removed in the fixture
teardown in foreign-key order.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import date, timedelta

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


def require_database() -> None:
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


@pytest.fixture(name="app_client")
def real_db_client() -> Iterator[tuple[TestClient, list[str]]]:
    require_database()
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
                        text(
                            "DELETE FROM tasks WHERE goal_id IN "
                            "(SELECT id FROM goals WHERE user_id = ANY(:ids))"
                        ),
                        {"ids": ids},
                    )
                    session.execute(
                        text(
                            "DELETE FROM stages WHERE goal_id IN "
                            "(SELECT id FROM goals WHERE user_id = ANY(:ids))"
                        ),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM goals WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(
                        text("DELETE FROM auth_sessions WHERE user_id = ANY(:ids)"),
                        {"ids": ids},
                    )
                    session.execute(text("DELETE FROM users WHERE id = ANY(:ids)"), {"ids": ids})
                session.commit()


def headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def register(client: TestClient, emails: list[str], prefix: str = "defense") -> str:
    email = f"{prefix}-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Defense"},
        headers=headers(client),
    )
    assert response.status_code == 201, response.text
    return email


def goal_body(title: str = "Defense goal") -> dict[str, object]:
    return {
        "title": title,
        "description": "End-to-end defence case.",
        "category": "learning",
        "priority": "NORMAL",
        "dueDate": (date.today() + timedelta(days=90)).isoformat(),
        "weeklyAvailableMinutes": 600,
        "completionCriteria": "Ship the weekly output.",
    }


def create_goal(client: TestClient, title: str = "Defense goal") -> dict:
    response = client.post("/api/v1/goals", json=goal_body(title), headers=headers(client))
    assert response.status_code == 201, response.text
    return response.json()


def create_proposal(client: TestClient, goal_id: str, mode: str = "INITIAL") -> dict:
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": mode},
        headers=headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    proposal_id = attempt.json()["proposalId"]
    assert proposal_id, attempt.text
    proposal = client.get(f"/api/v1/proposals/{proposal_id}", headers=headers(client))
    assert proposal.status_code == 200, proposal.text
    return proposal.json()


def commands_from_diffs(proposal: dict) -> list[dict]:
    commands = []
    for diff in proposal["diffs"]:
        command: dict[str, object] = {
            "operation": diff["operation"],
            "entityType": diff["entityType"],
            "reason": diff["reason"],
        }
        if diff["operation"] == "CREATE":
            command["localRef"] = diff["localRef"]
            command["after"] = dict(diff["after"])
        elif diff["operation"] == "KEEP":
            command["targetId"] = diff["targetId"]
        else:
            command["targetId"] = diff["targetId"]
            if diff["operation"] == "UPDATE":
                command["after"] = dict(diff["after"])
        commands.append(command)
    return commands


def confirm_body(proposal: dict) -> dict:
    return {
        "proposalRevision": proposal["proposalRevision"],
        "sourceVersion": proposal["sourceVersion"],
        "summary": proposal["summary"],
        "commands": commands_from_diffs(proposal),
    }


def confirm(client: TestClient, proposal: dict, key: str | None = None):
    return client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json=confirm_body(proposal),
        headers={**headers(client), "Idempotency-Key": key or str(uuid.uuid4())},
    )


def detail(client: TestClient, goal_id: str) -> dict:
    response = client.get(f"/api/v1/goals/{goal_id}", headers=headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def stats(client: TestClient, goal_id: str) -> dict:
    response = client.get(f"/api/v1/goals/{goal_id}/stats", headers=headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def calendar(client: TestClient, goal_id: str) -> dict:
    response = client.get(f"/api/v1/goals/{goal_id}/calendar", headers=headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def error_code(response) -> str:
    if response.status_code < 400:
        return "OK"
    try:
        return response.json()["error"]["code"]
    except Exception:  # pragma: no cover - defensive only
        return f"HTTP_{response.status_code}"
