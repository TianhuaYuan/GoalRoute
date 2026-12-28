"""Task status writes and append-only execution logs (D-2026-11-03-13).

Real PostgreSQL experiments inside the Docker backend container. Rows created
by each test are removed in the fixture teardown.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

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
    email = f"tasks-{uuid.uuid4().hex}@example.com"
    emails.append(email)
    assert (
        client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": PASSWORD, "displayName": "Ada"},
            headers=_headers(client),
        ).status_code
        == 201
    )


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


def _confirmed_goal(client: TestClient) -> tuple[str, list[dict]]:
    goal = client.post(
        "/api/v1/goals",
        json={
            "title": "Task writes",
            "description": "Local development goal.",
            "category": "learning",
            "priority": "NORMAL",
            "dueDate": (datetime.now(UTC).date() + timedelta(days=60)).isoformat(),
            "weeklyAvailableMinutes": 600,
            "completionCriteria": "Ship it.",
        },
        headers=_headers(client),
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
    detail = client.get(f"/api/v1/goals/{goal['goalId']}", headers=_headers(client)).json()
    return goal["goalId"], detail["tasks"]


def test_task_status_writes_reopen_and_guards(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]
    sv = "sv-2"

    started = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "IN_PROGRESS", "sourceVersion": sv},
        headers=_headers(client),
    )
    assert started.status_code == 200, started.text
    assert started.json()["task"]["status"] == "IN_PROGRESS"
    assert started.json()["task"]["stageId"]
    assert started.json()["sourceVersion"] == "sv-3"

    stale = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "COMPLETED", "sourceVersion": sv},
        headers=_headers(client),
    )
    assert stale.status_code == 409, stale.text
    assert stale.json()["error"]["code"] == "SOURCE_VERSION_CONFLICT"

    completed = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "COMPLETED", "sourceVersion": "sv-3"},
        headers=_headers(client),
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["sourceVersion"] == "sv-4"

    illegal = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "IN_PROGRESS", "sourceVersion": "sv-4"},
        headers=_headers(client),
    )
    assert illegal.status_code == 422, illegal.text
    violation = illegal.json()["error"]["details"]["violations"][0]
    assert violation["code"] == "ILLEGAL_STATUS_TRANSITION"

    reopened = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "TODO", "sourceVersion": "sv-4"},
        headers=_headers(client),
    )
    assert reopened.status_code == 200, reopened.text
    assert reopened.json()["sourceVersion"] == "sv-5"

    detail = client.get(f"/api/v1/goals/{goal_id}", headers=_headers(client)).json()
    row = next(item for item in detail["tasks"] if item["taskId"] == task_id)
    assert row["status"] == "TODO"

    with session_scope(client.app.state.session_factory) as session:
        operations = [
            item[0]
            for item in session.execute(
                text(
                    "SELECT operation FROM goal_audits WHERE entity_public_id = :id "
                    "ORDER BY id"
                ),
                {"id": task_id},
            ).all()
        ]
    # Confirm Apply already wrote a CREATE audit for this task entity.
    assert [item for item in operations if item != "CREATE"] == [
        "UPDATE",
        "UPDATE",
        "REOPEN",
    ]


def test_task_field_edits_persist_and_are_audited(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """D-2026-11-04-36: field edits share the status path's lock and audit."""

    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]

    edited = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={
            "sourceVersion": "sv-2",
            "dueDate": "2026-12-01",
            "priority": "P2",
            "plannedMinutes": 25,
            "completionCriteria": "能独立复述闭包与作用域差异",
        },
        headers=_headers(client),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["sourceVersion"] == "sv-3"
    task = edited.json()["task"]
    assert task["dueDate"] == "2026-12-01"
    assert task["priority"] == "P2"
    assert task["plannedMinutes"] == 25
    assert task["completionCriteria"] == "能独立复述闭包与作用域差异"
    assert task["status"] == tasks[0]["status"]

    unchanged = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "priority": "P2", "plannedMinutes": 25},
        headers=_headers(client),
    )
    assert unchanged.status_code == 422, unchanged.text
    assert unchanged.json()["error"]["details"]["violations"][0]["code"] == "NO_CHANGE"

    cleared = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "priority": None},
        headers=_headers(client),
    )
    assert cleared.status_code == 422, cleared.text
    assert cleared.json()["error"]["details"]["violations"][0]["code"] == "INVALID_VALUE"

    stale = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-2", "plannedMinutes": 40},
        headers=_headers(client),
    )
    assert stale.status_code == 409, stale.text
    assert stale.json()["error"]["code"] == "SOURCE_VERSION_CONFLICT"

    # Explicit null clears a nullable date without inventing a new field.
    no_date = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "dueDate": None},
        headers=_headers(client),
    )
    assert no_date.status_code == 200, no_date.text
    assert no_date.json()["task"]["dueDate"] is None
    assert no_date.json()["sourceVersion"] == "sv-4"

    detail = client.get(f"/api/v1/goals/{goal_id}", headers=_headers(client)).json()
    row = next(item for item in detail["tasks"] if item["taskId"] == task_id)
    assert row["priority"] == "P2"
    assert row["plannedMinutes"] == 25
    assert row["completionCriteria"] == "能独立复述闭包与作用域差异"

    with session_scope(client.app.state.session_factory) as session:
        audits = session.execute(
            text(
                "SELECT operation, before_snapshot, after_snapshot FROM goal_audits "
                "WHERE entity_public_id = :id ORDER BY id"
            ),
            {"id": task_id},
        ).all()
    # CREATE (confirm) then the two field edits; failed attempts wrote nothing.
    assert [row[0] for row in audits] == ["CREATE", "UPDATE", "UPDATE"]
    before_snapshot = audits[1][1]
    after_snapshot = audits[1][2]
    assert before_snapshot["priority"] != "P2"
    assert after_snapshot["priority"] == "P2"
    assert after_snapshot["dueDate"] == "2026-12-01"
    assert after_snapshot["plannedMinutes"] == 25


def test_task_title_edits_validate_and_stay_consistent(
    app_client: tuple[TestClient, list[str]],
) -> None:
    """`title` joins the same PATCH whitelist (D-2026-11-08-01)."""

    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]

    stats_before = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client)).json()

    renamed = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-2", "title": "  重写后的任务标题  "},
        headers=_headers(client),
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["sourceVersion"] == "sv-3"
    assert renamed.json()["task"]["title"] == "重写后的任务标题"

    detail = client.get(f"/api/v1/goals/{goal_id}", headers=_headers(client)).json()
    row = next(item for item in detail["tasks"] if item["taskId"] == task_id)
    assert row["title"] == "重写后的任务标题"

    # 改名只动标题，不改变任务数或状态分布。
    stats_after = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client)).json()
    assert stats_after["totalTasks"] == stats_before["totalTasks"]
    assert stats_after["statusCounts"] == stats_before["statusCounts"]

    same = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "title": "重写后的任务标题"},
        headers=_headers(client),
    )
    assert same.status_code == 422, same.text
    assert same.json()["error"]["details"]["violations"][0]["code"] == "NO_CHANGE"

    blank = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "title": "   "},
        headers=_headers(client),
    )
    assert blank.status_code == 422, blank.text
    violation = blank.json()["error"]["details"]["violations"][0]
    assert violation["path"] == "title"
    assert violation["code"] == "INVALID_VALUE"

    empty = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "title": ""},
        headers=_headers(client),
    )
    assert empty.status_code == 422, empty.text

    too_long = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "title": "x" * 201},
        headers=_headers(client),
    )
    assert too_long.status_code == 422, too_long.text

    cleared = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "title": None},
        headers=_headers(client),
    )
    assert cleared.status_code == 422, cleared.text
    assert cleared.json()["error"]["details"]["violations"][0]["code"] == "INVALID_VALUE"

    stale = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-2", "title": "旧版本标题"},
        headers=_headers(client),
    )
    assert stale.status_code == 409, stale.text
    assert stale.json()["error"]["code"] == "SOURCE_VERSION_CONFLICT"

    # 失败请求不写审计、不推进版本：CREATE + 一次成功改名。
    with session_scope(client.app.state.session_factory) as session:
        audits = session.execute(
            text(
                "SELECT operation, before_snapshot, after_snapshot FROM goal_audits "
                "WHERE entity_public_id = :id ORDER BY id"
            ),
            {"id": task_id},
        ).all()
    assert [audit[0] for audit in audits] == ["CREATE", "UPDATE"]
    assert audits[1][1]["title"] != "重写后的任务标题"
    assert audits[1][2]["title"] == "重写后的任务标题"

    _register(client, emails)  # 第二个无关账号：别人名下的任务一律 404
    hidden = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"sourceVersion": "sv-3", "title": "跨账号改名"},
        headers=_headers(client),
    )
    assert hidden.status_code == 404, hidden.text


def test_goal_stats_follow_confirmed_tasks_and_logs(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)

    before = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client))
    assert before.status_code == 200, before.text
    payload = before.json()
    assert payload["goalId"] == goal_id
    assert payload["sourceVersion"] == "sv-2"
    assert payload["totalTasks"] == len(tasks)
    assert payload["completedTasks"] == 0
    assert payload["completionRate"] == 0.0
    assert payload["plannedMinutes"] == sum(task["plannedMinutes"] for task in tasks)
    assert payload["actualMinutes"] == 0
    assert payload["plannedActualDifference"] is None
    assert payload["statusCounts"] == {
        "TODO": len(tasks),
        "IN_PROGRESS": 0,
        "BLOCKED": 0,
        "COMPLETED": 0,
    }

    task = tasks[0]
    started = client.patch(
        f"/api/v1/tasks/{task['taskId']}",
        json={"status": "IN_PROGRESS", "sourceVersion": "sv-2"},
        headers=_headers(client),
    )
    assert started.status_code == 200, started.text
    completed = client.patch(
        f"/api/v1/tasks/{task['taskId']}",
        json={"status": "COMPLETED", "sourceVersion": "sv-3"},
        headers=_headers(client),
    )
    assert completed.status_code == 200, completed.text
    logged = client.post(
        f"/api/v1/tasks/{task['taskId']}/execution-logs",
        json={"actualMinutes": 30, "content": "Finished the first task."},
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert logged.status_code == 201, logged.text

    after = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client))
    assert after.status_code == 200, after.text
    payload = after.json()
    assert payload["sourceVersion"] == "sv-5"
    assert payload["completedTasks"] == 1
    assert abs(payload["completionRate"] - 1 / len(tasks)) < 1e-9
    assert payload["actualMinutes"] == 30
    assert payload["plannedActualDifference"] == 30 - task["plannedMinutes"]
    assert payload["statusCounts"]["COMPLETED"] == 1
    assert payload["statusCounts"]["TODO"] == len(tasks) - 1


def test_goal_stats_empty_goal_returns_null_rate(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = client.post(
        "/api/v1/goals",
        json={
            "title": "Empty goal",
            "priority": "NORMAL",
            "weeklyAvailableMinutes": 600,
            "completionCriteria": "No tasks yet.",
        },
        headers=_headers(client),
    ).json()

    stats = client.get(f"/api/v1/goals/{goal['goalId']}/stats", headers=_headers(client))
    assert stats.status_code == 200, stats.text
    payload = stats.json()
    assert payload["totalTasks"] == 0
    assert payload["completionRate"] is None
    assert payload["plannedActualDifference"] is None
    assert payload["statusCounts"] == {
        "TODO": 0,
        "IN_PROGRESS": 0,
        "BLOCKED": 0,
        "COMPLETED": 0,
    }


def test_execution_logs_replay_and_conflicts(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]
    key = str(uuid.uuid4())
    body = {"actualMinutes": 45, "content": "Finished chapter 1.", "blockedReason": None}

    created = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json=body,
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert created.status_code == 201, created.text
    payload = created.json()
    assert payload["replayed"] is False
    assert payload["sourceVersion"] == "sv-3"
    log_id = payload["log"]["logId"]
    assert payload["log"]["recordedAt"]
    assert payload["log"]["goalId"] == goal_id

    replay = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json={**body, "recordedAt": None},
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert replay.status_code == 200, replay.text
    assert replay.json()["replayed"] is True
    assert replay.json()["log"]["logId"] == log_id

    different = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json={**body, "content": "Something else."},
        headers={**_headers(client), "Idempotency-Key": key},
    )
    assert different.status_code == 409, different.text
    assert different.json()["error"]["code"] == "IDEMPOTENCY_KEY_REUSED"

    missing = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json=body,
        headers=_headers(client),
    )
    assert missing.status_code == 400, missing.text
    assert missing.json()["error"]["code"] == "MISSING_IDEMPOTENCY_KEY"

    malformed = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json=body,
        headers={**_headers(client), "Idempotency-Key": "not-a-uuid"},
    )
    assert malformed.status_code == 400, malformed.text
    assert malformed.json()["error"]["code"] == "MALFORMED_REQUEST"

    listed = client.get(
        f"/api/v1/tasks/{task_id}/execution-logs", headers=_headers(client)
    )
    assert listed.status_code == 200, listed.text
    assert [item["logId"] for item in listed.json()["items"]] == [log_id]

    # The frontend sends CSRF headers only on writes; reads must work without them.
    listed_without_csrf = client.get(f"/api/v1/tasks/{task_id}/execution-logs")
    assert listed_without_csrf.status_code == 200, listed_without_csrf.text

    stale = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "IN_PROGRESS", "sourceVersion": "sv-2"},
        headers=_headers(client),
    )
    assert stale.status_code == 409, stale.text
    assert stale.json()["error"]["code"] == "SOURCE_VERSION_CONFLICT"

    with session_scope(client.app.state.session_factory) as session:
        logs = session.execute(
            text("SELECT operation FROM goal_audits WHERE entity_public_id = :id"),
            {"id": log_id},
        ).all()
    assert [row[0] for row in logs] == ["LOG"]


def test_goal_calendar_projects_monday_weeks_and_timezone(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)

    response = client.get(f"/api/v1/goals/{goal_id}/calendar", headers=_headers(client))
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["goalId"] == goal_id
    assert payload["sourceVersion"] == "sv-2"
    assert payload["timezone"] == "Asia/Shanghai"
    assert payload["timezoneSource"] == "user"
    assert payload["unscheduledTaskCount"] == 0
    assert payload["today"] == datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat()

    scheduled = [task for task in tasks if task["dueDate"]]
    assert len(payload["events"]) == len(scheduled)
    assert [event["dueDate"] for event in payload["events"]] == sorted(
        task["dueDate"] for task in scheduled
    )
    assert all(event["isCompleted"] is False for event in payload["events"])
    assert all(event["isOverdue"] is False for event in payload["events"])

    expected: dict[date, int] = {}
    for task in scheduled:
        due = date.fromisoformat(task["dueDate"])
        monday = due - timedelta(days=due.weekday())
        expected[monday] = expected.get(monday, 0) + task["plannedMinutes"]
    assert [
        (week["weekStart"], week["weekEnd"], week["plannedMinutes"], week["capacityMinutes"])
        for week in payload["weeks"]
    ] == [
        (monday.isoformat(), (monday + timedelta(days=6)).isoformat(), minutes, 600)
        for monday, minutes in sorted(expected.items())
    ]
    for week in payload["weeks"]:
        assert date.fromisoformat(week["weekStart"]).isoweekday() == 1
        assert week["loadRate"] == round(week["plannedMinutes"] / 600, 1)

    # U-12 weekly load only counts unfinished tasks.
    completed_task = tasks[0]
    started = client.patch(
        f"/api/v1/tasks/{completed_task['taskId']}",
        json={"status": "IN_PROGRESS", "sourceVersion": "sv-2"},
        headers=_headers(client),
    )
    assert started.status_code == 200, started.text
    completed = client.patch(
        f"/api/v1/tasks/{completed_task['taskId']}",
        json={"status": "COMPLETED", "sourceVersion": "sv-3"},
        headers=_headers(client),
    )
    assert completed.status_code == 200, completed.text

    after = client.get(f"/api/v1/goals/{goal_id}/calendar", headers=_headers(client)).json()
    done = next(
        event for event in after["events"] if event["taskId"] == completed_task["taskId"]
    )
    assert done["isCompleted"] is True
    assert sum(week["plannedMinutes"] for week in after["weeks"]) == sum(
        task["plannedMinutes"] for task in tasks if task["taskId"] != completed_task["taskId"]
    )

    # Date-only values shift only the "today" boundary, never the stored due date.
    positive = client.get(
        f"/api/v1/goals/{goal_id}/calendar?timezone=Pacific/Kiritimati",
        headers=_headers(client),
    ).json()
    negative = client.get(
        f"/api/v1/goals/{goal_id}/calendar?timezone=Pacific/Midway",
        headers=_headers(client),
    ).json()
    assert positive["timezoneSource"] == "query"
    assert negative["timezoneSource"] == "query"
    assert abs(
        date.fromisoformat(positive["today"]) - date.fromisoformat(negative["today"])
    ) >= timedelta(days=1)
    assert [event["dueDate"] for event in positive["events"]] == [
        event["dueDate"] for event in negative["events"]
    ]


def test_goal_calendar_applies_due_soon_window(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, _tasks = _confirmed_goal(client)

    payload = client.get(
        f"/api/v1/goals/{goal_id}/calendar", headers=_headers(client)
    ).json()
    # U-08 default comes from settings (DUE_SOON_DAYS, default 3).
    assert payload["dueSoonDays"] == 3
    today = date.fromisoformat(payload["today"])
    cutoff = today + timedelta(days=3)
    for event in payload["events"]:
        due = date.fromisoformat(event["dueDate"])
        expected = not event["isCompleted"] and today <= due <= cutoff
        assert event["isDueSoon"] is expected, event


def test_goal_proposals_listing_is_read_only_and_owner_scoped(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = client.post(
        "/api/v1/goals",
        json={
            "title": "Proposal listing",
            "priority": "NORMAL",
            "weeklyAvailableMinutes": 600,
            "completionCriteria": "List proposals.",
        },
        headers=_headers(client),
    ).json()
    attempt = client.post(
        f"/api/v1/goals/{goal['goalId']}/planning-attempts",
        json={"clientRequestId": str(uuid.uuid4()), "mode": "INITIAL"},
        headers=_headers(client),
    ).json()

    listed = client.get(
        f"/api/v1/goals/{goal['goalId']}/proposals", headers=_headers(client)
    )
    assert listed.status_code == 200, listed.text
    items = listed.json()
    assert [item["proposalId"] for item in items] == [attempt["proposalId"]]
    assert items[0]["status"] == "PENDING_REVIEW"
    assert items[0]["diffs"]

    filtered = client.get(
        f"/api/v1/goals/{goal['goalId']}/proposals?status=APPLIED", headers=_headers(client)
    )
    assert filtered.status_code == 200, filtered.text
    assert filtered.json() == []

    missing = client.get(
        "/api/v1/goals/goal_missing/proposals", headers=_headers(client)
    )
    assert missing.status_code == 404, missing.text
    assert missing.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    # A second account must not see the first account's goal or proposals.
    other = TestClient(client.app)
    other_emails: list[str] = []
    try:
        _register(other, other_emails)
        foreign = other.get(
            f"/api/v1/goals/{goal['goalId']}/proposals", headers=_headers(other)
        )
        assert foreign.status_code == 404, foreign.text
        assert foreign.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    finally:
        with session_scope(client.app.state.session_factory) as session:
            for email in other_emails:
                ids = [
                    row[0]
                    for row in session.execute(
                        text("SELECT id FROM users WHERE lower(email) = :email"),
                        {"email": email},
                    ).all()
                ]
                if not ids:
                    continue
                for table in (
                    "execution_logs",
                    "goal_audits",
                    "confirmation_executions",
                    "proposals",
                    "planning_attempts",
                ):
                    session.execute(
                        text(f"DELETE FROM {table} WHERE user_id = ANY(:ids)"), {"ids": ids}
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
                    text("DELETE FROM goals WHERE user_id = ANY(:ids)"), {"ids": ids}
                )
                session.execute(text("DELETE FROM users WHERE id = ANY(:ids)"), {"ids": ids})
            session.commit()
        other.close()


def test_execution_log_correction_window_and_audit(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]

    created = client.post(
        f"/api/v1/tasks/{task_id}/execution-logs",
        json={"actualMinutes": 45, "content": "First note."},
        headers={**_headers(client), "Idempotency-Key": str(uuid.uuid4())},
    )
    assert created.status_code == 201, created.text
    log_id = created.json()["log"]["logId"]
    assert created.json()["sourceVersion"] == "sv-3"

    corrected = client.patch(
        f"/api/v1/tasks/{task_id}/execution-logs/{log_id}",
        json={"actualMinutes": 60, "content": "Corrected note."},
        headers=_headers(client),
    )
    assert corrected.status_code == 200, corrected.text
    payload = corrected.json()
    assert payload["sourceVersion"] == "sv-4"
    assert payload["log"]["actualMinutes"] == 60
    assert payload["log"]["content"] == "Corrected note."

    listed = client.get(
        f"/api/v1/tasks/{task_id}/execution-logs", headers=_headers(client)
    ).json()
    assert listed["items"][0]["actualMinutes"] == 60
    assert listed["items"][0]["content"] == "Corrected note."

    # U-10: only actualMinutes and content are editable.
    extra = client.patch(
        f"/api/v1/tasks/{task_id}/execution-logs/{log_id}",
        json={"actualMinutes": 61, "content": "x", "blockedReason": "reason"},
        headers=_headers(client),
    )
    assert extra.status_code == 422, extra.text
    assert extra.json()["error"]["code"] == "INVALID_REQUEST"

    unchanged = client.patch(
        f"/api/v1/tasks/{task_id}/execution-logs/{log_id}",
        json={"actualMinutes": 60, "content": "Corrected note."},
        headers=_headers(client),
    )
    assert unchanged.status_code == 422, unchanged.text
    violation = unchanged.json()["error"]["details"]["violations"][0]
    assert violation["code"] == "NO_CHANGE"

    # Backdate the log past the 24 h window; correction must be refused.
    with session_scope(client.app.state.session_factory) as session:
        session.execute(
            text(
                "UPDATE execution_logs SET created_at = :created "
                "WHERE public_id = :log_id"
            ),
            {"created": datetime.now(UTC) - timedelta(hours=25), "log_id": log_id},
        )
        session.commit()

    expired = client.patch(
        f"/api/v1/tasks/{task_id}/execution-logs/{log_id}",
        json={"actualMinutes": 90, "content": "Too late."},
        headers=_headers(client),
    )
    assert expired.status_code == 422, expired.text
    violation = expired.json()["error"]["details"]["violations"][0]
    assert violation["code"] == "EDIT_WINDOW_EXPIRED"

    with session_scope(client.app.state.session_factory) as session:
        operations = [
            row[0]
            for row in session.execute(
                text(
                    "SELECT operation FROM goal_audits WHERE entity_public_id = :id "
                    "ORDER BY id"
                ),
                {"id": log_id},
            ).all()
        ]
        stored = session.execute(
            text(
                "SELECT actual_minutes, content FROM execution_logs WHERE public_id = :id"
            ),
            {"id": log_id},
        ).one()
    assert operations == ["LOG", "UPDATE"]
    assert stored[0] == 60
    assert stored[1] == "Corrected note."

    # Every successful write bumped the goal revision; refused writes did not.
    detail = client.get(f"/api/v1/goals/{goal_id}/stats", headers=_headers(client)).json()
    assert detail["sourceVersion"] == "sv-4"
    assert detail["actualMinutes"] == 60


def test_goal_calendar_empty_goal_and_invalid_timezone(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal = client.post(
        "/api/v1/goals",
        json={
            "title": "Empty calendar",
            "priority": "NORMAL",
            "weeklyAvailableMinutes": 0,
            "completionCriteria": "No tasks yet.",
        },
        headers=_headers(client),
    ).json()

    empty = client.get(f"/api/v1/goals/{goal['goalId']}/calendar", headers=_headers(client))
    assert empty.status_code == 200, empty.text
    payload = empty.json()
    assert payload["events"] == []
    assert payload["weeks"] == []
    assert payload["unscheduledTaskCount"] == 0
    assert payload["timezone"] == "Asia/Shanghai"

    invalid = client.get(
        f"/api/v1/goals/{goal['goalId']}/calendar?timezone=Not/AZone",
        headers=_headers(client),
    )
    assert invalid.status_code == 422, invalid.text
    violation = invalid.json()["error"]["details"]["violations"][0]
    assert invalid.json()["error"]["code"] == "INVALID_REQUEST"
    assert violation["path"] == "timezone"
    assert violation["code"] == "INVALID_TIMEZONE"

    missing = client.get(
        "/api/v1/goals/goal_missing/calendar", headers=_headers(client)
    )
    assert missing.status_code == 404, missing.text
    assert missing.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_goal_audits_list_confirmation_and_task_writes(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]

    started = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"status": "IN_PROGRESS", "sourceVersion": "sv-2"},
        headers=_headers(client),
    )
    assert started.status_code == 200, started.text

    response = client.get(f"/api/v1/goals/{goal_id}/audits", headers=_headers(client))
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["goalId"] == goal_id
    assert payload["sourceVersion"] == "sv-3"
    items = payload["items"]

    # Newest first: the task-status write done just above.
    assert items[0]["entityType"] == "TASK"
    assert items[0]["entityId"] == task_id
    assert items[0]["operation"] == "UPDATE"
    assert items[0]["actor"] == "USER"
    assert items[0]["sourceVersionBefore"] == "sv-2"
    assert items[0]["sourceVersionAfter"] == "sv-3"
    assert items[0]["proposalId"] is None
    assert items[0]["confirmationId"] is None
    assert items[0]["beforeSnapshot"]["status"] == "TODO"
    assert items[0]["afterSnapshot"]["status"] == "IN_PROGRESS"

    confirmation_rows = [item for item in items if item["actor"] == "CONFIRMATION"]
    assert confirmation_rows
    assert all(row["confirmationId"] for row in confirmation_rows)
    assert all(row["proposalId"] for row in confirmation_rows)
    assert all(row["sourceVersionAfter"] == "sv-2" for row in confirmation_rows)
    assert items[-1]["operation"] == "CREATE"

    limited = client.get(
        f"/api/v1/goals/{goal_id}/audits?limit=1", headers=_headers(client)
    ).json()
    assert len(limited["items"]) == 1
    assert limited["items"][0]["auditId"] == items[0]["auditId"]

    task_only = client.get(
        f"/api/v1/goals/{goal_id}/audits?entityType=TASK", headers=_headers(client)
    ).json()
    assert {item["entityType"] for item in task_only["items"]} == {"TASK"}
    assert {item["operation"] for item in task_only["items"]} == {"CREATE", "UPDATE"}

    invalid = client.get(
        f"/api/v1/goals/{goal_id}/audits?entityType=PROPOSAL", headers=_headers(client)
    )
    assert invalid.status_code == 422, invalid.text
    assert invalid.json()["error"]["code"] == "INVALID_REQUEST"
    violation = invalid.json()["error"]["details"]["violations"][0]
    assert violation["path"] == "entityType"
    assert violation["code"] == "INVALID_ENTITY_TYPE"


def test_goal_audits_time_range_and_account_isolation(
    app_client: tuple[TestClient, list[str]],
) -> None:
    client, emails = app_client
    _register(client, emails)
    goal_id, tasks = _confirmed_goal(client)
    task_id = tasks[0]["taskId"]

    empty = client.get(
        f"/api/v1/goals/{goal_id}/audits?until=2000-01-01T00:00:00Z",
        headers=_headers(client),
    ).json()
    assert empty["items"] == []

    recent = client.get(
        f"/api/v1/goals/{goal_id}/audits?since=2026-11-01T00:00:00Z",
        headers=_headers(client),
    ).json()
    assert len(recent["items"]) >= 2

    reversed_range = client.get(
        f"/api/v1/goals/{goal_id}/audits"
        "?since=2026-11-05T00:00:00Z&until=2026-11-01T00:00:00Z",
        headers=_headers(client),
    )
    assert reversed_range.status_code == 422, reversed_range.text
    violation = reversed_range.json()["error"]["details"]["violations"][0]
    assert violation["code"] == "INVALID_TIME_RANGE"

    missing = client.get("/api/v1/goals/goal_missing/audits", headers=_headers(client))
    assert missing.status_code == 404, missing.text

    other = TestClient(client.app)
    try:
        _register(other, emails)
        for path in (
            f"/api/v1/goals/{goal_id}",
            f"/api/v1/goals/{goal_id}/stats",
            f"/api/v1/goals/{goal_id}/calendar",
            f"/api/v1/goals/{goal_id}/proposals",
            f"/api/v1/goals/{goal_id}/audits",
        ):
            foreign = other.get(path, headers=_headers(other))
            assert foreign.status_code == 404, f"{path}: {foreign.text}"
            assert foreign.json()["error"]["code"] == "RESOURCE_NOT_FOUND"
        foreign_write = other.patch(
            f"/api/v1/tasks/{task_id}",
            json={"status": "COMPLETED", "sourceVersion": "sv-2"},
            headers=_headers(other),
        )
        assert foreign_write.status_code == 404, foreign_write.text
        foreign_log = other.post(
            f"/api/v1/tasks/{task_id}/execution-logs",
            json={"actualMinutes": 10, "content": "Should not be accepted."},
            headers={**_headers(other), "Idempotency-Key": str(uuid.uuid4())},
        )
        assert foreign_log.status_code == 404, foreign_log.text
    finally:
        other.close()

    untouched = client.get(f"/api/v1/goals/{goal_id}/audits", headers=_headers(client)).json()
    assert len(untouched["items"]) == len(recent["items"])
    assert untouched["sourceVersion"] == "sv-2"

