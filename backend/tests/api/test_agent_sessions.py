"""R12 minimal agent-session API contract.

Covers create / list isolation / detail with transcript / append with
server-assigned sequence and idempotent replay / cross-account 404 / title cap.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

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
            _cleanup(app, emails)


def _cleanup(app, emails: list[str]) -> None:
    with session_scope(app.state.session_factory) as session:
        ids = [
            row[0]
            for email in emails
            for row in session.execute(
                text("SELECT id FROM users WHERE lower(email) = :email"),
                {"email": email},
            ).all()
        ]
        if not ids:
            return
        for statement in (
            "DELETE FROM agent_messages WHERE user_id = ANY(:ids)",
            "DELETE FROM agent_sessions WHERE user_id = ANY(:ids)",
            "DELETE FROM execution_logs WHERE user_id = ANY(:ids)",
            "DELETE FROM goal_audits WHERE user_id = ANY(:ids)",
            "DELETE FROM confirmation_executions WHERE user_id = ANY(:ids)",
            "DELETE FROM proposals WHERE user_id = ANY(:ids)",
            "DELETE FROM planning_attempts WHERE user_id = ANY(:ids)",
            "DELETE FROM tasks WHERE goal_id IN (SELECT id FROM goals WHERE user_id = ANY(:ids))",
            "DELETE FROM stages WHERE goal_id IN (SELECT id FROM goals WHERE user_id = ANY(:ids))",
            "DELETE FROM goals WHERE user_id = ANY(:ids)",
            "DELETE FROM users WHERE id = ANY(:ids)",
        ):
            session.execute(text(statement), {"ids": ids})
        session.commit()


def _headers(client: TestClient) -> dict[str, str]:
    if client.cookies.get(CSRF_COOKIE) is None:
        assert client.get("/api/v1/auth/csrf").status_code == 204
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def _register(client: TestClient, emails: list[str], tag: str = "sessions") -> None:
    email = f"{tag}-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Sessions"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text


def _goal(client: TestClient) -> dict:
    response = client.post(
        "/api/v1/goals",
        json={
            "title": "Session goal",
            "description": "Goal used by agent session tests.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": (date.today() + timedelta(days=30)).isoformat(),
            "weeklyAvailableMinutes": 300,
            "completionCriteria": "Explain it without notes.",
        },
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_session(client: TestClient, **payload) -> dict:
    response = client.post("/api/v1/agent-sessions", json=payload, headers=_headers(client))
    assert response.status_code == 201, response.text
    return response.json()


def _append(
    client: TestClient,
    session_id: str,
    role: str,
    content: str,
    key: str | None = None,
) -> object:
    headers = _headers(client)
    if key is not None:
        headers["Idempotency-Key"] = key
    return client.post(
        f"/api/v1/agent-sessions/{session_id}/messages",
        json={"role": role, "content": content},
        headers=headers,
    )


def test_create_list_and_detail_are_user_scoped(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client)
    first = _create_session(client, title="Free chat")
    second = _create_session(client, title="With goal", goalId=goal["goalId"])

    listing = client.get("/api/v1/agent-sessions", headers=_headers(client))
    assert listing.status_code == 200, listing.text
    body = listing.json()
    assert body["total"] == 2
    assert [item["sessionId"] for item in body["items"]] == [
        second["sessionId"],
        first["sessionId"],
    ]
    assert body["items"][0]["goalId"] == goal["goalId"]
    assert body["items"][1]["goalId"] is None

    detail = client.get(f"/api/v1/agent-sessions/{second['sessionId']}", headers=_headers(client))
    assert detail.status_code == 200, detail.text
    assert detail.json()["messages"] == []
    assert detail.json()["status"] == "ACTIVE"

    paged = client.get(
        "/api/v1/agent-sessions", params={"limit": 1, "offset": 1}, headers=_headers(client)
    )
    assert paged.status_code == 200
    assert [item["sessionId"] for item in paged.json()["items"]] == [first["sessionId"]]


def test_foreign_session_and_goal_return_404(app_client) -> None:
    client, emails = app_client
    _register(client, emails, "owner")
    session = _create_session(client, title="Owner only")
    goal = _goal(client)

    other = TestClient(client.app)
    with other:
        _register(other, emails, "intruder")
        assert other.get(f"/api/v1/agent-sessions/{session['sessionId']}", headers=_headers(other)).status_code == 404
        assert other.get("/api/v1/agent-sessions", headers=_headers(other)).json()["total"] == 0
        response = other.post(
            "/api/v1/agent-sessions",
            json={"title": "Steal", "goalId": goal["goalId"]},
            headers=_headers(other),
        )
        assert response.status_code == 404, response.text
        assert response.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_title_over_200_chars_is_rejected(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    response = client.post(
        "/api/v1/agent-sessions", json={"title": "x" * 201}, headers=_headers(client)
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "INVALID_REQUEST"


def test_append_assigns_sequence_and_replays_idempotently(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    session = _create_session(client, title="Transcript")
    key = str(uuid.uuid4())

    user_message = _append(client, session["sessionId"], "USER", "Plan my week", key)
    assert user_message.status_code == 201, user_message.text
    assert user_message.json()["message"]["sequenceNo"] == 1
    assert user_message.json()["replayed"] is False

    replay = _append(client, session["sessionId"], "USER", "Plan my week", key)
    assert replay.status_code == 200, replay.text
    assert replay.json()["replayed"] is True
    assert replay.json()["message"]["messageId"] == user_message.json()["message"]["messageId"]

    reused = _append(client, session["sessionId"], "USER", "Different body", key)
    assert reused.status_code == 409
    assert reused.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"

    assistant = _append(client, session["sessionId"], "ASSISTANT", "Stub reply", str(uuid.uuid4()))
    assert assistant.status_code == 201, assistant.text
    assert assistant.json()["message"]["sequenceNo"] == 2

    missing_key = _append(client, session["sessionId"], "TOOL", "no key")
    assert missing_key.status_code == 400
    assert missing_key.json()["error"]["code"] == "MISSING_IDEMPOTENCY_KEY"

    detail = client.get(
        f"/api/v1/agent-sessions/{session['sessionId']}", headers=_headers(client)
    ).json()
    assert [message["sequenceNo"] for message in detail["messages"]] == [1, 2]
    assert [message["role"] for message in detail["messages"]] == ["USER", "ASSISTANT"]


def test_sequence_conflict_is_prevented(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    session = _create_session(client, title="Sequence")

    with session_scope(client.app.state.session_factory) as db:
        session_id = db.execute(
            text("SELECT id FROM agent_sessions WHERE public_id = :public_id"),
            {"public_id": session["sessionId"]},
        ).scalar_one()
        db.execute(
            text(
                "INSERT INTO agent_messages (public_id, session_id, user_id, role, content, sequence_no) "
                "SELECT :public_id, :session_id, user_id, 'TOOL', 'seed', :seq "
                "FROM agent_sessions WHERE id = :session_id"
            ),
            {"public_id": uuid.uuid4().hex[:26], "session_id": session_id, "seq": 5},
        )
        db.commit()

    appended = _append(client, session["sessionId"], "USER", "After seed", str(uuid.uuid4()))
    assert appended.status_code == 201, appended.text
    assert appended.json()["message"]["sequenceNo"] == 6

    with session_scope(client.app.state.session_factory) as db:
        session_id = db.execute(
            text("SELECT id FROM agent_sessions WHERE public_id = :public_id"),
            {"public_id": session["sessionId"]},
        ).scalar_one()
        with pytest.raises(IntegrityError):
            db.execute(
                text(
                    "INSERT INTO agent_messages (public_id, session_id, user_id, role, content, sequence_no) "
                    "SELECT :public_id, :session_id, user_id, 'TOOL', 'duplicate', 6 "
                    "FROM agent_sessions WHERE id = :session_id"
                ),
                {"public_id": uuid.uuid4().hex[:26], "session_id": session_id},
            )
        db.rollback()


def test_closed_session_rejects_append(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    session = _create_session(client, title="Closed")

    with session_scope(client.app.state.session_factory) as db:
        db.execute(
            text("UPDATE agent_sessions SET status = 'CLOSED' WHERE public_id = :public_id"),
            {"public_id": session["sessionId"]},
        )
        db.commit()

    response = _append(client, session["sessionId"], "USER", "Too late", str(uuid.uuid4()))
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "SESSION_CLOSED"
