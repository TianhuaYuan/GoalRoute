"""Regression tests for `GET /goals/{goalId}/stats` (SQL aggregation change).

The endpoint may be implemented with ORM hydration or SQL aggregation; what
must not change is the numbers. These tests compute the expected values
independently from the raw rows in PostgreSQL and compare them with the
endpoint at two scales (3 tasks and 1000 tasks). A drift larger than 1% fails.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text

from app.core.config import Settings
from app.core.db import session_scope
from app.main import create_app
from app.models.entities import ExecutionLog, Goal, Task

CSRF_COOKIE = "XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"
PASSWORD = "correct-horse-battery"
SCALE = 1000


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


def _register(client: TestClient, emails: list[str]) -> None:
    email = f"stats-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    response = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": PASSWORD, "displayName": "Stats"},
        headers=_headers(client),
    )
    assert response.status_code == 201, response.text


def _goal(client: TestClient, due: date, minutes: int = 300) -> dict:
    response = client.post(
        "/api/v1/goals",
        json={
            "title": "Stats goal",
            "description": "Stats aggregation regression.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": due.isoformat(),
            "weeklyAvailableMinutes": minutes,
            "completionCriteria": "Explain it without notes.",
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
    assert attempt.status_code in (200, 201), attempt.text
    proposal = client.get(
        f"/api/v1/proposals/{attempt.json()['proposalId']}", headers=_headers(client)
    )
    assert proposal.status_code == 200, proposal.text
    return proposal.json()


def _confirm(client: TestClient, proposal: dict) -> dict:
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
    response = client.post(
        f"/api/v1/proposals/{proposal['proposalId']}/confirm",
        json={
            "proposalRevision": proposal["proposalRevision"],
            "sourceVersion": proposal["sourceVersion"],
            "summary": proposal["summary"],
            "commands": commands,
        },
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _detail(client: TestClient, goal_id: str) -> dict:
    response = client.get(f"/api/v1/goals/{goal_id}", headers=_headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def _stats(client: TestClient, goal_id: str) -> dict:
    response = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client))
    assert response.status_code == 200, response.text
    return response.json()


def _reference(session, goal_row: Goal) -> dict:
    """Expected stats computed straight from rows (the pre-change semantics)."""

    tasks = session.execute(
        select(Task).where(Task.goal_id == goal_row.id).order_by(Task.id)
    ).scalars().all()
    logs = session.execute(
        select(ExecutionLog).where(ExecutionLog.goal_id == goal_row.id)
    ).scalars().all()

    total = len(tasks)
    completed = sum(1 for task in tasks if task.status == "COMPLETED")
    rate = completed / total if total else None
    planned = sum(task.planned_minutes for task in tasks)
    actual = sum(log.actual_minutes for log in logs)
    logged_ids = {log.task_id for log in logs}
    planned_logged = sum(task.planned_minutes for task in tasks if task.id in logged_ids)
    difference = actual - planned_logged if logged_ids else None
    today = date.today()
    overdue = sum(
        1
        for task in tasks
        if task.due_date is not None
        and task.due_date < today
        and task.status != "COMPLETED"
    )
    counts = {status: 0 for status in ("TODO", "IN_PROGRESS", "BLOCKED", "COMPLETED")}
    for task in tasks:
        counts[task.status] += 1
    return {
        "totalTasks": total,
        "completedTasks": completed,
        "completionRate": rate,
        "plannedMinutes": planned,
        "actualMinutes": actual,
        "plannedActualDifference": difference,
        "overdueTasks": overdue,
        "statusCounts": counts,
    }


def _assert_within_one_percent(actual: dict, expected: dict) -> None:
    assert actual["totalTasks"] == expected["totalTasks"]
    assert actual["completedTasks"] == expected["completedTasks"]
    assert actual["actualMinutes"] == expected["actualMinutes"]
    assert actual["plannedMinutes"] == expected["plannedMinutes"]
    assert actual["overdueTasks"] == expected["overdueTasks"]
    assert actual["statusCounts"] == expected["statusCounts"]
    for key in ("completionRate", "plannedActualDifference"):
        got, want = actual[key], expected[key]
        if want is None:
            assert got is None, (key, got, want)
        elif want == 0:
            assert got == 0, (key, got, want)
        else:
            assert got is not None, (key, got, want)
            assert abs(got - want) / abs(want) <= 0.01, (key, got, want)


def test_stats_match_reference_at_three_task_scale(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client, date.today() + timedelta(days=21))
    _confirm(client, _proposal(client, goal["goalId"]))

    detail = _detail(client, goal["goalId"])
    tasks = detail["tasks"]
    assert len(tasks) == 3
    today = date.today()

    # Completed: not overdue even though its due date is in the past.
    # DEC-01 forbids TODO -> COMPLETED, so walk through IN_PROGRESS first.
    first = tasks[0]
    updated = client.patch(
        f"/api/v1/tasks/{first['taskId']}",
        json={
            "status": "IN_PROGRESS",
            "dueDate": (today - timedelta(days=2)).isoformat(),
            "sourceVersion": detail["goal"]["sourceVersion"],
        },
        headers=_headers(client),
    )
    assert updated.status_code == 200, updated.text
    detail = _detail(client, goal["goalId"])
    updated = client.patch(
        f"/api/v1/tasks/{first['taskId']}",
        json={
            "status": "COMPLETED",
            "sourceVersion": detail["goal"]["sourceVersion"],
        },
        headers=_headers(client),
    )
    assert updated.status_code == 200, updated.text

    # Blocked and overdue. Every PATCH advances the goal revision, so the
    # opaque token must be refreshed from the goal detail each time.
    second = tasks[1]
    detail = _detail(client, goal["goalId"])
    updated = client.patch(
        f"/api/v1/tasks/{second['taskId']}",
        json={
            "status": "BLOCKED",
            "dueDate": (today - timedelta(days=1)).isoformat(),
            "sourceVersion": detail["goal"]["sourceVersion"],
        },
        headers=_headers(client),
    )
    assert updated.status_code == 200, updated.text

    # Two logs: one on a 60-minute task, one on a 30-minute task.
    for task in tasks[:2]:
        response = client.post(
            f"/api/v1/tasks/{task['taskId']}/execution-logs",
            json={"actualMinutes": 30, "content": "regression log"},
            headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
        )
        assert response.status_code in (200, 201), response.text

    expected = None
    with session_scope(client.app.state.session_factory) as session:
        goal_row = session.execute(
            select(Goal).where(Goal.public_id == goal["goalId"])
        ).scalar_one()
        expected = _reference(session, goal_row)

    body = _stats(client, goal["goalId"])
    _assert_within_one_percent(body, expected)
    # Golden values (independent of the implementation under test).
    assert expected["totalTasks"] == 3
    assert expected["completedTasks"] == 1
    assert body["completionRate"] == pytest.approx(1 / 3)
    assert body["actualMinutes"] == 60
    assert body["overdueTasks"] == 1


def test_stats_match_reference_at_thousand_task_scale(app_client) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = _goal(client, date.today() + timedelta(days=365), minutes=600)
    _confirm(client, _proposal(client, goal["goalId"]))
    detail = _detail(client, goal["goalId"])
    stage_id = detail["stages"][0]["stageId"]
    goal_public_id = goal["goalId"]
    today = date.today()

    with session_scope(client.app.state.session_factory) as session:
        goal_row = session.execute(
            select(Goal).where(Goal.public_id == goal_public_id)
        ).scalar_one()
        existing = session.execute(
            select(Task).where(Task.goal_id == goal_row.id)
        ).scalars().all()
        remaining = SCALE - len(existing)
        for index in range(remaining):
            status = "COMPLETED" if index % 5 == 0 else ("BLOCKED" if index % 7 == 0 else "TODO")
            due = today - timedelta(days=1) if index % 11 == 0 else today + timedelta(days=index % 90)
            session.add(
                Task(
                    goal_id=goal_row.id,
                    stage_id=existing[0].stage_id if existing else stage_id,
                    title=f"scale task {index}",
                    status=status,
                    due_date=due,
                    priority="NORMAL",
                    planned_minutes=10 + (index % 40),
                    completion_criteria="done",
                )
            )
        session.flush()
        all_tasks = session.execute(
            select(Task).where(Task.goal_id == goal_row.id).order_by(Task.id)
        ).scalars().all()
        for index, task in enumerate(all_tasks[:900]):
            session.add(
                ExecutionLog(
                    user_id=goal_row.user_id,
                    goal_id=goal_row.id,
                    task_id=task.id,
                    actual_minutes=5 + (index % 30),
                    content="scale log",
                    recorded_at=datetime.now(timezone.utc),
                )
            )
        session.commit()
        expected = _reference(session, goal_row)

    started = datetime.now()
    body = _stats(client, goal["goalId"])
    elapsed_ms = (datetime.now() - started).total_seconds() * 1000

    _assert_within_one_percent(body, expected)
    assert body["totalTasks"] == SCALE
    assert body["completedTasks"] == expected["completedTasks"]
    assert body["overdueTasks"] == expected["overdueTasks"]
    # Guard against accidental N+1 hydration: 1000 tasks must stay interactive.
    assert elapsed_ms < 2000, f"stats took {elapsed_ms:.1f}ms at {SCALE} tasks"
