"""Concurrent writes against the real API and the real PostgreSQL database.

The suite is deliberately small: each case asserts one deterministic invariant
(exactly one winning write, no 5xx, no duplicate application) and prints the
observed outcome distribution. Rows created here are removed in teardown.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta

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


def _register(client: TestClient, emails: list[str]) -> None:
    email = f"concurrent-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Concurrent"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text


def _create_goal(client: TestClient, title: str) -> dict:
    response = client.post(
        "/api/v1/goals",
        json={
            "title": title,
            "description": "Concurrency check.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": (date.today() + timedelta(days=90)).isoformat(),
            "weeklyAvailableMinutes": 300,
            "completionCriteria": "Finite steps.",
        },
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _proposal(client: TestClient, goal_id: str) -> dict:
    attempt = client.post(
        f"/api/v1/goals/{goal_id}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_headers(client),
    )
    assert attempt.status_code == 201, attempt.text
    response = client.get(
        f"/api/v1/proposals/{attempt.json()['proposalId']}", headers=_headers(client)
    )
    assert response.status_code == 200, response.text
    return response.json()


def _commands(proposal: dict) -> list[dict]:
    commands = []
    for diff in proposal["diffs"]:
        if diff["operation"] == "CREATE":
            commands.append(
                {
                    "operation": "CREATE",
                    "entityType": diff["entityType"],
                    "localRef": diff["localRef"],
                    "after": dict(diff["after"]),
                    "reason": diff["reason"],
                }
            )
        else:
            commands.append(
                {
                    "operation": diff["operation"],
                    "entityType": diff["entityType"],
                    "targetId": diff["targetId"],
                    "reason": diff["reason"],
                }
            )
    return commands


def _confirm(client: TestClient, proposal: dict) -> dict:
    response = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": _commands(proposal),
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _error_code(response) -> str:
    if response.status_code == 200:
        return "OK"
    try:
        return response.json()["error"]["code"]
    except Exception:  # pragma: no cover - defensive only
        return f"HTTP_{response.status_code}"


def _detail(client: TestClient, goal_id: str) -> dict:
    response = client.get(f"/api/v1/goals/{goal_id}", headers=_headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def test_concurrent_status_writes_on_one_task(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Eight threads race on the same task with the same sv-1 token."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "Race one task")
    _confirm(client, _proposal(client, goal["goalId"]))
    detail = _detail(client, goal["goalId"])
    source_version = detail["goal"]["sourceVersion"]
    task = detail["tasks"][0]

    def attempt(_: int) -> tuple[int, str]:
        response = client.patch(
            f"/api/v1/tasks/{task['taskId']}",
            json={"status": "IN_PROGRESS", "sourceVersion": source_version},
            headers=_headers(client),
        )
        return response.status_code, _error_code(response)

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(attempt, range(8)))

    codes = [code for _, code in results]
    assert all(status in (200, 409) for status, _ in results), results
    assert codes.count("OK") == 1, results
    assert codes.count("SOURCE_VERSION_CONFLICT") == 7, results

    after = _detail(client, goal["goalId"])
    assert after["goal"]["sourceVersion"] == "sv-3"
    assert next(t for t in after["tasks"] if t["taskId"] == task["taskId"])["status"] == "IN_PROGRESS"
    print(f"\nrace_one_task statuses={results}")


def test_concurrent_status_writes_on_different_tasks(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Nine writes to three tasks share sv-1; only one may win."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "Race three tasks")
    _confirm(client, _proposal(client, goal["goalId"]))
    detail = _detail(client, goal["goalId"])
    source_version = detail["goal"]["sourceVersion"]
    task_ids = [task["taskId"] for task in detail["tasks"]]
    assert len(task_ids) == 3

    def attempt(index: int) -> tuple[int, str]:
        response = client.patch(
            f"/api/v1/tasks/{task_ids[index % 3]}",
            json={"status": "IN_PROGRESS", "sourceVersion": source_version},
            headers=_headers(client),
        )
        return response.status_code, _error_code(response)

    with ThreadPoolExecutor(max_workers=9) as pool:
        results = list(pool.map(attempt, range(9)))

    codes = [code for _, code in results]
    assert all(status in (200, 409) for status, _ in results), results
    assert codes.count("OK") == 1, results
    assert codes.count("SOURCE_VERSION_CONFLICT") == 8, results
    assert _detail(client, goal["goalId"])["goal"]["sourceVersion"] == "sv-3"
    print(f"\nrace_three_tasks statuses={results}")


def test_concurrent_confirm_same_proposal_distinct_keys(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Six confirms with distinct idempotency keys must apply exactly once."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "Race confirm")
    proposal = _proposal(client, goal["goalId"])
    payload = {
        "proposalRevision": proposal["proposalRevision"],
        "sourceVersion": proposal["sourceVersion"],
        "summary": proposal["summary"],
        "commands": _commands(proposal),
    }

    def attempt(index: int) -> tuple[int, str, bool]:
        response = client.post(
            f"/api/v1/proposals/{proposal['proposalId']}/confirm",
            json=payload,
            headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
        )
        body = response.json() if response.status_code == 200 else {}
        return response.status_code, _error_code(response), bool(body.get("replayed"))

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(attempt, range(6)))

    applied = [item for item in results if item[0] == 200 and not item[2]]
    assert len(applied) == 1, results
    assert all(status in (200, 409) for status, _, _ in results), results
    assert all(code in ("OK", "PROPOSAL_NOT_PENDING", "PROPOSAL_ALREADY_APPLIED", "CONFIRMATION_IN_PROGRESS") for _, code, _ in results), results

    detail = _detail(client, goal["goalId"])
    assert len(detail["tasks"]) == 3, "confirm applied more than once"
    assert detail["goal"]["sourceVersion"] == "sv-2"
    print(f"\nrace_confirm_distinct_keys results={results}")


def test_concurrent_confirm_same_proposal_same_key(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Eight confirms sharing one idempotency key replay or reject, never duplicate."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "Race confirm same key")
    proposal = _proposal(client, goal["goalId"])
    payload = {
        "proposalRevision": proposal["proposalRevision"],
        "sourceVersion": proposal["sourceVersion"],
        "summary": proposal["summary"],
        "commands": _commands(proposal),
    }
    shared_key = str(uuid.uuid4())

    def attempt(_: int) -> tuple[int, str, bool]:
        response = client.post(
            f"/api/v1/proposals/{proposal['proposalId']}/confirm",
            json=payload,
            headers={**_headers(client), "Idempotency-Key": shared_key},
        )
        body = response.json() if response.status_code == 200 else {}
        return response.status_code, _error_code(response), bool(body.get("replayed"))

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(attempt, range(8)))

    applied = [item for item in results if item[0] == 200 and not item[2]]
    replays = [item for item in results if item[0] == 200 and item[2]]
    retried = [
        item
        for item in results
        if item[1] in ("CONFIRMATION_IN_PROGRESS", "PROPOSAL_ALREADY_APPLIED")
    ]
    pending = [item for item in results if item[0] == 202]
    assert len(applied) == 1, results
    assert len(applied) + len(replays) + len(retried) + len(pending) == 8, results
    assert all(status in (200, 202, 409) for status, _, _ in results), results
    detail = _detail(client, goal["goalId"])
    assert len(detail["tasks"]) == 3, "confirm applied more than once"
    print(f"\nrace_confirm_same_key results={results}")


def test_concurrent_goal_creation(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Ten parallel creations all succeed with distinct ids and no 5xx."""

    client, emails = app_client
    _register(client, emails)

    def attempt(index: int) -> tuple[int, str]:
        response = client.post(
            "/api/v1/goals",
            json={
                "title": f"Parallel goal {index}",
                "description": "Concurrency check.",
                "category": "learning",
                "priority": "NORMAL",
                "dueDate": (date.today() + timedelta(days=60)).isoformat(),
                "weeklyAvailableMinutes": 240,
                "completionCriteria": "Finite steps.",
            },
            headers=_headers(client),
        )
        goal_id = response.json().get("goalId", "") if response.status_code == 201 else ""
        return response.status_code, goal_id

    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(attempt, range(10)))

    assert all(status == 201 for status, _ in results), results
    ids = [goal_id for _, goal_id in results]
    assert len(set(ids)) == 10
    listed = client.get("/api/v1/goals", headers=_headers(client))
    assert listed.status_code == 200, listed.text
    assert len([goal for goal in listed.json() if goal["goalId"] in set(ids)]) == 10
    print(f"\nrace_goal_create statuses={[status for status, _ in results]}")


def test_concurrent_status_writes_across_goals(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Two goals are independent: one winner per goal, no cross-goal blocking."""

    client, emails = app_client
    _register(client, emails)
    goal_a = _create_goal(client, "Cross goal A")
    goal_b = _create_goal(client, "Cross goal B")
    _confirm(client, _proposal(client, goal_a["goalId"]))
    _confirm(client, _proposal(client, goal_b["goalId"]))
    detail_a = _detail(client, goal_a["goalId"])
    detail_b = _detail(client, goal_b["goalId"])
    sv_a = detail_a["goal"]["sourceVersion"]
    sv_b = detail_b["goal"]["sourceVersion"]
    assert sv_a == sv_b == "sv-2"
    task_a = detail_a["tasks"][0]["taskId"]
    task_b = detail_b["tasks"][0]["taskId"]

    def attempt(index: int) -> tuple[int, str, str]:
        goal_id, task_id, sv = (
            (goal_a["goalId"], task_a, sv_a) if index % 2 == 0 else (goal_b["goalId"], task_b, sv_b)
        )
        response = client.patch(
            f"/api/v1/tasks/{task_id}",
            json={"status": "IN_PROGRESS", "sourceVersion": sv},
            headers=_headers(client),
        )
        return response.status_code, _error_code(response), goal_id

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(attempt, range(8)))

    assert all(status in (200, 409) for status, _, _ in results), results
    ok_a = [item for item in results if item[2] == goal_a["goalId"] and item[0] == 200]
    ok_b = [item for item in results if item[2] == goal_b["goalId"] and item[0] == 200]
    assert len(ok_a) == 1 and len(ok_b) == 1, results
    assert sum(1 for status, _, _ in results if status == 409) == 6, results

    after_a = _detail(client, goal_a["goalId"])
    after_b = _detail(client, goal_b["goalId"])
    assert after_a["goal"]["sourceVersion"] == "sv-3"
    assert after_b["goal"]["sourceVersion"] == "sv-3"
    assert next(t for t in after_a["tasks"] if t["taskId"] == task_a)["status"] == "IN_PROGRESS"
    assert next(t for t in after_b["tasks"] if t["taskId"] == task_b)["status"] == "IN_PROGRESS"
    print(f"\nrace_cross_goal results={results}")


def _payload(proposal: dict) -> dict:
    return {
        "proposalRevision": proposal["proposalRevision"],
        "sourceVersion": proposal["sourceVersion"],
        "summary": proposal["summary"],
        "commands": _commands(proposal),
    }


def _post_confirm(client: TestClient, proposal: dict, payload: dict, key: str):
    return client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json=payload,
        headers={**_headers(client), "Idempotency-Key": key},
    )


def test_expired_lease_is_taken_over_after_recovery(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """An executor that died leaves an expired PROCESSING row; a later confirm wins."""

    from sqlalchemy import update

    from app.models.entities import ConfirmationExecution, Proposal, User
    from app.schemas.proposals import ConfirmRequest
    from app.services.confirm import canonical_body, register

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "Lease takeover")
    proposal = _proposal(client, goal["goalId"])
    payload = _payload(proposal)
    stale_key = str(uuid.uuid4())
    app = client.app
    with session_scope(app.state.session_factory) as session:
        user = session.execute(
            text("SELECT id FROM users WHERE lower(email) = :email"), {"email": emails[0]}
        ).scalar_one()
        user_row = session.get(User, user)
        proposal_row = session.execute(
            text("SELECT id FROM proposals WHERE public_id = :pid"),
            {"pid": proposal["proposalId"]},
        ).scalar_one()
        body = canonical_body(ConfirmRequest(**payload))
        _, execution_id = register(
            app.state.session_factory,
            user_row,
            session.get(Proposal, proposal_row),
            stale_key,
            body,
            app.state.settings,
        )
    with session_scope(app.state.session_factory) as session:
        session.execute(
            update(ConfirmationExecution)
            .where(ConfirmationExecution.id == execution_id)
            .values(lease_expires_at=datetime.now(UTC) - timedelta(minutes=5))
        )
        session.commit()

    replay = client.get(
        f"/api/v1/proposals/{proposal['proposalId']}/confirmation",
        headers={**_headers(client), "Idempotency-Key": stale_key},
    )
    assert replay.status_code == 200, replay.text
    assert replay.json()["status"] == "FAILED_ROLLED_BACK", replay.text
    assert replay.json()["savedError"]["code"] == "CONFIRMATION_INTERRUPTED", replay.text
    assert _detail(client, goal["goalId"])["goal"]["sourceVersion"] == "sv-1"
    assert _detail(client, goal["goalId"])["tasks"] == []

    takeover = _post_confirm(client, proposal, payload, str(uuid.uuid4()))
    assert takeover.status_code == 200, takeover.text
    body_out = takeover.json()
    assert body_out["status"] == "APPLIED"
    detail = _detail(client, goal["goalId"])
    assert len(detail["tasks"]) == 3
    assert detail["goal"]["sourceVersion"] == "sv-2"
    print(
        f"\nlease_takeover stale={replay.status_code}/{replay.json()['status']} takeover=200"
    )


def test_repeated_confirm_failures_never_partially_apply(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """Three rejected confirms leave no business rows; a fourth valid one applies once."""

    client, emails = app_client
    _register(client, emails)
    goal = _create_goal(client, "Repeat failures")
    proposal = _proposal(client, goal["goalId"])
    payload = _payload(proposal)
    wrong_source = {**payload, "sourceVersion": "sv-9"}
    wrong_content = {**payload, "summary": "篡改后的摘要"}

    failures = [
        _post_confirm(client, proposal, wrong_source, str(uuid.uuid4())),
        _post_confirm(client, proposal, wrong_source, str(uuid.uuid4())),
        _post_confirm(client, proposal, wrong_content, str(uuid.uuid4())),
    ]
    assert [item.status_code for item in failures] == [409, 409, 409], failures
    assert [_error_code(item) for item in failures] == [
        "PROPOSAL_SOURCE_VERSION_MISMATCH",
        "PROPOSAL_SOURCE_VERSION_MISMATCH",
        "CONFIRMATION_CONTENT_MISMATCH",
    ]
    detail = _detail(client, goal["goalId"])
    assert detail["goal"]["sourceVersion"] == "sv-1"
    assert detail["tasks"] == []

    success = _post_confirm(client, proposal, payload, str(uuid.uuid4()))
    assert success.status_code == 200, success.text
    detail = _detail(client, goal["goalId"])
    assert len(detail["tasks"]) == 3
    assert detail["goal"]["sourceVersion"] == "sv-2"

    with session_scope(client.app.state.session_factory) as session:
        statuses = session.execute(
            text(
                "SELECT status, count(*) FROM confirmation_executions "
                "WHERE proposal_id = (SELECT id FROM proposals WHERE public_id = :pid) "
                "GROUP BY status"
            ),
            {"pid": proposal["proposalId"]},
        ).all()
        audits = session.execute(
            text(
                "SELECT count(*) FROM goal_audits WHERE goal_id = "
                "(SELECT id FROM goals WHERE public_id = :gid) AND proposal_id IS NOT NULL"
            ),
            {"gid": goal["goalId"]},
        ).scalar_one()
    assert dict(statuses) == {"BUSINESS_FAILED": 3, "SUCCEEDED": 1}, statuses
    applied_entities = len(success.json()["appliedEntities"])
    assert audits == applied_entities, (audits, applied_entities)
    print(f"\nrepeat_failures statuses={dict(statuses)} audits={audits}")
